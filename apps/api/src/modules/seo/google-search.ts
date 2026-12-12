import type {
  SearchDay,
  SearchIndexPage,
  SearchProperty,
  SearchRow,
  SearchSitemap,
  SearchTotals,
} from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { EngineError } from "@spoar/engine";
import { request } from "@spoar/shared/http";
import type { Fetcher, HttpError, Json, JsonBody } from "@spoar/shared/http";
import { noop } from "@spoar/shared/noop";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import { Type } from "@sinclair/typebox";
import type { Static, TSchema } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import type { GoogleToken } from "./google-token";
import { bareHost, parentHosts } from "./host";

export type SearchSource = { token: GoogleToken; send: Fetcher };

export type SearchScope = { property: SearchProperty; host: string; from: string; to: string };

type Reply<Value> = Promise<Result<Value, EngineError>>;

const root = "https://searchconsole.googleapis.com";
const inspectTimeoutMs = 20_000;

const SiteList = Type.Object({
  siteEntry: Type.Optional(
    Type.Array(Type.Object({ siteUrl: Type.String(), permissionLevel: Type.String() })),
  ),
});
type SiteList = Static<typeof SiteList>;

const Rows = Type.Object({
  rows: Type.Optional(
    Type.Array(
      Type.Object({
        keys: Type.Optional(Type.Array(Type.String())),
        clicks: Type.Number(),
        impressions: Type.Number(),
        ctr: Type.Number(),
        position: Type.Number(),
      }),
    ),
  ),
});
type Row = NonNullable<Static<typeof Rows>["rows"]>[number];

const Sitemaps = Type.Object({
  sitemap: Type.Optional(
    Type.Array(
      Type.Object({
        path: Type.String(),
        lastSubmitted: Type.Optional(Type.String()),
        lastDownloaded: Type.Optional(Type.String()),
        isPending: Type.Optional(Type.Boolean()),
        // Google sends these int64 counts as strings.
        errors: Type.Optional(Type.Union([Type.String(), Type.Number()])),
        warnings: Type.Optional(Type.Union([Type.String(), Type.Number()])),
        contents: Type.Optional(
          Type.Array(
            Type.Object({ submitted: Type.Optional(Type.Union([Type.String(), Type.Number()])) }),
          ),
        ),
      }),
    ),
  ),
});

const text = Type.Optional(Type.String());
const Inspection = Type.Object({
  inspectionResult: Type.Object({
    inspectionResultLink: text,
    indexStatusResult: Type.Optional(
      Type.Object({
        verdict: text,
        coverageState: text,
        robotsTxtState: text,
        indexingState: text,
        pageFetchState: text,
        lastCrawlTime: text,
        googleCanonical: text,
        userCanonical: text,
      }),
    ),
    richResultsResult: Type.Optional(
      Type.Object({
        detectedItems: Type.Optional(Type.Array(Type.Object({ richResultType: text }))),
      }),
    ),
  }),
});

const GoogleFailure = Type.Object({ error: Type.Object({ message: Type.String() }) });

function googleMessage(error: HttpError) {
  try {
    const body: unknown = JSON.parse(error.body ?? "");
    if (Value.Check(GoogleFailure, body)) return body.error.message;
  } catch {
    noop();
  }
  return error.message;
}

async function call<Schema extends TSchema>(
  source: SearchSource,
  schema: Schema,
  path: string,
  body?: JsonBody,
  timeoutMs?: number,
): Reply<Static<Schema>> {
  const token = await source.token();
  if (!token.ok) return token;
  const answer = await request<Static<Schema>>({
    method: body ? "POST" : "GET",
    url: `${root}${path}`,
    headers: { authorization: `Bearer ${token.value}` },
    body,
    timeoutMs,
    fetch: source.send,
    parse: (json: Json) => (Value.Check(schema, json) ? ok(json) : err("not the documented shape")),
  });
  if (answer.ok) return ok(answer.value.body);
  return err(engineError("UNAVAILABLE", `Search Console: ${googleMessage(answer.error)}`));
}

