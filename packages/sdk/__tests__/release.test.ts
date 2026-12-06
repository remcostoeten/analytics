import { afterEach, describe, expect, test } from "bun:test";

import { createAnalytics } from "../src/core/client";
import { browserRelease, releaseFromEnvironment, serverRelease } from "../src/core/release";
import { createServerAnalytics } from "../src/server/index";
import { bodyText, withNativeRuntime } from "./native";

const names = [
  "NEXT_PUBLIC_SPOAR_RELEASE",
  "SPOAR_RELEASE",
  "NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA",
  "VERCEL_GIT_COMMIT_SHA",
  "CF_PAGES_COMMIT_SHA",
  "WORKERS_CI_COMMIT_SHA",
  "GITHUB_SHA",
  "SPOAR_CONFIG",
];
const saved = Object.fromEntries(names.map((name) => [name, process.env[name]]));
const sha = "4f9c2e1d7a3b5c6d8e9f0a1b2c3d4e5f6a7b8c9d";

withNativeRuntime();

afterEach(() => {
  for (const name of names) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

function clear() {
  for (const name of names) delete process.env[name];
}

describe("releaseFromEnvironment", () => {
  test("walks the variables in the decided order", () => {
    expect(
      releaseFromEnvironment({
        GITHUB_SHA: "github",
        WORKERS_CI_COMMIT_SHA: "workers",
        CF_PAGES_COMMIT_SHA: "pages",
        VERCEL_GIT_COMMIT_SHA: "vercel",
        NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: "vercel-public",
        SPOAR_RELEASE: "spoar",
        NEXT_PUBLIC_SPOAR_RELEASE: "spoar-public",
      }),
    ).toBe("spoar-public");
    expect(releaseFromEnvironment({ GITHUB_SHA: "github", SPOAR_RELEASE: "spoar" })).toBe("spoar");
    expect(releaseFromEnvironment({ GITHUB_SHA: "github", CF_PAGES_COMMIT_SHA: "pages" })).toBe(
      "pages",
    );
    expect(releaseFromEnvironment({ GITHUB_SHA: "github", WORKERS_CI_COMMIT_SHA: "w" })).toBe("w");
  });

  test("shortens a full SHA to 7 characters and keeps other values", () => {
    expect(releaseFromEnvironment({ VERCEL_GIT_COMMIT_SHA: sha })).toBe("4f9c2e1");
    expect(releaseFromEnvironment({ GITHUB_SHA: sha.toUpperCase() })).toBe("4F9C2E1");
    expect(releaseFromEnvironment({ GITHUB_SHA: sha.slice(0, 39) })).toBe(sha.slice(0, 39));
    expect(releaseFromEnvironment({ SPOAR_RELEASE: "v1.2.0" })).toBe("v1.2.0");
  });

  test("skips empty values and gives null when nothing is set", () => {
    expect(releaseFromEnvironment({ NEXT_PUBLIC_SPOAR_RELEASE: "", SPOAR_RELEASE: "  " })).toBe(
      null,
    );
    expect(releaseFromEnvironment({ NEXT_PUBLIC_SPOAR_RELEASE: "", GITHUB_SHA: "gh" })).toBe("gh");
    expect(releaseFromEnvironment({})).toBeNull();
  });

  test("the browser read only looks at the two inlined NEXT_PUBLIC variables", () => {
    clear();
    process.env.GITHUB_SHA = sha;
    expect(browserRelease()).toBeNull();
    expect(serverRelease()).toBe("4f9c2e1");
    process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA = sha;
    expect(browserRelease()).toBe("4f9c2e1");
  });
});

describe("the server client's release", () => {
  async function sentRelease(options: { release?: string }) {
    const bodies: string[] = [];
    const analytics = createServerAnalytics({
      project: "remcostoeten.nl",
      secret: "sk_test",
      endpoint: "https://api.example.test/",
      fetch: async (_, init) => {
        bodies.push(bodyText(init));
        return Response.json({ accepted: 1, duplicates: 0, rejected: [] });
      },
      ...options,
    });
    await analytics.track("checkout", {});
    const [body] = bodies;
    return body ? JSON.parse(body).events[0]?.context?.release : undefined;
  }

  test("comes from the build variables when nothing else sets it", async () => {
    clear();
    process.env.VERCEL_GIT_COMMIT_SHA = sha;
    expect(await sentRelease({})).toBe("4f9c2e1");
  });

  test("the config variable beats the build variables", async () => {
    clear();
    process.env.VERCEL_GIT_COMMIT_SHA = sha;
    process.env.SPOAR_CONFIG = JSON.stringify({ release: "from-config" });
    expect(await sentRelease({})).toBe("from-config");
  });

  test("an explicit release beats every variable", async () => {
    clear();
    process.env.SPOAR_RELEASE = "from-env";
    process.env.SPOAR_CONFIG = JSON.stringify({ release: "from-config" });
    expect(await sentRelease({ release: "explicit" })).toBe("explicit");
  });

  test("without any, events carry no release", async () => {
    clear();
    expect(await sentRelease({})).toBeUndefined();
  });
});

describe("the core entry", () => {
  test("reads no release variable and runs without a process global", async () => {
    clear();
    process.env.NEXT_PUBLIC_SPOAR_RELEASE = "from-env";
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, "process");
    if (!descriptor) throw new Error("process is not a global here");
    Object.defineProperty(globalThis, "process", { value: undefined, configurable: true });
    try {
      const analytics = createAnalytics({ pageviews: false, mode: "production" });
      expect(analytics.status().endpoint).toBe("/_ra");
      await analytics.shutdown();
    } finally {
      Object.defineProperty(globalThis, "process", descriptor);
    }
  });
});
