import type { SearchConsole, SearchIndex, SeoAudit } from "@spoar/contract";
import { engineError, findDimension } from "@spoar/engine";
import type { EngineError, ProjectRecord, ReadStore } from "@spoar/engine";
import type { Fetcher } from "@spoar/shared/http";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import { readRange } from "../reads/params";
import { auditSite } from "./audit";
import type { VisitedPage } from "./audit";
import { countryCode } from "./country-codes";
import {
  findProperty,
  inspectPage,
  searchDays,
  searchRows,
  searchSitemaps,
  searchTotals,
} from "./google-search";
import type { SearchScope } from "./google-search";
import type { GoogleConnection, GoogleSource } from "./google-connection";
import { siteHost } from "./host";
import { siteFetcher } from "./site-fetcher";

export type SeoDeps = {
  send: Fetcher;
  clock: () => Date;
  google: GoogleConnection;
};

type Reply<Value> = Promise<Result<Value, EngineError>>;

type Connection = {
  source: Nullable<GoogleSource>;
  shown: Pick<SearchConsole["data"], "state" | "account" | "property">;
};

const dayMs = 24 * 60 * 60 * 1000;
const visitedDays = 30;
const visitedLimit = 20;
const inspectedLimit = 10;
const rowLimit = 50;
// Google publishes final numbers two to three days late, and keeps sixteen months.
const lagDays = 3;
const keptDays = 480;

async function visitedPages(
  store: ReadStore,
  project: ProjectRecord,
  now: Date,
  limit: number,
): Reply<VisitedPage[]> {
  const dimension = findDimension("page");
  if (!dimension) return err(engineError("INTERNAL", "The page dimension is not registered"));
  const found = await store.breakdown(
    {
      projectIds: [project.id],
      from: new Date(now.getTime() - visitedDays * dayMs),
      to: now,
      traffic: "human",
      environment: "production",
      filters: [],
    },
    dimension,
    [{ kind: "built-in", name: "visitors" }],
    { limit, offset: 0 },
  );
  if (!found.ok) return found;
  return ok(found.value.rows.map((row) => ({ path: row.value, visitors: row.visitors })));
}

/**
 * @name readAudit
 * @description Runs the live site check on a project's domain and its most visited pages of the
 * last 30 days.
 *
 * @example
 * const audit = await readAudit(deps, store, project);
 */
export async function readAudit(
  deps: SeoDeps,
  store: ReadStore,
  project: ProjectRecord,
): Reply<SeoAudit> {
  const host = siteHost(project.domain);
  if (!host.ok) return host;
  const visited = await visitedPages(store, project, deps.clock(), visitedLimit);
  if (!visited.ok) return visited;
  return ok(
    await auditSite({
      host: host.value,
      visited: visited.value,
      send: deps.send,
      clock: deps.clock,
    }),
  );
}

async function connect(google: GoogleConnection, host: string): Reply<Connection> {
  const source = await google.source();
  if (!source.ok) return source;
  if (!source.value) {
    return ok({ source: null, shown: { state: "not-configured", account: null, property: null } });
  }
  const property = await findProperty(source.value, host);
  if (!property.ok) return property;
  return ok({
    source: source.value,
    shown: {
      state: property.value ? "connected" : "no-property",
      account: source.value.account,
      property: property.value,
    },
  });
}

function isoDay(at: number) {
  return new Date(at).toISOString().slice(0, 10);
}

function searchRange(params: URLSearchParams, now: Date) {
  const range = readRange(params, now);
  if (!range.ok) return range;
  const length = range.value.to.getTime() - range.value.from.getTime();
  const days = Math.min(keptDays, Math.max(1, Math.round(length / dayMs)));
  const to = Math.min(range.value.to.getTime(), now.getTime() - lagDays * dayMs);
  const from = to - (days - 1) * dayMs;
  return ok({
    current: { from: isoDay(from), to: isoDay(to) },
    previous:
      days * 2 <= keptDays ? { from: isoDay(from - days * dayMs), to: isoDay(from - dayMs) } : null,
  });
}

