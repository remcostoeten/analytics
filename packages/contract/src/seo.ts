import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { Count, Day, dataOf, Milliseconds, nullable, oneOf, Ratio, Timestamp } from "./schema";
import seoAudit from "../fixtures/SeoAudit/valid/two-pages.json";
import searchConsole from "../fixtures/SearchConsole/valid/connected.json";
import connectSearchConsole from "../fixtures/ConnectSearchConsole/valid/dashboard.json";
import searchConnection from "../fixtures/SearchConnection/valid/account.json";
import searchConsoleSignIn from "../fixtures/SearchConsoleSignIn/valid/google.json";
import searchIndex from "../fixtures/SearchIndex/valid/two-pages.json";

export const SeoStatus = oneOf(["pass", "warn", "fail"], {
  description:
    "`fail` keeps a page out of search or breaks it, `warn` goes against a best practice, `pass` is fine.",
});
export type SeoStatus = Static<typeof SeoStatus>;

export const SeoCategory = oneOf(
  ["indexing", "content", "sharing", "structure", "delivery", "security"],
  { description: "The part of the site the check is about." },
);
export type SeoCategory = Static<typeof SeoCategory>;

export const SeoCheck = Type.Object({
  id: Type.String({ minLength: 1, description: "A stable name for the check, such as `title`." }),
  category: SeoCategory,
  status: SeoStatus,
  label: Type.String({ description: "What the check looks at." }),
  found: Type.String({ description: "What the check found." }),
  fix: nullable(Type.String({ description: "What to change; null when the check passes." })),
});
export type SeoCheck = Static<typeof SeoCheck>;

export const SeoPage = Type.Object({
  path: Type.String({ description: "The path that was requested." }),
  url: Type.String({ description: "The address after redirects." }),
  status: nullable(Type.Integer({ description: "The HTTP status; null when nothing answered." })),
  visitors: nullable(
    Type.Integer({
      minimum: 0,
      description: "Human visitors in the last 30 days; null for a page taken from the sitemap.",
    }),
  ),
  inSitemap: nullable(
    Type.Boolean({
      description: "Null without a sitemap, or when the sitemap was too large to read whole.",
    }),
  ),
  indexable: Type.Boolean({
    description:
      "Whether the status, robots rules and canonical allow a search engine to index it.",
  }),
  title: nullable(Type.String()),
  description: nullable(Type.String()),
  canonical: nullable(Type.String()),
  structuredData: Type.Array(Type.String(), {
    description: "The schema.org types in the page's JSON-LD.",
  }),
  words: Count,
  responseMs: nullable(Milliseconds),
  bytes: nullable(Count),
  checks: Type.Array(SeoCheck),
});
export type SeoPage = Static<typeof SeoPage>;

export const SeoVerification = Type.Object({
  engine: oneOf(["google", "bing", "yandex"]),
  found: Type.Array(oneOf(["meta", "dns"]), {
    description:
      "Where a verification code was found: a meta tag on the home page or a DNS TXT record. Empty when neither has one, which does not rule out verification by file or through another account.",
  }),
});
export type SeoVerification = Static<typeof SeoVerification>;

export const SeoAudit = Type.Object(
  dataOf(
    Type.Object({
      origin: Type.String({ description: "The origin that was checked, after redirects." }),
      checkedAt: Timestamp,
      summary: Type.Object(
        { pass: Count, warn: Count, fail: Count },
        { description: "Site and page checks counted by status." },
      ),
      verification: Type.Array(SeoVerification),
      sitemap: nullable(
        Type.Object({
          url: Type.String(),
          urls: Type.Object({
            count: Count,
            complete: Type.Boolean({
              description: "False when only part of the sitemap was read.",
            }),
          }),
        }),
      ),
      site: Type.Array(SeoCheck),
      pages: Type.Array(SeoPage),
    }),
  ).properties,
  { examples: [seoAudit] },
);
export type SeoAudit = Static<typeof SeoAudit>;

export const SearchConsoleState = oneOf(["connected", "not-configured", "no-property"], {
  description:
    "`not-configured` when no Google account is connected and the API has no credentials, `no-property` when the credentials cannot read a Search Console property that covers the project's domain.",
});
export type SearchConsoleState = Static<typeof SearchConsoleState>;

export const SearchTotals = Type.Object({
  clicks: Count,
  impressions: Count,
  ctr: Ratio,
  position: Type.Number({
    minimum: 0,
    description: "The average position, where 1 is the top; 0 without impressions.",
  }),
});
export type SearchTotals = Static<typeof SearchTotals>;

export const SearchRow = Type.Object({ value: Type.String(), ...SearchTotals.properties });
export type SearchRow = Static<typeof SearchRow>;

