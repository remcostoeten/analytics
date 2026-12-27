import { describe, expect, test } from "bun:test";

import { readViewState } from "../src/modules/analytics/view-state";
import { moveItem } from "../src/modules/insights/board";
import { draftOf, emptyDraft, insightOf } from "../src/modules/insights/draft";
import { mergedQuery, pageOverride } from "../src/modules/insights/insight";

describe("board queries", () => {
  test("take the board's range and filters over the insight's", () => {
    const override = pageOverride(readViewState({ period: "7d", country: "!NL" }));

    expect(override).toEqual({ period: "7d", "filter[country]": "!NL" });
    expect(
      mergedQuery({ from: "a", to: "b", metric: "visitors", "filter[country]": "DE" }, override),
    ).toEqual({ metric: "visitors", period: "7d", "filter[country]": "!NL" });
  });
});

describe("builder form", () => {
  test("keeps only the parameters its kind uses and reopens with them", () => {
    const saved = insightOf({
      ...emptyDraft(),
      name: "Upgrades by country",
      kind: "breakdown",
      dimension: "country",
      action: "upgrade",
    });

    expect(saved.query).toEqual({
      period: "30d",
      metric: "visitors",
      dimension: "country",
      "filter[action]": "upgrade",
    });
    const stored = {
      ...saved,
      id: "ins_1",
      chart: "table" as const,
      savedQuery: null,
      problem: null,
      createdAt: "2026-12-27T12:00:00.000Z",
      updatedAt: "2026-12-27T12:00:00.000Z",
    };
    expect(insightOf(draftOf(stored))).toEqual(saved);
  });
});

describe("moveItem", () => {
  test("swaps neighbours and leaves the ends alone", () => {
    const items = [
      { insight: "a", width: "half" as const },
      { insight: "b", width: "full" as const },
    ];

    expect(moveItem(items, 1, -1).map((item) => item.insight)).toEqual(["b", "a"]);
    expect(moveItem(items, 0, -1)).toBe(items);
  });
});
