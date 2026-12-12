import type { SeoAudit, SeoCheck, SeoPage, SeoVerification } from "@spoar/contract";
import { request } from "@spoar/shared/http";
import type { Fetcher } from "@spoar/shared/http";
import { err, ok } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";
import { Type } from "@sinclair/typebox";
import { Value } from "@sinclair/typebox/value";

import { bareHost, parentHosts } from "./host";
import { checkPage, pageKey, seoCheck, unansweredPage } from "./page-checks";
import type { PageTarget } from "./page-checks";
import { parseHtml, parseSitemap } from "./parse-html";
import { parseRobots } from "./robots";
import type { RobotsRules } from "./robots";
import { siteFetcher } from "./site-fetcher";
import type { Fetched, Page, SiteFetcher } from "./site-fetcher";

export type VisitedPage = { path: string; visitors: number };

export type AuditInput = {
  host: string;
  visited: VisitedPage[];
  send: Fetcher;
  clock: () => Date;
};

type Sitemap = { url: string; pages: string[]; complete: boolean };

const maxPages = 20;
const maxChildSitemaps = 3;
const concurrency = 5;
// Workers on the free plan may send 50 requests per call; the rest is left for the database and DNS.
const requestBudget = 40;
const missingPath = "/spoar-check-this-page-does-not-exist";
const metaNames = {
  google: "google-site-verification",
  bing: "msvalidate.01",
  yandex: "yandex-verification",
} as const;
const dnsPrefixes = {
  google: "google-site-verification=",
  yandex: "yandex-verification:",
} as const;

const DnsAnswer = Type.Object({
  Answer: Type.Optional(Type.Array(Type.Object({ data: Type.String() }))),
});

async function inBatches<Item, Output>(items: Item[], run: (item: Item) => Promise<Output>) {
  const output: Output[] = [];
  for (let index = 0; index < items.length; index += concurrency) {
    output.push(...(await Promise.all(items.slice(index, index + concurrency).map(run))));
  }
  return output;
}

async function txtRecords(host: string, send: Fetcher): Promise<string[]> {
  const found = await Promise.all(
    parentHosts(host)
      .slice(-3)
      .map((name) =>
        request({
          method: "GET",
          url: "https://cloudflare-dns.com/dns-query",
          query: { name, type: "TXT" },
          headers: { accept: "application/dns-json" },
          timeoutMs: 4_000,
          fetch: send,
          parse: (body) => (Value.Check(DnsAnswer, body) ? ok(body) : err("expected a DNS answer")),
        }),
      ),
  );
  return found.flatMap((answer) =>
    answer.ok
      ? (answer.value.body.Answer ?? []).map((record) => record.data.replaceAll('"', ""))
      : [],
  );
}

function verifications(meta: Map<string, string>, records: string[]): SeoVerification[] {
  function inDns(prefix: string) {
    return records.some((record) => record.startsWith(prefix));
  }

  return [
    {
      engine: "google",
      found: [
        ...(meta.has(metaNames.google) ? (["meta"] as const) : []),
        ...(inDns(dnsPrefixes.google) ? (["dns"] as const) : []),
      ],
    },
    { engine: "bing", found: meta.has(metaNames.bing) ? ["meta"] : [] },
    {
      engine: "yandex",
      found: [
        ...(meta.has(metaNames.yandex) ? (["meta"] as const) : []),
        ...(inDns(dnsPrefixes.yandex) ? (["dns"] as const) : []),
      ],
    },
  ];
}

function hostOf(address: string) {
  return URL.canParse(address) ? bareHost(new URL(address).hostname) : null;
}

