import { clientIp, engineError, hashIp } from "@spoar/engine";
import type {
  DetailStore,
  EngineError,
  EngineReply,
  Hasher,
  IssueStore,
  LlmStore,
  ProjectRecord,
  RateLimiter,
  ReadStore,
  RealtimeFeed,
  ReleaseStore,
  SegmentStore,
  SpeedStore,
  WidgetStore,
} from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

import type { Caller } from "../../access/types";
import { remember } from "../../cache/remember";
import type { Remembered } from "../../cache/remember";
import { rejectWith } from "../../plugins/error-handler";
import { expandSegment } from "../segments/service";
import type { ReplySet } from "../../plugins/error-handler";
import { exportFormat, exportList } from "./export";
import type { Listing } from "./export";
import type { LiveOptions } from "./live";

export type ReadsOptions = {
  store: ReadStore;
  details: DetailStore;
  feed: RealtimeFeed;
  speed: SpeedStore;
  issues: IssueStore;
  live: LiveOptions;
  limiter: RateLimiter;
  hasher: Hasher;
  ipSecret: string;
  publicLimit: number;
  clock: () => Date;
  widget?: WidgetStore;
  releases?: ReleaseStore;
  llm?: LlmStore;
  memo?: ReadMemo;
  segments?: SegmentStore;
};

export type ReadMemo = { aggregateMs: number; liveMs: number };

type GateOptions = Pick<
  ReadsOptions,
  "limiter" | "hasher" | "ipSecret" | "publicLimit" | "clock" | "memo" | "segments"
>;

export type Route = {
  request: Request;
  caller: Caller;
  project: ProjectRecord;
  set: ReplySet;
};

export type ScopedRead<Store, Scope, Value> = (
  store: Store,
  scope: Scope,
  params: URLSearchParams,
) => EngineReply<Value>;

export type Cache = "aggregate" | "live" | "live-private" | "private";

const windowSeconds = 60;
const sharedSeconds = 60;
const maxAgeSeconds: { [kind in Cache]: number } = {
  aggregate: 60,
  live: 15,
  "live-private": 0,
  private: 0,
};

function cacheControl(cache: Cache, shared: boolean) {
  if (cache === "aggregate" || cache === "live") {
    return shared
      ? `public, s-maxage=${sharedSeconds}`
      : `private, max-age=${maxAgeSeconds[cache]}`;
  }
  return "private, no-store";
}

function readerKey(caller: Caller) {
  if (caller.kind === "user") return `user:${caller.role}:${caller.projectIds?.join(",") ?? "*"}`;
  if (caller.kind === "token") return `token:${caller.projectIds?.join(",") ?? "*"}`;
  return caller.kind === "share" ? `share:${caller.projectId}` : "anonymous";
}

function requestKey(request: Request) {
  const url = new URL(request.url);
  url.searchParams.sort();
  return `${url.pathname}?${url.searchParams.toString()}`;
}

/**
 * @name readGate
 * @description What every read route does before and after its query: aggregate and live reads of a public project get `Cache-Control: public,
 * s-maxage=60`, those of a private project `private, max-age=60` (aggregate) or `private,
 * max-age=15` (live), and everything else `private, no-store` (for reads across projects, only
 * anonymous aggregate reads are public, as the answer depends on who asks); anonymous callers are
 * rate limited per daily IP hash; an error becomes the error envelope with its status. With
 * `memo`, successful answers other than downloads are kept per instance by path and query,
 * `aggregateMs` for aggregate reads and `liveMs` for live ones, so repeated reads skip the
 * database. `list` and `listMany` also answer `format=csv|json|sql` (or `Accept: text/csv`) with
 * the whole list as one download. `route(cache, run)` builds a route handler that passes the
 * query and the project to `run`; `scoped(store, scopeOf)` builds aggregate route handlers that
 * read the request's scope first and pass it to a read on `store`.
 *
 * @example
 * const gate = readGate(options, docsBase);
 * return gate.answer(request, caller, project, set, "aggregate", (params, id) => run(params, id));
 */
