import type { Client, ProjectScope } from "@spoar/client";
import type {
  SearchConnection,
  SearchConsole,
  SearchDay,
  SearchIndexPage,
  SearchTotals,
  SeoAudit,
  SeoCategory,
  SeoCheck,
  SeoPage,
  SeoVerification,
} from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { ReadOptions } from "@/shared/query/read";

import type { ChartPoint } from "./components/series-chart";

export type SeoTab = "check" | "search";

export type SearchMetric = "clicks" | "impressions";

export type SeoFinding = Omit<SeoCheck, "found"> & {
  places: { path: Nullable<string>; found: string }[];
};

export const seoTabs = [
  { value: "check", label: "Site check" },
  { value: "search", label: "Search Console" },
] as const satisfies readonly { value: SeoTab; label: string }[];

export const categoryLabels = {
  indexing: "Indexing",
  content: "Content",
  sharing: "Sharing",
  structure: "Structure",
  delivery: "Delivery",
  security: "Security",
} as const satisfies { [Category in SeoCategory]: string };

export const statusLabels = {
  fail: "Failed",
  warn: "Warning",
  pass: "Passed",
} as const satisfies { [Status in SeoCheck["status"]]: string };

export const verdictLabels = {
  indexed: "Indexed",
  "not-indexed": "Not indexed",
  unknown: "Unknown",
} as const satisfies { [Verdict in SearchIndexPage["verdict"]]: string };

const engineNames = {
  google: "Google",
  bing: "Bing",
  yandex: "Yandex",
} as const satisfies { [Engine in SeoVerification["engine"]]: string };

const severity = { fail: 0, warn: 1, pass: 2 } as const;

/**
 * @name onDemand
 * @description Read options for the SEO reads. Each one requests the site or Google again, so it
 * runs when the page opens or on "Check again", never because the window got focus.
 *
 * @example
 * const audit = useReadOf(seoQuery(scope), onDemand);
 */
export const onDemand = {
  staleTime: Number.POSITIVE_INFINITY,
  refetchOnWindowFocus: false,
} satisfies ReadOptions;

/**
 * @name seoTab
 * @description The tab a URL segment names, or null for an unknown one.
 *
 * @example
 * seoTab(undefined); // "check"
 * seoTab("search"); // "search"
 */
export function seoTab(segment: string | undefined): Nullable<SeoTab> {
  if (segment === undefined) return "check";
  return segment === "search" ? "search" : null;
}

/**
 * @name seoPath
 * @description The URL of an SEO tab under a project.
 *
 * @example
 * seoPath("/projects/skriuw", "search"); // "/projects/skriuw/seo/search"
 */
export function seoPath(base: string, tab: SeoTab) {
  return tab === "check" ? `${base}/seo` : `${base}/seo/${tab}`;
}

export function seoQuery(scope: ProjectScope) {
  return { queryKey: scope.key("seo"), queryFn: () => scope.seo() };
}

export function searchConsoleQuery(scope: ProjectScope) {
  return { queryKey: scope.key("searchConsole"), queryFn: () => scope.searchConsole() };
}

export function searchIndexQuery(scope: ProjectScope) {
  return { queryKey: scope.key("searchIndex"), queryFn: () => scope.searchIndex() };
}

export function googleQuery(client: Client<ProjectID>) {
  return { queryKey: ["spoar", null, "google"], queryFn: () => client.google.status() };
}

/**
 * @name disconnectedText
 * @description What the Search Console tab says when it has no numbers: how the last Google
 * sign-in ended, or what is missing and who can add it. `connection` is null while it loads or
 * for anyone but the owner.
 *
 * @example
 * disconnectedText(data, null, null).title; // "Search Console is not connected"
 */
export function disconnectedText(
  data: Pick<SearchConsole["data"], "state" | "account">,
  connection: Nullable<SearchConnection["data"]>,
  outcome: Nullable<string>,
) {
  if (data.state === "no-property") {
    return {
      title: "No Search Console property",
      description: data.account
        ? "Google does not show the API a property for this domain. Add the account below as a user of the property in Search Console."
        : "The connected Google account has no verified property for this domain. Add the site in Search Console, or connect another account.",
    };
  }
  const title = "Search Console is not connected";
  if (!connection) {
    return { title, description: "The owner of this dashboard can connect a Google account here." };
  }
  if (!connection.canConnect) {
    return {
      title,
      description:
        "The API has no Google sign-in yet. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET on the API once, then connect your account here.",
    };
  }
  if (outcome === "cancelled") {
    return { title, description: "You cancelled the Google sign-in. Nothing was connected." };
  }
  if (outcome === "failed") {
    return {
      title: "Google was not connected",
      description:
        "The sign-in did not finish. Try again and allow read access to Search Console on Google's page.",
    };
  }
  return {
    title,
    description:
      "Connect the Google account you use for Search Console to see clicks, queries and index status. Spoar only gets read access, and one account serves every project.",
  };
}

