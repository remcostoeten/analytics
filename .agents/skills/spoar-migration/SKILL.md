---
name: spoar-migration
description: Add or change a Spoar database table, column or index with a hand-written SQL migration in packages/engine, keep the Drizzle schema in step, run it locally and respect the opt-in retention rule. Use whenever a task needs new stored data, a schema change, a backfill, or asks how to migrate, seed or reset the local database.
---

# Add a migration

Spoar has no drizzle-kit. Migrations are hand-written SQL that `packages/engine/src/db/migrate.ts` applies in order and records with a checksum in `schema_migrations`.

## Write it

1. Find the latest file in `packages/engine/src/db/migrations/` and create the next one: `NNNN_snake_name.sql` (the runner requires `^\d{4}_[a-z0-9_]+\.sql$`). Check `git log` on `master` for a number taken by another branch.
2. Make it additive and safe to rerun: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`. Backfills must be idempotent. `0043_add_retention_enabled.sql` is the model. `DO $$ ... $$` blocks are supported by `db/split-statements.ts`.
3. Never edit a migration that is already on `master`; the checksum check fails on every database that ran it. Fix forward with a new file.
4. Update `packages/engine/src/db/schema.ts`. Managed columns come from `db/columns.ts` (`baseEntity()`, `timestamps()`); do not hand-write `id` and timestamp columns. `__tests__/schema.test.ts` compares every table's columns and nullability against the migrated PGlite database.
5. Update the port, adapter and contract types that read the new column (see the `spoar-api-route` skill).
6. Tables the SQL console exposes are views for `analytics_reader` (migration 0024 onward) and are documented in `docs/v2/sql-reference.md`. A new view or column there also updates that file.

## Rules for stored data

- Never store raw IP addresses. Use the hashed values from the `ipHash` enricher.
- Nothing is deleted automatically. A new data type is kept until an admin turns on `projects.retention_enabled` for its project (decision 46), and the `cleanup` and `rollup` jobs only delete rows for those projects. No default retention, TTL or storage lifecycle rule as a backstop.
- Deleting a project removes its rows of the new table too; check `OpsStore.cleanup` and the deleted-projects path in `src/adapters/drizzle-ops.ts`.
- Features from decisions 40 to 45 get their switch as a project column, default off.

## Run it locally

```bash
bun run db                       # Postgres 16 on :5435 and the Neon HTTP proxy on :4444, then migrate
DATABASE_URL=postgres://postgres:postgres@localhost:5435/analytics bun run migrate --dry-run
DATABASE_URL=postgres://postgres:postgres@localhost:5435/analytics bun run setup --owner <login> --project site --domain example.com
bun run db:down
```

Tests do not need Docker: every engine and API test migrates a fresh PGlite with `runMigrations`.

## Production

Agents never apply migrations to Neon. Remco runs `bun run migrate` or the `migrate.yml` workflow. Say in the pull request which migration it adds and whether any code depends on it being applied before deploy; the nightly jobs and the Worker must not run code that expects a column Neon does not have yet.

## Verify

```bash
bun run --cwd packages/engine test
bun run --cwd apps/api test
bun run typecheck
```
