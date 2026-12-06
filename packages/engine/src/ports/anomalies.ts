import type { Result } from "@spoar/shared/result";
import type { Day, Nullable, ProjectID } from "@spoar/shared/semantic";

import type { Anomaly } from "../anomalies/run";
import type { EngineError } from "../errors";

export type AnomalyMetric = "visitors" | "pageviews";

export type AnomalyDimension =
  | "referrer_domain"
  | "utm_source"
  | "utm_campaign"
  | "channel"
  | "country"
  | "page"
  | "device"
  | "browser"
  | "release";

export type DayTotals = { day: Day; visitors: number; pageviews: number; botShare: number };

export type ValueCounts = { value: string; day: Day; visitors: number; pageviews: number };

type Read<Value> = Promise<Result<Value, EngineError>>;

export type AnomalySource = {
  activeProjects: (from: Day, to: Day) => Read<ProjectID[]>;
  dailySeries: (project: ProjectID, from: Day, to: Day) => Read<DayTotals[]>;
  breakdown: (project: ProjectID, dimension: AnomalyDimension, days: Day[]) => Read<ValueCounts[]>;
};

export type AnomalyStatus = "open" | "dismissed";

export type AnomalyRecord = Anomaly & {
  id: string;
  projectId: ProjectID;
  status: AnomalyStatus;
  dismissedAt: Nullable<Date>;
  createdAt: Date;
};

export type SavedAnomaly = AnomalyRecord & { created: boolean };

export type AnomalyWindow = {
  from: Day;
  to: Day;
  status: AnomalyStatus | "all";
  limit: number;
  offset: number;
};

export type AnomalyStore = {
  save: (project: ProjectID, anomalies: Anomaly[]) => Read<SavedAnomaly[]>;
  list: (
    project: ProjectID,
    window: AnomalyWindow,
  ) => Read<{ rows: AnomalyRecord[]; total: number }>;
  setStatus: (
    project: ProjectID,
    id: string,
    status: AnomalyStatus,
  ) => Read<Nullable<AnomalyRecord>>;
};