export function readGate(options: GateOptions, docsBase: string) {
  const memos: { [kind in Cache]: Remembered<Result<unknown, EngineError>> | null } = {
    aggregate: options.memo ? remember(options.clock, options.memo.aggregateMs) : null,
    live: options.memo ? remember(options.clock, options.memo.liveMs) : null,
    "live-private": options.memo ? remember(options.clock, options.memo.liveMs) : null,
    private: null,
  };

  async function recall<Value>(
    cache: Cache,
    key: string,
    load: () => EngineReply<Value>,
  ): EngineReply<Value> {
    const memo = memos[cache];
    if (!memo) return load();
    // The memo holds only what load returned for this key, so the stored type is Value.
    return memo.read(key, load, (result) => result.ok) as EngineReply<Value>;
  }

  const reject = rejectWith(docsBase);

  async function limited(request: Request, caller: Caller): Promise<EngineError | null> {
    if (caller.kind !== "anonymous" && caller.kind !== "share") return null;
    const now = options.clock();
    const ipHash = await hashIp(
      options.hasher,
      options.ipSecret,
      clientIp(request.headers),
      now.toISOString(),
    );
    const decision = await options.limiter.hit(
      `read:${ipHash ?? "unknown"}`,
      options.publicLimit,
      windowSeconds,
    );
    if (decision.allowed) return null;
    return {
      ...engineError("RATE_LIMITED", "Too many reads; try again shortly"),
      details: { retryAfterSeconds: decision.retryAfterSeconds },
    };
  }

  async function answer<Value>(
    request: Request,
    caller: Caller,
    project: ProjectRecord,
    set: ReplySet,
    cache: Cache,
    run: (params: URLSearchParams, projectId: string) => EngineReply<Value>,
  ) {
    set.headers["cache-control"] = cacheControl(cache, project.visibility === "public");
    const refused = await limited(request, caller);
    if (refused) return reject(refused, set);
    const asked = new URL(request.url).searchParams;
    async function load() {
      const params = options.segments
        ? await expandSegment(options.segments, project.id, asked)
        : ok(asked);
      return params.ok ? run(params.value, project.id) : params;
    }
    const result = exportFormat(request)
      ? await load()
      : await recall(cache, `${project.id}\u0000${requestKey(request)}`, load);
    return result.ok ? result.value : reject(result.error, set);
  }

  async function answerMany<Value>(
    request: Request,
    caller: Caller,
    set: ReplySet,
    cache: Cache,
    run: (params: URLSearchParams) => EngineReply<Value>,
  ) {
    set.headers["cache-control"] = cacheControl(cache, caller.kind === "anonymous");
    const refused = await limited(request, caller);
    if (refused) return reject(refused, set);
    const params = new URL(request.url).searchParams;
    const result = exportFormat(request)
      ? await run(params)
      : await recall(cache, `${readerKey(caller)}\u0000${requestKey(request)}`, () => run(params));
    return result.ok ? result.value : reject(result.error, set);
  }

  function list<Page extends Listing>(
    request: Request,
    caller: Caller,
    project: ProjectRecord,
    set: ReplySet,
    cache: Cache,
    name: string,
    run: (params: URLSearchParams, projectId: string) => EngineReply<Page>,
  ) {
    const format = exportFormat(request);
    if (!format) return answer(request, caller, project, set, cache, run);
    return answer(request, caller, project, set, cache, (params, id) =>
      exportList(name, format, params, (page) => run(page, id)),
    );
  }

  function listMany<Page extends Listing>(
    request: Request,
    caller: Caller,
    set: ReplySet,
    cache: Cache,
    name: string,
    run: (params: URLSearchParams) => EngineReply<Page>,
  ) {
    const format = exportFormat(request);
    if (!format) return answerMany(request, caller, set, cache, run);
    return answerMany(request, caller, set, cache, (params) =>
      exportList(name, format, params, run),
    );
  }

  function route<Value>(
    cache: Cache,
    run: (params: URLSearchParams, project: ProjectRecord) => EngineReply<Value>,
  ) {
    return ({ request, caller, project, set }: Route) =>
      answer(request, caller, project, set, cache, (params) => run(params, project));
  }

  function scoped<Store, Scope>(
    store: Store,
    scopeOf: (params: URLSearchParams, projectId: string) => Result<Scope, EngineError>,
  ) {
    function run<Value>(read: ScopedRead<Store, Scope, Value>) {
      return async (params: URLSearchParams, projectId: string): EngineReply<Value> => {
        const scope = scopeOf(params, projectId);
        return scope.ok ? read(store, scope.value, params) : scope;
      };
    }

    return {
      answer:
        <Value>(read: ScopedRead<Store, Scope, Value>) =>
        ({ request, caller, project, set }: Route) =>
          answer(request, caller, project, set, "aggregate", run(read)),
      list:
        <Page extends Listing>(name: string, read: ScopedRead<Store, Scope, Page>) =>
        ({ request, caller, project, set }: Route) =>
          list(request, caller, project, set, "aggregate", name, run(read)),
    };
  }

  return { answer, answerMany, list, listMany, reject, route, scoped };
}
