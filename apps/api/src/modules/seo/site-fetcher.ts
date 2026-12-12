import type { Fetcher } from "@spoar/shared/http";
import type { Milliseconds, Nullable } from "@spoar/shared/semantic";

import { bareHost } from "./host";

export type Page = {
  answered: true;
  url: string;
  status: number;
  headers: Headers;
  body: string;
  bytes: number;
  responseMs: Milliseconds;
  redirected: boolean;
  offsite: Nullable<string>;
};

export type Unanswered = { answered: false; reason: string };

export type Fetched = Page | Unanswered;

export type SiteFetcher = {
  get: (url: string) => Promise<Fetched>;
  remaining: () => number;
};

type Options = { host: string; send: Fetcher; clock: () => Date; budget: number };

const userAgent = "Mozilla/5.0 (compatible; SpoarSiteCheck/1.0)";
const timeoutMs = 8_000;
const maxRedirects = 4;
const maxBytes = 2 * 1024 * 1024;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);

async function readBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return { body: "", bytes: 0 };
  const decoder = new TextDecoder();
  let body = "";
  let bytes = 0;
  while (bytes < maxBytes) {
    const { done, value } = await reader.read();
    if (done) return { body: body + decoder.decode(), bytes };
    bytes += value.byteLength;
    body += decoder.decode(value, { stream: true });
  }
  await reader.cancel();
  return { body, bytes };
}

/**
 * @name siteFetcher
 * @description Requests pages of one site for the site check. It only calls the project's host with
 * or without `www.`, also after a redirect, reads at most 2 MB, gives up on a page after 8 seconds
 * and sends at most `budget` requests, because a Worker may only send a fixed number per call. A
 * redirect to another host ends there, with its target in `offsite`.
 *
 * @example
 * const site = siteFetcher({ host: "skriuw.com", send: fetch, clock: () => new Date(), budget: 40 });
 * const home = await site.get("https://skriuw.com/");
 */
export function siteFetcher({ host, send, clock, budget }: Options): SiteFetcher {
  const bare = bareHost(host);
  let left = budget;

  function isOwn(url: URL) {
    const web = url.protocol === "https:" || url.protocol === "http:";
    return web && url.port === "" && bareHost(url.hostname) === bare;
  }

  async function follow(start: string): Promise<Fetched> {
    const signal = AbortSignal.timeout(timeoutMs);
    let url = start;
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      if (left <= 0) return { answered: false, reason: "the request limit was reached" };
      left -= 1;
      const sentAt = clock().getTime();
      const response = await send(url, {
        redirect: "manual",
        headers: { accept: "text/html,application/xhtml+xml,*/*;q=0.8", "user-agent": userAgent },
        signal,
      });
      const responseMs = Math.max(0, clock().getTime() - sentAt);
      const location = response.headers.get("location");
      const target =
        location && redirectStatuses.has(response.status) ? new URL(location, url) : null;
      if (target && isOwn(target)) {
        await response.body?.cancel();
        url = target.toString();
        continue;
      }
      const content = target ? { body: "", bytes: 0 } : await readBody(response);
      if (target) await response.body?.cancel();
      return {
        answered: true,
        url,
        status: response.status,
        headers: response.headers,
        ...content,
        responseMs,
        redirected: hop > 0,
        offsite: target?.toString() ?? null,
      };
    }
    return { answered: false, reason: "it redirects too many times" };
  }

  return {
    remaining: () => left,
    get: async (url) => {
      try {
        return await follow(url);
      } catch (error) {
        const timedOut = error instanceof Error && error.name === "TimeoutError";
        return {
          answered: false,
          reason: timedOut ? "it did not answer within 8 seconds" : "it could not be reached",
        };
      }
    },
  };
}