export const SearchDay = Type.Object({ day: Day, ...SearchTotals.properties });
export type SearchDay = Static<typeof SearchDay>;

export const SearchSitemap = Type.Object({
  url: Type.String(),
  submittedAt: nullable(Timestamp),
  readAt: nullable(Timestamp),
  pending: Type.Boolean(),
  errors: Count,
  warnings: Count,
  urls: Count,
});
export type SearchSitemap = Static<typeof SearchSitemap>;

export const SearchProperty = Type.Object({
  id: Type.String({ description: "Such as `sc-domain:example.com` or `https://example.com/`." }),
  permission: Type.String({ description: "Such as `siteFullUser`." }),
  filtered: Type.Boolean({
    description: "True for a domain property, whose numbers are narrowed to the project's host.",
  }),
});
export type SearchProperty = Static<typeof SearchProperty>;

const connection = {
  state: SearchConsoleState,
  account: nullable(
    Type.String({
      description: "The service account to add as a user in Search Console; null without one.",
    }),
  ),
  property: nullable(SearchProperty),
};

export const SearchConsole = Type.Object(
  dataOf(
    Type.Object({
      ...connection,
      range: Type.Object(
        { from: Day, to: Day },
        { description: "Days in Pacific time, both included. Google publishes days late." },
      ),
      totals: nullable(SearchTotals),
      previous: nullable(SearchTotals),
      days: Type.Array(SearchDay),
      queries: Type.Array(SearchRow),
      pages: Type.Array(SearchRow),
      countries: Type.Array(SearchRow, {
        description: "`value` is a two-letter code, empty when Google does not know the country.",
      }),
      devices: Type.Array(SearchRow, {
        description: "`value` is `desktop`, `mobile` or `tablet`.",
      }),
      sitemaps: Type.Array(SearchSitemap),
    }),
  ).properties,
  { examples: [searchConsole] },
);
export type SearchConsole = Static<typeof SearchConsole>;

export const SearchIndexPage = Type.Object({
  path: Type.String(),
  url: Type.String(),
  verdict: oneOf(["indexed", "not-indexed", "unknown"], {
    description: "`unknown` when Google gave no verdict or the inspection failed.",
  }),
  coverage: nullable(
    Type.String({ description: "Google's own wording, such as `Submitted and indexed`." }),
  ),
  crawledAt: nullable(Timestamp),
  fetchState: nullable(Type.String()),
  robotsState: nullable(Type.String()),
  indexingState: nullable(Type.String()),
  googleCanonical: nullable(Type.String()),
  userCanonical: nullable(Type.String()),
  richResults: Type.Array(Type.String()),
  inspectionUrl: nullable(Type.String({ description: "The same inspection in Search Console." })),
  error: nullable(Type.String()),
});
export type SearchIndexPage = Static<typeof SearchIndexPage>;

export const SearchIndex = Type.Object(
  dataOf(Type.Object({ ...connection, pages: Type.Array(SearchIndexPage) })).properties,
  { examples: [searchIndex] },
);
export type SearchIndex = Static<typeof SearchIndex>;

export const SearchConnection = Type.Object(
  dataOf(
    Type.Object({
      source: nullable(
        oneOf(["account", "credentials"], {
          description:
            "`account` for a Google account connected in the dashboard, `credentials` for `GOOGLE_SEARCH_CREDENTIALS` on the API; null when Search Console is not connected.",
        }),
      ),
      connectedAt: nullable(Timestamp),
      canConnect: Type.Boolean({
        description:
          "Whether a Google account can be connected: the API has `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, and no `GOOGLE_SEARCH_CREDENTIALS`.",
      }),
    }),
  ).properties,
  { examples: [searchConnection] },
);
export type SearchConnection = Static<typeof SearchConnection>;

export const ConnectSearchConsole = Type.Object(
  {
    returnTo: Type.String({
      format: "uri",
      maxLength: 2048,
      description:
        "The dashboard address to return to. Its origin must be in `DASHBOARD_ORIGIN`. The answer is added as `google=connected`, `google=cancelled` or `google=failed`.",
    }),
  },
  { examples: [connectSearchConsole] },
);
export type ConnectSearchConsole = Static<typeof ConnectSearchConsole>;

export const SearchConsoleSignIn = Type.Object(
  dataOf(
    Type.Object({
      url: Type.String({
        format: "uri",
        description: "Google's consent page. Open it in the same browser within 10 minutes.",
      }),
    }),
  ).properties,
  { examples: [searchConsoleSignIn] },
);
export type SearchConsoleSignIn = Static<typeof SearchConsoleSignIn>;
