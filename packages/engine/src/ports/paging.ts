import type { Nullable } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type Range = { from: Date; to: Date };

export type Offset = { limit: number; offset: number };

export type Counted<Row> = { rows: Row[]; total: number };

export type Wait = { ms: number; signal: Nullable<AbortSignal> };

export type LongPoll<Query, Page> = {
  next: (query: Query, wait: Wait) => EngineReply<Page>;
};