function instant(value: string | undefined): Nullable<string> {
  const at = Date.parse(value ?? "");
  // Google sends year 1 or 1970 for a page it never crawled.
  return Number.isNaN(at) || at <= 0 ? null : new Date(at).toISOString();
}

/**
 * @name pickProperty
 * @description The Search Console property that covers a host best: its domain property, then the
 * address with or without `www.`, then the domain property of a parent domain. Properties the
 * account has not verified are skipped.
 *
 * @example
 * pickProperty([{ siteUrl: "sc-domain:skriuw.com", permissionLevel: "siteFullUser" }], "skriuw.com");
 */
export function pickProperty(
  sites: NonNullable<SiteList["siteEntry"]>,
  host: string,
): Nullable<SearchProperty> {
  const bare = bareHost(host);
  const other = host === bare ? `www.${bare}` : bare;
  const [, ...parents] = parentHosts(host);
  const wanted = [
    `sc-domain:${bare}`,
    `https://${host}/`,
    `https://${other}/`,
    ...parents.map((parent) => `sc-domain:${parent}`),
    `http://${host}/`,
  ];
  for (const id of wanted) {
    const site = sites.find(
      (entry) => entry.siteUrl === id && entry.permissionLevel !== "siteUnverifiedUser",
    );
    if (site) {
      return { id, permission: site.permissionLevel, filtered: id.startsWith("sc-domain:") };
    }
  }
  return null;
}

/**
 * @name findProperty
 * @description Lists the account's Search Console properties and picks the one for a host, or null
 * when none covers it.
 *
 * @example
 * const property = await findProperty(source, "skriuw.com");
 */
export async function findProperty(
  source: SearchSource,
  host: string,
): Reply<Nullable<SearchProperty>> {
  const listed = await call(source, SiteList, "/webmasters/v3/sites");
  return listed.ok ? ok(pickProperty(listed.value.siteEntry ?? [], host)) : listed;
}

function totalsOf(row: Row): SearchTotals {
  return {
    clicks: Math.round(row.clicks),
    impressions: Math.round(row.impressions),
    ctr: Math.min(1, Math.max(0, row.ctr)),
    position: Math.round(row.position * 10) / 10,
  };
}

async function analytics(
  source: SearchSource,
  scope: SearchScope,
  dimension: Nullable<"date" | "query" | "page" | "country" | "device">,
  rowLimit: number,
): Reply<Row[]> {
  const escaped = bareHost(scope.host).replaceAll(".", "\\.");
  const body: JsonBody = {
    startDate: scope.from,
    endDate: scope.to,
    rowLimit,
    dimensions: dimension ? [dimension] : [],
  };
  if (scope.property.filtered) {
    body.dimensionFilterGroups = [
      {
        filters: [
          {
            dimension: "page",
            operator: "includingRegex",
            expression: `^https?://(www\\.)?${escaped}/`,
          },
        ],
      },
    ];
  }
  const site = encodeURIComponent(scope.property.id);
  const found = await call(
    source,
    Rows,
    `/webmasters/v3/sites/${site}/searchAnalytics/query`,
    body,
  );
  return found.ok ? ok(found.value.rows ?? []) : found;
}

/**
 * @name searchTotals
 * @description Clicks, impressions, click-through rate and average position over the scope's days.
 *
 * @example
 * const totals = await searchTotals(source, scope);
 */
export async function searchTotals(source: SearchSource, scope: SearchScope): Reply<SearchTotals> {
  const rows = await analytics(source, scope, null, 1);
  if (!rows.ok) return rows;
  const [row] = rows.value;
  return ok(row ? totalsOf(row) : { clicks: 0, impressions: 0, ctr: 0, position: 0 });
}

/**
 * @name searchDays
 * @description The totals per day, oldest first, with zeros for days Google has no row for.
 *
 * @example
 * const days = await searchDays(source, scope);
 */
