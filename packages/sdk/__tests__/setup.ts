import { GlobalRegistrator } from "@happy-dom/global-registrator";

export const pageUrl = "https://remcostoeten.nl/blog/rebuilding-analytics?utm_source=hn";

GlobalRegistrator.register({ url: pageUrl });

Bun.plugin({
  name: "svelte",
  setup: (build) => {
    build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => {
      const { compile } = await import("svelte/compiler");
      const source = await Bun.file(path).text();
      const { js } = compile(source, { filename: path, generate: "server" });
      return { contents: js.code, loader: "js" };
    });
  },
});

// Bun loads solid-js with the node condition, whose server build never runs effects.
Bun.plugin({
  name: "solid-browser",
  setup: (build) => {
    build.onLoad({ filter: /\/solid-js\/(web\/|store\/)?dist\/server\.js$/ }, async ({ path }) => {
      const browser = path.replace(/server\.js$/, () =>
        path.includes("/web/") ? "web.js" : path.includes("/store/") ? "store.js" : "solid.js",
      );
      return { contents: await Bun.file(browser).text(), loader: "js" };
    });
  },
});
