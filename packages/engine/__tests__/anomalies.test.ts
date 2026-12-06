import { beforeAll, describe, expect, test } from "bun:test";
import type { Day } from "@spoar/shared/semantic";
import { drizzle } from "drizzle-orm/pglite";

import { shiftDay } from "../src/anomalies/days";
import { detectAnomaly } from "../src/anomalies/detect";
import { explainAnomaly } from "../src/anomalies/explain";
import { anomalyDimensions, findAnomalies } from "../src/anomalies/run";
import { drizzleAnomalies } from "../src/adapters/drizzle-anomalies";
import { memoryAnomalies } from "../src/adapters/memory-anomalies";
import type { AnomalyEvent } from "../src/adapters/memory-anomalies";
import { runMigrations } from "../src/db/migrate";
import { migrationsDirectory, readMigrations } from "../src/db/migration-files";
import { createClient, createDatabase } from "./pglite-client";

const saturday = "2026-12-05";

function series(from: Day, to: Day, value: (day: Day) => number) {
  const values = new Map<Day, number>();
  for (let day = from; day <= to; day = shiftDay(day, 1)) values.set(day, value(day));
  return values;
}

function weekend(day: Day) {
  const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
  return weekday === 0 || weekday === 6;
}

function value<Value>(
  result: { ok: true; value: Value } | { ok: false; error: { message: string } },
) {
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

function visitorsOn(
  day: Day,
  count: number,
  prefix: string,
  values: (index: number) => AnomalyEvent["values"],
  bot = false,
): AnomalyEvent[] {
  return Array.from({ length: count }, (_, index) => ({
    project: "site",
    day,
    visitor: `${prefix}-${day}-${index}`,
    type: "pageview",
    bot,
    values: values(index),
  }));
}

function eachDay(from: Day, to: Day, make: (day: Day) => AnomalyEvent[]) {
  const events: AnomalyEvent[] = [];
  for (let day = from; day <= to; day = shiftDay(day, 1)) events.push(...make(day));
  return events;
}

const searchEngines = ["google.com", "duckduckgo.com", "bing.com"];

describe("detectAnomaly", () => {
  test("does not fire on a normal Saturday when weekends run at half", () => {
    const traffic = series("2026-10-01", saturday, (day) => (weekend(day) ? 500 : 1000));
    expect(detectAnomaly(traffic, saturday, { minChange: 30 })).toBeNull();
    traffic.set(saturday, 1000);
    expect(detectAnomaly(traffic, saturday, { minChange: 30 })?.direction).toBe("up");
  });

  test("does not fire below minChange", () => {
    const traffic = series("2026-10-01", saturday, () => 12);
    traffic.set(saturday, 30);
    expect(detectAnomaly(traffic, saturday, { minChange: 30 })).toBeNull();
  });

  test("uses 10 % of the median when the MAD is zero", () => {
    const traffic = series("2026-10-01", saturday, () => 1000);
    traffic.set(saturday, 1250);
    expect(detectAnomaly(traffic, saturday, { minChange: 30 })).toBeNull();
    traffic.set(saturday, 1400);
    expect(detectAnomaly(traffic, saturday, { minChange: 30 })).toEqual({
      observed: 1400,
      expected: 1000,
      low: 700,
      high: 1300,
      score: 4,
      direction: "up",
    });
  });

  test("never fires in the first 14 days with data", () => {
    const young = series(shiftDay(saturday, -13), saturday, () => 100);
    young.set(saturday, 1000);
    expect(detectAnomaly(young, saturday, { minChange: 30 })).toBeNull();
    young.set(shiftDay(saturday, -14), 100);
    expect(detectAnomaly(young, saturday, { minChange: 30 })?.observed).toBe(1000);
  });

  test("counts missing days as zero", () => {
    const traffic = new Map<Day, number>([
      [shiftDay(saturday, -28), 100],
      [shiftDay(saturday, -21), 100],
      [shiftDay(saturday, -14), 100],
      [shiftDay(saturday, -7), 100],
      [saturday, 100],
    ]);
    const found = detectAnomaly(traffic, saturday, { minChange: 30 });
    expect(found?.expected).toBe(0);
    expect(found?.direction).toBe("up");
  });

  test("signs the score by direction", () => {
    const traffic = series("2026-10-01", saturday, () => 1000);
    traffic.set(saturday, 600);
    expect(detectAnomaly(traffic, saturday, { minChange: 30 })).toMatchObject({
      direction: "down",
      score: -4,
    });
  });
});

describe("explainAnomaly", () => {
  test("keeps the top values of a broad change", () => {
    const values = Array.from({ length: 10 }, (_, index) => ({
      value: `value-${index}`,
      before: 40,
      after: 20,
    }));
    const explanation = explainAnomaly([{ dimension: "country", values }], -200);
    expect(explanation.broad).toBe(true);
    expect(explanation.contributors).toHaveLength(3);
  });

  test("ranks only values that moved in the anomaly's direction", () => {
    const explanation = explainAnomaly(
      [
        {
          dimension: "page",
          values: [
            { value: "/", before: 10, after: 110 },
            { value: "/old", before: 50, after: 0 },
          ],
        },
      ],
      50,
    );
    expect(explanation.contributors.map((contributor) => contributor.value)).toEqual(["/"]);
  });
});

describe("findAnomalies on the memory source", () => {
  test("names the one referrer behind a spike and reports the bot share", async () => {
    const events = [
      ...eachDay("2026-10-20", saturday, (day) => [
        ...visitorsOn(day, 40, "regular", (index) => ({
          referrer_domain: searchEngines[index % 3],
          country: index % 2 === 0 ? "NL" : "DE",
        })),
        ...visitorsOn(day, 10, "bot", () => ({ referrer_domain: "google.com" }), true),
      ]),
      ...visitorsOn(saturday, 300, "hn", (index) => ({
        referrer_domain: "news.ycombinator.com",
        country: `C${index % 12}`,
        page: `/post-${index % 12}`,
      })),
      ...visitorsOn(saturday, 160, "spike-bot", () => ({}), true),
    ];
    const anomalies = value(await findAnomalies(memoryAnomalies(events), "site", saturday));
    const visitors = anomalies.find((anomaly) => anomaly.metric === "visitors");
    expect(visitors?.direction).toBe("up");
    expect(visitors?.explanation.dimension).toBe("referrer_domain");
    expect(visitors?.explanation.broad).toBe(false);
    expect(visitors?.explanation.contributors[0]?.value).toBe("news.ycombinator.com");
    expect(visitors?.explanation.contributors[0]?.share).toBeGreaterThan(0.8);
    expect(visitors?.botShareBefore).toBeCloseTo(0.2);
    expect(visitors?.botShareAfter).toBeCloseTo(170 / 510);
  });

  test("marks a drop over every country and referrer as broad", async () => {
    function spread(index: number) {
      return {
        country: `C${index % 10}`,
        referrer_domain: `site-${Math.floor(index / 10) % 10}.example`,
      };
    }
    const events = [
      ...eachDay("2026-10-20", shiftDay(saturday, -1), (day) =>
        visitorsOn(day, 400, "steady", spread),
      ),
      ...visitorsOn(saturday, 200, "steady", spread),
    ];
    const anomalies = value(await findAnomalies(memoryAnomalies(events), "site", saturday));
    const visitors = anomalies.find((anomaly) => anomaly.metric === "visitors");
    expect(visitors?.direction).toBe("down");
    expect(visitors?.explanation.broad).toBe(true);
  });
});

describe("drizzle and memory sources", () => {
  const database = createDatabase();
  const drizzleSource = drizzleAnomalies(drizzle(database));
  const fixture = eachDay(shiftDay(saturday, -28), saturday, (day) => [
    ...visitorsOn(day, 5, "regular", (index) => ({
      referrer_domain: searchEngines[index % 3],
      channel: "search",
      country: index % 2 === 0 ? "NL" : "DE",
      page: index % 2 === 0 ? "/" : "/pricing",
      device: "desktop",
      browser: "Firefox",
      release: "1.0.0",
      utm_source: index === 0 ? "newsletter" : undefined,
    })),
    ...visitorsOn(day, 1, "crawler", () => ({ page: "/" }), true),
    ...(day === saturday
      ? visitorsOn(day, 20, "hn", (index) => ({
          referrer_domain: "news.ycombinator.com",
          channel: "referral",
          country: "US",
          page: "/blog",
          device: index % 2 === 0 ? "mobile" : "desktop",
          browser: "Chrome",
          release: "1.1.0",
          utm_campaign: "launch",
        }))
      : []),
  ]);
  const memorySource = memoryAnomalies(fixture);
  const options = { minChange: { visitors: 5, pageviews: 5 } };

  beforeAll(async () => {
    const report = await runMigrations(
      createClient(database),
      readMigrations(migrationsDirectory),
      {
        dryRun: false,
        baseline: null,
      },
    );
    if (!report.ok) throw new Error(report.error.message);
    for (const [index, event] of fixture.entries()) {
      await database.query(
        `INSERT INTO events (project_id, type, name, ts, path, country, visitor_id, session_id, bot_score, fingerprint, meta, referrer_domain, channel, device_type)
         VALUES ($1, $2, $2, $3, $4, $5, $6, $6, $7, $8, $9, $10, $11, $12)`,
        [
          event.project,
          event.type,
          `${event.day}T12:00:00Z`,
          event.values.page ?? null,
          event.values.country ?? null,
          event.visitor,
          event.bot ? 90 : 0,
          `fixture-${index}`,
          JSON.stringify({
            utmSource: event.values.utm_source,
            utmCampaign: event.values.utm_campaign,
            browser: event.values.browser,
            release: event.values.release,
          }),
          event.values.referrer_domain ?? null,
          event.values.channel ?? null,
          event.values.device ?? null,
        ],
      );
    }
  });

  function sorted<Row extends { day: Day; value: string }>(rows: Row[]) {
    return [...rows].sort(
      (left, right) => left.day.localeCompare(right.day) || left.value.localeCompare(right.value),
    );
  }

  test("return the same daily series", async () => {
    const from = shiftDay(saturday, -28);
    const fromDrizzle = value(await drizzleSource.dailySeries("site", from, saturday));
    expect(fromDrizzle).toEqual(value(await memorySource.dailySeries("site", from, saturday)));
    expect(fromDrizzle.at(-1)).toEqual({
      day: saturday,
      visitors: 25,
      pageviews: 25,
      botShare: 1 / 26,
    });
  });

  test("return the same breakdowns", async () => {
    const days = [shiftDay(saturday, -7), shiftDay(saturday, -1), saturday];
    for (const dimension of anomalyDimensions) {
      const fromDrizzle = value(await drizzleSource.breakdown("site", dimension, days));
      const fromMemory = value(await memorySource.breakdown("site", dimension, days));
      expect(sorted(fromDrizzle)).toEqual(sorted(fromMemory));
    }
  });

  test("find the same anomalies", async () => {
    const fromDrizzle = value(await findAnomalies(drizzleSource, "site", saturday, options));
    const fromMemory = value(await findAnomalies(memorySource, "site", saturday, options));
    expect(fromDrizzle).toEqual(fromMemory);
    expect(fromDrizzle.map((anomaly) => anomaly.metric)).toEqual(["visitors", "pageviews"]);
  });
});
