import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";

import { drizzleActions } from "../src/adapters/drizzle-actions";
import { fixedClock, memoryAlerts } from "../src/adapters/memory";
import { pgliteAccess } from "../src/adapters/pglite";
import {
  alerts,
  apiLinks,
  dispatchAlerts,
  queueActionAlerts,
  queueReports,
  slack,
  webhook,
} from "../src/alerts";
import { runMigrations } from "../src/db/migrate";
import { migrationsDirectory, readMigrations } from "../src/db/migration-files";
import type { AlertStore, TargetSpec } from "../src/ports";

const project = "shop";
const database = new PGlite();
const access = pgliteAccess(database);
const actions = drizzleActions(access.db);
const links = apiLinks("https://api.example.test/");
const night = new Date("2026-12-27T23:00:00Z");
const morning = new Date("2026-12-28T07:00:00Z");

const target: TargetSpec = {
  name: "team",
  channel: "slack",
  on: ["action.triggered"],
  enabled: true,
  quiet: { from: "22:00", to: "07:00" },
  settings: { url: "https://hooks.slack.com/services/T0/B0/abc" },
};

async function queuedOn(store: AlertStore) {
  await store.syncTargets(project, [target]);
  return queueActionAlerts(actions, store, { links, channels: ["slack"], now: night });
}

beforeAll(async () => {
  await runMigrations(
    {
      execute: async (statement) => {
        await database.exec(statement);
      },
      applied: async () => [],
      record: async () => {},
    },
    readMigrations(migrationsDirectory),
    { dryRun: false, baseline: null },
  );
  await database.query(
    "INSERT INTO projects (id, name, domain, public_key, secret_key_hash) VALUES ('shop', 'Shop', 'shop.test', 'pk', 'sk')",
  );
  await actions.create(project, {
    name: "signup",
    matchers: [{ event: "signup" }],
    trigger: { mode: "each" },
  });
  for (const [path, ts] of [
    ["/join", "2026-12-27T22:10:00Z"],
    ["/pricing<b>", "2026-12-27T22:20:00Z"],
  ]) {
    await database.query(
      `INSERT INTO events (project_id, type, name, ts, path, meta, visitor_id, session_id, bot_score)
       VALUES ('shop', 'signup', 'signup', $1, $2, '{}', 'v1', 's1', 0)`,
      [ts, path],
    );
  }
});

describe.each([
  ["memory", () => memoryAlerts(fixedClock(night))],
  ["database", () => access.alerts],
])("the %s alert store", (_, create) => {
  test("queues one alert per match, holds it in quiet hours, then resends a failure", async () => {
    const store = create();
    const sent: string[] = [];
    let status = 500;
    const plugin = alerts({
      channels: [
        slack({
          retry: { attempts: 0 },
          fetch: async (_url, init) => {
            sent.push(await new Response(init.body).text());
            return new Response("ok", { status });
          },
        }),
      ],
    });

    expect(await queuedOn(store)).toMatchObject({ ok: true, value: { queued: 2 } });
    expect(await queuedOn(store)).toMatchObject({ ok: true, value: { queued: 0 } });
    await dispatchAlerts(store, plugin, night);
    expect(sent).toEqual([]);

    await dispatchAlerts(store, plugin, morning);
    expect(sent.join()).toContain("signup on /join");
    expect(sent.join()).toContain("signup on /pricing&lt;b&gt;");

    const failed = await store.deliveries(project, "failed", { limit: 10, offset: 0 });
    const [first] = failed.ok ? failed.value.rows : [];
    if (!first) throw new Error("nothing failed");
    expect(await store.resend("other", first.id, morning)).toEqual({ ok: true, value: false });
    expect(await store.resend(project, first.id, morning)).toEqual({ ok: true, value: true });
    status = 200;
    const run = await dispatchAlerts(store, plugin, morning);
    expect(run).toMatchObject({ ok: true, value: { sent: 1 } });
  });
});

describe("webhook receivers", () => {
  test("may answer a success with plain text", async () => {
    const store = memoryAlerts(fixedClock(morning));
    await store.syncTargets(project, [
      { ...target, channel: "webhook", quiet: null, settings: { url: "https://ops.example.test" } },
    ]);
    await queueActionAlerts(actions, store, { links, channels: ["webhook"], now: night });
    const plugin = alerts({
      channels: [webhook({ fetch: async () => new Response("thanks", { status: 200 }) })],
    });

    expect(await dispatchAlerts(store, plugin, morning)).toMatchObject({
      ok: true,
      value: { failed: 0, retrying: 0 },
    });
  });
});

describe("reports", () => {
  test("sends yesterday each day and last week on Mondays, once", async () => {
    const store = memoryAlerts(fixedClock(morning));
    await store.syncTargets(project, [
      { ...target, quiet: null, on: ["report.daily", "report.weekly"] },
    ]);
    const options = { links, channels: ["slack" as const] };
    // 28 December 2026 is a Monday.
    const monday = await queueReports(access.reads, store, { ...options, now: morning });
    const again = await queueReports(access.reads, store, { ...options, now: morning });
    const sent: string[] = [];
    await dispatchAlerts(
      store,
      alerts({
        channels: [
          slack({
            fetch: async (_url, init) => {
              sent.push(await new Response(init.body).text());
              return new Response("ok");
            },
          }),
        ],
      }),
      morning,
    );

    expect(monday).toMatchObject({ ok: true, value: { queued: 2 } });
    expect(again).toMatchObject({ ok: true, value: { queued: 0 } });
    expect(sent.join()).toContain("shop, 27 Dec: 1 visitors");
    expect(sent.join()).toContain("shop, last week: 1 visitors");
    expect(sent.join()).toContain("pages: /join 1");
  });
});
