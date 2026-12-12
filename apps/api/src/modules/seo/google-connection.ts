import type { SearchConnection } from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError, GoogleConnectionStore } from "@spoar/engine";
import type { Fetcher } from "@spoar/shared/http";
import { noop } from "@spoar/shared/noop";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, UserID } from "@spoar/shared/semantic";
import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import type { SearchSource } from "./google-search";
import { googleToken, searchScope, tokenUrl } from "./google-token";
import type { GoogleCredentials } from "./google-token";
import { createSealer } from "./seal";

export type GoogleSource = SearchSource & { account: Nullable<string> };

export type GoogleClient = { id: string; secret: string };

export type GoogleConnectionOptions = {
  credentials: Nullable<GoogleCredentials>;
  client: Nullable<GoogleClient>;
  store: GoogleConnectionStore;
  secret: string;
  callbackUrl: string;
  origins: readonly string[];
  send: Fetcher;
  clock: () => Date;
};

type Reply<Value> = Promise<Result<Value, EngineError>>;

export type GoogleConnection = {
  source: () => Reply<Nullable<GoogleSource>>;
  status: () => Reply<SearchConnection["data"]>;
  start: (userId: UserID, returnTo: string) => Reply<string>;
  finish: (userId: Nullable<UserID>, params: URLSearchParams) => Reply<string>;
  disconnect: () => Reply<void>;
};

type Outcome = "connected" | "cancelled" | "failed";

const State = Type.Object({
  userId: Type.String(),
  returnTo: Type.String(),
  verifier: Type.String(),
  until: Type.Number(),
});
type State = Static<typeof State>;

const Grant = Type.Object({ refresh_token: Type.String({ minLength: 1 }), scope: Type.String() });

const consentUrl = "https://accounts.google.com/o/oauth2/v2/auth";
const revokeUrl = "https://oauth2.googleapis.com/revoke";
const stateMs = 10 * 60_000;
const timeoutMs = 10_000;

function readState(text: Nullable<string>): Nullable<State> {
  if (text === null) return null;
  try {
    const value: unknown = JSON.parse(text);
    if (Value.Check(State, value)) return value;
  } catch {
    noop();
  }
  return null;
}

async function challengeOf(verifier: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return Buffer.from(digest).toString("base64url");
}

function withOutcome(returnTo: string, outcome: Outcome) {
  const url = new URL(returnTo);
  url.searchParams.set("google", outcome);
  return url.href;
}

/**
 * @name googleConnection
 * @description The Google account the API reads Search Console with. `credentials` from the
 * environment win; otherwise the owner connects an account through Google's consent page with
 * `client`. `start` answers that page's address, `finish` handles Google's redirect and answers
 * the dashboard address to send the browser to, and `disconnect` drops the account here and at
 * Google. The sign-in state is encrypted, lasts 10 minutes and is bound to the member who started
 * it. The refresh token is stored encrypted with a key derived from `secret`, so changing that
 * secret means connecting again.
 *
 * @example
 * const google = googleConnection({ credentials: null, client, store, secret, callbackUrl, origins, send: fetch, clock });
 * const url = await google.start(userId, "https://docs.example.com/dashboard/projects/docs/seo/search");
 */
