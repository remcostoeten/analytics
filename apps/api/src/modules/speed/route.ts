import {
  ProjectParams,
  SpeedElementList,
  SpeedResponse,
  SpeedRouteList,
  SpeedTimeseries,
} from "@spoar/contract";
import { Elysia } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { readResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import type { ReadsOptions } from "../reads/guard";
import {
  readSpeedScope,
  speedElements,
  speedRoutes,
  speedSummary,
  speedTimeseries,
} from "./service";
import { speedQuery } from "../reads/query";

const tags = ["Speed"];

/**
 * @name speedModule
 * @description Speed insights under `/v2/projects/:project` at the `project` level, so public
 * projects show speed publicly: `speed`, `speed/timeseries`, `speed/routes` and
 * `speed/elements`, each with `device`, `percentile`, `release`, the date range and the route,
 * page and country filters, over human traffic only.
 *
 * @example
 * app.use(speedModule(deps, reads, docsBase));
 */
export function speedModule(deps: AccessDeps, options: ReadsOptions, docsBase: string) {
  const { answer } = readGate(options, docsBase).scoped(options.speed, (params, id) =>
    readSpeedScope(params, [id], options.clock()),
  );

  return new Elysia({ name: "speed" })
    .use(access(deps, docsBase))
    .get("/projects/:project/speed", answer(speedSummary), {
      params: ProjectParams,
      query: speedQuery,
      projectAccess: "project",
      response: { 200: SpeedResponse, ...readResponses },
      detail: {
        summary: "Speed and the Real Experience Score",
        description:
          "Per metric the chosen percentile, its rating and score, and the good, needs-improvement and poor shares; values under 20 samples are null.",
        tags,
      },
    })
    .get("/projects/:project/speed/timeseries", answer(speedTimeseries), {
      params: ProjectParams,
      query: speedQuery,
      projectAccess: "project",
      response: { 200: SpeedTimeseries, ...readResponses },
      detail: { summary: "One metric per day", description: "`metric` is required.", tags },
    })
    .get("/projects/:project/speed/routes", answer(speedRoutes), {
      params: ProjectParams,
      query: speedQuery,
      projectAccess: "project",
      response: { 200: SpeedRouteList, ...readResponses },
      detail: { summary: "Speed per route", description: "Worst score first.", tags },
    })
    .get("/projects/:project/speed/elements", answer(speedElements), {
      params: ProjectParams,
      query: speedQuery,
      projectAccess: "project",
      response: { 200: SpeedElementList, ...readResponses },
      detail: {
        summary: "Elements behind slow values",
        description:
          "The selectors most often behind needs-improvement and poor values of `metric`.",
        tags,
      },
    });
}
