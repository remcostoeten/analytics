---
name: spoar-verify
description: Choose and run the right checks for a change in the Spoar monorepo before opening or merging a pull request, including per-workspace tests, typecheck, lint, boundaries, knip, size budgets, OpenAPI freshness, Playwright e2e and the local API and database stack. Use before saying work is done, when CI fails, or when asked to run, test or verify the app.
---

# Verify a change

Run the narrowest checks that cover the change, then the repo-wide static checks. `bun run check` runs everything except `size` and e2e, and takes a while; use it before a pull request, not after every edit.

## Bun test limits

Bun runs test files in parallel and can starve the machine. Run one test command at a time, never next to a build, and for a direct `bun test` call use `bun test --parallel=2 --max-concurrency=2`. Workspace `test` scripts are fine to run one by one with `bun run --cwd <dir> test`.

## Which checks per area

| Changed | Run |
| --- | --- |
| `packages/shared` | its tests, then every dependent workspace's typecheck (`bun run typecheck`) |
| `packages/contract` | `bun run --cwd packages/contract test`, `apps/api` tests, `bun run --cwd apps/api openapi` |
| `packages/engine` | engine tests, `apps/api` tests |
| `apps/api` | api tests, `bun run --cwd apps/api openapi` (commit `openapi.json`) |
| `packages/client` | client tests, dashboard typecheck |
| `packages/sdk` or `packages/debugtools` | their tests, build both, `bun run size` |
| debugtools styles | `bun run --cwd packages/debugtools styles` |
| `apps/dashboard` | dashboard tests and typecheck; e2e for navigation, loading or sign-in changes |
| `apps/docs` or `examples/dashboard` | docs tests, typecheck and build |
| `scripts/` or `tools/oxlint/house` | `bun run --cwd scripts test`, `bun run --cwd tools/oxlint/house test` |
| Any import between workspaces | `bun run boundaries` |
| Dependencies | `bun run deps`, `bun run knip` |

Always finish with:

```bash
bun run typecheck
bun run lint
bun run format:check
bun run boundaries
bun run knip
```

Lint findings are fixed in code. Never disable a rule, add `// oxlint-disable`, cast to silence a type error, or delete a test to pass.

## E2E

```bash
bun run --filter './packages/*' build
(cd e2e && bunx playwright install chromium)   # once
xvfb-run -a bun run test:e2e
```

`e2e/serve.ts` starts one process with the API on `:4100` over in-memory PGlite (project `site`, keys `pk_test` and `sk_test`), a fixture site on `:4200` with direct, proxy, consent and vitals pages, and the `/_ra` proxy. Playwright also builds the dashboard and serves it on `:3300` with the Next testing API. `bun run --cwd e2e serve` starts the servers for manual checks. The `headed` project must score real Chromium below 50 as a bot. `E2E_CHROMIUM_PATH` reuses an installed Chromium.

`e2e/parity/*.test.ts` run under `bun test` as part of `bun run test`; they compare dashboard helpers against fixed totals on a seeded dataset.

## Local stack by hand

```bash
bun run db                                    # Postgres on :5435, Neon HTTP proxy on :4444, migrations
bun run --cwd apps/api dev                    # API on :3100, needs apps/api/.env with DATABASE_URL and secrets
bun run --cwd apps/dashboard dev              # :3300
bun run --cwd apps/docs dev                   # :3200
bun run admin                                 # :3400, needs apps/api/.env.playground
```

`apps/api/.env.example` lists the variables. `examples/playground` also wants port 3300; start it with another port when the dashboard runs.

## CI

`.github/workflows/ci.yml` runs build, `size`, typecheck, lint, format check, boundaries, deps, knip, test and gitleaks; pull requests add e2e. `openapi.yml` fails breaking OpenAPI changes. When CI fails, read the failing step's log with `gh run view --log-failed` and reproduce that one command locally before changing code.

## Before the pull request

- A changeset for any change to `packages/sdk`, `packages/client` or `packages/debugtools`.
- `apps/api/openapi.json` regenerated when routes changed.
- Docs updated: `apps/docs` for users, `docs/v2/` when a decision, route or type changed. A change that alters a decision row updates `docs/v2/plan.md` in the same pull request.
- No added comments outside the allowed kinds; no em dashes in prose.
- Conventional commit subject, branch `feature/*`, `fix/*` or `chore/*`, squash merge with green checks.
- An API or engine change is live only after `bun run --cwd apps/api deploy:worker`; a migration only after Remco applies it.