export function googleConnection(options: GoogleConnectionOptions): GoogleConnection {
  const { credentials, client, store, send, clock } = options;
  const sealer = createSealer(options.secret);
  const fixed: Nullable<GoogleSource> = credentials && {
    token: googleToken({ credentials, send, clock }),
    send,
    account: credentials.type === "service_account" ? credentials.client_email : null,
  };
  let kept: Nullable<{ sealed: string; source: GoogleSource }> = null;

  function post(url: string, fields: { [name: string]: string }) {
    return send(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  async function refreshToken(
    { id, secret }: GoogleClient,
    code: string,
    verifier: string,
  ): Promise<Nullable<string>> {
    try {
      const response = await post(tokenUrl, {
        grant_type: "authorization_code",
        client_id: id,
        client_secret: secret,
        redirect_uri: options.callbackUrl,
        code,
        code_verifier: verifier,
      });
      const answer: unknown = await response.json();
      if (!response.ok || !Value.Check(Grant, answer)) return null;
      return answer.scope.split(" ").includes(searchScope) ? answer.refresh_token : null;
    } catch {
      noop();
      return null;
    }
  }

  async function stored(): Reply<Nullable<{ token: string; sealed: string; at: Date }>> {
    const found = await store.find();
    if (!found.ok) return found;
    if (!found.value) return ok(null);
    const { sealedToken, updatedAt } = found.value;
    const token = await sealer.open(sealedToken, "token");
    return ok(token === null ? null : { token, sealed: sealedToken, at: updatedAt });
  }

  return {
    source: async () => {
      if (fixed) return ok(fixed);
      if (!client) return ok(null);
      const found = await stored();
      if (!found.ok) return found;
      if (!found.value) return ok(null);
      const { token, sealed } = found.value;
      if (kept?.sealed === sealed) return ok(kept.source);
      const source: GoogleSource = {
        token: googleToken({
          credentials: {
            type: "authorized_user",
            client_id: client.id,
            client_secret: client.secret,
            refresh_token: token,
          },
          send,
          clock,
        }),
        send,
        account: null,
      };
      kept = { sealed, source };
      return ok(source);
    },

    status: async () => {
      if (fixed) return ok({ source: "credentials", connectedAt: null, canConnect: false });
      if (!client) return ok({ source: null, connectedAt: null, canConnect: false });
      const found = await stored();
      if (!found.ok) return found;
      return ok({
        source: found.value ? "account" : null,
        connectedAt: found.value ? found.value.at.toISOString() : null,
        canConnect: true,
      });
    },

    start: async (userId, returnTo) => {
      if (fixed || !client) {
        return err(
          engineError(
            "UNAVAILABLE",
            fixed
              ? "GOOGLE_SEARCH_CREDENTIALS is set on the API; remove it to connect an account"
              : "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API to connect an account",
          ),
        );
      }
      if (!URL.canParse(returnTo) || !options.origins.includes(new URL(returnTo).origin)) {
        return err(
          engineError("VALIDATION_FAILED", "returnTo must be an address of the dashboard"),
        );
      }
      const verifier = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString(
        "base64url",
      );
      const state: State = { userId, returnTo, verifier, until: clock().getTime() + stateMs };
      const url = new URL(consentUrl);
      url.search = new URLSearchParams({
        client_id: client.id,
        redirect_uri: options.callbackUrl,
        response_type: "code",
        scope: searchScope,
        access_type: "offline",
        prompt: "consent select_account",
        code_challenge: await challengeOf(verifier),
        code_challenge_method: "S256",
        state: await sealer.seal(JSON.stringify(state), "state"),
      }).toString();
      return ok(url.href);
    },

    finish: async (userId, params) => {
      const state = readState(await sealer.open(params.get("state") ?? "", "state"));
      if (!state) {
        return err(engineError("VALIDATION_FAILED", "This Google sign-in was not started here"));
      }
      const failed = ok(withOutcome(state.returnTo, "failed"));
      if (state.userId !== userId || state.until < clock().getTime()) return failed;
      if (params.get("error") === "access_denied") {
        return ok(withOutcome(state.returnTo, "cancelled"));
      }
      const code = params.get("code");
      if (!code || !client || fixed) return failed;
      const token = await refreshToken(client, code, state.verifier);
      if (token === null) return failed;
      const saved = await store.save(await sealer.seal(token, "token"), clock());
      return saved.ok ? ok(withOutcome(state.returnTo, "connected")) : failed;
    },

    disconnect: async () => {
      const found = await stored();
      if (!found.ok) return found;
      const removed = await store.remove();
      if (!removed.ok || !found.value) return removed;
      try {
        const response = await post(revokeUrl, { token: found.value.token });
        await response.body?.cancel();
      } catch {
        noop();
      }
      return ok(undefined);
    },
  };
}
