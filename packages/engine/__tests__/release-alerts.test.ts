import { describe, expect, test } from "bun:test";

import type { ReleaseAlert, WebhookBody } from "@spoar/contract";

import { fixedClock, memoryAlerts, memoryReleases } from "../src/adapters/memory";
import type { MemoryRelease } from "../src/adapters/memory";
import {
  alerts,
  apiLinks,
  defaultReleaseRegression,
  discord,
  dispatchAlerts,
  queueReleaseAlerts,
  renderDiscord,
  renderMail,
  runReleaseAlerts,
  webhook,
} from "../src/alerts";
import type { ReleaseVital, TargetSpec } from "../src/ports";

const project = "remcostoeten.nl";
const now = new Date("2026-09-29T12:00:00.000Z");
const hour = 3_600_000;
const links = apiLinks("https://api.analytics.remcostoeten.nl/");
const options = { links, channels: ["mail" as const], now, rules: defaultReleaseRegression };
const compareUrl =
  "https://api.analytics.remcostoeten.nl/v2/projects/remcostoeten.nl/releases/compare?base=1.4.1&head=1.4.2";

const releaseTarget: TargetSpec = {
  name: "releases",
  channel: "mail",
  on: ["release.regression"],
  enabled: true,
  settings: { to: ["remco@gmail.com"] },
};

function vitals(lcp: number, samples = 40): ReleaseVital[] {
  return [
    { metric: "lcp", samples, value: lcp },
    { metric: "inp", samples, value: 200 },
    { metric: "cls", samples, value: 0.1 },
    { metric: "fcp", samples, value: 1800 },
  ];
}

function release(name: string, hoursAgo: number, overrides: Partial<MemoryRelease> = {}) {
  const firstSeen = new Date(now.getTime() - hoursAgo * hour);
  return {
    project,
    name,
    firstSeen,
    lastSeen: new Date(now.getTime() - hour),
    visitors: 300,
    sessions: 400,
    pageviews: 1000,
    errors: 5,
    newIssues: 0,
    vitals: vitals(2500),
    ...overrides,
  } satisfies MemoryRelease;
}

const previous = release("1.4.1", 120);

async function subscribed(target: TargetSpec = releaseTarget) {
  const store = memoryAlerts(fixedClock(now), () => "whsec_fixed");
  await store.syncTargets(project, [target]);
  return store;
}

describe("release regressions", () => {
  test("a 12 point score drop fires once, and a second run does not fire again", async () => {
    const store = await subscribed();
    const releases = memoryReleases([previous, release("1.4.2", 30, { vitals: vitals(4000) })]);
    const first = await queueReleaseAlerts(releases, store, options);
    expect(first).toEqual({ ok: true, value: { queued: 1, events: 1 } });
    expect(store.held.deliveries.map((delivery) => [delivery.subject, delivery.event])).toEqual([
      [
        `${project}@1.4.2`,
        {
          name: "release.regression",
          project,
          release: {
            name: "1.4.2",
            previous: "1.4.1",
            firstSeen: "2026-09-28T06:00:00.000Z",
            reasons: [{ reason: "score", before: 90, after: 78 }],
            url: compareUrl,
          },
        },
      ],
    ]);
    const again = await queueReleaseAlerts(releases, store, options);
    expect(again).toEqual({ ok: true, value: { queued: 0, events: 1 } });
    expect(store.held.deliveries).toHaveLength(1);
  });

  test("a release below the data bar does not fire", async () => {
    const store = await subscribed();
    const young = release("1.4.2", 6, { vitals: vitals(4000), pageviews: 499, newIssues: 5 });
    const quiet = await queueReleaseAlerts(memoryReleases([previous, young]), store, options);
    expect(quiet).toEqual({ ok: true, value: { queued: 0, events: 0 } });
    const busy = { ...young, pageviews: 500 };
    const fired = await queueReleaseAlerts(memoryReleases([previous, busy]), store, options);
    expect(fired).toEqual({ ok: true, value: { queued: 1, events: 1 } });
  });

  test("each reason fires on its own", async () => {
    const cases: [Partial<MemoryRelease>, ReleaseAlert["release"]["reasons"][number]][] = [
      [{ vitals: vitals(4000) }, { reason: "score", before: 90, after: 78 }],
      [{ errors: 10 }, { reason: "errors", before: 5, after: 10 }],
      [{ newIssues: 3 }, { reason: "issues", before: 0, after: 3 }],
    ];
    for (const [overrides, reason] of cases) {
      const store = await subscribed();
      const releases = memoryReleases([previous, release("1.4.2", 30, overrides)]);
      expect(await queueReleaseAlerts(releases, store, options)).toEqual({
        ok: true,
        value: { queued: 1, events: 1 },
      });
      const event = store.held.deliveries[0]?.event;
      expect(event?.name === "release.regression" ? event.release.reasons : null).toEqual([reason]);
    }
  });

  test("values below the thresholds stay quiet", async () => {
    const quiet: Partial<MemoryRelease>[] = [
      { vitals: vitals(3000) },
      { errors: 9 },
      { errors: 9, pageviews: 100 },
      { newIssues: 2 },
      { vitals: vitals(8000, 5) },
    ];
    for (const overrides of quiet) {
      const store = await subscribed();
      const releases = memoryReleases([previous, release("1.4.2", 30, overrides)]);
      expect(await queueReleaseAlerts(releases, store, options)).toEqual({
        ok: true,
        value: { queued: 0, events: 0 },
      });
    }
  });

  test("the first release, old releases and unsubscribed projects stay quiet", async () => {
    const store = await subscribed();
    const first = memoryReleases([release("1.4.2", 30, { newIssues: 9 })]);
    expect(await queueReleaseAlerts(first, store, options)).toEqual({
      ok: true,
      value: { queued: 0, events: 0 },
    });
    const old = memoryReleases([
      release("1.4.0", 400),
      release("1.4.1", 24 * 10, { newIssues: 9 }),
    ]);
    expect(await queueReleaseAlerts(old, store, options)).toEqual({
      ok: true,
      value: { queued: 0, events: 0 },
    });
    const other = await subscribed({ ...releaseTarget, on: ["speed.drop"] });
    const regressed = memoryReleases([previous, release("1.4.2", 30, { newIssues: 9 })]);
    expect(await queueReleaseAlerts(regressed, other, options)).toEqual({
      ok: true,
      value: { queued: 0, events: 0 },
    });
  });

  test("the thresholds come from alerts({ releaseRegression })", async () => {
    const store = await subscribed();
    const plugin = alerts({
      channels: [discord({ fetch: async () => new Response("{}") })],
      releaseRegression: { newIssues: 5 },
    });
    expect(plugin.releaseRegression).toEqual({ ...defaultReleaseRegression, newIssues: 5 });
    const releases = memoryReleases([previous, release("1.4.2", 30, { newIssues: 4 })]);
    const run = await runReleaseAlerts(plugin, { releases, alerts: store, links }, now);
    expect(run).toEqual({ ok: true, value: { queued: 0 } });
  });
});

