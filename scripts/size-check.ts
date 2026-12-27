import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

export type Budget = {
  file: string;
  limitBytes: number;
};

export type Measured = Budget & {
  gzipBytes: number;
  over: boolean;
};

const sdk = join(import.meta.dir, "..", "packages", "sdk");
const debugtools = join(import.meta.dir, "..", "packages", "debugtools", "dist");
const pluginDirectory = join(sdk, "src", "plugins");
const pluginBudget = 0.6 * 1024;

export const entryBudgets: Budget[] = [
  { file: "index.mjs", limitBytes: 5 * 1024 },
  { file: "react.mjs", limitBytes: 1.5 * 1024 },
  { file: "next.mjs", limitBytes: 1.35 * 1024 },
  { file: "vue.mjs", limitBytes: 0.75 * 1024 },
  { file: "svelte.mjs", limitBytes: 0.75 * 1024 },
  { file: "svelte-kit.mjs", limitBytes: 0.75 * 1024 },
  { file: "solid.mjs", limitBytes: 0.75 * 1024 },
  { file: "solid-router.mjs", limitBytes: 0.75 * 1024 },
  { file: "effect.mjs", limitBytes: 0.75 * 1024 },
  { file: "effect-v4.mjs", limitBytes: 0.75 * 1024 },
  { file: "replay.mjs", limitBytes: 3 * 1024 },
  { file: "llm.mjs", limitBytes: 1.25 * 1024 },
  { file: "llm-openai.mjs", limitBytes: 1.5 * 1024 },
  { file: "llm-anthropic.mjs", limitBytes: 1.25 * 1024 },
];

export const debugtoolsBudgets: Budget[] = [
  { file: "index.mjs", limitBytes: 1 * 1024 },
  { file: "react.mjs", limitBytes: 1 * 1024 },
  { file: "next.mjs", limitBytes: 1 * 1024 },
  { file: "gate.mjs", limitBytes: 1.25 * 1024 },
];

export const pluginExceptions: { [file: string]: number } = {
  "autocapture.ts": 1.5 * 1024,
  "speed-insights.ts": 2.5 * 1024,
  "errors.ts": 0.7 * 1024,
};

/**
 * @name measure
 * @description Gzips each entry and compares it with its budget in bytes.
 *
 * @example
 * measure(entryBudgets, (file) => readFileSync(join(dist, file)));
 */
export function measure(list: Budget[], read: (file: string) => Uint8Array): Measured[] {
  return list.map((budget) => {
    const gzipBytes = gzipSync(read(budget.file), { level: 9 }).length;
    return { ...budget, gzipBytes, over: gzipBytes > budget.limitBytes };
  });
}

/**
 * @name pluginBudgets
 * @description One budget per plugin file: 0.6 KB, except the plugins listed in
 * `pluginExceptions`.
 *
 * @example
 * pluginBudgets(["clicks.ts", "speed-insights.ts"]); // 614 and 2560 bytes
 */
export function pluginBudgets(files: string[]): Budget[] {
  return files
    .filter((file) => file.endsWith(".ts") && file !== "index.ts")
    .sort()
    .map((file) => ({ file, limitBytes: pluginExceptions[file] ?? pluginBudget }));
}

// Static local chunk imports in minified output, such as from"./pageviews-GZg8eq_4.mjs".
const chunkImport = /from\s*"\.\/([^"]+\.m?js)"/g;

/**
 * @name withChunks
 * @description A built entry together with every local chunk it imports, directly or through
 * another chunk, so shared code split out by the bundler still counts toward the entry.
 *
 * @example
 * withChunks("index.mjs", (file) => readFileSync(join(dist, file), "utf8"));
 */
export function withChunks(entry: string, read: (file: string) => string): string {
  const seen = new Set<string>();
  const pending = [entry];
  let code = "";
  while (pending.length > 0) {
    const file = pending.pop() ?? entry;
    if (seen.has(file)) continue;
    seen.add(file);
    const text = read(file);
    code += text;
    for (const match of text.matchAll(chunkImport)) if (match[1]) pending.push(match[1]);
  }
  return code;
}

// A chunk the plugin imports lazily is left out: it is a plugin file with its own budget.
async function bundlePlugin(file: string) {
  const result = await Bun.build({
    entrypoints: [join(pluginDirectory, file)],
    minify: true,
    splitting: true,
    target: "browser",
    format: "esm",
    external: ["web-vitals"],
  });
  const outputs = new Map<string, string>();
  for (const output of result.outputs)
    outputs.set(output.path.replace("./", ""), await output.text());
  const entry = result.outputs.find((output) => output.kind === "entry-point");
  if (!result.success || !entry) throw new Error(`could not bundle ${file}`);
  const code = withChunks(entry.path.replace("./", ""), (chunk) => outputs.get(chunk) ?? "");
  return new TextEncoder().encode(code);
}

function kilobytes(bytes: number) {
  return `${(bytes / 1024).toFixed(2)} KB`;
}

function readText(directory: string) {
  return (file: string) => readFileSync(join(directory, file), "utf8");
}

function measureEntries(list: Budget[], directory: string) {
  return measure(list, (entry) => new TextEncoder().encode(withChunks(entry, readText(directory))));
}

function print(results: Measured[], prefix: string) {
  for (const result of results) {
    const verdict = result.over ? "OVER" : "within";
    console.log(
      `${`${prefix}${result.file}`.padEnd(36)} ${kilobytes(result.gzipBytes)} gzip, ${verdict} ${kilobytes(result.limitBytes)}`,
    );
  }
}

async function main() {
  const missing = entryBudgets.find((budget) => !existsSync(join(sdk, "dist", budget.file)));
  if (missing) {
    console.error(`Build the SDK first: packages/sdk/dist/${missing.file} is missing`);
    process.exitCode = 1;
    return;
  }
  const debugMissing = debugtoolsBudgets.find(
    (budget) => !existsSync(join(debugtools, budget.file)),
  );
  if (debugMissing) {
    console.error(
      `Build debugtools first: packages/debugtools/dist/${debugMissing.file} is missing`,
    );
    process.exitCode = 1;
    return;
  }
  const plugins = pluginBudgets(readdirSync(pluginDirectory));
  const bundles = new Map<string, Uint8Array>();
  for (const plugin of plugins) bundles.set(plugin.file, await bundlePlugin(plugin.file));
  const results = [
    ...measureEntries(entryBudgets, join(sdk, "dist")),
    ...measure(plugins, (file) => bundles.get(file) ?? new Uint8Array()),
  ];
  const debugLoaders = measureEntries(debugtoolsBudgets, debugtools);
  print(results, "");
  print(debugLoaders, "debugtools/");
  if ([...results, ...debugLoaders].some((result) => result.over)) process.exitCode = 1;
}

if (import.meta.main) await main();
