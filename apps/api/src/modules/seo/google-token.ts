import { engineError } from "@spoar/engine";
import type { EngineError } from "@spoar/engine";
import { noop } from "@spoar/shared/noop";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

const ServiceAccount = Type.Object({
  type: Type.Literal("service_account"),
  client_email: Type.String({ minLength: 1 }),
  private_key: Type.String({ pattern: "BEGIN PRIVATE KEY" }),
});
type ServiceAccount = Static<typeof ServiceAccount>;

const AuthorizedUser = Type.Object({
  type: Type.Literal("authorized_user"),
  client_id: Type.String({ minLength: 1 }),
  client_secret: Type.String({ minLength: 1 }),
  refresh_token: Type.String({ minLength: 1 }),
});

const GoogleCredentials = Type.Union([ServiceAccount, AuthorizedUser]);
export type GoogleCredentials = Static<typeof GoogleCredentials>;

const TokenAnswer = Type.Object({ access_token: Type.String(), expires_in: Type.Number() });

type Send = (url: string, init: RequestInit) => Promise<Response>;

export type GoogleOptions = { credentials: GoogleCredentials; send: Send; clock: () => Date };

export type GoogleToken = () => Promise<Result<string, EngineError>>;

export const tokenUrl = "https://oauth2.googleapis.com/token";
export const searchScope = "https://www.googleapis.com/auth/webmasters.readonly";
const lifetimeSeconds = 3_600;
const earlyMs = 60_000;

/**
 * @name readGoogleCredentials
 * @description Reads `GOOGLE_SEARCH_CREDENTIALS`: the JSON key of a service account, or the
 * `authorized_user` JSON with a refresh token. Null when it is neither.
 *
 * @example
 * const credentials = readGoogleCredentials(process.env.GOOGLE_SEARCH_CREDENTIALS ?? "");
 */
export function readGoogleCredentials(text: string): Nullable<GoogleCredentials> {
  try {
    const value: unknown = JSON.parse(text);
    if (Value.Check(GoogleCredentials, value)) return value;
  } catch {
    noop();
  }
  return null;
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

async function signedAssertion(account: ServiceAccount, now: Date) {
  const encoder = new TextEncoder();
  const issued = Math.floor(now.getTime() / 1000);
  const claims = {
    iss: account.client_email,
    scope: searchScope,
    aud: tokenUrl,
    iat: issued,
    exp: issued + lifetimeSeconds,
  };
  const unsigned = [{ alg: "RS256", typ: "JWT" }, claims]
    .map((part) => base64Url(encoder.encode(JSON.stringify(part))))
    .join(".");
  const der = atob(account.private_key.replace(/-----[^-]+-----|\s/g, ""));
  const key = await crypto.subtle.importKey(
    "pkcs8",
    Uint8Array.from(der, (character) => character.charCodeAt(0)),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, encoder.encode(unsigned));
  return `${unsigned}.${base64Url(new Uint8Array(signature))}`;
}

async function grant(credentials: GoogleCredentials, now: Date) {
  if (credentials.type === "service_account") {
    return new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: await signedAssertion(credentials, now),
    });
  }
  return new URLSearchParams({
    grant_type: "refresh_token",
    client_id: credentials.client_id,
    client_secret: credentials.client_secret,
    refresh_token: credentials.refresh_token,
  });
}

/**
 * @name googleToken
 * @description An access token for reading Search Console, kept in memory until a minute before it
 * expires.
 *
 * @example
 * const token = googleToken({ credentials, send: fetch, clock: () => new Date() });
 * const bearer = await token();
 */
export function googleToken({ credentials, send, clock }: GoogleOptions): GoogleToken {
  let kept: Nullable<{ token: string; until: number }> = null;

  return async () => {
    const now = clock();
    if (kept && kept.until > now.getTime()) return ok(kept.token);
    try {
      const response = await send(tokenUrl, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: (await grant(credentials, now)).toString(),
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        return err(
          engineError("UNAVAILABLE", `Google refused the credentials with ${response.status}`),
        );
      }
      const answer: unknown = await response.json();
      if (!Value.Check(TokenAnswer, answer)) {
        return err(engineError("UNAVAILABLE", "Google did not answer an access token"));
      }
      kept = {
        token: answer.access_token,
        until: now.getTime() + answer.expires_in * 1000 - earlyMs,
      };
      return ok(answer.access_token);
    } catch {
      return err(engineError("UNAVAILABLE", "Google's sign-in could not be reached"));
    }
  };
}
