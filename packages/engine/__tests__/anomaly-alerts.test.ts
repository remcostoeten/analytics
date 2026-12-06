import { describe, expect, test } from "bun:test";

import type { WebhookBody } from "@spoar/contract";

import { fixedClock, memoryAlerts } from "../src/adapters/memory";
import { memoryAnomalyStore } from "../src/adapters/memory-anomalies";
import type { Anomaly } from "../src/anomalies/run";
import {
  alerts,
  apiLinks,
  dispatchAlerts,
  queueAnomalyAlerts,
  renderDiscord,
  renderMail,
  runAnomalyAlerts,
  webhook,
} from "../src/alerts";
import type { TargetSpec } from "../src/ports";

const project = "remcostoeten.nl";
const now = new Date("2026-12-06T02:17:00.000Z");
const links = apiLinks("https://api.analytics.remcostoeten.nl/");
const options = { links, channels: ["mail" as const], now };
const dayUrl =
  "https://api.analytics.remcostoeten.nl/v2/projects/remcostoeten.nl/anomalies?from=2026-12-03T00%3A00%3A00.000Z&to=2026-12-04T00%3A00%3A00.000Z&status=all";

const trafficTarget: TargetSpec = {
  name: "traffic",
  channel: "mail",
  on: ["traffic.anomaly"],
  enabled: true,
  settings: { to: ["remco@gmail.com"] },
};

const spike: Anomaly = {
  day: "2026-12-03",
  metric: "visitors",
  direction: "up",
  observed: 1040,
  expected: 430,
  low: 310,
  high: 550,
  score: 15.2,
  explanation: {
    dimension: "referrer_domain",
    broad: false,
    contributors: [
      { value: "news.ycombinator.com", before: 2, after: 540, share: 0.88 },
      { value: "lobste.rs", before: 0, after: 31, share: 0.05 },
    ],
  },
  botShareBefore: 0.08,
  botShareAfter: 0.11,
};

const drop: Anomaly = {
  day: "2026-12-03",
  metric: "pageviews",
  direction: "down",
  observed: 380,
  expected: 1000,
  low: 820,
  high: 1180,
  score: -10.3,
  explanation: {
    dimension: "country",
    broad: true,
    contributors: [
      { value: "NL", before: 300, after: 180, share: 0.19 },
      { value: "DE", before: 200, after: 110, share: 0.15 },
      { value: "US", before: 150, after: 90.5, share: 0.1 },
    ],
  },
  botShareBefore: 0.1,
  botShareAfter: 0.32,
};

async function subscribed(targets: TargetSpec[] = [trafficTarget]) {
  const store = memoryAlerts(fixedClock(now), () => "whsec_fixed");
  await store.syncTargets(project, targets);
  return store;
}

async function saved(anomalies: Anomaly[]) {
  const rows = await memoryAnomalyStore(() => now).save(project, anomalies);
  if (!rows.ok) throw new Error("nothing saved");
  return rows.value;
}

describe("traffic anomaly alerts", () => {
  test("a new anomaly queues one delivery per subscribed target and none for the others", async () => {
    const store = await subscribed([
      trafficTarget,
      { ...trafficTarget, name: "second", settings: { to: ["ops@example.com"] } },
      { ...trafficTarget, name: "issues", on: ["issue.new"] },
    ]);
    const [row] = await saved([spike]);
    if (!row) throw new Error("nothing saved");
    expect(await queueAnomalyAlerts([row], store, options)).toEqual({
      ok: true,
      value: { queued: 2, events: 1 },
    });
    expect(store.held.deliveries.map((delivery) => delivery.target)).toEqual(["traffic", "second"]);
    expect(store.held.deliveries[0]?.subject).toBe(row.id);
    expect(store.held.deliveries[0]?.event).toEqual({
      name: "traffic.anomaly",
      project,
      anomaly: {
        id: row.id,
        day: "2026-12-03",
        metric: "visitors",
        direction: "up",
        observed: 1040,
        expected: 430,
        explanation: spike.explanation,
        botShareBefore: 0.08,
        botShareAfter: 0.11,
        url: dayUrl,
      },
    });
  });

  test("a rerun that updates the row queues nothing new", async () => {
    const store = await subscribed();
    const anomalies = memoryAnomalyStore(() => now);
    const first = await anomalies.save(project, [spike]);
    if (!first.ok) throw new Error("nothing saved");
    await queueAnomalyAlerts(first.value, store, options);
    const again = await anomalies.save(project, [{ ...spike, observed: 1100 }]);
    if (!again.ok) throw new Error("nothing saved");
    expect(await queueAnomalyAlerts(again.value, store, options)).toEqual({
      ok: true,
      value: { queued: 0, events: 0 },
    });
    expect(await queueAnomalyAlerts(first.value, store, options)).toEqual({
      ok: true,
      value: { queued: 0, events: 1 },
    });
    expect(store.held.deliveries).toHaveLength(1);
  });

  test("a dismissed anomaly queues nothing", async () => {
    const store = await subscribed();
    const [row] = await saved([spike]);
    if (!row) throw new Error("nothing saved");
    const run = await runAnomalyAlerts(
      alerts({ channels: [webhook({ fetch: async () => new Response("{}") })] }),
      { alerts: store, links },
      [{ ...row, status: "dismissed" }],
      now,
    );
    expect(run).toEqual({ ok: true, value: { queued: 0 } });
  });
});