async function readSitemap(
  site: SiteFetcher,
  origin: string,
  listed: string[],
): Promise<Nullable<Sitemap>> {
  const candidates = listed.length > 0 ? listed : [`${origin}/sitemap.xml`];
  const own = bareHost(new URL(origin).hostname);
  const sitemap: Sitemap = { url: "", pages: [], complete: true };
  const queue = candidates.filter((address) => hostOf(address) === own);
  let children = 0;
  for (let address = queue.shift(); address !== undefined; address = queue.shift()) {
    const answer = await site.get(address);
    const parsed =
      answer.answered && answer.status === 200 && !address.endsWith(".gz")
        ? parseSitemap(answer.body)
        : null;
    if (!parsed?.valid) {
      sitemap.complete = false;
      continue;
    }
    sitemap.url ||= address;
    sitemap.pages.push(...parsed.pages);
    for (const child of parsed.children) {
      if (children < maxChildSitemaps && hostOf(child) === own) {
        children += 1;
        queue.push(child);
      } else sitemap.complete = false;
    }
  }
  return sitemap.url ? sitemap : null;
}

function pickTargets(
  origin: string,
  visited: VisitedPage[],
  sitemap: Nullable<Sitemap>,
): PageTarget[] {
  const host = bareHost(new URL(origin).hostname);
  const listed = new Set((sitemap?.pages ?? []).map(pageKey));
  const targets = new Map<string, PageTarget>();

  function add(path: string, visitors: Nullable<number>) {
    if (!path.startsWith("/") || path.startsWith("//") || targets.size >= maxPages) return;
    const key = pageKey(`${origin}${path}`);
    if (targets.has(key)) return;
    const inSitemap = listed.has(key) ? true : sitemap?.complete ? false : null;
    targets.set(key, { path, visitors, inSitemap });
  }

  add("/", visited.find((page) => page.path === "/")?.visitors ?? null);
  for (const page of visited) add(page.path, page.visitors);
  for (const address of sitemap?.pages ?? []) {
    if (!URL.canParse(address)) continue;
    const url = new URL(address);
    if (bareHost(url.hostname) === host) add(`${url.pathname}${url.search}`, null);
  }
  return [...targets.values()];
}

function robotsChecks(answer: Fetched, robots: RobotsRules): SeoCheck[] {
  const status = answer.answered ? answer.status : null;
  const broken = status === null || status >= 500;
  const present = status === 200;
  return [
    seoCheck(
      "robots-txt",
      "indexing",
      "robots.txt",
      broken ? "fail" : !present ? "warn" : robots.allows("/") ? "pass" : "fail",
      broken
        ? "It does not load"
        : !present
          ? `Answers ${status}`
          : robots.allows("/")
            ? "Present, and the home page may be crawled"
            : "It blocks the home page for Googlebot",
      broken
        ? "Make /robots.txt answer. Google may stop crawling while it returns a server error."
        : present
          ? "Remove the rule that disallows /."
          : "Add /robots.txt with the address of the sitemap.",
    ),
  ];
}

function sitemapChecks(
  sitemap: Nullable<Sitemap>,
  robots: RobotsRules,
  pages: SeoPage[],
): SeoCheck[] {
  const presence = seoCheck(
    "sitemap",
    "indexing",
    "Sitemap",
    !sitemap ? "warn" : robots.sitemaps.length > 0 ? "pass" : "warn",
    sitemap
      ? `${sitemap.pages.length}${sitemap.complete ? "" : "+"} addresses in ${sitemap.url}`
      : "No valid sitemap found",
    sitemap
      ? `Add "Sitemap: ${sitemap.url}" to robots.txt, so every search engine finds it.`
      : "Publish /sitemap.xml with every page that should show up in search.",
  );
  if (!sitemap?.complete) return [presence];
  const missing = pages.filter(
    (page) => page.indexable && page.title !== null && page.inSitemap === false,
  );
  return [
    presence,
    seoCheck(
      "sitemap-coverage",
      "indexing",
      "Visited pages in the sitemap",
      missing.length === 0 ? "pass" : "warn",
      missing.length === 0
        ? "Every checked page is listed"
        : `Not listed: ${missing.map((page) => page.path).join(", ")}`,
      "Add these pages to the sitemap, or set noindex when they should stay out of search.",
    ),
  ];
}

