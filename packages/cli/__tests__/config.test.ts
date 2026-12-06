import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, test } from "bun:test";

import { defaultApi, resolveConfig } from "../src/config";

let root = "";
let app = "";

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "spoar-config-"));
  app = join(root, "app");
  mkdirSync(app);
  writeFileSync(join(root, "tsconfig.json"), "{}");
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function settings(content: string) {
  writeFileSync(join(app, "spoar.json"), content);
}

describe("resolveConfig", () => {
  test("uses the defaults with only a project and a token", () => {
    const config = resolveConfig({}, app, { SPOAR_PROJECT: "docs", SPOAR_TOKEN: "at_live_x" });
    expect(config).toEqual({
      ok: true,
      value: {
        project: "docs",
        api: defaultApi,
        token: "at_live_x",
        events: join(app, "src/events.ts"),
        type: "Events",
        tsconfig: join(root, "tsconfig.json"),
        period: "30d",
        failOn: "error",
      },
    });
  });

  test("flags win over spoar.json, which wins over the environment", () => {
    settings(
      JSON.stringify({ project: "from-file", api: "https://file.test", period: "7d", type: "Ev" }),
    );
    const env = {
      SPOAR_PROJECT: "from-env",
      SPOAR_API: "https://env.test",
      SPOAR_TOKEN: "at_live_x",
    };
    const config = resolveConfig({ project: "from-flag", failOn: "warn" }, app, env);
    if (!config.ok) throw new Error(config.error.join("; "));
    expect(config.value).toMatchObject({
      project: "from-flag",
      api: "https://file.test",
      period: "7d",
      type: "Ev",
      failOn: "warn",
    });
    expect(resolveConfig({}, app, env)).toMatchObject({ value: { project: "from-file" } });
  });

  test("the environment fills in what flags and spoar.json leave out", () => {
    const config = resolveConfig({}, app, {
      SPOAR_PROJECT: "docs",
      SPOAR_API: "https://self.hosted/",
      SPOAR_TOKEN: "at_live_x",
    });
    expect(config).toMatchObject({ value: { project: "docs", api: "https://self.hosted" } });
  });

  test("a missing project and a missing token are both reported", () => {
    const config = resolveConfig({}, app, {});
    expect(config.ok).toBe(false);
    if (config.ok) return;
    expect(config.error).toEqual([
      "No project; pass --project, set it in spoar.json or SPOAR_PROJECT",
      "No token; set SPOAR_TOKEN to a read-scoped API token",
    ]);
  });

  test("a spoar.json that is not JSON is a problem", () => {
    settings("{ project: docs");
    const config = resolveConfig({}, app, { SPOAR_TOKEN: "at_live_x" });
    expect(config.ok).toBe(false);
    if (config.ok) return;
    expect(config.error[0]).toStartWith("spoar.json is not valid JSON");
  });

  test("a spoar.json with a token, unknown keys or wrong types is a problem", () => {
    settings(JSON.stringify({ token: "at_live_x", colour: "red", period: 30 }));
    const config = resolveConfig({ project: "docs" }, app, { SPOAR_TOKEN: "at_live_x" });
    expect(config).toEqual({
      ok: false,
      error: [
        "spoar.json must not hold the token; set SPOAR_TOKEN instead",
        'spoar.json has an unknown key "colour"',
        'spoar.json key "period" must be a string',
      ],
    });
  });

  test("bad values for period, fail-on and api are reported", () => {
    const config = resolveConfig(
      { project: "docs", period: "2d", failOn: "info", api: "ftp://x" },
      app,
      { SPOAR_TOKEN: "at_live_x" },
    );
    expect(config).toEqual({
      ok: false,
      error: [
        '--api must be an http or https URL, not "ftp://x"',
        "--period must be one of 24h, 7d, 30d, 90d, 12mo, all",
        '--fail-on must be error or warn, not "info"',
      ],
    });
  });
});
