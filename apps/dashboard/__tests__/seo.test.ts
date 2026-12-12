import { describe, expect, test } from "bun:test";

import type { SearchIndexPage, SeoAudit, SeoCheck } from "@spoar/contract";

import {
  bySeverity,
  disconnectedText,
  indexNote,
  openFindings,
  pathOf,
  searchChange,
  searchPoints,
  seoPath,
  seoTab,
  verificationText,
} from "../src/modules/analytics/seo";

function check(id: string, status: SeoCheck["status"], found = id): SeoCheck {
  return {
    id,
    category: "content",
    status,
    label: id,
    found,
    fix: status === "pass" ? null : `fix ${status}`,
  };
}

function page(path: string, checks: SeoCheck[]): SeoAudit["data"]["pages"][number] {
  return {
    path,
    url: `https://shop.test${path}`,
    status: 200,
    visitors: null,
    inSitemap: null,
    indexable: true,
    title: null,
    description: null,
    canonical: null,
    structuredData: [],
    words: 0,
    responseMs: 10,
    bytes: 10,
    checks,
  };
}

const inspected: SearchIndexPage = {
  path: "/",
  url: "https://shop.test/",
  verdict: "indexed",
  coverage: "Submitted and indexed",
  crawledAt: null,
  fetchState: "SUCCESSFUL",
  robotsState: "ALLOWED",
  indexingState: "INDEXING_ALLOWED",
  googleCanonical: "https://shop.test/",
  userCanonical: null,
  richResults: [],
  inspectionUrl: null,
  error: null,
};

describe("seo helpers", () => {
  test("tabs and their paths", () => {
    expect(seoTab(undefined)).toBe("check");
    expect(seoTab("search")).toBe("search");
    expect(seoTab("nope")).toBeNull();
    expect(seoPath("/projects/shop", "check")).toBe("/projects/shop/seo");
    expect(seoPath("/projects/shop", "search")).toBe("/projects/shop/seo/search");
  });

  test("findings are grouped per check, failures first, then by reach", () => {
    const findings = openFindings({
      origin: "https://shop.test",
      checkedAt: "2026-12-12T09:00:00.000Z",
      summary: { pass: 1, warn: 4, fail: 1 },
      verification: [],
      sitemap: null,
      site: [check("hsts", "warn")],
      pages: [
        page("/", [check("title", "pass"), check("h1", "warn")]),
        page("/a", [check("title", "warn"), check("h1", "warn")]),
        page("/b", [check("title", "fail")]),
      ],
    });
    expect(findings.map((finding) => [finding.id, finding.status, finding.places.length])).toEqual([
      ["title", "fail", 2],
      ["h1", "warn", 2],
      ["hsts", "warn", 1],
    ]);
    expect(findings[0]?.fix).toBe("fix fail");
    expect(findings[2]?.places).toEqual([{ path: null, found: "hsts" }]);
    expect(bySeverity([check("a", "pass"), check("b", "fail")])[0]?.id).toBe("b");
  });

  test("index notes add only what is not fine", () => {
    expect(indexNote(inspected)).toBe("Submitted and indexed");
    expect(
      indexNote({
        ...inspected,
        coverage: "Excluded by noindex",
        indexingState: "BLOCKED_BY_META_TAG",
        robotsState: "ROBOTS_TXT_STATE_UNSPECIFIED",
        googleCanonical: "https://www.shop.test/",
      }),
    ).toBe(
      "Excluded by noindex, blocked by meta tag, Google's canonical is https://www.shop.test/",
    );
    expect(indexNote({ ...inspected, error: "Quota exceeded" })).toBe("Quota exceeded");
  });

  test("numbers and labels", () => {
    const day = { day: "2026-12-09", clicks: 3, impressions: 40, ctr: 0.075, position: 5 };
    expect(searchPoints([day], "clicks")).toEqual([
      { bucket: "2026-12-09T00:00:00.000Z", value: 3 },
    ]);
    expect(searchChange({ totals: day, previous: { ...day, clicks: 2 } }, "clicks")).toBe(0.5);
    expect(searchChange({ totals: day, previous: null }, "clicks")).toBeNull();
    expect(pathOf("https://shop.test/a?b=1")).toBe("/a?b=1");
    expect(verificationText({ engine: "bing", found: [] })).toBe(
      "Bing: no verification code found",
    );
  });
});

describe("disconnectedText", () => {
  const none = { state: "not-configured", account: null } as const;
  const ready = { source: null, connectedAt: null, canConnect: true };

  test("names who or what is missing", () => {
    expect(disconnectedText(none, null, null).description).toContain("owner");
    expect(disconnectedText(none, { ...ready, canConnect: false }, null).description).toContain(
      "GOOGLE_CLIENT_ID",
    );
    expect(disconnectedText(none, ready, null).description).toContain("read access");
    expect(disconnectedText({ ...none, state: "no-property" }, ready, null).title).toBe(
      "No Search Console property",
    );
  });

  test("says how the sign-in ended", () => {
    expect(disconnectedText(none, ready, "cancelled").description).toContain("cancelled");
    expect(disconnectedText(none, ready, "failed").title).toBe("Google was not connected");
  });
});
