import type { ClientError } from "@spoar/client";
import type { EventCatalog } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import type { Config } from "../config";
import { readDeclaredEvents } from "../declared";
import { diffEvents, fails, summarize } from "../diff";
import type { Finding, Summary } from "../diff";
import type { Output } from "../output";

export type CheckOptions = { config: Config; json: boolean; out: Output; fail: Output };

const exitClean = 0;
const exitDrift = 1;
const exitError = 2;

function plural(count: number, word: string) {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function describeError(error: ClientError, config: Config) {
  switch (error.code) {
    case "UNAUTHORIZED":
    case "NO_TOKEN":
      return `${config.api} rejected SPOAR_TOKEN; set it to a current at_live_ API token`;
    case "FORBIDDEN":
      return `SPOAR_TOKEN may not read project "${config.project}"; it needs the read scope on that project`;
    case "NOT_FOUND":
      return `Project "${config.project}" was not found at ${config.api}, or SPOAR_TOKEN has no access to it`;
    case "NETWORK":
    case "TIMEOUT":
    case "BAD_URL":
      return `Could not reach the API at ${config.api}: ${error.message}`;
    default:
      return `The API at ${config.api} answered ${error.code}: ${error.message}`;
  }
}

async function fetchCatalog(config: Config): Promise<Result<EventCatalog, string>> {
  const { createClient } = await import("@spoar/client");
  const client = createClient({ endpoint: config.api, token: config.token });
  const catalog = await client.project(config.project).period(config.period).eventCatalog();
  return catalog.ok ? ok(catalog.value) : err(describeError(catalog.error, config));
}

function printText(
  out: Output,
  findings: readonly Finding[],
  summary: Summary,
  truncated: boolean,
) {
  const ruleWidth = Math.max(0, ...findings.map((item) => item.rule.length));
  let heading: string | null = null;
  for (const item of findings) {
    if (item.event !== heading) {
      if (heading !== null) out.line();
      heading = item.event;
      out.line(out.bold(item.event));
    }
    const severity = item.severity === "error" ? out.red("error") : out.yellow("warn ");
    out.line(
      `  ${severity}  ${item.rule.padEnd(ruleWidth)}  ${item.prop ?? item.event}  ${item.message}`,
    );
  }
  if (findings.length > 0) out.line();
  if (truncated) {
    out.line(
      out.dim(
        "The catalog only covers the newest events of the period, so missing-prop was skipped.",
      ),
    );
  }
  out.line(
    findings.length === 0
      ? "No drift between the declared events and the catalog."
      : `${plural(summary.error, "error")}, ${plural(summary.warn, "warning")}`,
  );
}

/**
 * @name runCheck
 * @description Runs `spoar check`: reads the declared events with the app's TypeScript, fetches
 * the project's event catalog over the configured period through `@spoar/client`, diffs them and
 * prints the findings as text or, with `json`, as `{ findings, summary }`. Resolves to the exit
 * code of decision 49: `0` when nothing is at or above `failOn`, `1` when something is, and `2`
 * when the events cannot be read or the API cannot be reached, rejects the token or does not know
 * the project.
 *
 * @example
 * process.exitCode = await runCheck({ config, json: false, out, fail });
 */
export async function runCheck(options: CheckOptions): Promise<number> {
  const { config, json, out, fail } = options;
  const declared = await readDeclaredEvents({
    file: config.events,
    type: config.type,
    tsconfig: config.tsconfig,
  });
  if (!declared.ok) {
    fail.line(fail.red(declared.error));
    return exitError;
  }
  for (const warning of declared.value.warnings) fail.line(fail.yellow(`warning ${warning}`));
  const catalog = await fetchCatalog(config);
  if (!catalog.ok) {
    fail.line(fail.red(catalog.error));
    return exitError;
  }
  const findings = diffEvents(declared.value.events, catalog.value);
  const summary = summarize(findings);
  const { truncated } = catalog.value;
  if (json) {
    out.line(JSON.stringify({ findings, summary: { ...summary, truncated } }, null, 2));
  } else {
    printText(out, findings, summary, truncated);
  }
  return fails(summary, config.failOn) ? exitDrift : exitClean;
}