function duplicateCheck(id: "title" | "description", pages: SeoPage[]): SeoCheck {
  const label = id === "title" ? "titles" : "descriptions";
  const paths = new Map<string, string[]>();
  for (const page of pages) {
    const value = page[id];
    if (value && page.indexable) paths.set(value, [...(paths.get(value) ?? []), page.path]);
  }
  const shared = [...paths.values()].filter((entry) => entry.length > 1);
  return seoCheck(
    `duplicate-${id}`,
    "content",
    `Unique ${label}`,
    shared.length === 0 ? "pass" : "warn",
    shared.length === 0
      ? "No duplicates among the checked pages"
      : `Shared by ${shared.map((entry) => entry.join(" and ")).join("; ")}`,
    `Give each page its own ${id}.`,
  );
}

function secureChecks(home: Page, plain: Fetched): SeoCheck[] {
  const upgraded = plain.answered && (plain.offsite ?? plain.url).startsWith("https://");
  const hsts = home.headers.get("strict-transport-security");
  const nosniff = home.headers.get("x-content-type-options");
  return [
    seoCheck(
      "http-redirect",
      "security",
      "HTTP redirects to HTTPS",
      upgraded || !plain.answered ? "pass" : "fail",
      upgraded
        ? "http:// redirects to https://"
        : plain.answered
          ? "http:// serves the page without a redirect"
          : "http:// does not answer",
      "Redirect every http:// address to https:// with a 301 or 308.",
    ),
    seoCheck(
      "hsts",
      "security",
      "Strict-Transport-Security",
      hsts ? "pass" : "warn",
      hsts ?? "Header not set",
      "Send Strict-Transport-Security, such as max-age=31536000.",
    ),
    seoCheck(
      "nosniff",
      "security",
      "X-Content-Type-Options",
      nosniff ? "pass" : "warn",
      nosniff ?? "Header not set",
      "Send X-Content-Type-Options: nosniff.",
    ),
  ];
}

function otherHostCheck(home: Page, other: Fetched, address: string): SeoCheck {
  const same = other.answered && new URL(other.url).host === new URL(home.url).host;
  const label = "One address for the site";
  const fix = `Redirect ${address} to ${new URL(home.url).origin} with a 301 or 308.`;
  if (!other.answered) {
    return seoCheck("one-host", "indexing", label, "pass", `${address} does not answer`, fix);
  }
  return seoCheck(
    "one-host",
    "indexing",
    label,
    same || other.offsite || other.status >= 400 ? "pass" : "warn",
    same ? `${address} redirects to it` : `${address} answers ${other.status}`,
    fix,
  );
}

function notFoundCheck(answer: Fetched): SeoCheck {
  const status = answer.answered ? answer.status : null;
  const right = status === 404 || status === 410;
  return seoCheck(
    "not-found",
    "indexing",
    "Missing pages answer 404",
    right ? "pass" : status === 200 ? "fail" : "warn",
    status === null ? "No answer" : `An address that does not exist answers ${status}`,
    "Answer 404 for addresses that do not exist, so search engines do not index them.",
  );
}

function summarize(checks: SeoCheck[]) {
  const summary = { pass: 0, warn: 0, fail: 0 };
  for (const check of checks) summary[check.status] += 1;
  return summary;
}

function unreachable(host: string, found: string, clock: () => Date): SeoAudit {
  const site = [
    seoCheck(
      "home",
      "delivery",
      "Home page answers",
      "fail",
      found,
      "Check the project's domain, and that the site answers requests from the API.",
    ),
  ];
  return {
    data: {
      origin: `https://${host}`,
      checkedAt: clock().toISOString(),
      summary: summarize(site),
      verification: [],
      sitemap: null,
      site,
      pages: [],
    },
  };
}

