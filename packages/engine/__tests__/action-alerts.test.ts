import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";

import { drizzleActions } from "../src/adapters/drizzle-actions";
import { fixedClock, memoryAlerts } from "../src/adapters/memory";
import { pgliteAccess } from "../src/adapters/pglite";
import { alerts, apiLinks, dispatchAlerts, queueActionAlerts, webhook } from "../src/alerts";
import { runMigrations } from "../src/db/migrate";
import { migrationsDirectory, readMigrations } from "../src/db/migration-files";

const project = "shop";
const database = new PGlite();
const access = pgliteAccess(database);
const actions = drizzleActions(access.db);
const links = apiLinks("https://api.example.test/");

async function insert(ts: string) {
  await database.query(
    `INSERT INTO events (project_id, type, name, ts, path, meta, visitor_id, session_id, bot_score)
     VALUES ('shop', 'signup', 'signup', $1, '/join', '{}', 'v1', 's1', 0)`,
    [ts],
  );
}

async function fired(at: string) {
  const now = new Date(at);
  const store = memoryAlerts(fixedClock(now), () => "whsec_fixed");
  await store.syncTargets(project, [
    {
      name: "ops",
      channel: "webhook",
      on: ["action.triggered"],
      enabled: true,
      settings: { url: "https://ops.example.test/hook" },
    },
  ]);
  const queued = await queueActionAlerts(actions, store, { links, channels: ["webhook"], now });
  return { queued, store, now };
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
  await actions.create(project, {
    name: "signup",
    matchers: [{ event: "signup" }],
    trigger: { mode: "daily" },
  });
  await actions.create(project, {
    name: "rush",
    matchers: [{ event: "signup" }],
    trigger: { mode: "hourly", threshold: 2 },
  });
  await insert("2026-12-26T23:30:00Z");
  await insert("2026-12-27T10:05:00Z");
  await insert("2026-12-27T10:20:00Z");
  await insert("2026-12-27T10:40:00Z");
});

describe("queueActionAlerts", () => {
  test("alerts on the day's first match, also one found after midnight", async () => {
    const { queued } = await fired("2026-12-27T00:07:00Z");

    expect(queued).toMatchObject({ ok: true, value: { queued: 1 } });
  });

  test("alerts when an hour holds more than the threshold, and delivers it", async () => {
    const { queued, store, now } = await fired("2026-12-27T11:07:00Z");
    const sent: string[] = [];
    const plugin = alerts({
      channels: [
        webhook({
          fetch: async (_, init) => {
            sent.push(await new Response(init.body).text());
            return new Response(null, { status: 200 });
          },
        }),
      ],
    });
    await dispatchAlerts(store, plugin, now);

    expect(queued).toMatchObject({ ok: true, value: { queued: 2 } });
    expect(sent.join()).toContain('"name":"action.triggered"');
    expect(sent.join()).toContain('"matches":3');
    expect(sent.join()).toContain("filter%5Baction%5D=rush");
  });

  test("stays quiet without a match", async () => {
    const { queued } = await fired("2026-12-28T12:07:00Z");

    expect(queued).toMatchObject({ ok: true, value: { queued: 0 } });
  });
});
