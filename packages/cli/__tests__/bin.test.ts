import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, beforeAll, describe, expect, test } from "bun:test";

import { createOutput, usesColor } from "../src/output";

const packageDirectory = join(import.meta.dir, "..");
const isolated = mkdtempSync(join(tmpdir(), "spoar-bin-"));
const bin = join(isolated, "bin.mjs");
const { version } = JSON.parse(readFileSync(join(packageDirectory, "package.json"), "utf8"));

function spoar(args: string[], env: { [name: string]: string } = {}) {
  const result = Bun.spawnSync(["node", bin, ...args], {
    cwd: isolated,
    env: { PATH: process.env.PATH ?? "", ...env },
  });
  return {
    code: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

beforeAll(() => {
  const built = Bun.spawnSync(["bun", "run", "build"], { cwd: packageDirectory });
  if (built.exitCode !== 0) throw new Error(built.stderr.toString());
  copyFileSync(join(packageDirectory, "dist/bin.mjs"), bin);
});

afterAll(() => {
  rmSync(isolated, { recursive: true, force: true });
});

describe("the built spoar binary, outside any node_modules", () => {
  test("--version prints the package version", () => {
    expect(spoar(["--version"])).toEqual({ code: 0, stdout: `${version}\n`, stderr: "" });
  });

  test("--help lists the commands and exit codes", () => {
    const result = spoar(["--help"]);
    expect(result.code).toBe(0);
    expect(result.stdout).toContain("spoar check [options]");
    expect(result.stdout).toContain("SPOAR_TOKEN");
    expect(result.stdout).not.toContain("\u001b[");
  });

  test("--token is refused", () => {
    const result = spoar(["check", "--token", "at_live_x"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("set SPOAR_TOKEN instead");
  });

  test("an unknown command or option exits with 2", () => {
    expect(spoar(["pull"]).code).toBe(2);
    expect(spoar(["--nope"]).code).toBe(2);
  });

  test("check reports configuration problems with exit code 2", () => {
    const result = spoar(["check"]);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain("No project");
    expect(result.stderr).toContain("No token");
  });
});

describe("output", () => {
  test("colors only on a TTY without NO_COLOR", () => {
    function write() {
      return true;
    }
    expect(usesColor({ isTTY: true, write }, {})).toBe(true);
    expect(usesColor({ isTTY: true, write }, { NO_COLOR: "1" })).toBe(false);
    expect(usesColor({ isTTY: false, write }, {})).toBe(false);
  });

  test("plain output leaves text untouched", () => {
    const lines: string[] = [];
    const out = createOutput({ isTTY: false, write: (text) => lines.push(text) }, {});
    out.line(out.red("2 errors"));
    expect(lines).toEqual(["2 errors\n"]);
  });
});
