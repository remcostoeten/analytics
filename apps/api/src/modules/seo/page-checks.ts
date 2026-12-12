import type { SeoCategory, SeoCheck, SeoPage, SeoStatus } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { bareHost } from "./host";
import { parseHtml } from "./parse-html";
import type { HtmlFacts } from "./parse-html";
import type { RobotsRules } from "./robots";
import type { Page } from "./site-fetcher";
import { readStructuredData } from "./structured-data";

export type PageTarget = {
  path: string;
  visitors: Nullable<number>;
  inSitemap: Nullable<boolean>;
};

const titleLength = { min: 10, max: 60 };
const descriptionLength = { min: 50, max: 160 };
const minWords = 50;
// The thresholds web.dev uses for time to first byte.
const slowMs = 800;
const verySlowMs = 1_800;

/**
 * @name seoCheck
 * @description Builds one check; `fix` is dropped when the check passes.
 *
 * @example
 * seoCheck("title", "content", "Title", "fail", "No title", "Add a title element.");
 */
export function seoCheck(
  id: string,
  category: SeoCategory,
  label: string,
  status: SeoStatus,
  found: string,
  fix: string,
): SeoCheck {
  return { id, category, status, label, found, fix: status === "pass" ? null : fix };
}

function samePage(left: string, right: string): boolean {
  return pageKey(left) === pageKey(right);
}

/**
 * @name pageKey
 * @description An address without its fragment and trailing slash, to compare pages by.
 *
 * @example
 * pageKey("https://skriuw.com/a/#top"); // "https://skriuw.com/a"
 */
