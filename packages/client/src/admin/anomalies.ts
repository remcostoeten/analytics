import type { AnomalyResponse, TrafficAnomaly } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import type { ClientResult, Send } from "../types";

export type AnomaliesAdmin<Projects extends ProjectID> = {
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
export function anomaliesAdmin<Projects extends ProjectID>(send: Send): AnomaliesAdmin<Projects> {
  function change(project: Projects, id: string, action: "dismiss" | "restore") {
    return send.data<AnomalyResponse["data"]>({
      method: "POST",
      path: `/v2/projects/${encodeURIComponent(project)}/anomalies/${encodeURIComponent(id)}/${action}`,
    });
  }

  return {
    dismiss: (project, id) => change(project, id, "dismiss"),
    restore: (project, id) => change(project, id, "restore"),
  };
}
