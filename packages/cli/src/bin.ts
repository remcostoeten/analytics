import { parseArgs } from "node:util";

import manifest from "../package.json" with { type: "json" };
import { runCheck } from "./commands/check";
import { defaultApi, resolveConfig } from "./config";
import { createOutput } from "./output";

const configError = 2;

const help = `spoar ${manifest.version}

Usage
  spoar check [options]   Compare the declared events with the ones the project receives
  spoar --help            Show this help
  spoar --version         Show the version

Options for check
  --project <id>          The project id (spoar.json "project", SPOAR_PROJECT)
  --api <url>             The API (spoar.json "api", SPOAR_API); default ${defaultApi}
  --events <file>         The file declaring the events type; default src/events.ts
  --type <name>           The events type; default Events
  --tsconfig <file>       Default: the nearest tsconfig.json
  --period <period>       24h, 7d, 30d, 90d, 12mo or all; default 30d
  --fail-on <level>       error or warn; default error
  --json                  Print the findings as JSON

The token is read from SPOAR_TOKEN only, so it never lands in shell history.

Exit codes
  0  clean at the chosen level
  1  findings at or above --fail-on
  2  configuration, auth or network error
`;

const options = {
  project: { type: "string" },
  api: { type: "string" },
  events: { type: "string" },
  type: { type: "string" },
  tsconfig: { type: "string" },
  period: { type: "string" },
  "fail-on": { type: "string" },
  json: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
} as const;

async function main(argv: string[]): Promise<number> {
  const out = createOutput(process.stdout, process.env);
  const fail = createOutput(process.stderr, process.env);
  if (argv.some((arg) => arg === "--token" || arg.startsWith("--token="))) {
    fail.line(fail.red("--token is not accepted; set SPOAR_TOKEN instead"));
    return configError;
  }
  let parsed: ReturnType<typeof parseArgs<{ options: typeof options; allowPositionals: true }>>;
  try {
    parsed = parseArgs({ args: argv, options, allowPositionals: true, strict: true });
  } catch (error) {
    fail.line(fail.red(error instanceof Error ? error.message : String(error)));
    fail.line("Run spoar --help for the options.");
    return configError;
  }
  const { values, positionals } = parsed;
  const [command] = positionals;
  if (values.version) {
    out.line(manifest.version);
    return 0;
  }
  if (values.help || !command) {
    out.line(help);
    return 0;
  }
  if (command !== "check") {
    fail.line(fail.red(`Unknown command "${command}"`));
    fail.line("Run spoar --help for the commands.");
    return configError;
  }
  const config = resolveConfig(
    {
      project: values.project,
      api: values.api,
      events: values.events,
      type: values.type,
      tsconfig: values.tsconfig,
      period: values.period,
      failOn: values["fail-on"],
    },
    process.cwd(),
    process.env,
  );
  if (!config.ok) {
    for (const problem of config.error) fail.line(fail.red(problem));
    return configError;
  }
  return runCheck({ config: config.value, json: values.json === true, out, fail });
}

process.exitCode = await main(process.argv.slice(2));
