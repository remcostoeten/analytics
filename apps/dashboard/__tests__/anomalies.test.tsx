import { describe, expect, test } from "bun:test";
import type { TrafficAnomaly } from "@spoar/contract";
import { renderToStaticMarkup } from "react-dom/server";

import {
  anomalyFilter,
  anomalyHref,
  anomalyMetricOf,
  botShareNote,
  explainAnomaly,
  placeAnomalies,
  recentAnomaly,
  withAnomaly,
} from "../src/modules/analytics/anomalies";
import { AnomalyPanel } from "../src/modules/analytics/components/anomaly-panel";
import { metricView } from "../src/modules/analytics/metrics";
import { readViewState, viewQuery, withFilter } from "../src/modules/analytics/view-state";

function anomaly(overrides: Partial<TrafficAnomaly> = {}): TrafficAnomaly {
  return {
    id: "anm_1",
    project: "site",
    day: "2026-10-02",
    metric: "visitors",
    direction: "up",
    observed: 1840,
    expected: 410,
    low: 290,
    high: 530,
    score: 35.7,
    explanation: {
      dimension: "referrer_domain",
      broad: false,
      contributors: [
        { value: "news.ycombinator.com", before: 2, after: 1310, share: 0.915 },
        { value: "lobste.rs", before: 0, after: 42, share: 0.029 },
      ],
    },
    botShareBefore: 0.08,
    botShareAfter: 0.11,
    status: "open",
    dismissedAt: null,
    createdAt: "2026-10-03T02:17:41.000Z",
    ...overrides,
  };
}

const days = ["2026-10-01T00:00:00Z", "2026-10-02T00:00:00Z", "2026-10-03T00:00:00Z"];

function noop() {}

function panel(entry: TrafficAnomaly, admin = false) {
  return renderToStaticMarkup(
    <AnomalyPanel
      anomaly={entry}
      admin={admin}
      onFilter={noop}
      onDismiss={noop}
      onRestore={noop}
      onClose={noop}
    />,
  );
}

describe("placeAnomalies", () => {
  test("places open anomalies of the metric on their day", () => {
    const placed = placeAnomalies(
      [
        anomaly({ id: "late", day: "2026-10-03" }),
        anomaly({ id: "early", day: "2026-10-01" }),
        anomaly({ id: "views", metric: "pageviews" }),
        anomaly({ id: "gone", status: "dismissed" }),
        anomaly({ id: "outside", day: "2026-09-20" }),
      ],
      days,
      "visitors",
    );
    expect(placed.map((entry) => [entry.anomaly.id, entry.index])).toEqual([
      ["early", 0],
      ["late", 2],
    ]);
  });

  test("places a day at its first hour on an hourly chart", () => {
    const hours = Array.from({ length: 48 }, (_, hour) =>
      new Date(Date.parse("2026-10-01T00:00:00Z") + hour * 3_600_000).toISOString(),
    );
    expect(placeAnomalies([anomaly()], hours, "visitors")[0]?.index).toBe(24);
  });

  test("only visitors and pageviews have markers", () => {
    expect(anomalyMetricOf(metricView("pageviews"))).toBe("pageviews");
    expect(anomalyMetricOf(metricView("bounce-rate"))).toBeNull();
  });
});

describe("explanation", () => {
  test("names the dimension and its share", () => {
    expect(explainAnomaly(anomaly())).toBe(
      "Visitors were 4.5 times the usual level. Referrer explains 94% of the change.",
    );
  });

  test("says when the change is broad", () => {
    const broad = anomaly({
      direction: "down",
      observed: 300,
      expected: 400,
      explanation: { dimension: "country", broad: true, contributors: [] },
    });
    expect(explainAnomaly(broad)).toBe(
      "Visitors were 25% below the usual level. The change is spread out; no country explains half of it.",
    );
  });

  test("mentions bot scoring when human traffic drops while bots rise", () => {
    expect(botShareNote(anomaly())).toBeNull();
    expect(botShareNote(anomaly({ direction: "down", botShareAfter: 0.4 }))).toBe(
      "Bot share went from 8% to 40%, so part of the drop may be bot scoring rather than fewer visitors.",
    );
  });
});

describe("AnomalyPanel", () => {
  test("shows observed against expected, the band and the contributors", () => {
    const html = panel(anomaly());
    expect(html).toContain("Spike on Oct 2, 2026");
    expect(html).toContain("1,840");
    expect(html).toContain("410");
    expect(html).toContain("290 to 530");
    expect(html).toContain("news.ycombinator.com");
    expect(html).toContain("92%");
    expect(html).not.toContain("Dismiss");
  });

  test("makes each contributor a filter button where the dashboard has the filter", () => {
    expect(panel(anomaly()).match(/<button[^>]*title="Filter the view on/g)).toHaveLength(2);
    const utm = anomaly({
      explanation: {
        dimension: "utm_source",
        broad: false,
        contributors: [{ value: "newsletter", before: 0, after: 900, share: 0.8 }],
      },
    });
    const html = panel(utm);
    expect(html).toContain("UTM source");
    expect(html).toContain("newsletter");
    expect(html).toContain("Filter the view on newsletter");
  });

  test("a contributor's filter narrows the view to that value", () => {
    const state = readViewState({ period: "7d" });
    const dimension = anomalyFilter("referrer_domain");
    expect(dimension).toBe("referrer_domain");
    if (dimension === null) return;
    expect(viewQuery(withFilter(state, dimension, "news.ycombinator.com"))).toBe(
      "?period=7d&referrer_domain=news.ycombinator.com",
    );
  });

  test("shows Dismiss to admins and Restore once dismissed", () => {
    expect(panel(anomaly(), true)).toContain("Dismiss");
    expect(panel(anomaly({ status: "dismissed" }), true)).toContain("Restore");
  });

  test("every explanation dimension maps to a filter or to none", () => {
    expect(anomalyFilter("page")).toBe("page");
    expect(anomalyFilter("utm_campaign")).toBe("utm_campaign");
  });
});

describe("lists and links", () => {
  test("a dismissed anomaly leaves the open list and a restored one returns by day", () => {
    const list = [anomaly({ id: "b", day: "2026-10-03" }), anomaly({ id: "a" })];
    expect(
      withAnomaly(list, anomaly({ id: "a", status: "dismissed" })).map((entry) => entry.id),
    ).toEqual(["b"]);
    expect(
      withAnomaly(list.slice(0, 1), anomaly({ id: "c", day: "2026-10-04" })).map(
        (entry) => entry.id,
      ),
    ).toEqual(["c", "b"]);
  });

  test("picks the newest open anomaly of the last 7 days and links to it", () => {
    const now = Date.parse("2026-10-08T10:00:00Z");
    expect(recentAnomaly([anomaly({ day: "2026-09-20" })], now)).toBeUndefined();
    const recent = recentAnomaly([anomaly(), anomaly({ id: "anm_2", day: "2026-10-05" })], now);
    expect(recent?.id).toBe("anm_2");
    expect(anomalyHref("site", anomaly({ metric: "pageviews" }))).toBe(
      "/projects/site/pageviews?anomaly=anm_1",
    );
  });
});
