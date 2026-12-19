import { AsyncLocalStorage } from "node:async_hooks";

import type { Connection, Database } from "@spoar/engine/adapters/postgres";
import type { Nullable } from "@spoar/shared/semantic";

const scope = new AsyncLocalStorage<Connection>();

/**
 * @name requestScoped
 * @description A connection that answers through the one `withConnection` opened for the current
 * request, and through the fallback outside one. Workers cannot share a database socket between
 * requests, while the stores are built once per isolate, so they hold this connection instead.
 *
 * @example
 * const connection = requestScoped(neonConnection(url));
 */
export function requestScoped(fallback: Connection): Connection {
  function current() {
    return scope.getStore() ?? fallback;
  }
  const db = new Proxy(fallback.db, {
    // Drizzle reads its session through `this`, so forwarding every property reaches the request's database.
    get: (target, key) => (scope.getStore()?.db ?? target)[key as keyof Database],
  });
  return { db, transact: (statements) => current().transact(statements) };
}

/**
 * @name withConnection
 * @description Runs `work` with `connection` as the current request's connection, or as is when
 * there is none.
 *
 * @example
 * return withConnection(tcpConnection(env.HYPERDRIVE.connectionString), () => app.fetch(request));
 */
export function withConnection<Value>(connection: Nullable<Connection>, work: () => Value): Value {
  return connection ? scope.run(connection, work) : work();
}
