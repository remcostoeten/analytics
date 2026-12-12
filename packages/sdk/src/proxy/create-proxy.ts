import { maxBodyBytes, maxReplayChunkBytes } from "@spoar/contract/limits";

import { mergeConfig, parseConfig, readEnv } from "../core/config";
import { adminSessionCookie, eventsUrl, siteOrigin, visitorDetails } from "../server/forwarding";
import type { Fetcher } from "../server/types";

export type ProxyConfig = {
  secret?: string;
  endpoint?: string;
  fetch?: Fetcher;
};

function refuse(status: number, code: string, message: string) {
  return Response.json({ error: { code, message } }, { status });
}

function crossSite(request: Request) {
  const { headers } = request;
  const site = headers.get("sec-fetch-site");
  if (site) return site === "cross-site";
  const origin = headers.get("origin");
  if (!origin) return false;
  try {
    const hosts = [new URL(request.url).host, headers.get("host"), headers.get("x-forwarded-host")];
    return !hosts.includes(new URL(origin).host);
  } catch {
    return true;
  }
}

function replayPath(url: string) {
  const query = new URL(url, "http://localhost").searchParams;
  const session = query.get("replay");
  if (!session) return null;
  const [id, seq, visitor] = [session, query.get("seq") ?? "", query.get("visitor") ?? ""].map(
    encodeURIComponent,
  );
  return `replay/${id}/${seq}?visitor=${visitor}`;
}

/**
 * @name createProxy
 * @description A fetch-standard `(request) => Response` handler for a same-origin path such as
 * `/_ra`, so ad blockers see a first-party request. It refuses other methods, cross-site requests
 * (by `Sec-Fetch-Site`, else by comparing `Origin` with the request's host) and bodies over
 * 60 KB, the API's own limit, then forwards the body to `POST /v2/events` with the project secret,
 * the visitor's IP and user agent as `X-Visitor-IP` and `X-Visitor-UA`, the page's `Origin` (the
 * site's own origin when the browser sent none) so ingest can flag localhost and preview hosts,
 * and the admin session cookie alone so a signed-in admin's events are internal. A chunk from the
 * `replay` plugin, up to 1 MB, goes to the API's replay route instead. It returns the API's answer. Options missing here are read from the JSON in `SPOAR_CONFIG` (or the older `RA_CONFIG`).
 *
 * @example
 * export const POST = createProxy({ secret: env.SPOAR_SECRET, endpoint: "https://api.analytics.remcostoeten.nl" });
 */
export function createProxy(options: ProxyConfig = {}): (request: Request) => Promise<Response> {
  const config = mergeConfig(
    parseConfig(readEnv(() => process.env.SPOAR_CONFIG ?? process.env.RA_CONFIG)),
    options,
  );
  const send: Fetcher = config.fetch ?? ((url, init) => fetch(url, init));

  return async function proxy(request: Request) {
    if (!config.secret || !config.endpoint) {
      return refuse(500, "INTERNAL", "The analytics proxy needs a secret and an endpoint");
    }
    if (request.method !== "POST") {
      return refuse(405, "VALIDATION_FAILED", "Only POST is accepted");
    }
    if (crossSite(request)) {
      return refuse(403, "FORBIDDEN_ORIGIN", "Events must come from this site");
    }
    const chunk = replayPath(request.url);
    const limit = chunk ? maxReplayChunkBytes : maxBodyBytes;
    const body = chunk ? await request.arrayBuffer() : await request.text();
    if (new Blob([body]).size > limit) {
      return refuse(413, "PAYLOAD_TOO_LARGE", `The body is over ${limit / 1024} KB`);
    }
    const visitor = visitorDetails(request.headers);
    const headers = new Headers({
      "content-type": "application/json",
      authorization: `Bearer ${config.secret}`,
    });
    if (visitor.ip) headers.set("x-visitor-ip", visitor.ip);
    if (visitor.userAgent) headers.set("x-visitor-ua", visitor.userAgent);
    const origin = request.headers.get("origin") || siteOrigin(request.headers, request.url);
    if (origin) headers.set("origin", origin);
    const session = adminSessionCookie(request.headers.get("cookie"));
    if (session) headers.set("cookie", session);
    try {
      const events = eventsUrl(config.endpoint);
      const url = chunk ? events.replace(/events$/, chunk) : events;
      const response = await send(url, { method: "POST", headers, body });
      return new Response(await response.text(), {
        status: response.status,
        headers: { "content-type": response.headers.get("content-type") ?? "application/json" },
      });
    } catch {
      return refuse(502, "UNAVAILABLE", "The analytics API could not be reached");
    }
  };
}
