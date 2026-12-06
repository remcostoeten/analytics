---
"@spoar/sdk": minor
---

Add framework adapters as entries of `@spoar/sdk`: `./vue` (a Vue plugin, `useAnalytics` and `trackRouter`), `./svelte` and `./svelte/kit` (Svelte context, an error hook and SvelteKit navigation), `./solid` and `./solid/router` (a provider, `useAnalytics`, `useReportError` and `useRoutePageviews`), and `./effect`, `./effect/server` and `./effect/platform` (an `Analytics` service with browser and server layers, `reportDefects` and a proxy route handler). Each framework is an optional peer dependency.