/**
 * @name auditSite
 * @description Checks a site live: the home page, `robots.txt`, the sitemap, the answer for a
 * missing page, redirects between `http`, `https` and `www.`, and up to 20 pages, first the most
 * visited ones and then pages from the sitemap. Nothing is stored. When the home page does not
 * answer, the audit holds that one failed check.
 *
 * @example
 * const audit = await auditSite({ host: "skriuw.com", visited: [], send: fetch, clock: () => new Date() });
 */
export async function auditSite({ host, visited, send, clock }: AuditInput): Promise<SeoAudit> {
  const site = siteFetcher({ host, send, clock, budget: requestBudget });
  const home = await site.get(`https://${host}/`);
  if (!home.answered) return unreachable(host, `No answer: ${home.reason}`, clock);
  if (home.offsite) return unreachable(host, `Redirects to ${home.offsite}`, clock);
  if (home.status !== 200) return unreachable(host, `Answers ${home.status}`, clock);

  const origin = new URL(home.url).origin;
  const finalHost = new URL(home.url).hostname;
  const bare = bareHost(finalHost);
  const other = finalHost === bare ? `www.${bare}` : bare;
  // www. is only expected on a main domain, not on a subdomain such as docs.example.com.
  const hasOther = finalHost !== bare || bare.split(".").length === 2;
  const [robotsAnswer, plain, missing, otherAnswer, records] = await Promise.all([
    site.get(`${origin}/robots.txt`),
    site.get(`http://${finalHost}/`),
    site.get(`${origin}${missingPath}`),
    hasOther ? site.get(`https://${other}/`) : null,
    txtRecords(host, send),
  ]);
  const robots = parseRobots(
    robotsAnswer.answered && robotsAnswer.status === 200 ? robotsAnswer.body : "",
  );
  const sitemap = await readSitemap(site, origin, robots.sitemaps);
  const facts = parseHtml(home.body);
  const icon = facts.hasIcon ? null : await site.get(`${origin}/favicon.ico`);
  const hasIcon = facts.hasIcon || (icon?.answered === true && icon.status === 200);

  const targets = pickTargets(origin, visited, sitemap);
  const rest = targets.filter((target) => target.path !== "/").slice(0, site.remaining());
  const homeTarget = targets.find((target) => target.path === "/") ?? {
    path: "/",
    visitors: null,
    inSitemap: null,
  };
  const pages = [
    checkPage({ ...home, redirected: false }, homeTarget, robots),
    ...(await inBatches(rest, async (target) => {
      const url = `${origin}${target.path}`;
      const answer = await site.get(url);
      return answer.answered
        ? checkPage(answer, target, robots)
        : unansweredPage(url, target, answer.reason);
    })),
  ];

  const checks = [
    seoCheck("home", "delivery", "Home page answers", "pass", `${home.url} answers 200`, ""),
    ...robotsChecks(robotsAnswer, robots),
    ...sitemapChecks(sitemap, robots, pages),
    notFoundCheck(missing),
    ...(otherAnswer ? [otherHostCheck(home, otherAnswer, `https://${other}`)] : []),
    duplicateCheck("title", pages),
    duplicateCheck("description", pages),
    seoCheck(
      "favicon",
      "sharing",
      "Favicon",
      hasIcon ? "pass" : "warn",
      hasIcon ? "Present" : "No icon link and no /favicon.ico",
      "Add a favicon; Google shows it next to search results.",
    ),
    ...secureChecks(home, plain),
  ];
  return {
    data: {
      origin,
      checkedAt: clock().toISOString(),
      summary: summarize([...checks, ...pages.flatMap((page) => page.checks)]),
      verification: verifications(facts.meta, records),
      sitemap: sitemap
        ? { url: sitemap.url, urls: { count: sitemap.pages.length, complete: sitemap.complete } }
        : null,
      site: checks,
      pages,
    },
  };
}
