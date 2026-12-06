import type { AnomalyResponse, TrafficAnomaly } from "@spoar/contract";

import type { ClientResult, Send } from "../types";

export type AnomaliesAdmin<Projects extends string> = {
  dismiss: (project: Projects, id: string) => ClientResult<TrafficAnomaly>;
  restore: (project: Projects, id: string) => ClientResult<TrafficAnomaly>;
};

/**
 * @name anomaliesAdmin
 * @description The `admin.anomalies` methods over the anomaly routes of one API: `dismiss` hides
 * an anomaly from the open list and `restore` opens it again. Both answer the changed anomaly and
 * need an admin.
 *
 * @example
 * const anomalies = anomaliesAdmin<"skriuw">(send);
 * await anomalies.dismiss("skriuw", "anm_0f8c2a4e-6b1d-4c3a-9e2f-7a8b9c0d1e2f");
 */
export function anomaliesAdmin<Projects extends string>(send: Send): AnomaliesAdmin<Projects> {
  async function change(project: Projects, id: string, action: "dismiss" | "restore") {
    const result = await send.json<AnomalyResponse>({
      method: "POST",
      path: `/v2/projects/${encodeURIComponent(project)}/anomalies/${encodeURIComponent(id)}/${action}`,
    });
    return result.ok ? { ok: true as const, value: result.value.data } : result;
  }

  return {
    dismiss: (project, id) => change(project, id, "dismiss"),
    restore: (project, id) => change(project, id, "restore"),
  };
}
