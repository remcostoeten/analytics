#!/usr/bin/env node
import { readUploadOptions, uploadSourceMaps } from "./upload-source-maps";

async function main() {
  const options = readUploadOptions(process.argv.slice(2), process.env);
  if (typeof options === "string") {
    console.error(`[spoar] ${options}`);
    process.exitCode = 1;
    return;
  }
  const report = await uploadSourceMaps(options);
  for (const file of report.uploaded) console.log(`[spoar] uploaded ${file}`);
  for (const { file, reason } of report.failed) console.error(`[spoar] ${file}: ${reason}`);
  console.log(`[spoar] ${report.uploaded.length} source maps for release ${options.release}`);
  if (report.failed.length > 0) process.exitCode = 1;
}

void main();
