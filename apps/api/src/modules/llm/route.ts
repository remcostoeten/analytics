import { LlmUsage, ProjectParams, RangeQuery } from "@spoar/contract";
import type { LlmStore } from "@spoar/engine";
import { err } from "@spoar/shared/result";
import { Elysia } from "elysia";

import { isListed, refusal } from "../../access/rules";
import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { readResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions } from "../reads/guard";
import { readLlmUsage } from "./service";

/**
 * @name llmModule
 * @description `GET /v2/projects/:project/llm`: what the project's language model calls cost, how
 * long they took and how many failed. Spend is never public, so a public project still needs a
 * member or a token that lists it.
 *
 * @example
 * app.use(llmModule(deps, reads, stores.llm, docsBase));
 */
export function llmModule(
  deps: AccessDeps,
  options: ReadsOptions,
  store: LlmStore,
  docsBase: string,
) {
  const gate = readGate(options, docsBase);
  return new Elysia({ name: "llm" }).use(access(deps, docsBase)).get(
    "/projects/:project/llm",
    ({ request, caller, project, set }) =>
      gate.answer(request, caller, project, set, "private", async (params, id) => {
        if (isListed(caller, id)) return readLlmUsage(store, id, params, options.clock());
        return err(refusal(caller, "LLM costs need access to this project"));
      }),
    {
      params: ProjectParams,
      query: RangeQuery,
      projectAccess: "project",
      response: { 200: LlmUsage, ...readResponses },
      detail: {
        summary: "LLM costs",
        description:
          "Cost, tokens, latency and failures of the `llm_generation` events in the range (`period` is `30d` by default): the totals, one entry per UTC day, and the 50 most expensive models and features. `costUsd` uses the price each call was recorded with; `unpricedCalls` counts the calls of models without a known price. Never public: it needs a member or token that lists the project.",
        tags: ["LLM"],
      },
    },
  );
}
