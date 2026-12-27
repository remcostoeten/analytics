import { beforeAll, describe, expect, test } from "bun:test";

import { PGlite } from "@electric-sql/pglite";
import { LiveServerMessage } from "@spoar/contract";
import { fixedClock } from "@spoar/engine/adapters/memory";
import { pgliteAccess } from "@spoar/engine/adapters/pglite";
import { webCryptoHasher } from "@spoar/engine/adapters/system";
import { runMigrations } from "@spoar/engine/db/migrate";
import { migrationsDirectory, readMigrations } from "@spoar/engine/db/migration-files";
import type { Nullable } from "@spoar/shared/semantic";
import { Value } from "@sinclair/typebox/value";

import { createRelay } from "../src/modules/live/relay";
import type { RelaySocket, RelayState } from "../src/modules/live/relay";
import type { LiveBackend } from "../src/modules/live/route";
import { testApp } from "./fixtures/app";

const now = new Date(Math.floor(Date.now() / 1000) * 1000);
const database = new PGlite();
const hasher = webCryptoHasher();
const site = "https://live.example";
const chrome =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

let backend: Nullable<LiveBackend> = null;

const api = testApp({
  database,
  clock: fixedClock(now),
  stores: pgliteAccess(database),
  engineLogs: true,
  widgetReportsPerMinute: 1000,
  app: {
    onLive: (value) => {
      backend = value;
    },
  },
});

async function ingest(id: string, path: string) {
  const response = await api.handle(
    new Request("http://localhost/v2/events", {
      method: "POST",
      headers: {
        "content-type": "text/plain;charset=UTF-8",
        origin: site,
        "user-agent": chrome,
        "sec-ch-ua": '"Chromium";v="140"',
        "sec-fetch-mode": "no-cors",
        "accept-language": "nl-NL",
        "x-project-key": "pk_test_live",
      },
      body: JSON.stringify({
        v: 1,
        sentAt: now.toISOString(),
        events: [
          {
            id,
            name: "pageview",
            ts: now.toISOString(),
            visitor: "8c4e1f0a-2b3c-4d5e-8f60-718293a4b5c6",
            session: "f1a2b3c4-d5e6-4f70-8a91-b2c3d4e5f607",
            page: { path },
            props: {},
            signals: 0,
          },
        ],
      }),
    }),
  );
  expect(response.status).toBeLessThan(300);
}

function fake() {
  let state: Nullable<RelayState> = null;
  const messages: LiveServerMessage[] = [];
  const closes: number[] = [];
  const socket: RelaySocket = {
    send: (data) => {
      const message: unknown = JSON.parse(data);
      if (!Value.Check(LiveServerMessage, message)) throw new Error(`Not a live message: ${data}`);
      messages.push(message);
    },
    close: (code) => {
      closes.push(code);
    },
    serializeAttachment: (next) => {
      state = structuredClone(next);
    },
    deserializeAttachment: () => structuredClone(state),
  };
  function take() {
    return messages.splice(0);
  }
  function change(patch: Partial<RelayState>) {
    if (state) state = { ...state, ...patch };
  }
  return { socket, closes, take, change };
}

function relay() {
  if (!backend) throw new Error("The app offers no live backend");
  const reads = { events: 0 };
  const { sources } = backend;
  const counted: LiveBackend = {
    ...backend,
    sources: {
      ...sources,
      events: (...parameters) => {
        reads.events += 1;
        return sources.events(...parameters);
      },
    },
  };
  return { ...createRelay(counted), reads };
}

function auth(token: string) {
  return JSON.stringify({ type: "auth", token });
}

function subscribe(channel: string) {
  return JSON.stringify({ type: "subscribe", channel });
}

function paths(messages: LiveServerMessage[]) {
  return messages.flatMap((message) =>
    message.type === "events" ? message.data.map((event) => event.path) : [],
  );
}

beforeAll(async () => {
  const report = await runMigrations(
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
  if (!report.ok) throw new Error(report.error.message);
  await database.query(
    `INSERT INTO projects (id, name, domain, visibility, allowed_origins, public_key, secret_key_hash)
     VALUES ('live', 'Live', 'live.example', 'private', $1, 'pk_test_live', 'x')`,
    [[site]],
  );
  await database.query(
    `INSERT INTO api_tokens (id, name, token_hash, scope, project_ids, kind, expires_at)
     VALUES ('tok_read', 'read', $1, 'read', NULL, 'api', NULL)`,
    [await hasher.sha256("at_test_read")],
  );
  await ingest("01928c3e-0000-7000-8000-000000000001", "/");
}, 20_000);

describe("createRelay", () => {
  test("keeps both channels when they are joined at once and publishes only what is new", async () => {
    const live = relay();
    const first = fake();
    const second = fake();
    const sockets = [first.socket, second.socket];
    for (const peer of [first, second]) {
      live.open(peer.socket, "live");
      await live.receive(peer.socket, auth("at_test_read"));
      await Promise.all([
        live.receive(peer.socket, subscribe("events")),
        live.receive(peer.socket, subscribe("sessions")),
      ]);
    }
    expect(paths(first.take())).toEqual(["/"]);
    second.take();

    expect(await live.tick(sockets)).toBe(true);
    expect(first.take()).toEqual([]);

    await ingest("01928c3e-0000-7000-8000-000000000002", "/pricing");
    const before = live.reads.events;
    await live.tick(sockets);
    expect(live.reads.events - before).toBe(1);
    const received = first.take();
    expect(paths(received)).toEqual(["/pricing"]);
    expect(received.map((message) => message.type)).toEqual(["events", "sessions"]);
    expect(paths(second.take())).toEqual(["/pricing"]);
  });

  test("needs no further tick without a subscription or an expiry", async () => {
    const live = relay();
    const peer = fake();
    live.open(peer.socket, "live");
    await live.receive(peer.socket, auth("at_test_read"));
    expect(await live.tick([peer.socket])).toBe(false);
  });

  test("closes a socket that never authenticates and one whose token expired", async () => {
    const live = relay();
    const silent = fake();
    const expired = fake();
    live.open(silent.socket, "live");
    live.open(expired.socket, "live");
    await live.receive(expired.socket, auth("at_test_read"));
    silent.change({ openedAt: 0 });
    expired.change({
      grant: { channels: ["events"], detailed: false, expiresAt: now.toISOString() },
    });

    expect(await live.tick([silent.socket, expired.socket])).toBe(false);
    expect(silent.closes).toEqual([4401]);
    expect(expired.closes).toEqual([4001]);
  });
});
