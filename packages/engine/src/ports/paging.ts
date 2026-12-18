import type { Nullable } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type Range = { from: Date; to: Date };

export type Offset = { limit: number; offset: number };

export type Counted<Row> = { rows: Row[]; total: number };

/**
 * @name pageOf
 * @description One page of rows already filtered and sorted in memory, with the count of all of them.
 *
 * @example
 * pageOf(["a", "b", "c"], { limit: 2, offset: 1 }); // { rows: ["b", "c"], total: 3 }
 */
export function pageOf<Row>(rows: Row[], page: Offset): Counted<Row> {
  return { rows: rows.slice(page.offset, page.offset + page.limit), total: rows.length };
}

export type Wait = { ms: number; signal: Nullable<AbortSignal> };

export type LongPoll<Query, Page> = {
  next: (query: Query, wait: Wait) => EngineReply<Page>;
};
