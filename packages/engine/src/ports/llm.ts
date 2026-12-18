import type { LlmUsage } from "@spoar/contract";
import type { EngineReply } from "../errors";
import type { CatalogScope } from "./reads";

export type LlmScope = CatalogScope;

export type LlmStore = {
  usage: (scope: LlmScope) => EngineReply<LlmUsage["data"]>;
};
