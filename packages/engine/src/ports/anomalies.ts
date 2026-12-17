import type { AnomalyDimension, AnomalyMetric, AnomalyStatus } from "@spoar/contract";
import type { Day, Nullable, ProjectID } from "@spoar/shared/semantic";

import type { Anomaly } from "../anomalies/run";
import type { EngineReply } from "../errors";
import type { Counted, Offset } from "./paging";

export type { AnomalyDimension, AnomalyMetric, AnomalyStatus };

export type DayTotals = { day: Day; visitors: number; pageviews: number; botShare: number };

export type ValueCounts = { value: string; day: Day; visitors: number; pageviews: number };

export type AnomalySource = {
  activeProjects: (from: Day, to: Day) => EngineReply<ProjectID[]>;
  dailySeries: (project: ProjectID, from: Day, to: Day) => EngineReply<DayTotals[]>;
  breakdown: (
    project: ProjectID,
    dimension: AnomalyDimension,
    days: Day[],
  ) => EngineReply<ValueCounts[]>;
};

export type AnomalyRecord = Anomaly & {
  id: string;
  projectId: ProjectID;
  status: AnomalyStatus;
  dismissedAt: Nullable<Date>;
  createdAt: Date;
};

export type SavedAnomaly = AnomalyRecord & { created: boolean };

export type AnomalyWindow = Offset & { from: Day; to: Day; status: AnomalyStatus | "all" };

export type AnomalyStore = {
  save: (project: ProjectID, anomalies: Anomaly[]) => EngineReply<SavedAnomaly[]>;
  list: (project: ProjectID, window: AnomalyWindow) => EngineReply<Counted<AnomalyRecord>>;
  setStatus: (
    project: ProjectID,
    id: string,
    status: AnomalyStatus,
  ) => EngineReply<Nullable<AnomalyRecord>>;
};
