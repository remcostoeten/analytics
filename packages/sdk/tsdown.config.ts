import { defineConfig } from "tsdown";
import type { UserConfig } from "tsdown";

const shared: UserConfig = {
  format: "esm",
  tsconfig: "tsconfig.build.json",
  dts: { eager: true },
  sourcemap: true,
  minify: true,
  deps: { alwaysBundle: [/^@spoar\/shared/, /^@spoar\/contract/, /^@spoar\/client/] },
};

const client: UserConfig = { ...shared, banner: { js: '"use client";' } };

const effectV4: NonNullable<UserConfig["plugins"]> = {
  name: "effect-v4-specifier",
  resolveId(id: string) {
    if (id !== "effect-v4" && !id.startsWith("effect-v4/")) return null;
    return { id: id.replace("effect-v4", "effect"), external: true };
  },
};

const adapter: UserConfig = {
  ...shared,
  deps: { ...shared.deps, neverBundle: [/^@spoar\/sdk/, /^\$app\//] },
  clean: false,
};

export default defineConfig([
  { ...shared, entry: { index: "src/index.ts" }, clean: true },
  { ...shared, entry: { plugins: "src/plugins/index.ts" }, clean: false },
  {
    ...client,
    entry: { react: "src/react/index.ts", next: "src/next/index.tsx" },
    clean: false,
  },
  { ...shared, entry: { server: "src/server/index.ts" }, clean: false },
  {
    ...shared,
    entry: {
      llm: "src/llm/index.ts",
      "llm-openai": "src/llm/openai.ts",
      "llm-anthropic": "src/llm/anthropic.ts",
    },
    clean: false,
  },
  { ...shared, entry: { replay: "src/replay/index.ts" }, clean: false },
  { ...shared, entry: { cli: "src/cli/index.ts" }, clean: false },
  { ...shared, entry: { proxy: "src/proxy/index.ts" }, clean: false },
  { ...shared, entry: { admin: "src/admin/index.ts" }, clean: false },
  { ...adapter, entry: { vue: "src/vue/index.ts" } },
  { ...adapter, entry: { svelte: "src/svelte/index.ts", "svelte-kit": "src/svelte/kit.ts" } },
  { ...adapter, entry: { solid: "src/solid/index.ts", "solid-router": "src/solid/router.ts" } },
  {
    ...adapter,
    entry: {
      effect: "src/effect/index.ts",
      "effect-server": "src/effect/server.ts",
      "effect-platform": "src/effect/platform.ts",
    },
  },
  {
    ...adapter,
    entry: {
      "effect-v4": "src/effect/v4/index.ts",
      "effect-v4-server": "src/effect/v4/server.ts",
      "effect-v4-http": "src/effect/v4/http.ts",
    },
    plugins: [effectV4],
  },
]);
