import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { serverRelease } from "../core/release";

export type UploadOptions = {
  directory: string;
  project: string;
  token: string;
  endpoint: string;
  release: string;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
};

export type UploadReport = { uploaded: string[]; failed: { file: string; reason: string }[] };

// The source map next to a script, such as `app-9f8a.js.map`.
const scriptMap = /\.(?:m|c)?js\.map$/;

/**
 * @name uploadSourceMaps
 * @description Uploads every `.js.map` under `directory` for one release, one at a time, named
 * after its script. A refused file is reported and the rest still go.
 *
 * @example
 * await uploadSourceMaps({ directory: ".next/static", project: "shop", token, endpoint, release: "1.4.0" });
 */
export async function uploadSourceMaps(options: UploadOptions): Promise<UploadReport> {
  const send = options.fetch ?? fetch;
  const found = await readdir(options.directory, { recursive: true });
  const report: UploadReport = { uploaded: [], failed: [] };
  const base = `${options.endpoint.replace(/\/+$/, "")}/v2/projects/${encodeURIComponent(options.project)}/releases/${encodeURIComponent(options.release)}/sourcemaps`;
  for (const path of found.filter((entry) => scriptMap.test(entry)).sort()) {
    const file = path.slice(path.lastIndexOf("/") + 1, -".map".length);
    const response = await send(`${base}/${encodeURIComponent(file)}`, {
      method: "PUT",
      headers: {
        authorization: `Bearer ${options.token}`,
        "content-type": "application/json",
      },
      body: await readFile(join(options.directory, path), "utf8"),
    });
    if (response.ok) report.uploaded.push(file);
    else report.failed.push({ file, reason: `${response.status} ${await response.text()}` });
  }
  return report;
}

function flag(argv: string[], name: string) {
  const at = argv.indexOf(`--${name}`);
  return at === -1 ? undefined : argv[at + 1];
}

/**
 * @name readUploadOptions
 * @description The upload a command line and its environment describe, or the first thing that is
 * missing: `--dir`, `--release` or a build's commit, `SPOAR_PROJECT`, and `SPOAR_SECRET` or
 * `SPOAR_TOKEN`.
 *
 * @example
 * readUploadOptions(["sourcemaps", "upload", "--dir", "dist"], process.env);
 */
export function readUploadOptions(
  argv: string[],
  env: { [name: string]: string | undefined },
): UploadOptions | string {
  const [area, action] = argv;
  if (area !== "sourcemaps" || action !== "upload") {
    return "Usage: spoar sourcemaps upload --dir <build directory> [--release <name>] [--project <id>]";
  }
  const directory = flag(argv, "dir");
  const release = flag(argv, "release") ?? env.SPOAR_RELEASE ?? serverRelease();
  const project = flag(argv, "project") ?? env.SPOAR_PROJECT;
  const token = env.SPOAR_SECRET ?? env.SPOAR_TOKEN;
  if (!directory) return "Name the build directory with --dir";
  if (!release) return "Name the release with --release or SPOAR_RELEASE";
  if (!project) return "Set SPOAR_PROJECT or pass --project";
  if (!token)
    return "Set SPOAR_SECRET to the project's secret key, or SPOAR_TOKEN to a write token";
  const endpoint = env.SPOAR_ENDPOINT ?? "https://api.analytics.remcostoeten.nl";
  return { directory, release, project, token, endpoint };
}
