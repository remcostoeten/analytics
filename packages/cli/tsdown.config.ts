import { defineConfig } from "tsdown";

export default defineConfig({
  entry: { bin: "src/bin.ts" },
  format: "esm",
  platform: "node",
  tsconfig: "tsconfig.build.json",
  sourcemap: true,
  minify: true,
  clean: true,
  banner: "#!/usr/bin/env node",
  deps: { alwaysBundle: [/^@spoar\/shared/, /^@spoar\/contract/] },
});
