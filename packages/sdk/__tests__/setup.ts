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
