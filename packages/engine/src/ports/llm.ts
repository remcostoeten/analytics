import type { LlmUsage } from "@spoar/contract";
import type { Result } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";

export type LlmScope = { projectId: ProjectID; from: Date; to: Date };

export type LlmStore = {
  usage: (scope: LlmScope) => Promise<Result<LlmUsage["data"], EngineError>>;
};
