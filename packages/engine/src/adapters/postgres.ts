import { neon, neonConfig } from "@neondatabase/serverless";
import { drizzle } from "drizzle-orm/neon-http";
import { drizzle as drizzleTcp } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import type { Sql } from "postgres";

import type { Clock, EventStore, ProjectStore, RateLimiter } from "../ports";
import type { Answer, Statement, Transact } from "../query/runner";
import { drizzleLimiter, drizzleProjects, drizzleStore } from "./drizzle";
import type { Database } from "./drizzle";
import { accessOn } from "./drizzle-access";
import type { Access } from "./drizzle-access";

export type { Database } from "./drizzle";

export type Connection = {
  db: Database;
  transact: Transact;
};

type Parameter = string | number | boolean | Date | null;

/**
 * @name routeLocalNeon
 * @description Sends the Neon HTTP driver to a local proxy such as `local-neon-http-proxy` when
 * `NEON_LOCAL_PROXY` names its `/sql` endpoint, so the API can run against Postgres in Docker.
 *
 * @example
 * routeLocalNeon(process.env.NEON_LOCAL_PROXY); // "http://127.0.0.1:4444/sql"
 */
export function routeLocalNeon(endpoint: string | undefined): void {
  if (endpoint) neonConfig.fetchEndpoint = endpoint;
}

/**
 * @name neonConnection
 * @description A Drizzle database and a console transaction on Neon Postgres over HTTP, which
 * suits serverless functions: no connection pool to keep warm.
 *
 * @example
 * const connection = neonConnection(process.env.DATABASE_URL ?? "");
 */
export function neonConnection(url: string): Connection {
  return { db: drizzle(neon(url)), transact: neonTransact(url) };
}

/**
 * @name tcpConnection
 * @description A Drizzle database and a console transaction over a Postgres wire connection, such
 * as the connection string of a Cloudflare Hyperdrive binding. On Workers, open one per request:
 * a socket from one request cannot be used by another.
 *
 * @example
 * const connection = tcpConnection(env.HYPERDRIVE.connectionString);
 */
export function tcpConnection(connectionString: string): Connection {
  const client = postgres(connectionString, { max: 5, fetch_types: false });
  return { db: drizzleTcp(client), transact: tcpTransact(client) };
}

/**
 * @name postgresAdapters
 * @description The `EventStore`, `ProjectStore` and `RateLimiter` on a Postgres connection.
 *
 * @example
 * const { store, projects, limiter } = postgresAdapters(neonConnection(url), systemClock());
 */
export function postgresAdapters(
  connection: Connection,
  clock: Clock,
): { store: EventStore; projects: ProjectStore; limiter: RateLimiter } {
  return {
    store: drizzleStore(connection.db),
    projects: drizzleProjects(connection.db),
    limiter: drizzleLimiter(connection.db, clock),
  };
}

/**
 * @name postgresAccess
 * @description The project, token and member stores on a Postgres connection, plus the Drizzle
 * database itself for Better Auth.
 *
 * @example
 * const access = postgresAccess(neonConnection(url));
 */
export function postgresAccess(connection: Connection): Access {
  return accessOn(connection.db, connection.transact);
}

/**
 * @name neonTransact
 * @description Runs console statements as one read-only, non-interactive Neon transaction over
 * HTTP and returns the last one's columns and rows as arrays.
 *
 * @example
 * await neonTransact(process.env.DATABASE_URL ?? "")([{ text: "SELECT 1", params: [] }]);
 */
export function neonTransact(url: string): Transact {
  const client = neon(url, { arrayMode: true, fullResults: true });
  return async (statements) => {
    const results = await client.transaction(
      statements.map((statement) => client.query(statement.text, statement.params)),
      { readOnly: true, arrayMode: true, fullResults: true },
    );
    const last = results.at(-1);
    return { columns: last?.fields.map((field) => field.name) ?? [], rows: last?.rows ?? [] };
  };
}

function parameter(value: unknown): Parameter {
  if (value === null || value === undefined) return null;
  if (value instanceof Date) return value;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean")
    return value;
  return JSON.stringify(value);
}

/**
 * @name tcpTransact
 * @description Runs console statements in one read-only transaction on a Postgres wire client
 * and returns the last one's columns and rows as arrays.
 *
 * @example
 * await tcpTransact(postgres(url))([{ text: "SELECT 1", params: [] }]);
 */
export function tcpTransact(client: Sql): Transact {
  return async (statements) => {
    const answer: Answer = { columns: [], rows: [] };
    await client.begin("read only", async (tx) => {
      async function each(rest: Statement[]): Promise<void> {
        const [statement, ...remaining] = rest;
        if (!statement) return;
        const result = await tx.unsafe(statement.text, statement.params.map(parameter)).values();
        answer.columns = result.columns.map((column) => column.name);
        answer.rows = [...result];
        await each(remaining);
      }
      await each(statements);
    });
    return answer;
  };
}
