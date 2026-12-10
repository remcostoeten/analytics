---
name: spoar-docs
description: Write or change the Spoar docs site in apps/docs (Fumadocs), including docs pages, meta.json navigation, MDX components, changelog posts, the tutorial built from examples/dashboard steps, the generated API reference and the landing page showcase. Use for any edit under apps/docs or examples/dashboard/steps, and whenever an SDK or API change needs user-facing documentation.
---

# Change the docs site

`apps/docs` is Next 16 with Fumadocs. It serves the landing page, `/docs`, `/changelog`, `/query`, `/examples`, and rewrites `/dashboard` to the dashboard project. Run it with `bun run --cwd apps/docs dev` on port 3200.

Read `apps/docs/WRITING.md` before writing. It is the style guide for this site and overrides general habits.

## Add a docs page

1. Pick one page type from `WRITING.md`: tutorial, how-to, reference or explanation. Do not mix them.
2. Create `apps/docs/content/docs/<section>/<slug>.mdx` with frontmatter `title`, `description` (one sentence) and optionally `icon`, which must be a key in `lib/icons.tsx` or it is silently dropped.
3. Add the slug to `<section>/meta.json` `pages`. The root `content/docs/meta.json` lists some sections page by page (SDK does); add it there too when that is the case.
4. Use only components registered in `components/mdx.tsx`. A new interactive-only component also goes in the `interactiveOnly` list in `source.config.ts` so the markdown and `llms.txt` output stays readable.
5. Examples must run against the current `packages/sdk/src` and `apps/api`. Use the placeholders `example.com`, `pk_...`, `sk_...` and `/_ra`. Name the file path in the sentence before a code block.
6. Run the checks from `WRITING.md`:

```bash
rg -n "\x{2014}|\x{2013}" apps/docs/content
rg -ni "seamless|powerful|robust|effortless|leverage|delve|simply|just |easily|worth noting|keep in mind|let's" apps/docs/content
```

## API reference

`content/docs/reference/` is generated from `apps/api/openapi.json` by `scripts/generate-reference.ts`, which runs before `dev`, `build` and `typecheck`. It is gitignored. Change the route's `detail` in `apps/api` and run `bun run --cwd apps/api openapi`; never hand-edit the reference.

## Changelog posts

One MDX file per post in `content/changelog/` with `title`, `description`, `date` (ISO), `label` (`release`, `feature`, `improvement` or `fix`), and optional `image` (under `public/images`), `imageAlt` and `docs`. Posts are for changes users notice. The per-version record stays the changesets in each package's `CHANGELOG.md` (decision 28).

## Tutorial

`content/docs/tutorial/*.mdx` render `<StepDiff step={n} notes={[...]} />` from the snapshot folders `examples/dashboard/steps/01..06/src`; step 7 is `examples/dashboard/src` (decision 27). Change a step's code in its snapshot folder and every later step that should carry it. A note whose `match` text is missing fails the build. Files shown on `/examples` are listed in `lib/examples.ts`; `__tests__/examples.test.ts` checks they exist.

## Landing page and showcase

- `app/page.tsx` composes `components/landing/*`. Styles are in `app/global.css`, `landing-interactions.css` and `landing-motion.css`, with the same token names as the dashboard.
- Live numbers come from the site's own project through `lib/showcase.ts` (`"use cache"`, `cacheLife("hours")`). The SQL section needs `SPOAR_SQL_TOKEN` and runs only the preset queries (decision 25); without the token it is left out.
- Focus is a colour or background change. The `outline: none` rules are deliberate.

## Verify

```bash
bun run --cwd apps/docs test
bun run --cwd apps/docs typecheck
bun run --cwd apps/docs build
```

Deploy is `bun run deploy docs` after merge.
