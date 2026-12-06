import type { Result } from "@spoar/shared/result";
import type { Day, ProjectID } from "@spoar/shared/semantic";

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
  dailySeries: (project: ProjectID, from: Day, to: Day) => Read<DayTotals[]>;
  breakdown: (project: ProjectID, dimension: AnomalyDimension, days: Day[]) => Read<ValueCounts[]>;
};
