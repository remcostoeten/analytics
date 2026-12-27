import { describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { readUploadOptions, uploadSourceMaps } from "../src/cli/upload-source-maps";

describe("spoar sourcemaps upload", () => {
  test("uploads each script map under its script's name and reports refusals", async () => {
    const directory = await mkdtemp(join(tmpdir(), "maps-"));
    await mkdir(join(directory, "chunks"));
    await writeFile(join(directory, "chunks", "app-1.js.map"), "{}");
    await writeFile(join(directory, "app.css.map"), "{}");
    await writeFile(join(directory, "bad.js.map"), "{}");
    const urls: string[] = [];

    const report = await uploadSourceMaps({
      directory,
      project: "shop",
      token: "sk_live_x",
      endpoint: "https://api.example.test/",
      release: "1.4.0",
      fetch: async (url) => {
        urls.push(url);
        return new Response("no", { status: url.endsWith("bad.js") ? 400 : 201 });
      },
    });

    expect(urls).toEqual([
      "https://api.example.test/v2/projects/shop/releases/1.4.0/sourcemaps/bad.js",
      "https://api.example.test/v2/projects/shop/releases/1.4.0/sourcemaps/app-1.js",
    ]);
    expect(report).toEqual({
      uploaded: ["app-1.js"],
      failed: [{ file: "bad.js", reason: "400 no" }],
    });
  });

  test("names what is missing", () => {
    const argv = ["sourcemaps", "upload", "--dir", "dist", "--release", "1"];

    expect(readUploadOptions(argv, {})).toBe("Set SPOAR_PROJECT or pass --project");
    expect(readUploadOptions(argv, { SPOAR_PROJECT: "shop", SPOAR_SECRET: "sk" })).toMatchObject({
      project: "shop",
      release: "1",
    });
  });
});
