import type { VitalMetric } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Counted, Offset } from "./paging";
import type { ReadScope } from "./reads";

export type ReleaseScope = Pick<ReadScope, "projectIds" | "from" | "to">;

export type ReleaseSpan = { name: string; firstSeen: Date; lastSeen: Date };

export type ReleaseVital = { metric: VitalMetric; samples: number; value: number };

export type ReleaseFacts = ReleaseSpan & {
  visitors: number;
  sessions: number;
  pageviews: number;
  errors: number;
  newIssues: number;
  vitals: ReleaseVital[];
};

export type ReleasePair = { base: ReleaseFacts; head: ReleaseFacts };

export type ReleaseStore = {
  list: (scope: ReleaseScope, page: Offset) => EngineReply<Counted<ReleaseFacts>>;
  compare: (
    scope: ReleaseScope,
    base: Nullable<string>,
    head: Nullable<string>,
  ) => EngineReply<ReleasePair>;
};