export function pageKey(address: string): string {
  if (!URL.canParse(address)) return address;
  const url = new URL(address);
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}${url.search}`;
}

function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

function statusCheck(page: Page, target: PageTarget): SeoCheck {
  const required = target.path === "/" || target.inSitemap === true;
  const good = page.status === 200;
  const found = page.offsite
    ? `Redirects to ${page.offsite}`
    : page.redirected
      ? `Answers ${page.status} after a redirect to ${page.url}`
      : `Answers ${page.status}`;
  if (page.offsite) {
    return seoCheck(
      "status",
      "indexing",
      "Page answers",
      required ? "fail" : "pass",
      found,
      "The address leaves this site. Remove it from the sitemap, or correct the project's domain.",
    );
  }
  const redirectListed = good && page.redirected && target.inSitemap === true;
  return seoCheck(
    "status",
    "indexing",
    "Page answers",
    good && !redirectListed ? "pass" : good || !required ? "warn" : "fail",
    found,
    good
      ? "List the final address in the sitemap instead of the redirect."
      : "Restore the page, or redirect it to the closest page that exists.",
  );
}

function robotsDirectives(page: Page, facts: HtmlFacts) {
  return [
    facts.meta.get("robots"),
    facts.meta.get("googlebot"),
    page.headers.get("x-robots-tag") ?? undefined,
  ]
    .filter((value) => value !== undefined)
    .join(", ")
    .toLowerCase();
}

function canonicalCheck(page: Page, facts: HtmlFacts, canonical: Nullable<string>): SeoCheck {
  const fix = `Add <link rel="canonical" href="${page.url}"> to the head.`;
  function make(status: SeoStatus, found: string, advice = fix) {
    return seoCheck("canonical", "indexing", "Canonical address", status, found, advice);
  }
  if (!facts.canonical) return make("warn", "No canonical link");
  if (!canonical) return make("fail", `${facts.canonical} is not a valid address`);
  if (samePage(canonical, page.url)) return make("pass", canonical);
  if (bareHost(new URL(canonical).hostname) !== bareHost(new URL(page.url).hostname)) {
    return make("fail", `Points to another site: ${canonical}`);
  }
  return make(
    "warn",
    `Points to ${canonical}`,
    "Search engines index the canonical address instead of this page. Point it at this page unless that is what you want.",
  );
}

function lengthCheck(
  id: "title" | "description",
  value: Nullable<string>,
  range: { min: number; max: number },
): SeoCheck {
  const label = id === "title" ? "Title" : "Meta description";
  const advice = `Write a ${label.toLowerCase()} of ${range.min} to ${range.max} characters that is specific to this page.`;
  if (!value) {
    return seoCheck(
      id,
      "content",
      label,
      id === "title" ? "fail" : "warn",
      `No ${label.toLowerCase()}`,
      advice,
    );
  }
  const length = Array.from(value).length;
  const fits = length >= range.min && length <= range.max;
  return seoCheck(id, "content", label, fits ? "pass" : "warn", `${length} characters`, advice);
}

function headingChecks(headings: number[]): SeoCheck[] {
  const tops = headings.filter((level) => level === 1).length;
  const skipped = headings.findIndex((level, index) => {
    const before = headings[index - 1];
    return before !== undefined && level > before + 1;
  });
  return [
    seoCheck(
      "h1",
      "content",
      "Main heading",
      tops === 1 ? "pass" : "warn",
      tops === 0 ? "No h1" : plural(tops, "h1", "h1 elements"),
      "Use one h1 that names the subject of the page.",
    ),
    seoCheck(
      "heading-order",
      "structure",
      "Heading order",
      skipped < 0 ? "pass" : "warn",
      skipped < 0
        ? plural(headings.length, "heading", "headings")
        : `h${headings[skipped - 1]} is followed by h${headings[skipped]}`,
      "Do not skip heading levels on the way down.",
    ),
  ];
}

function imageChecks({ total, withoutAlt, withoutSize }: HtmlFacts["images"]): SeoCheck[] {
  const all = plural(total, "image", "images");
  return [
    seoCheck(
      "image-alt",
      "content",
      "Image alt text",
      withoutAlt === 0 ? "pass" : "warn",
      withoutAlt === 0 ? all : `${withoutAlt} of ${all} without alt`,
      'Describe each image in alt, or use alt="" for decoration.',
    ),
    seoCheck(
      "image-size",
      "structure",
      "Image dimensions",
      withoutSize === 0 ? "pass" : "warn",
      withoutSize === 0 ? all : `${withoutSize} of ${all} without width and height`,
      "Set width and height, so the page does not shift while images load.",
    ),
  ];
}

function sharingCheck(facts: HtmlFacts): SeoCheck {
  const missing = ["og:title", "og:description", "og:image"].filter(
    (name) => !facts.meta.has(name),
  );
  return seoCheck(
    "open-graph",
    "sharing",
    "Link preview",
    missing.length === 0 ? "pass" : "warn",
    missing.length === 0 ? "Title, description and image set" : `Missing ${missing.join(", ")}`,
    "Add the missing Open Graph tags, so shared links show a preview.",
  );
}

function structuredCheck(types: string[], broken: number): SeoCheck {
  const found =
    broken > 0
      ? `${plural(broken, "JSON-LD block is", "JSON-LD blocks are")} not valid JSON`
      : types.length > 0
        ? types.join(", ")
        : "No JSON-LD";
  return seoCheck(
    "structured-data",
    "structure",
    "Structured data",
    broken > 0 ? "fail" : types.length > 0 ? "pass" : "warn",
    found,
    broken > 0
      ? "Correct the JSON; search engines ignore a block they cannot read."
      : "Add JSON-LD that describes the page, such as WebSite, Article or Product.",
  );
}

function htmlChecks(page: Page, facts: HtmlFacts): SeoCheck[] {
  const viewport = facts.meta.get("viewport");
  const description = facts.meta.get("description") ?? null;
  return [
    lengthCheck("title", facts.title, titleLength),
    lengthCheck("description", description, descriptionLength),
    ...headingChecks(facts.headings),
    seoCheck(
      "text",
      "content",
      "Text in the HTML",
      facts.words >= minWords ? "pass" : "warn",
      plural(facts.words, "word", "words"),
      "Render the text on the server. Crawlers that do not run scripts only see what the HTML holds.",
    ),
    ...imageChecks(facts.images),
    seoCheck(
      "language",
      "structure",
      "Page language",
      facts.lang ? "pass" : "warn",
      facts.lang ?? "No lang attribute",
      'Set the language on the html element, such as <html lang="en">.',
    ),
    seoCheck(
      "viewport",
      "structure",
      "Mobile viewport",
      viewport ? "pass" : "fail",
      viewport ?? "No viewport tag",
      'Add <meta name="viewport" content="width=device-width, initial-scale=1">.',
    ),
    sharingCheck(facts),
    seoCheck(
      "mixed-content",
      "security",
      "Resources over HTTPS",
      facts.insecure.length === 0 ? "pass" : "fail",
      facts.insecure.length === 0
        ? "No http:// resources"
        : `${plural(facts.insecure.length, "resource", "resources")} over http://, such as ${facts.insecure[0]}`,
      "Load them over https://. Browsers block or upgrade insecure resources.",
    ),
    seoCheck(
      "response-time",
      "delivery",
      "Server response",
      page.responseMs <= slowMs ? "pass" : page.responseMs <= verySlowMs ? "warn" : "fail",
      `${Math.round(page.responseMs)} ms, measured from the API`,
      `Answer within ${slowMs} ms, for example by caching or prerendering the page.`,
    ),
  ];
}

