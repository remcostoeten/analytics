---
name: spoar-api-route
description: Add or change a Spoar v2 API route end to end, from the TypeBox contract through the engine port, the Elysia module, access level, OpenAPI regeneration, the @spoar/client method and the docs. Use for any change under apps/api/src/modules, packages/contract or an engine store that a route reads or writes, and when a route's response shape, access level or query parameters change.
---

# Add or change an API route

The API is `apps/api`. A route touches up to six workspaces; do them in this order so each step typechecks against the one before. Read the decisions table in `docs/v2/plan.md` first: a route that conflicts with a row needs Remco.

## 1. Contract (`packages/contract/src/<area>.ts`)

- Define params, query, body and response as TypeBox schemas, exporting the schema and its `Static` type under the same name.
- Reuse the helpers in `src/schema.ts` (`nullable`, `listOf`, `dataOf`, `oneOf`) and the shared pieces in `src/common.ts` (`ProjectParams`, `RangeQuery`, `FilterQuery`, `PageQuery`).
- Finite sets go in `src/enums.ts` as literal unions. Bot signal names must be members of `BotReason`.
- Add fixtures: `fixtures/<Schema>/valid/*.json` and `fixtures/<Schema>/invalid/*.json` (`{ "expectedPath": ..., "value": ... }`), and register the schema in the `schemas` map in `packages/contract/__tests__/fixtures.test.ts`. The test fails when folders and map keys differ.
- A new error code goes in both `errorCodes` and `errorCatalog` in `src/errors.ts`, and then in `statusOf` in `packages/client/src/send.ts`, which is checked with `satisfies` and fails typecheck until it is added.
- The SDK may only use contract types plus `limits` and `signals`. Never make the SDK import a schema value.

## 2. Engine (`packages/engine/src`)

- Add the store method to the port type in `src/ports/<area>.ts` and re-export from `src/ports/index.ts`.
- Implement it in `src/adapters/drizzle-<area>.ts` and wire it into `accessOn` in `src/adapters/drizzle-access.ts` if it is a new store.
- Return `Result<T, EngineError>` with `ok`/`err` from `@spoar/shared/result`; wrap driver failures with `unavailable(message, cause)`. Never throw.
- Pipeline ports also need a memory adapter in `src/adapters/memory*.ts`. Read and admin stores are Drizzle only and tested on PGlite.
- Read queries filter on dimensions through `findDimension` (`src/dimensions/`); a new dimension's name goes in `builtInDimensions` in `packages/contract/src/stats.ts`, which the engine's registry and the client's `BuiltInDimension` both follow.
- A new table or column: load the `spoar-migration` skill.

## 3. API module (`apps/api/src/modules/<area>/`)

- `service.ts`: plain functions taking the store and parsed input, returning `Result`. Read routes parse `URLSearchParams` themselves with `readRange`, `readPage` and `readScope` from `modules/reads/params.ts`; the Elysia `query` schema mostly feeds OpenAPI.
- `route.ts`: a factory `xModule(deps, options, ..., docsBase)` returning `new Elysia({ name: "<area>" }).use(access(deps, docsBase))`. Model it on `modules/annotations/route.ts`. Each route sets:
  - `params`, `query`, `body` from the contract.
  - `access: "<level>"`, or `projectAccess: "<level>"` on routes under `/projects/:project` so the handler gets a non-null project. Levels are in `src/access/decide.ts`: `public`, `project`, `detail`, `logs`, `annotate`, `admin`, `cron`. Rules in `src/access/rules.ts`. Visitor-level data needs `detail` (decision 7).
  - `response: { 200: Schema, ...errorResponses }` from `plugins/error-responses.ts`. Add `429: errorResponses[400]` when the route is rate limited.
  - `detail: { summary, description, tags }`; the tag must exist in `apiTags` in `plugins/docs.ts`.
- Project reads go through `readGate(options, docsBase).answer(request, caller, project, set, cacheKind, run)` so caching, rate limits and errors behave like the other reads. Errors become the envelope with `failure(error, set.headers, docsBase)`.
- Mount the module in `src/app.ts`. A new dependency goes in `AppOptions`, in `src/build.ts` (the only place env vars are read), and in `localApp` (`src/local-app.ts`), the shared factory that the tests (as `testApp`), `scripts/openapi.ts` and e2e use; a single caller can pass it through the `app` override instead.
- A feature from decisions 40 to 45 is off per project by default, and its own route answers 403 while off.
- Should agents reach it over MCP? Add a tool in `modules/mcp/tools.ts` that forwards to the route; never add a delete tool (decision 38).
- Cross-origin browser calls with a new method need it in `plugins/cors.ts`.

## 4. Tests (`apps/api/__tests__/<area>.test.ts`)

- Copy the setup block from `__tests__/annotations.test.ts`: `new PGlite()`, `runMigrations` in `beforeAll`, `pgliteAccess`/`pgliteAdapters`, `fixedClock`, `memoryLogger`, `webCryptoHasher`, `openGeo([], [])`, `sessions: async () => null`, `authHandler: null`.
- Seed projects and `api_tokens` with raw SQL using hashed `at_test_*` or `wt_test_*` values; signed-in users are simulated with tokens.
- Call `api.handle(new Request("http://localhost/v2/..."))` and check bodies with `Value.Check(Schema, json)` from the contract.
- Cover each access level the route allows and refuses, including the private project `NOT_FOUND` case. No module mocking.

## 5. OpenAPI

```bash
bun run --cwd apps/api openapi
```

Commit the rewritten `apps/api/openapi.json`. `__tests__/openapi.test.ts` fails while it is stale, and `openapi.yml` fails a pull request with a breaking change. A breaking change to a published route needs a new path or a decision row, not a quiet edit.

## 6. Client (`packages/client`)

- Reads: add the method to the `XReads` type and builder in `src/reads/<file>.ts` with `send.json<Response>({ method, path: `${base}/...`, query: { ...query, ... } })`, URL-encoding path arguments. Project-only or all-projects-only reads go in `src/reads/project.ts`; a read from the issue or detail builders also needs adding to the destructure in `allScope` (`src/reads/index.ts`).
- Admin writes: add to the namespace in `src/admin/<area>.ts`, bodies through `toBody()`.
- Export new option types from `src/index.ts`. `key()` picks up the route name automatically.
- Test the exact method, path and query with `fakeApi` in `__tests__/client.test.ts`; add `@ts-expect-error` cases in `client-types.test.ts` when typing matters.
- Wrap it in `packages/sdk/src/admin/create-admin.ts` if `@spoar/sdk/admin` should expose it.
- Add a changeset for `@spoar/client` (and `@spoar/sdk` when the admin shim or bundle changes).

## 7. Docs

- `docs/v2/api-reference.md` and the route table in `apps/api/README.md`.
- Hand-written guides under `apps/docs/content/docs/api/` when behaviour needs explaining. The per-operation reference regenerates from `openapi.json`; never edit `content/docs/reference/`.

## Verify

```bash
bun run --cwd packages/contract test
bun run --cwd packages/engine test
bun run --cwd apps/api test
bun run --cwd packages/client test
bun run typecheck && bun run lint && bun run boundaries && bun run knip
```

After merge, the live API only changes once the Worker is deployed with `bun run --cwd apps/api deploy:worker`.
