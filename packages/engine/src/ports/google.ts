import type { Nullable } from "@spoar/shared/semantic";
import type { Result } from "@spoar/shared/result";

import type { EngineError } from "../errors";

export type GoogleConnectionRecord = { sealedToken: string; updatedAt: Date };

export type GoogleConnectionStore = {
  find: () => Promise<Result<Nullable<GoogleConnectionRecord>, EngineError>>;
  save: (sealedToken: string, at: Date) => Promise<Result<void, EngineError>>;
  remove: () => Promise<Result<void, EngineError>>;
};
