import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "spoar-dashboard",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-11-26",
    compatibilityFlags: ["nodejs_compat"],
    observability: { enabled: true },
    domains: ["inventory.remcostoeten.nl"],
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/dashboard/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
    },
  }),
});
