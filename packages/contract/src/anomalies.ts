import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { PageQuery, ProjectParams, RangeQuery } from "./common";
import { Period } from "./enums";
import { dataOf, Day, listOf, nullable, oneOf, Timestamp } from "./schema";
import anomalyList from "../fixtures/AnomalyList/valid/referrer-spike.json";
import anomalyResponse from "../fixtures/AnomalyResponse/valid/dismissed.json";

export const anomalyMetrics = ["visitors", "pageviews"] as const;

export const AnomalyMetric = oneOf(anomalyMetrics, {
  description: "The daily human, production count that was checked.",
});
export type AnomalyMetric = Static<typeof AnomalyMetric>;

export const anomalyDirections = ["up", "down"] as const;

export const AnomalyDirection = oneOf(anomalyDirections, {
  description: "Whether the day came in above or below the band.",
});
export type AnomalyDirection = Static<typeof AnomalyDirection>;

export const anomalyStatuses = ["open", "dismissed"] as const;

export const AnomalyStatus = oneOf(anomalyStatuses, {
  description: "`open` until an admin dismisses it.",
});
export type AnomalyStatus = Static<typeof AnomalyStatus>;

export const AnomalyDimension = oneOf(
  [
    "referrer_domain",
    "utm_source",
    "utm_campaign",
    "channel",
    "country",
    "page",
    "device",
    "browser",
    "release",
  ],
  { description: "The dimension whose values explain the change best." },
);
export type AnomalyDimension = Static<typeof AnomalyDimension>;

export const AnomalyContributor = Type.Object({
  value: Type.String({ description: "The dimension value, such as a referrer domain." }),
  before: Type.Number({
    minimum: 0,
    description: "The value's median over the baseline days.",
  }),
  after: Type.Number({ minimum: 0, description: "The value's count on the day." }),
  share: Type.Number({
    description: "The value's change divided by the metric's total change; `0.8` is 80%.",
  }),
});
export type AnomalyContributor = Static<typeof AnomalyContributor>;

export const AnomalyExplanation = Type.Object({
  dimension: nullable(AnomalyDimension),
  broad: Type.Boolean({
    description:
      "True when the top 3 values of the best dimension explain less than half of the change.",
  }),
  contributors: Type.Array(AnomalyContributor, {
    maxItems: 3,
    description: "Up to 3 values that moved in the anomaly's direction, largest share first.",
  }),
});
export type AnomalyExplanation = Static<typeof AnomalyExplanation>;

export const TrafficAnomaly = Type.Object(
  {
    id: Type.String({
      minLength: 1,
      maxLength: 128,
      description: "The anomaly id (`anm_...`).",
    }),
    project: Type.String({ minLength: 1, maxLength: 128, description: "The project id." }),
    day: Day,
    metric: AnomalyMetric,
    direction: AnomalyDirection,
    observed: Type.Number({ minimum: 0, description: "The count on the day." }),
    expected: Type.Number({ minimum: 0, description: "The median of the baseline days." }),
    low: Type.Number({ description: "The lower edge of the band." }),
    high: Type.Number({ description: "The upper edge of the band." }),
    score: Type.Number({
      description: "The distance from the median in robust standard deviations, signed.",
    }),
    explanation: AnomalyExplanation,
    botShareBefore: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "The baseline median of the share of all visitors the human filter removes.",
    }),
    botShareAfter: Type.Number({
      minimum: 0,
      maximum: 1,
      description: "The share of all visitors the human filter removes on the day.",
    }),
    status: AnomalyStatus,
    dismissedAt: nullable(Timestamp),
    createdAt: Timestamp,
  },
  {
    description:
      "A day whose human, production traffic fell outside the band of the weekday-aware baseline, with the values that explain it.",
  },
);
export type TrafficAnomaly = Static<typeof TrafficAnomaly>;

export const AnomalyList = listOf(TrafficAnomaly, { examples: [anomalyList] });
export type AnomalyList = Static<typeof AnomalyList>;

export const AnomalyResponse = Type.Object(dataOf(TrafficAnomaly).properties, {
  examples: [anomalyResponse],
});
export type AnomalyResponse = Static<typeof AnomalyResponse>;

export const AnomalyStatusFilter = oneOf([...anomalyStatuses, "all"], {
  description: "Which anomalies; `open` by default.",
});
export type AnomalyStatusFilter = Static<typeof AnomalyStatusFilter>;

export const AnomaliesQuery = Type.Object({
  ...RangeQuery.properties,
  period: Type.Optional(
    Type.Union(Period.anyOf, {
      description:
        "A range ending at the start of the current UTC hour. Ignored when `from` and `to` are sent; `90d` by default.",
    }),
  ),
  status: Type.Optional(AnomalyStatusFilter),
  ...PageQuery.properties,
});
export type AnomaliesQuery = Static<typeof AnomaliesQuery>;

export const AnomalyParams = Type.Object({
  ...ProjectParams.properties,
  anomaly: Type.String({ minLength: 1, description: "The anomaly id (`anm_...`)." }),
});
export type AnomalyParams = Static<typeof AnomalyParams>;
