import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { Range, RangeQuery } from "./common";
import { maxReleaseLength } from "./limits";
import { listOf, nullable } from "./schema";
import compareTwo from "../fixtures/ReleaseComparison/valid/two.json";
import listTwo from "../fixtures/ReleaseList/valid/two.json";

const ReleaseName = Type.String({
  minLength: 1,
  maxLength: maxReleaseLength,
  description: "The release the SDK sent, such as a version or a short commit SHA.",
});

const Score = nullable(
  Type.Integer({
    minimum: 0,
    maximum: 100,
    description:
      "The Real Experience Score of the release's raw web vitals; null when no scored vital has 20 samples.",
  }),
);

function vitalValue(description: string) {
  return nullable(Type.Number({ minimum: 0, description }));
}

const Vital = Type.Object({
  value: vitalValue("The p75, in milliseconds (CLS unitless); null under 20 samples."),
  samples: Type.Integer({ minimum: 0, description: "Raw samples of the release." }),
});

export const Release = Type.Object({
  name: ReleaseName,
  firstSeen: Type.String({
    format: "date-time",
    description: "The release's first event in the range.",
  }),
  lastSeen: Type.String({
    format: "date-time",
    description: "The release's last event in the range.",
  }),
  visitors: Type.Integer({ minimum: 0 }),
  sessions: Type.Integer({ minimum: 0 }),
  pageviews: Type.Integer({ minimum: 0 }),
  errors: Type.Integer({
    minimum: 0,
    description: "Events named `error`, as the `errors` plugin sends them.",
  }),
  errorRate: nullable(
    Type.Number({
      minimum: 0,
      description: "Errors per 1,000 pageviews, to two decimals; null without pageviews.",
    }),
  ),
  newIssues: Type.Integer({
    minimum: 0,
    description: "Issues first seen in this release.",
  }),
  score: Score,
  vitals: Type.Object(
    { lcp: Vital, inp: Vital, cls: Vital, fcp: Vital, ttfb: Vital },
    { description: "The p75 per web vital, from raw samples, so the last 30 days only." },
  ),
});
export type Release = Static<typeof Release>;

export const ReleaseList = Type.Object(
  { ...listOf(Release).properties, range: Range },
  {
    description:
      "Releases seen in the range, newest `firstSeen` first, over human production traffic.",
    examples: [listTwo],
  },
);
export type ReleaseList = Static<typeof ReleaseList>;

export const ReleaseMetric = Type.Object(
  {
    base: nullable(Type.Number({ description: "The value for `base`." })),
    head: nullable(Type.Number({ description: "The value for `head`." })),
    delta: nullable(Type.Number({ description: "`head - base`; null when either side is null." })),
    deltaPercent: nullable(
      Type.Number({
        description:
          "`(head - base) / base * 100`, to one decimal; null when either side is null or `base` is 0.",
      }),
    ),
  },
  { description: "One metric of both releases side by side." },
);
export type ReleaseMetric = Static<typeof ReleaseMetric>;

const ComparedVital = Type.Object(
  {
    ...ReleaseMetric.properties,
    samples: Type.Object({
      base: Type.Integer({ minimum: 0 }),
      head: Type.Integer({ minimum: 0 }),
    }),
  },
  {
    description:
      "The p75 of both releases; `base` and `head` are null when either side has under 20 samples.",
  },
);

const ReleaseRef = Type.Object({
  name: ReleaseName,
  firstSeen: Type.String({ format: "date-time" }),
  lastSeen: Type.String({ format: "date-time" }),
});

export const ReleaseComparison = Type.Object(
  {
    data: Type.Object({
      base: ReleaseRef,
      head: ReleaseRef,
      metrics: Type.Object({
        visitors: ReleaseMetric,
        sessions: ReleaseMetric,
        pageviews: ReleaseMetric,
        errors: ReleaseMetric,
        errorRate: ReleaseMetric,
        newIssues: ReleaseMetric,
        score: Type.Object(ReleaseMetric.properties, {
          description:
            "The Real Experience Score of each side, built only from the vitals with 20 samples on both sides.",
        }),
      }),
      vitals: Type.Object({
        lcp: ComparedVital,
        inp: ComparedVital,
        cls: ComparedVital,
        fcp: ComparedVital,
        ttfb: ComparedVital,
      }),
    }),
    range: Range,
  },
  { examples: [compareTwo] },
);
export type ReleaseComparison = Static<typeof ReleaseComparison>;

export const ReleaseCompareQuery = Type.Composite([
  RangeQuery,
  Type.Object({
    base: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: maxReleaseLength,
        description:
          "The release to compare against; default the one first seen just before `head`.",
      }),
    ),
    head: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: maxReleaseLength,
        description: "The release to compare; default the newest.",
      }),
    ),
  }),
]);
export type ReleaseCompareQuery = Static<typeof ReleaseCompareQuery>;
