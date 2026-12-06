import type { ReleaseComparison, ReleaseList } from "@spoar/contract";

import { basePath, toQuery } from "../scope";
import type { ClientResult, Page, ScopeState, Send } from "../types";

export type CompareReleasesOptions = { base?: string; head?: string };

export type ReleaseReads = {
  releases: (options?: Page) => ClientResult<ReleaseList>;
  compareReleases: (options?: CompareReleasesOptions) => ClientResult<ReleaseComparison>;
};

/**
 * @name releaseReads
 * @description The release terminals of a project scope: the releases seen in the scope's range
 * (90 days when the scope sets none) and a comparison of two of them, `head` defaulting to the
 * newest and `base` to the release before it. They take only the range; traffic, environment
 * and filters are fixed to human production traffic.
 *
 * @example
 * const reads = releaseReads(send, { project: "skriuw", period: "30d", filter: {} });
 * await reads.compareReleases({ head: "v1.2.0" });
 */
export function releaseReads(send: Send, state: ScopeState): ReleaseReads {
  const base = basePath(state);
  const { from, to, period } = toQuery({ ...state, filter: {} });
  const range = { from, to, period };

  return {
    releases: (options = {}) =>
      send.json<ReleaseList>({
        method: "GET",
        path: `${base}/releases`,
        query: { ...range, limit: options.limit, cursor: options.cursor },
      }),
    compareReleases: (options = {}) =>
      send.json<ReleaseComparison>({
        method: "GET",
        path: `${base}/releases/compare`,
        query: { ...range, base: options.base, head: options.head },
      }),
  };
}
