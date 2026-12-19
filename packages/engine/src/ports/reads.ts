import type {
  builtInMetrics,
  Environment,
  HeatmapCell,
  HeatmapMetric,
  Interval,
  LifecycleInterval,
  MapLevel,
  PathDirection,
  PropType,
  RetentionInterval,
  StickinessInterval,
  TrafficFilter,
} from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import type { Dimension } from "../define";
import type { EngineReply } from "../errors";
import type { Counted, Offset, Range } from "./paging";

export type {
  Environment,
  Interval,
  LifecycleInterval,
  MapLevel,
  PathDirection,
  RetentionInterval,
  StickinessInterval,
};

export type ReadFilter = {
  dimension: Dimension;
  value: string;
  exclude: boolean;
};

export type ReadScope = {
  projectIds: ProjectID[];
  from: Date;
  to: Date;
  traffic: TrafficFilter;
  environment: Environment;
  filters: ReadFilter[];
};

export type BuiltInMetric = (typeof builtInMetrics)[number];

export type Metric =
  | { kind: "built-in"; name: BuiltInMetric }
  | { kind: "sum" | "avg"; name: string; key: string };

export type Headline = {
  visitors: number;
  sessions: number;
  pageviews: number;
  pagesPerSession: number;
  bounceRate: number;
  sessionDurationMs: number;
};

export type Bucket = { bucket: Date; value: number };

export type BreakdownPage = Counted<{
  value: string;
  metrics: number[];
  visitors: number;
  points?: Bucket[];
  previous?: number;
}> & {
  scopeVisitors: number;
};

export type Realtime = {
  visitors: number;
  pageviews: number;
  pages: { value: string; visitors: number }[];
  countries: { value: string; visitors: number }[];
};

export type Paths = {
  views: number;
  dropOff: number;
  steps: { path: string; count: number }[];
};

export type Cohort = {
  cohort: Date;
  lastOffset: number;
  periods: { offset: number; visitors: number }[];
};

export type LifecyclePeriod = {
  period: Date;
  new: number;
  returning: number;
  resurrected: number;
  dormant: number;
};

export type ActiveDays = { days: number; visitors: number };

export type ActivePeriodDays = ActiveDays & { period: Date };

export type StickinessPeriods = { overall: ActiveDays[]; periods: ActivePeriodDays[] };

export type CatalogScope = Range & { projectId: ProjectID };

export type DiscoveryScope = CatalogScope & { limit: number };

export type DiscoveryPage = Counted<{ value: string; count: number }> & { sampled: boolean };

export type CatalogOptions = { builtin: boolean; samples: boolean };

export type CatalogEntry = {
  name: string;
  count: number;
  firstSeen: Date;
  lastSeen: Date;
  props: { key: string; types: { [type in PropType]: number }; samples: string[] }[];
};

export type CatalogPage = { events: CatalogEntry[]; truncated: boolean };

export type HeatCell = HeatmapCell;

export type Place = {
  country: string;
  region: string | null;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  visitors: number;
};

export type PlacesPage = Counted<Place> & { scopeVisitors: number };

export type ReadStore = {
  headline: (scope: ReadScope) => EngineReply<Headline>;
  timeseries: (scope: ReadScope, metric: Metric, interval: Interval) => EngineReply<Bucket[]>;
  breakdown: (
    scope: ReadScope,
    dimension: Dimension,
    metrics: Metric[],
    page: Offset,
    report?: { series: Metric; interval: Interval } | { before: ReadScope },
  ) => EngineReply<BreakdownPage>;
  realtime: (projectIds: ProjectID[], from: Date, to: Date) => EngineReply<Realtime>;
  paths: (scope: ReadScope, page: string, direction: PathDirection) => EngineReply<Paths>;
  retention: (scope: ReadScope, interval: RetentionInterval) => EngineReply<Cohort[]>;
  lifecycle: (scope: ReadScope, interval: LifecycleInterval) => EngineReply<LifecyclePeriod[]>;
  stickiness: (scope: ReadScope) => EngineReply<ActiveDays[]>;
  stickinessPeriods: (
    scope: ReadScope,
    interval: StickinessInterval,
  ) => EngineReply<StickinessPeriods>;
  eventNames: (scope: DiscoveryScope) => EngineReply<DiscoveryPage>;
  propKeys: (scope: DiscoveryScope, event: string | null) => EngineReply<DiscoveryPage>;
  eventCatalog: (scope: CatalogScope, options: CatalogOptions) => EngineReply<CatalogPage>;
  heatmap: (scope: ReadScope, metric: HeatmapMetric, timezone: string) => EngineReply<HeatCell[]>;
  places: (scope: ReadScope, level: MapLevel, page: Offset) => EngineReply<PlacesPage>;
};
