import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "bun:test";
import { builtInEvents } from "@spoar/contract";

const source = join(import.meta.dir, "../src");
// Matches a fixed event name in a call such as track("click", or record(path, "web_vital".
const sentName = /(?:track|send|enqueue|context)\(\s*"([a-z_]+)"|record\(\w+,\s*"([a-z_]+)"/g;
// Matches a JSDoc or line comment line.
const commentLine = /^\s*(?:\*|\/\/)/;

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return files(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

function sentNames() {
  const names = new Set<string>();
  for (const file of files(source)) {
    const code = readFileSync(file, "utf8")
      .split("\n")
      .filter((line) => !commentLine.test(line))
      .join("\n");
    for (const match of code.matchAll(sentName)) names.add(match[1] ?? match[2] ?? "");
  }
  return names;
}

test("every event name the SDK sends on its own is in builtInEvents", () => {
  const listed = new Set<string>(builtInEvents);
  const names = sentNames();
  expect(names.size).toBeGreaterThan(10);
  expect([...names].filter((name) => !listed.has(name))).toEqual([]);
});