/**
 * @name readSearchConsole
 * @description A project's Search Console numbers for the requested period, ending three days ago
 * because Google publishes late: totals next to the period before, days, top queries, pages,
 * countries and devices, and the submitted sitemaps. Without a connection or a property it answers
 * the `state` and empty lists.
 *
 * @example
 * const search = await readSearchConsole(deps, project, new URLSearchParams("period=30d"));
 */
export async function readSearchConsole(
  deps: SeoDeps,
  project: ProjectRecord,
  params: URLSearchParams,
): Reply<SearchConsole> {
  const host = siteHost(project.domain);
  if (!host.ok) return host;
  const range = searchRange(params, deps.clock());
  if (!range.ok) return range;
  const connection = await connect(deps.google, host.value);
  if (!connection.ok) return connection;
  const { source: google, shown } = connection.value;
  const { property } = shown;
  if (!google || !property) {
    return ok({
      data: {
        ...shown,
        range: range.value.current,
        totals: null,
        previous: null,
        days: [],
        queries: [],
        pages: [],
        countries: [],
        devices: [],
        sitemaps: [],
      },
    });
  }
  const scope: SearchScope = { property, host: host.value, ...range.value.current };
  const before = range.value.previous;
  const [totals, previous, days, queries, pages, countries, devices, sitemaps] = await Promise.all([
    searchTotals(google, scope),
    before ? searchTotals(google, { ...scope, ...before }) : ok(null),
    searchDays(google, scope),
    searchRows(google, scope, "query", rowLimit),
    searchRows(google, scope, "page", rowLimit),
    searchRows(google, scope, "country", rowLimit),
    searchRows(google, scope, "device", rowLimit),
    searchSitemaps(google, scope),
  ]);
  if (!totals.ok) return totals;
  if (!previous.ok) return previous;
  if (!days.ok) return days;
  if (!queries.ok) return queries;
  if (!pages.ok) return pages;
  if (!countries.ok) return countries;
  if (!devices.ok) return devices;
  if (!sitemaps.ok) return sitemaps;
  return ok({
    data: {
      ...shown,
      range: range.value.current,
      totals: totals.value,
      previous: previous.value,
      days: days.value,
      queries: queries.value,
      pages: pages.value,
      countries: countries.value.map((row) => ({ ...row, value: countryCode(row.value) })),
      devices: devices.value.map((row) => ({ ...row, value: row.value.toLowerCase() })),
      sitemaps: sitemaps.value,
    },
  });
}

async function siteOrigin(deps: SeoDeps, host: string) {
  const site = siteFetcher({ host, send: deps.send, clock: deps.clock, budget: 5 });
  const home = await site.get(`https://${host}/`);
  return home.answered ? new URL(home.url).origin : `https://${host}`;
}

/**
 * @name readSearchIndex
 * @description Whether Google has the home page and the most visited pages of the last 30 days in
 * its index, up to 10 pages. Each one counts towards Google's limit of 2,000 inspections per
 * property per day.
 *
 * @example
 * const index = await readSearchIndex(deps, store, project);
 */
export async function readSearchIndex(
  deps: SeoDeps,
  store: ReadStore,
  project: ProjectRecord,
): Reply<SearchIndex> {
  const host = siteHost(project.domain);
  if (!host.ok) return host;
  const connection = await connect(deps.google, host.value);
  if (!connection.ok) return connection;
  const { source: google, shown } = connection.value;
  const { property } = shown;
  if (!google || !property) return ok({ data: { ...shown, pages: [] } });
  const visited = await visitedPages(store, project, deps.clock(), inspectedLimit);
  if (!visited.ok) return visited;
  const origin = property.filtered
    ? await siteOrigin(deps, host.value)
    : new URL(property.id).origin;
  const paths = new Set(["/", ...visited.value.map((page) => page.path)]);
  const urls = [...paths]
    .filter((path) => path.startsWith("/") && !path.startsWith("//"))
    .slice(0, inspectedLimit)
    .map((path) => `${origin}${path}`);
  const pages = await Promise.all(urls.map((url) => inspectPage(google, property, url)));
  return ok({ data: { ...shown, pages } });
}
