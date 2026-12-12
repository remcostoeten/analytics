import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import type { eventWithTime } from "@rrweb/types";

import { createAnalytics } from "../src/core/client";
import { replay } from "../src/replay";
import { maskText, scrubEvent } from "../src/replay/scrub";
import { replayUrl, sendChunk } from "../src/replay/upload";
import { fresh, recorder } from "./helpers";

type Emit = (event: eventWithTime) => void;
type Call = { url: string; init: RequestInit };

const second = 1000;

function move(at: number): eventWithTime {
  return { type: 3, timestamp: at * second, data: { source: 3, id: 1, x: 0, y: at } };
}

function element(tagName: string, attributes: { [name: string]: string }) {
  return { type: 2 as const, id: 2, tagName, attributes, childNodes: [] };
}

async function settle() {
  for (let turn = 0; turn < 5; turn += 1) await Bun.sleep(1);
}

function site(status = 202, options: Parameters<typeof replay>[0] = {}) {
  const calls: Call[] = [];
  let emit: Emit | null = null;
  let recording = 0;
  const analytics = createAnalytics({
    key: "pk_test",
    endpoint: "https://api.example.test/v2/events",
    mode: "production",
    consent: "required",
    pageviews: false,
    transport: recorder(),
    plugins: [
      replay({
        fetch: async (url, init) => {
          calls.push({ url, init });
          return new Response(null, { status });
        },
        load: async () => ({
          record: Object.assign(
            (config?: { emit?: Emit }) => {
              recording += 1;
              emit = config?.emit ?? null;
              return () => {
                recording -= 1;
              };
            },
            { addCustomEvent: () => {}, freezePage: () => {}, takeFullSnapshot: () => {} },
          ) as never,
        }),
        ...options,
      }),
    ],
  });
  return {
    analytics,
    calls,
    emit: (event: eventWithTime) => emit?.(event),
    recording: () => recording,
    hide: () => dispatchEvent(new Event("pagehide")),
  };
}

beforeEach(fresh);
afterEach(fresh);

describe("replay", () => {
  test("waits for consent, then sends the visit's chunks in order", async () => {
    const { analytics, calls, emit, recording, hide } = site();
    analytics.page();
    await settle();
    expect(recording()).toBe(0);
    analytics.consent.grant();
    await settle();
    expect(recording()).toBe(1);
    emit(move(0));
    emit(move(4));
    hide();
    emit(move(5));
    hide();
    await settle();
    expect(calls.map(({ url }) => new URL(url).pathname.split("/").at(-1))).toEqual(["0", "1"]);
    expect(calls[0]?.url).toMatch(
      /^https:\/\/api\.example\.test\/v2\/replay\/[\w-]+\/0\?visitor=[\w-]+&key=pk_test$/,
    );
    await analytics.shutdown();
    expect(recording()).toBe(0);
  });

  test("leaves out visits shorter than the minimum", async () => {
    const { analytics, calls, emit, hide } = site();
    analytics.page();
    analytics.consent.grant();
    await settle();
    emit(move(0));
    emit(move(2));
    hide();
    await settle();
    expect(calls).toEqual([]);
    await analytics.shutdown();
  });

  test("stops on opt-out, revoked consent and reset without sending what it held", async () => {
    for (const end of ["optOut", "revoke", "reset"] as const) {
      fresh();
      const { analytics, calls, emit, recording, hide } = site();
      analytics.consent.grant();
      analytics.page();
      await settle();
      expect(recording()).toBe(1);
      emit(move(0));
      emit(move(9));
      if (end === "revoke") analytics.consent.revoke();
      else analytics[end]();
      hide();
      await settle();
      expect([end, calls.length, recording()]).toEqual([end, 0, 0]);
      await analytics.shutdown();
    }
  });

  test("stops for the session when the API refuses, and when not sampled", async () => {
    const refused = site(403);
    refused.analytics.consent.grant();
    refused.analytics.page();
    await settle();
    refused.emit(move(0));
    refused.emit(move(4));
    refused.hide();
    await settle();
    refused.analytics.page();
    await settle();
    expect(refused.recording()).toBe(0);
    expect(refused.calls).toHaveLength(1);
    await refused.analytics.shutdown();
    fresh();
    const skipped = site(202, { sampleRate: 0.5, random: () => 0.7 });
    skipped.analytics.consent.grant();
    skipped.analytics.page();
    await settle();
    expect(skipped.recording()).toBe(0);
    await skipped.analytics.shutdown();
  });
});