/**
 * @name openFindings
 * @description The checks that did not pass, one per check with every place it was found, failures
 * first and then by how many places they touch. A check that fails on one page and warns on
 * another counts as failed.
 *
 * @example
 * openFindings(audit.data)[0]?.places.length;
 */
export function openFindings(audit: SeoAudit["data"]): SeoFinding[] {
  const findings = new Map<string, SeoFinding>();

  function add(check: SeoCheck, path: Nullable<string>) {
    if (check.status === "pass") return;
    const { found, ...rest } = check;
    const known = findings.get(check.id);
    if (!known) {
      findings.set(check.id, { ...rest, places: [{ path, found }] });
      return;
    }
    known.places.push({ path, found });
    if (severity[check.status] < severity[known.status]) {
      known.status = check.status;
      known.fix = check.fix;
    }
  }

  for (const check of audit.site) add(check, null);
  for (const page of audit.pages) for (const check of page.checks) add(check, page.path);
  return [...findings.values()].sort(
    (left, right) =>
      severity[left.status] - severity[right.status] || right.places.length - left.places.length,
  );
}

/**
 * @name bySeverity
 * @description Checks with failures first, then warnings, then the ones that passed.
 *
 * @example
 * bySeverity(page.checks)[0]?.status; // "fail"
 */
export function bySeverity(checks: readonly SeoCheck[]): SeoCheck[] {
  return checks.toSorted((left, right) => severity[left.status] - severity[right.status]);
}

/**
 * @name openCount
 * @description How many of a page's checks did not pass.
 *
 * @example
 * openCount(page); // 3
 */
export function openCount(page: SeoPage) {
  return page.checks.filter((check) => check.status !== "pass").length;
}

/**
 * @name verificationText
 * @description Whether a search engine's verification code was found, in words.
 *
 * @example
 * verificationText({ engine: "google", found: ["dns"] }); // "Google: verification code in DNS"
 */
export function verificationText({ engine, found }: SeoVerification) {
  const places = found.map((place) => (place === "dns" ? "DNS" : "a meta tag"));
  const name = engineNames[engine];
  return places.length > 0
    ? `${name}: verification code in ${places.join(" and ")}`
    : `${name}: no verification code found`;
}

/**
 * @name searchPoints
 * @description One Search Console number per day as chart points.
 *
 * @example
 * searchPoints(search.days, "clicks");
 */
export function searchPoints(days: readonly SearchDay[], metric: SearchMetric): ChartPoint[] {
  return days.map((entry) => ({ bucket: `${entry.day}T00:00:00.000Z`, value: entry[metric] }));
}

/**
 * @name searchChange
 * @description The relative change of one total against the period before, or null without one to
 * compare with.
 *
 * @example
 * searchChange(search, "clicks"); // 0.292
 */
export function searchChange(
  search: Pick<SearchConsole["data"], "totals" | "previous">,
  metric: keyof SearchTotals,
): Nullable<number> {
  const now = search.totals?.[metric] ?? 0;
  const before = search.previous?.[metric] ?? 0;
  return now > 0 && before > 0 ? (now - before) / before : null;
}

/**
 * @name formatPosition
 * @description An average position with one decimal, or a dash without impressions.
 *
 * @example
 * formatPosition({ clicks: 1, impressions: 20, ctr: 0.05, position: 7.3 }); // "7.3"
 */
export function formatPosition(totals: SearchTotals) {
  return totals.impressions === 0 ? "–" : totals.position.toFixed(1);
}

/**
 * @name pathOf
 * @description The path and query of an address on the project's site, for a table cell.
 *
 * @example
 * pathOf("https://skriuw.com/docs?x=1"); // "/docs?x=1"
 */
export function pathOf(address: string) {
  if (!URL.canParse(address)) return address;
  const url = new URL(address);
  return `${url.pathname}${url.search}`;
}

function googleState(state: string) {
  return state.toLowerCase().replaceAll("_", " ");
}

/**
 * @name indexNote
 * @description Why Google did not index a page as sent: its own coverage text, then a fetch,
 * robots or indexing state that is not fine, and a canonical Google replaced.
 *
 * @example
 * indexNote(page); // "Submitted and indexed"
 */
export function indexNote(page: SearchIndexPage) {
  if (page.error) return page.error;
  const states = [
    page.fetchState === "SUCCESSFUL" ? null : page.fetchState,
    page.robotsState === "ALLOWED" ? null : page.robotsState,
    page.indexingState === "INDEXING_ALLOWED" ? null : page.indexingState,
  ].flatMap((state) => (state && !state.endsWith("_UNSPECIFIED") ? [googleState(state)] : []));
  const moved =
    page.googleCanonical && page.googleCanonical !== page.url
      ? [`Google's canonical is ${page.googleCanonical}`]
      : [];
  return [page.coverage, ...states, ...moved].filter(Boolean).join(", ") || "No answer from Google";
}
