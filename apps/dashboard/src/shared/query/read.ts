import type { ClientError } from "@spoar/client";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import { keepPreviousData, useQueries, useQuery } from "@tanstack/react-query";
import type { QueryClient, QueryKey, UseQueryOptions, UseQueryResult } from "@tanstack/react-query";

import { retryDelay, shouldRetry } from "@/shared/api/failure";

export type ReadOptions = {
  enabled?: boolean;
  staleTime?: number;
  refetchInterval?: number;
  refetchOnWindowFocus?: boolean;
};

export type Read<Value> = {
  queryKey: QueryKey;
  queryFn: () => Promise<Result<Value, ClientError>>;
};

export type Prefetchable = Read<object>;

export type ReadState<Value> =
  | { status: "loading" }
  | { status: "failed"; error: ClientError; retry: () => void; retrying: boolean }
  | {
      status: "ready";
      value: Value;
      refreshFailed: Nullable<ClientError>;
      retry: () => void;
      retrying: boolean;
      updatedAt: number;
    };

export type FailedRead = Extract<ReadState<object>, { status: "failed" }>;

type Options<Value> = UseQueryOptions<Value, ClientError, Value, QueryKey>;

/**
 * @name liveIntervalMs
 * @description How often live reads (visitors online, the realtime panel) poll while the page has
 * focus. Polling pauses while the window is blurred or hidden.
 *
 * @example
 * useRead(scope.key("realtime"), () => scope.realtime(), livePolling);
 */
export const liveIntervalMs = 60_000;

/**
 * @name livePolling
 * @description The read options every live read shares, so reads on the same key poll once.
 *
 * @example
 * useRead(scope.key("realtime"), () => scope.realtime(), livePolling);
 */
export const livePolling = {
  refetchInterval: liveIntervalMs,
  staleTime: liveIntervalMs,
} satisfies ReadOptions;

function settle<Value>(read: Read<Value>) {
  return async (): Promise<Value> => {
    const result = await read.queryFn();
    // TanStack Query only retries, keeps the last answer and reports the failure when the query function throws.
    if (!result.ok) throw result.error;
    return result.value;
  };
}

function queryOptions<Value>(read: Read<Value>, options: ReadOptions): Options<Value> {
  return {
    queryKey: read.queryKey,
    queryFn: settle(read),
    placeholderData: keepPreviousData,
    retry: shouldRetry,
    retryDelay,
    ...options,
  };
}

function stateOf<Value>(query: UseQueryResult<Value, ClientError>): ReadState<Value> {
  function retry() {
    void query.refetch();
  }
  if (query.data !== undefined) {
    return {
      status: "ready",
      value: query.data,
      refreshFailed: query.isError ? query.error : null,
      retry,
      retrying: query.isFetching,
      updatedAt: query.dataUpdatedAt,
    };
  }
  if (query.isError) {
    return { status: "failed", error: query.error, retry, retrying: query.isFetching };
  }
  return { status: "loading" };
}

/**
 * @name useReadOf
 * @description One API read as a TanStack query on its scope key, as a `ReadState`: loading,
 * failed with the `ClientError`, or ready with the value. A network failure, timeout, rate limit
 * or API error is tried twice more before it shows. A failed refresh keeps the last answer on
 * screen and reports itself as `refreshFailed`. While a new key loads, the previous key's answer
 * stays on screen, so changing a filter or period never shows a skeleton once a view has
 * rendered.
 *
 * @example
 * const stats = useReadOf(statsQuery(scope));
 * if (stats.status === "ready") show(stats.value.data);
 */
export function useReadOf<Value>(read: Read<Value>, options: ReadOptions = {}): ReadState<Value> {
  return stateOf(useQuery<Value, ClientError, Value, QueryKey>(queryOptions(read, options)));
}

/**
 * @name useRead
 * @description `useReadOf` for a read written in place, from its key and the client call.
 *
 * @example
 * const live = useRead(scope.key("realtime"), () => scope.realtime(), livePolling);
 */
export function useRead<Value>(
  queryKey: QueryKey,
  read: () => Promise<Result<Value, ClientError>>,
  options: ReadOptions = {},
): ReadState<Value> {
  return useReadOf({ queryKey, queryFn: read }, options);
}

/**
 * @name useReads
 * @description `useReadOf` for a list of reads of the same kind, such as one sparkline per
 * metric, in the order given.
 *
 * @example
 * const sparklines = useReads(metricViews.map((view) => timeseriesQuery(scope, view.series)));
 */
export function useReads<Value>(
  reads: readonly Read<Value>[],
  options: ReadOptions = {},
): ReadState<Value>[] {
  return useQueries({
    queries: reads.map((read) => queryOptions(read, options)),
    combine: (queries: UseQueryResult<Value, ClientError>[]) => queries.map(stateOf),
  });
}

/**
 * @name readyValue
 * @description The value of a ready read, or `null` while it loads or after it failed, for parts
 * of a view that show a placeholder either way.
 *
 * @example
 * <Sparkline points={readyValue(sparkline)?.data ?? []} />
 */
export function readyValue<Value>(read: ReadState<Value> | undefined): Nullable<Value> {
  return read?.status === "ready" ? read.value : null;
}

/**
 * @name prefetchReads
 * @description Warms the cache for the reads a navigation is about to need, skipping any that are
 * already fresh, so the next view renders with data the moment it mounts. A failed prefetch is
 * dropped; the view asks again when it mounts.
 *
 * @example
 * prefetchReads(queryClient, [statsQuery(scope), annotationsQuery(scope)]);
 */
export function prefetchReads(client: QueryClient, reads: readonly Prefetchable[]) {
  for (const read of reads) {
    void client.prefetchQuery<object, ClientError>({
      queryKey: read.queryKey,
      queryFn: settle(read),
    });
  }
}

/**
 * @name invalidateRoute
 * @description Marks every cached read of one route stale and refetches the ones on screen, after
 * a change the route's answer depends on. Scope keys hold the route name at index 2.
 *
 * @example
 * await invalidateRoute(queryClient, "annotations");
 */
export function invalidateRoute(client: QueryClient, route: string) {
  return client.invalidateQueries({ predicate: (query) => query.queryKey[2] === route });
}