export async function searchDays(source: SearchSource, scope: SearchScope): Reply<SearchDay[]> {
  const rows = await analytics(source, scope, "date", 1000);
  if (!rows.ok) return rows;
  const byDay = new Map(rows.value.map((row) => [row.keys?.[0], totalsOf(row)]));
  const days: SearchDay[] = [];
  const last = Date.parse(scope.to);
  for (let at = Date.parse(scope.from); at <= last; at += 86_400_000) {
    const day = new Date(at).toISOString().slice(0, 10);
    const found = byDay.get(day) ?? { clicks: 0, impressions: 0, ctr: 0, position: 0 };
    days.push({ day, ...found });
  }
  return ok(days);
}

/**
 * @name searchRows
 * @description The top values of one dimension by clicks.
 *
 * @example
 * const queries = await searchRows(source, scope, "query", 50);
 */
export async function searchRows(
  source: SearchSource,
  scope: SearchScope,
  dimension: "query" | "page" | "country" | "device",
  limit: number,
): Reply<SearchRow[]> {
  const rows = await analytics(source, scope, dimension, limit);
  if (!rows.ok) return rows;
  return ok(rows.value.map((row) => ({ value: row.keys?.[0] ?? "", ...totalsOf(row) })));
}

/**
 * @name searchSitemaps
 * @description The sitemaps submitted for the property, only those on the host itself.
 *
 * @example
 * const sitemaps = await searchSitemaps(source, scope);
 */
export async function searchSitemaps(
  source: SearchSource,
  scope: SearchScope,
): Reply<SearchSitemap[]> {
  const site = encodeURIComponent(scope.property.id);
  const found = await call(source, Sitemaps, `/webmasters/v3/sites/${site}/sitemaps`);
  if (!found.ok) return found;
  const bare = bareHost(scope.host);
  const own = (found.value.sitemap ?? []).filter(
    (entry) => URL.canParse(entry.path) && bareHost(new URL(entry.path).hostname) === bare,
  );
  return ok(
    own.map((entry) => ({
      url: entry.path,
      submittedAt: instant(entry.lastSubmitted),
      readAt: instant(entry.lastDownloaded),
      pending: entry.isPending ?? false,
      errors: Number(entry.errors ?? 0),
      warnings: Number(entry.warnings ?? 0),
      urls: (entry.contents ?? []).reduce((sum, part) => sum + Number(part.submitted ?? 0), 0),
    })),
  );
}

function verdictOf(verdict: string | undefined): SearchIndexPage["verdict"] {
  if (verdict === "PASS" || verdict === "PARTIAL") return "indexed";
  return verdict === "FAIL" || verdict === "NEUTRAL" ? "not-indexed" : "unknown";
}

/**
 * @name inspectPage
 * @description What Google's index holds for one address. A failed inspection is a row with its
 * `error`, so one page never hides the others.
 *
 * @example
 * const row = await inspectPage(source, property, "https://skriuw.com/");
 */
export async function inspectPage(
  source: SearchSource,
  property: SearchProperty,
  url: string,
): Promise<SearchIndexPage> {
  const found = await call(
    source,
    Inspection,
    "/v1/urlInspection/index:inspect",
    { inspectionUrl: url, siteUrl: property.id },
    inspectTimeoutMs,
  );
  const result = found.ok ? found.value.inspectionResult : null;
  const index = result?.indexStatusResult;
  return {
    path: new URL(url).pathname,
    url,
    verdict: verdictOf(index?.verdict),
    coverage: index?.coverageState ?? null,
    crawledAt: instant(index?.lastCrawlTime),
    fetchState: index?.pageFetchState ?? null,
    robotsState: index?.robotsTxtState ?? null,
    indexingState: index?.indexingState ?? null,
    googleCanonical: index?.googleCanonical ?? null,
    userCanonical: index?.userCanonical ?? null,
    richResults: (result?.richResultsResult?.detectedItems ?? []).flatMap((item) =>
      item.richResultType ? [item.richResultType] : [],
    ),
    inspectionUrl: result?.inspectionResultLink ?? null,
    error: found.ok ? null : found.error.message,
  };
}