describe("scrubEvent", () => {
  test("takes personal data out of URLs and attributes", () => {
    const node = {
      type: 0 as const,
      id: 1,
      childNodes: [
        element("a", { href: "https://x.test/reset/a8f3k2m9x1?token=abc#top", title: "Jane" }),
        element("a", { href: "mailto:jane@x.test" }),
        element("img", { src: "/_next/media/a8f3k2m9x1.png?w=2", alt: "Jane", class: "avatar" }),
        element("img", { srcset: "/a.png?u=1 1x, /b.png?u=2 2x" }),
        element("link", { href: "https://fonts.test/css2?family=Geist" }),
        element("button", { value: "secret", "data-email": "jane@x.test", "data-state": "open" }),
      ],
    };
    scrubEvent(
      { type: 2, timestamp: 1, data: { node, initialOffset: { top: 0, left: 0 } } },
      { maskAllText: true },
    );
    expect(node.childNodes.map((child) => child.attributes)).toEqual([
      { href: "https://x.test/reset/:redacted", title: "****" },
      { href: "mailto:" },
      { src: "/_next/media/a8f3k2m9x1.png", alt: "****", class: "avatar" },
      { srcset: "/a.png 1x, /b.png 2x" },
      { href: "https://fonts.test/css2?family=Geist" },
      { "data-email": "", "data-state": "open" },
    ]);
  });

  test("covers page URLs and changed attributes", () => {
    const meta: eventWithTime = {
      type: 4,
      timestamp: 1,
      data: { href: "https://x.test/a?email=j@x.test", width: 1, height: 1 },
    };
    expect(scrubEvent(meta, { maskAllText: true })).toMatchObject({
      data: { href: "https://x.test/a" },
    });
    const change: eventWithTime = {
      type: 3,
      timestamp: 1,
      data: {
        source: 0,
        adds: [],
        removes: [],
        texts: [],
        attributes: [{ id: 1, attributes: { value: "typed", href: "/a?b=1", title: "Jane" } }],
      },
    };
    scrubEvent(change, { maskAllText: false });
    expect(change).toMatchObject({
      data: { attributes: [{ attributes: { href: "/a", title: "Jane" } }] },
    });
    expect(JSON.stringify(change)).not.toContain("typed");
    expect(maskText("Jane Doe")).toBe("**** ***");
  });
});

describe("upload", () => {
  const target = { endpoint: "/_ra", key: "", session: "s1", visitor: "v1" };

  test("uses the proxy's query or the API's route", () => {
    expect(replayUrl(target, 2)).toBe("/_ra?replay=s1&seq=2&visitor=v1");
    expect(replayUrl({ ...target, endpoint: "https://a.test/v2/events", key: "pk" }, 2)).toBe(
      "https://a.test/v2/replay/s1/2?visitor=v1&key=pk",
    );
  });

  test("compresses, and tells a retry from a refusal", async () => {
    const bodies: RequestInit[] = [];
    function answer(status: number) {
      return async (_: string, init: RequestInit) => {
        bodies.push(init);
        return new Response(null, { status });
      };
    }
    expect(await sendChunk(answer(202), "/x", "[1]", false)).toBe("stored");
    expect(await sendChunk(answer(500), "/x", "[1]", true)).toBe("retry");
    expect(await sendChunk(answer(503), "/x", "[1]", false)).toBe("refused");
    expect(await sendChunk(answer(429), "/x", "[1]", false)).toBe("refused");
    await sendChunk(answer(202), "/x", JSON.stringify("a".repeat(70_000)), true);
    expect([bodies[4]?.keepalive, bodies[4]?.body instanceof ArrayBuffer]).toEqual([false, true]);
    const first = new Uint8Array(await new Response(bodies[0]?.body).arrayBuffer());
    expect([first[0], first[1]]).toEqual([0x1f, 0x8b]);
    expect(bodies.map((init) => init.keepalive)).toEqual([false, true, false, false, false]);
  });
});