/**
 * @name checkPage
 * @description Runs the page checks on one answer. A page that is not a 200 HTML page only gets the
 * status check, since the rest would describe an error page.
 *
 * @example
 * checkPage(page, { path: "/", visitors: 120, inSitemap: true }, robots);
 */
export function checkPage(page: Page, target: PageTarget, robots: RobotsRules): SeoPage {
  const status = statusCheck(page, target);
  const isHtml = (page.headers.get("content-type") ?? "").includes("html");
  const address = new URL(page.url);
  const allowed = robots.allows(`${address.pathname}${address.search}`);
  const crawl = seoCheck(
    "crawlable",
    "indexing",
    "Allowed by robots.txt",
    allowed ? "pass" : target.path === "/" || target.inSitemap ? "fail" : "warn",
    allowed ? "Googlebot may crawl it" : "Googlebot may not crawl it",
    "Remove the Disallow rule if the page should show up in search.",
  );
  const readable = page.status === 200 && !page.offsite;
  const base = {
    ...target,
    url: page.url,
    status: page.status,
    responseMs: page.responseMs,
    bytes: page.bytes,
  };
  if (!readable || !isHtml) {
    const noindex = /noindex|none/.test((page.headers.get("x-robots-tag") ?? "").toLowerCase());
    return {
      ...base,
      indexable: readable && allowed && !noindex,
      title: null,
      description: null,
      canonical: null,
      structuredData: [],
      words: 0,
      checks: readable ? [status, crawl] : [status],
    };
  }
  const facts = parseHtml(page.body);
  const canonical =
    facts.canonical && URL.canParse(facts.canonical, page.url)
      ? new URL(facts.canonical, page.url).toString()
      : null;
  const directives = robotsDirectives(page, facts);
  // noindex, or none, which stands for noindex with nofollow.
  const noindex = /\bnoindex\b|(^|[\s,:])none\b/.test(directives);
  const { types, broken } = readStructuredData(facts.jsonLd);
  return {
    ...base,
    indexable: allowed && !noindex && (canonical === null || samePage(canonical, page.url)),
    title: facts.title,
    description: facts.meta.get("description") ?? null,
    canonical,
    structuredData: types,
    words: facts.words,
    checks: [
      status,
      crawl,
      seoCheck(
        "indexing",
        "indexing",
        "Indexing allowed",
        !noindex ? "pass" : target.path === "/" || target.inSitemap ? "fail" : "warn",
        noindex ? `robots is "${directives}"` : "No noindex",
        "Remove noindex if the page should show up in search. Otherwise keep it out of the sitemap.",
      ),
      canonicalCheck(page, facts, canonical),
      ...htmlChecks(page, facts),
      structuredCheck(types, broken),
    ],
  };
}

/**
 * @name unansweredPage
 * @description The result for a page nothing answered for.
 *
 * @example
 * unansweredPage("https://skriuw.com/a", target, "it could not be reached");
 */
export function unansweredPage(url: string, target: PageTarget, reason: string): SeoPage {
  return {
    ...target,
    url,
    status: null,
    indexable: false,
    title: null,
    description: null,
    canonical: null,
    structuredData: [],
    words: 0,
    responseMs: null,
    bytes: null,
    checks: [
      seoCheck(
        "status",
        "indexing",
        "Page answers",
        "fail",
        `No answer: ${reason}`,
        "Check that the page loads and that nothing blocks requests from the API.",
      ),
    ],
  };
}
