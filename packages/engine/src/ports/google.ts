import type { Nullable } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type GoogleConnectionRecord = { sealedToken: string; updatedAt: Date };

export type GoogleConnectionStore = {
  find: () => EngineReply<Nullable<GoogleConnectionRecord>>;
  save: (sealedToken: string, at: Date) => EngineReply<void>;
  remove: () => EngineReply<void>;
};
