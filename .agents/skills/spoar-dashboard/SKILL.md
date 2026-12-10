---
name: spoar-dashboard
description: Build or change the Spoar v2 dashboard in apps/dashboard (Next 16 under /dashboard), including analytics views, cards, charts, filters in the URL, prefetching, loading ghosts, the sidebar, admin pages and server actions, sign-in and session handling. Use for any edit under apps/dashboard and when adding a new view, card or admin screen.
---

# Change the dashboard

`apps/dashboard` is Next 16 canary with `basePath` `/dashboard`, `cacheComponents` and partial prefetching. It follows Cloudflare's Web Analytics layout (decision 24). Run it with `bun run --cwd apps/dashboard dev` on port 3300 against a local API (`NEXT_PUBLIC_API_URL=http://localhost:3100`) or the hosted one.

## How data flows

- Analytics pages are static shells. `page.tsx` is a sync component that exports `metadata` and renders a `"use client"` view. No server reads on analytics pages.
- Views read through `browserClient()` (`src/shared/api/browser-client.ts`, sends cookies) and TanStack Query.
- `useProjectView()` (`src/modules/analytics/use-view.ts`) gives `{ project, params, state, cursor, base, scope }`. `viewScope()` (`scope.ts`) builds the client scope from URL state.
- URL state is parsed and written by `readViewState` and `viewQuery` in `view-state.ts` (period, bots, split, filters with `!` for negation). Filter links use `viewQuery(withFilter(state, dim, value))` with `scroll={false}`.
- Query factories live in `src/modules/analytics/queries.ts` and always build keys with `scope.key(route, ...args)`. `invalidateRoute()` depends on the route sitting at index 2 of that key; extend scope keys, never hand-write one.
- `useReadOf`, `useRead` and `useReads` (`src/shared/query/read.ts`) turn a read that returns a `Result<Value, ClientError>` into a `ReadState`: `loading`, `failed` with the `ClientError` and `retry`, or `ready` with `value` and `refreshFailed`. Branch on `status`, never on TanStack's `data`. Transient failures (network, timeout, rate limit, 5xx) retry twice before they show, and a failed refresh keeps the last answer on screen. `readyValue(read)` gives the value or `null`. Every read in the browser goes through these hooks, because the cache holds the unwrapped value and keys are shared between views. Live views poll every 60 s and pause while the window is hidden.
- Failures render through `ReadFailure` (`src/modules/session/components/read-failure.tsx`), never as raw API text. Pass `what` as a noun phrase ("countries", "this visitor"), `layout="inline"` for list cells and tiles, and `clear` with the filter-free href where a refused filter is possible. Polled views add `RefreshNote`. Server pages use `ServerReadFailure`. The wording per error code lives in `src/shared/api/failure.ts` (`describeFailure`), and change flows toast `failureMessage(error, "save the settings")`. Sign-in links use `SignInLink` or `signInHref` so the reader returns to the same view.
- Combined reads (`series.ts`, `logs.ts`, `reads.ts`) keep the `ClientError`; never turn it into a string. A failed server read is cached with `cacheLife("seconds")`, a good one with `"minutes"`.
- Sign-in and the admin module are the only server reads (`serverClient()` forwards the cookie, `"use cache: private"`, `cacheLife("minutes")`). Admin writes are server actions in `src/modules/admin/actions.ts` with `revalidatePath`. Annotation and issue-status writes go straight through `browserClient()` and then `invalidateRoute`.

## Add an analytics view

1. Query factories in `queries.ts`.
2. `src/modules/analytics/components/<name>-sections.tsx`: export `<name>Reads(scope)` returning the prefetchable reads, and the section components. Each section calls `useReadOf(...)`, renders a `Ghost*` from `src/modules/shell/components/ghost.tsx` while `status` is `loading`, keeps the section header and renders `ReadFailure` when it is `failed`.
3. `components/<name>-view.tsx` (`"use client"`) with `useProjectView()`, `PeriodSelect`, `AddFilter` and `FilterChips`.
4. `src/app/(console)/projects/[project]/<name>/page.tsx` and a `loading.tsx` using `src/modules/shell/components/skeletons.tsx`; add its height to `src/modules/shell/components/ghost-sizes.ts` so nothing shifts.
5. Add the path to `prefetchHref` in `src/modules/analytics/prefetch.ts`.
6. In `src/modules/shell/components/sidebar.tsx`: the nav item with an icon from `src/shared/ui/icons.tsx`, the section in `projectSections` (or "Web analytics" also lights up), and `listSections` for list pages with record pages. Signed-out and viewer visibility follow the existing items.
7. Update the route table in `apps/dashboard/README.md`.

## Add a card or chart

- Wrap in the existing classes: `.card`, `.card-section`, `.card-title` on the overview, `.panel-section` on web analytics. Fallback `GhostCard` or `GhostSection`, empty state through `src/shared/ui/empty-state`.
- Charts are hand-built SVG. Use `SeriesChart` (`series`, `format`, `interval`, optional `previous`, `thresholds`, `annotations`), `Sparkline`, `TopList`, `device-donut` or `heat-map`. No chart library.
- Include the card's query in its section's `<name>Reads` so it is prefetched on hover.

## Styling and UI rules

- Tailwind 4 with tokens defined in `src/app/globals.css` (`bg`, `surface`, `fg`, `muted`, `line`, `accent`, `ok`, `warn`, `err`, `--series-1..5`). Use tokens and classes, never hex values. Light and dark come from `data-theme` on the root.
- No component kit. Reuse `src/shared/ui/` (`button`, `select`, `tabs`, `tip`, `field`, `tag-input`, `link`, `icons`).
- Navigation always uses `@/shared/ui/link`, never a bare `next/link`; it adds the hover-intent prefetch.
- Keyboard focus shows as a colour or background change (`&:hover, &:focus-visible { background: var(--raised) }`), never an outline or ring.
- State styling goes through `data-*` and `aria-*` attributes. Repeated option lists are `as const satisfies readonly X[]`.
- A file with one local props type names it `Props` (`house/local-type-name`).
- Copy is plain and short; no em dashes.

## Session and sign-in

- `src/modules/session/session.ts` skips the API when there is no `ra.session_token` cookie. `readAccess` returns `signed-out`, `unavailable`, `no-access` or `admin`; an API failure must never look like a sign-out.
- Sign-in links carry `?next=<path>`, validated by `return-path.ts`.
- The API's `DASHBOARD_ORIGIN` must include the origin the browser sees, or sign-in and the cookie are refused.

## Tests

Pure-logic tests in `apps/dashboard/__tests__/*.test.ts` with relative imports (`../src/...`) and injected fakes, no module mocking. Browser behaviour is covered in `e2e/tests/dashboard.spec.ts` and the seeded numbers in `e2e/parity/dashboard.test.ts`.

## Verify

```bash
bun run --cwd apps/dashboard test
bun run --cwd apps/dashboard typecheck
bun run lint && bun run boundaries && bun run knip
```

UI changes: look at the page in light and dark and at phone width. Deploy is `bun run deploy dashboard` after merge.
