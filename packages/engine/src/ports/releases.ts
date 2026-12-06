import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";
import type { VitalName } from "../speed/score";

export type ReleaseScope = { projectIds: ProjectID[]; from: Date; to: Date };

export type ReleaseSpan = { name: string; firstSeen: Date; lastSeen: Date };

export type ReleaseVital = { metric: VitalName; samples: number; value: number };

export type ReleaseFacts = ReleaseSpan & {
  visitors: number;
  sessions: number;
  pageviews: number;
  errors: number;
  newIssues: number;
  vitals: ReleaseVital[];
};

export type ReleasePair = { base: ReleaseFacts; head: ReleaseFacts };

type Read<Value> = Promise<Result<Value, EngineError>>;

export type ReleaseStore = {
  list: (
    scope: ReleaseScope,
    page: { limit: number; offset: number },
  ) => Read<{ rows: ReleaseFacts[]; total: number }>;
  compare: (
    scope: ReleaseScope,
    base: Nullable<string>,
    head: Nullable<string>,
  ) => Read<ReleasePair>;
};
