import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { ChartType } from "./query";
import { dataOf, Id, listOf, nullable, oneOf, Timestamp } from "./schema";
import boardList from "../fixtures/BoardList/valid/one.json";
import createInsight from "../fixtures/CreateInsight/valid/trend.json";

export const insightKinds = [
  "trend",
  "breakdown",
  "paths",
  "retention",
  "stickiness",
  "lifecycle",
  "sql",
] as const;

export const InsightKind = oneOf(insightKinds, {
  description:
    "The read the insight runs: `trend` is `timeseries`, `breakdown`, `paths`, `retention`, `stickiness` and `lifecycle` their routes, `sql` a saved query.",
});
export type InsightKind = Static<typeof InsightKind>;

export const InsightQuery = Type.Record(Type.String(), Type.String({ maxLength: 512 }), {
  maxProperties: 30,
  description:
    "The query parameters of the route the kind names, such as `period`, `metric`, `dimension`, `filter[country]` and `segment`.",
});
export type InsightQuery = Static<typeof InsightQuery>;

const InsightName = Type.String({ minLength: 1, maxLength: 120 });

export const Insight = Type.Object({
  id: Id,
  name: InsightName,
  kind: InsightKind,
  query: InsightQuery,
  chart: nullable(ChartType),
  savedQuery: nullable(Id),
  problem: nullable(
    Type.String({
      description:
        "Why the stored query no longer validates against its route; such an insight is not run.",
    }),
  ),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Insight = Static<typeof Insight>;

export const InsightList = listOf(Insight);
export type InsightList = Static<typeof InsightList>;

export const InsightResponse = Type.Object(dataOf(Insight).properties);
export type InsightResponse = Static<typeof InsightResponse>;

export const CreateInsight = Type.Object(
  {
    name: InsightName,
    kind: InsightKind,
    query: InsightQuery,
    chart: Type.Optional(nullable(ChartType)),
    savedQuery: Type.Optional(nullable(Id)),
  },
  { examples: [createInsight] },
);
export type CreateInsight = Static<typeof CreateInsight>;

export const UpdateInsight = Type.Partial(CreateInsight, { minProperties: 1 });
export type UpdateInsight = Static<typeof UpdateInsight>;

export const BoardItem = Type.Object({
  insight: Id,
  width: oneOf(["half", "full"]),
});
export type BoardItem = Static<typeof BoardItem>;

const BoardName = Type.String({ minLength: 1, maxLength: 120 });

const BoardItems = Type.Array(BoardItem, {
  maxItems: 30,
  description: "The insights on the board, in order.",
});

export const Board = Type.Object({
  id: Id,
  name: BoardName,
  items: BoardItems,
  public: Type.Boolean({
    description:
      "The project's public board, at most one: anyone who may read the project sees it.",
  }),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Board = Static<typeof Board>;

export const BoardList = listOf(Board, { examples: [boardList] });
export type BoardList = Static<typeof BoardList>;

export const BoardResponse = Type.Object(dataOf(Board).properties);
export type BoardResponse = Static<typeof BoardResponse>;

export const CreateBoard = Type.Object({
  name: BoardName,
  items: Type.Optional(BoardItems),
  public: Type.Optional(Type.Boolean()),
});
export type CreateBoard = Static<typeof CreateBoard>;

export const UpdateBoard = Type.Partial(CreateBoard, { minProperties: 1 });
export type UpdateBoard = Static<typeof UpdateBoard>;

export const PublicBoard = Type.Object(
  dataOf(Type.Object({ board: Board, insights: Type.Array(Insight) })).properties,
);
export type PublicBoard = Static<typeof PublicBoard>;
