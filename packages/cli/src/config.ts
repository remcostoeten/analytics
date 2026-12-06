import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import type { Period } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

export type FailOn = "error" | "warn";

export type Flags = {
  project?: string;
  api?: string;
  events?: string;
  type?: string;
  tsconfig?: string;
  period?: string;
  failOn?: string;
};

export type Environment = { [name: string]: string | undefined };

export type Config = {
  project: string;
  api: string;
  token: string;
  events: string;
  type: string;
  tsconfig: string;
  period: Period;
  failOn: FailOn;
};

type FileKey = "project" | "api" | "events" | "type" | "tsconfig" | "period" | "failOn";

type FileSettings = { [key in FileKey]?: string };

export const defaultApi = "https://api.analytics.remcostoeten.nl";
const configFile = "spoar.json";

const fileKeys: readonly FileKey[] = [
  "project",
  "api",
  "events",
  "type",
  "tsconfig",
  "period",
  "failOn",
];
const periods = ["24h", "7d", "30d", "90d", "12mo", "all"] as const satisfies readonly Period[];
const failLevels = ["error", "warn"] as const satisfies readonly FailOn[];

function isFileKey(key: string): key is FileKey {
  return fileKeys.some((candidate) => candidate === key);
}

function isPeriod(value: string): value is Period {
  return periods.some((candidate) => candidate === value);
}

function isFailOn(value: string): value is FailOn {
  return failLevels.some((candidate) => candidate === value);
}

function readSettings(cwd: string): Result<FileSettings, string[]> {
  const path = join(cwd, configFile);
  if (!existsSync(path)) return ok({});
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    return err([`${configFile} is not valid JSON: ${String(error)}`]);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return err([`${configFile} must hold one JSON object`]);
  }
  const settings: FileSettings = {};
  const problems: string[] = [];
  for (const [key, value] of Object.entries(parsed)) {
    if (key === "token") {
      problems.push(`${configFile} must not hold the token; set SPOAR_TOKEN instead`);
    } else if (!isFileKey(key)) {
      problems.push(`${configFile} has an unknown key "${key}"`);
    } else if (typeof value !== "string") {
      problems.push(`${configFile} key "${key}" must be a string`);
    } else {
      settings[key] = value;
    }
  }
  return problems.length > 0 ? err(problems) : ok(settings);
}

function nearestTsconfig(from: string): Nullable<string> {
  const candidate = join(from, "tsconfig.json");
  if (existsSync(candidate)) return candidate;
  const parent = dirname(from);
  return parent === from ? null : nearestTsconfig(parent);
}

function validUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

/**
 * @name resolveConfig
 * @description Resolves the `spoar check` settings from the flags first, then `spoar.json` in
 * `cwd`, then the environment (`SPOAR_PROJECT`, `SPOAR_API`), with the defaults of decision 49.
 * The token only ever comes from `SPOAR_TOKEN`. Paths are resolved against `cwd`, and without
 * `tsconfig` the nearest `tsconfig.json` from `cwd` upward is used. Returns every problem found
 * instead of stopping at the first.
 *
 * @example
 * const config = resolveConfig({ project: "docs" }, process.cwd(), process.env);
 * if (!config.ok) for (const problem of config.error) console.error(problem);
 */
export function resolveConfig(
  flags: Flags,
  cwd: string,
  env: Environment,
): Result<Config, string[]> {
  const file = readSettings(cwd);
  if (!file.ok) return file;
  const settings = file.value;
  const problems: string[] = [];
  const project = flags.project ?? settings.project ?? env.SPOAR_PROJECT;
  const api = flags.api ?? settings.api ?? env.SPOAR_API ?? defaultApi;
  const token = env.SPOAR_TOKEN;
  const period = flags.period ?? settings.period ?? "30d";
  const failOn = flags.failOn ?? settings.failOn ?? "error";
  const tsconfigSetting = flags.tsconfig ?? settings.tsconfig;
  const tsconfig = tsconfigSetting ? resolve(cwd, tsconfigSetting) : nearestTsconfig(cwd);
  if (!project) problems.push("No project; pass --project, set it in spoar.json or SPOAR_PROJECT");
  if (!token) problems.push("No token; set SPOAR_TOKEN to a read-scoped API token");
  if (!validUrl(api)) problems.push(`--api must be an http or https URL, not "${api}"`);
  if (!isPeriod(period)) problems.push(`--period must be one of ${periods.join(", ")}`);
  if (!isFailOn(failOn)) problems.push(`--fail-on must be error or warn, not "${failOn}"`);
  if (!tsconfig) problems.push(`No tsconfig.json found from ${cwd} upward; pass --tsconfig`);
  if (problems.length > 0 || !project || !token || !tsconfig) return err(problems);
  if (!isPeriod(period) || !isFailOn(failOn)) return err(problems);
  return ok({
    project,
    api: api.replace(/\/+$/, ""),
    token,
    events: resolve(cwd, flags.events ?? settings.events ?? "src/events.ts"),
    type: flags.type ?? settings.type ?? "Events",
    tsconfig,
    period,
    failOn,
  });
}