describe("traffic anomaly rendering", () => {
  async function due(target: TargetSpec, anomalies: Anomaly[]) {
    const store = await subscribed([target]);
    await queueAnomalyAlerts(await saved(anomalies), store, {
      ...options,
      channels: [target.channel],
    });
    const batches = await store.due(now, 100);
    if (!batches.ok || !batches.value[0]) throw new Error("nothing due");
    return { store, batch: batches.value[0] };
  }

  test("mail for an up spike with contributors", async () => {
    const { batch } = await due(trafficTarget, [spike]);
    const rendered = renderMail(batch);
    expect(rendered.subject).toBe("[remcostoeten.nl] 1 traffic change");
    expect(rendered.text).toBe(
      [
        "UP          Visitors 2.4x higher than usual on 3 Dec, mostly news.ycombinator.com",
        "            1,040 visitors against 430 expected · referrer: news.ycombinator.com 2 to 540, lobste.rs 0 to 31",
        `            ${dayUrl}`,
        "",
      ].join("\n"),
    );
    expect(rendered.html).toContain("&amp;status=all");
  });

  test("mail for a broad drop with a bot share change", async () => {
    const { batch } = await due(trafficTarget, [drop]);
    expect(renderMail(batch).text).toBe(
      [
        "DOWN        Pageviews 62% lower than usual on 3 Dec",
        "            380 pageviews against 1,000 expected · spread out, top country: NL 300 to 180, DE 200 to 110, US 150 to 90.5 · bot share 10% to 32%",
        `            ${dayUrl}`,
        "",
      ].join("\n"),
    );
  });

  test("Discord", async () => {
    const { batch } = await due(
      {
        ...trafficTarget,
        channel: "discord",
        settings: { url: "https://discord.com/api/webhooks/1/abc" },
      },
      [spike, drop],
    );
    expect(renderDiscord(batch)).toEqual({
      content: "[remcostoeten.nl] 2 traffic changes",
      embeds: [
        {
          title: "UP  Visitors 2.4x higher than usual on 3 Dec, mostly news.ycombinator.com",
          url: dayUrl,
          description:
            "1,040 visitors against 430 expected · referrer: news.ycombinator.com 2 to 540, lobste.rs 0 to 31",
          timestamp: "2026-12-04T00:00:00.000Z",
        },
        {
          title: "DOWN  Pageviews 62% lower than usual on 3 Dec",
          url: dayUrl,
          description:
            "380 pageviews against 1,000 expected · spread out, top country: NL 300 to 180, DE 200 to 110, US 150 to 90.5 · bot share 10% to 32%",
          timestamp: "2026-12-04T00:00:00.000Z",
        },
      ],
      allowed_mentions: { parse: [] },
    });
  });

  test("webhook", async () => {
    const calls: string[] = [];
    const { store } = await due(
      {
        ...trafficTarget,
        channel: "webhook",
        settings: { url: "https://ops.example.com/hooks/analytics" },
      },
      [drop],
    );
    const plugin = alerts({
      channels: [
        webhook({
          fetch: async (_url, init) => {
            calls.push(typeof init.body === "string" ? init.body : "");
            return new Response("{}");
          },
        }),
      ],
    });
    expect(await dispatchAlerts(store, plugin, now)).toEqual({
      ok: true,
      value: { sent: 1, retrying: 0, failed: 0 },
    });
    const body: WebhookBody = JSON.parse(calls[0] ?? "{}");
    expect(body.events).toEqual([
      {
        name: "traffic.anomaly",
        project,
        anomaly: {
          id: expect.stringMatching(/^anm_/),
          day: "2026-12-03",
          metric: "pageviews",
          direction: "down",
          observed: 380,
          expected: 1000,
          explanation: drop.explanation,
          botShareBefore: 0.1,
          botShareAfter: 0.32,
          url: dayUrl,
        },
      },
    ]);
  });
});
