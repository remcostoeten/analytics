import type { BuiltInEvent } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type PrivacyStore = {
  observed: (
    project: ProjectID,
    names: readonly BuiltInEvent[],
    since: Date,
  ) => EngineReply<BuiltInEvent[]>;
};
