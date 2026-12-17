import type { SpeedDevice, SpeedEnvironment, SpeedGroup, SpeedInterval } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { VitalName } from "../speed/score";
import type { Counted, Offset } from "./paging";
import type { ReadScope } from "./reads";

export type { SpeedDevice, SpeedEnvironment, SpeedGroup, SpeedInterval };

export type SpeedScope = Pick<ReadScope, "projectIds" | "from" | "to" | "environment"> & {
  device: SpeedDevice;
  route: string | null;
  path: string | null;
  country: string | null;
  release: Nullable<string>;
  rawFrom: Date;
};

export type VitalStat = {
  metric: VitalName;
  samples: number;
  value: number;
  good: number;
  needsImprovement: number;
  poor: number;
};

export type VitalPoint = { bucket: Date; samples: number; value: number | null };

export type RouteStat = { route: string; metric: VitalName; samples: number; value: number };

export type ElementStat = { selector: string; route: string; samples: number; value: number };

export type SpeedStore = {
  summary: (scope: SpeedScope, percentile: number) => EngineReply<VitalStat[]>;
  series: (
    scope: SpeedScope,
    percentile: number,
    metric: VitalName,
    interval: SpeedInterval,
  ) => EngineReply<VitalPoint[]>;
  routes: (scope: SpeedScope, percentile: number, group: SpeedGroup) => EngineReply<RouteStat[]>;
  elements: (
    scope: SpeedScope,
    percentile: number,
    metric: VitalName,
    minSamples: number,
    page: Offset,
  ) => EngineReply<Counted<ElementStat>>;
  rollup: (
    from: Date,
    to: Date,
    now: Date,
  ) => EngineReply<{ rowsWritten: number; rowsDeleted: number }>;
};
