import { AnomalyList, AnomalyParams, AnomalyResponse, ProjectParams } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";
import { Elysia } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { errorResponses } from "../../plugins/error-responses";
import { readGate } from "../reads/guard";
import { anomaliesQuery } from "../reads/query";
import type { ReadsOptions } from "../reads/guard";
import { listAnomalies, setAnomalyStatus } from "./service";
import type { AnomaliesDeps } from "./service";

const tags = ["Anomalies"];
const responses = { ...errorResponses, 429: errorResponses[400] };

/**
 * @name anomaliesModule
 * @description The traffic anomalies the daily rollup finds (decision 47), under
 * `/v2/projects/:project/anomalies`: the list for anyone who may read the project's aggregate
 * numbers, and dismiss and restore for its admins. Without `deps` the routes answer `UNAVAILABLE`.
 *
 * @example
 * app.use(anomaliesModule(access, reads, { store, source }, docsBase));
 */
export function anomaliesModule(
  deps: AccessDeps,
  options: ReadsOptions,
  anomalies: Nullable<AnomaliesDeps>,
  docsBase: string,
) {
  const gate = readGate(options, docsBase);

  return new Elysia({ name: "anomalies" })
    .use(access(deps, docsBase))
    .get(
      "/projects/:project/anomalies",
      ({ request, caller, project, set }) =>
        gate.answer(request, caller, project, set, "private", (params, id) =>
          listAnomalies(anomalies, id, params, options.clock()),
        ),
      {
        params: ProjectParams,
        access: "project",
        query: anomaliesQuery,
        response: { 200: AnomalyList, ...responses },
        detail: {
          summary: "Traffic anomalies",
          description:
            "Days whose human, production visitors or pageviews fell outside the band of the weekday-aware baseline, newest day first, each with the dimension values that explain the change and the bot share before and on the day. `status` is `open` (the default), `dismissed` or `all`; the range is `from` and `to`, or `period`, `90d` by default. Anyone who may read the project's aggregate numbers may read its anomalies.",
          tags,
        },
      },
    )
    .post(
      "/projects/:project/anomalies/:anomaly/dismiss",
      ({ request, caller, project, params, set }) =>
        gate.answer(request, caller, project, set, "private", (_, id) =>
          setAnomalyStatus(anomalies, id, params.anomaly, "dismissed"),
        ),
      {
        access: "admin",
        params: AnomalyParams,
        response: { 200: AnomalyResponse, ...responses },
        detail: {
          summary: "Dismiss an anomaly",
          description:
            "Marks the anomaly `dismissed` and answers it. A later run for the same day updates its numbers and keeps it dismissed.",
          tags,
        },
      },
    )
    .post(
      "/projects/:project/anomalies/:anomaly/restore",
      ({ request, caller, project, params, set }) =>
        gate.answer(request, caller, project, set, "private", (_, id) =>
          setAnomalyStatus(anomalies, id, params.anomaly, "open"),
        ),
      {
        access: "admin",
        params: AnomalyParams,
        response: { 200: AnomalyResponse, ...responses },
        detail: {
          summary: "Restore an anomaly",
          description: "Marks a dismissed anomaly `open` again and answers it.",
          tags,
        },
      },
    );
}
