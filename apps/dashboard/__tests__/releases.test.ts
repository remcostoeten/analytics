import { describe, expect, test } from "bun:test";
import type { Issue, ReleaseComparison, ReleaseList } from "@spoar/contract";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import compareFixture from "../../../packages/contract/fixtures/ReleaseComparison/valid/two.json";
import listFixture from "../../../packages/contract/fixtures/ReleaseList/valid/two.json";
import { ComparisonTable } from "../src/modules/analytics/components/release-comparison";
import { ReleasesEmpty, ReleaseTable } from "../src/modules/analytics/components/release-table";
import {
  deltaTone,
  formatReleaseDelta,
  newIssuesOf,
  readReleasePair,
  releaseAnalyticsHref,
  releaseMetricRows,
  releaseQuery,
} from "../src/modules/analytics/releases";
import { readViewState } from "../src/modules/analytics/view-state";

const list: ReleaseList = listFixture;
const comparison: ReleaseComparison = compareFixture;
const state = readViewState({});
const now = Date.parse("2026-12-06T16:00:00Z");

describe("release links", () => {
  test("reads the pair from the URL", () => {
    expect(readReleasePair({ head: "v1.4.0" })).toEqual({ base: undefined, head: "v1.4.0" });
    expect(readReleasePair({ base: "", head: ["a", "b"] })).toEqual({ base: undefined, head: "a" });
  });

  test("writes the pair back and keeps the period", () => {
    const view = readViewState({ period: "90d", country: "NL" });
    expect(releaseQuery(view, { base: "v1.4.0", head: "4f2c9a1" })).toBe(
      "?period=90d&base=v1.4.0&head=4f2c9a1",
    );
    expect(releaseQuery(state, { base: undefined, head: undefined })).toBe("");
  });

  test("links to web analytics filtered on the release", () => {
    expect(releaseAnalyticsHref("/projects/skriuw", state, "v1.4.0")).toBe(
      "/projects/skriuw?release=v1.4.0",
    );
    expect(readViewState({ release: "v1.4.0" }).filters).toEqual({ release: "v1.4.0" });
  });
});

describe("deltaTone", () => {
  test("lower is better for vitals and errors", () => {
    expect(deltaTone(120, "lower")).toBe("bad");
    expect(deltaTone(-0.02, "lower")).toBe("good");
  });

  test("higher is better for the score", () => {
    expect(deltaTone(-3, "higher")).toBe("bad");
    expect(deltaTone(4, "higher")).toBe("good");
  });

  test("traffic and unchanged values are flat, missing values have no tone", () => {
    expect(deltaTone(200, "neither")).toBe("flat");
    expect(deltaTone(0, "lower")).toBe("flat");
    expect(deltaTone(null, "lower")).toBeNull();
  });
});

describe("comparison rows", () => {
  const rows = releaseMetricRows(comparison.data);

  test("lists traffic, errors, the score and each vital", () => {
    expect(rows.map((row) => row.key)).toEqual([
      "visitors",
      "sessions",
      "pageviews",
      "errors",
      "errorRate",
      "newIssues",
      "score",
      "lcp",
      "inp",
      "cls",
      "fcp",
      "ttfb",
    ]);
    expect(rows.find((row) => row.key === "lcp")?.samples).toEqual(
      comparison.data.vitals.lcp.samples,
    );
  });

  test("formats a delta with its sign and percentage", () => {
    expect(
      formatReleaseDelta({ base: 2480, head: 2600, delta: 120, deltaPercent: 4.8 }, "millis"),
    ).toBe("+120 ms (+4.8%)");
    expect(formatReleaseDelta({ base: 0, head: 2, delta: 2, deltaPercent: null }, "count")).toBe(
      "+2",
    );
    expect(
      formatReleaseDelta({ base: null, head: 1, delta: null, deltaPercent: null }, "count"),
    ).toBeNull();
  });

  test("colors the deltas and shows missing vitals as not enough samples", () => {
    const html = renderToStaticMarkup(
      createElement(ComparisonTable, {
        rows: [
          {
            key: "lcp",
            label: "LCP",
            format: "millis",
            better: "lower",
            metric: { base: 2480, head: 2600, delta: 120, deltaPercent: 4.8 },
            samples: { base: 1320, head: 980 },
            missing: "not enough samples",
          },
          {
            key: "score",
            label: "Real Experience Score",
            format: "count",
            better: "higher",
            metric: { base: 80, head: 88, delta: 8, deltaPercent: 10 },
            samples: null,
            missing: "not enough samples",
          },
          {
            key: "inp",
            label: "INP",
            format: "millis",
            better: "lower",
            metric: { base: null, head: null, delta: null, deltaPercent: null },
            samples: { base: 12, head: 980 },
            missing: "not enough samples",
          },
        ],
        pair: { base: "v1.4.0", head: "4f2c9a1" },
      }),
    );
    expect(html).toContain('data-tone="bad">+120 ms (+4.8%)');
    expect(html).toContain('data-tone="good">+8 (+10%)');
    expect(html.match(/not enough samples/g)?.length).toBe(3);
  });
});

describe("release table", () => {
  test("renders a row per release with a compare link to the one before it", () => {
    const html = renderToStaticMarkup(
      createElement(ReleaseTable, {
        releases: list.data,
        base: "/projects/skriuw",
        state,
        current: undefined,
        now,
      }),
    );
    expect(html).toContain("/projects/skriuw/releases?base=v1.4.0&amp;head=4f2c9a1");
    expect(html).toContain("/projects/skriuw/releases?head=v1.4.0");
    expect(html).toContain("/projects/skriuw?release=4f2c9a1");
    expect(html).toContain("6.44 per 1k");
    expect(html).toContain("8d ago");
    expect(html).toContain("not enough samples");
  });

  test("shows the empty state with a link to the releases guide", () => {
    const html = renderToStaticMarkup(createElement(ReleasesEmpty));
    expect(html).toContain("No releases yet");
    expect(html).toContain("/docs/guides/releases");
  });
});

describe("newIssuesOf", () => {
  test("keeps the issues first seen in the release", () => {
    const issue: Issue = {
      id: "a",
      title: "TypeError: x",
      culprit: null,
      level: "error",
      status: "open",
      count: 3,
      visitors: 2,
      firstSeen: "2026-12-01T00:00:00.000Z",
      lastSeen: "2026-12-02T00:00:00.000Z",
      firstRelease: "4f2c9a1",
      lastRelease: "4f2c9a1",
      resolvedAt: null,
      isRegression: false,
    };
    const older = { ...issue, id: "b", firstRelease: "v1.4.0" };
    expect(newIssuesOf([issue, older], "4f2c9a1").map((found) => found.id)).toEqual(["a"]);
  });
});