describe("release regression rendering", () => {
  const regressed = release("1.4.2", 30, { vitals: vitals(4000), errors: 25, newIssues: 4 });

  async function due(target: TargetSpec) {
    const store = await subscribed(target);
    await queueReleaseAlerts(memoryReleases([previous, regressed]), store, {
      ...options,
      channels: [target.channel],
    });
    return store;
  }

  test("mail", async () => {
    const store = await due(releaseTarget);
    const batches = await store.due(now, 100);
    if (!batches.ok || !batches.value[0]) throw new Error("nothing due");
    const rendered = renderMail(batches.value[0]);
    expect(rendered.subject).toBe("[remcostoeten.nl] 1 release regression");
    expect(rendered.text).toBe(
      [
        "WORSE       Release 1.4.2 is worse than 1.4.1",
        "            Real Experience Score 90 to 78 · errors per 1,000 pageviews 5 to 25 · new issues 0 to 4",
        `            ${compareUrl}`,
        "",
      ].join("\n"),
    );
    expect(rendered.html).toContain("compare?base=1.4.1&amp;head=1.4.2");
  });

  test("Discord", async () => {
    const store = await due({
      ...releaseTarget,
      channel: "discord",
      settings: { url: "https://discord.com/api/webhooks/1/abc" },
    });
    const batches = await store.due(now, 100);
    if (!batches.ok || !batches.value[0]) throw new Error("nothing due");
    expect(renderDiscord(batches.value[0])).toEqual({
      content: "[remcostoeten.nl] 1 release regression",
      embeds: [
        {
          title: "WORSE  Release 1.4.2 is worse than 1.4.1",
          url: compareUrl,
          description:
            "Real Experience Score 90 to 78 · errors per 1,000 pageviews 5 to 25 · new issues 0 to 4",
          timestamp: "2026-09-28T06:00:00.000Z",
        },
      ],
      allowed_mentions: { parse: [] },
    });
  });

  test("webhook", async () => {
    const calls: string[] = [];
    const store = await due({
      ...releaseTarget,
      channel: "webhook",
      settings: { url: "https://ops.example.com/hooks/analytics" },
    });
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
    const sent = await dispatchAlerts(store, plugin, now);
    expect(sent).toEqual({ ok: true, value: { sent: 1, retrying: 0, failed: 0 } });
    const body: WebhookBody = JSON.parse(calls[0] ?? "{}");
    expect(body.events).toEqual([
      {
        name: "release.regression",
        project,
        release: {
          name: "1.4.2",
          previous: "1.4.1",
          firstSeen: "2026-09-28T06:00:00.000Z",
          reasons: [
            { reason: "score", before: 90, after: 78 },
            { reason: "errors", before: 5, after: 25 },
            { reason: "issues", before: 0, after: 4 },
          ],
          url: compareUrl,
        },
      },
    ]);
  });
});
