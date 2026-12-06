import type { BuiltInEvent } from "@spoar/contract";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";

export type PrivacyStore = {
  observed: (
    project: ProjectID,
    names: readonly BuiltInEvent[],
    since: Date,
  ) => Promise<Result<BuiltInEvent[], EngineError>>;
};
