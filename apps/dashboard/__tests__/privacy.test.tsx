import { describe, expect, test } from "bun:test";
import type { ClientError } from "@spoar/client";
import type { PrivacyPage } from "@spoar/contract";
import { err, ok } from "@spoar/shared/result";
import { renderToStaticMarkup } from "react-dom/server";

import { PrivacyDocument } from "../src/modules/privacy/components/privacy-document";
import { groupFacts, privacyUrl } from "../src/modules/privacy/facts";
import { readStateOf } from "../src/modules/privacy/read-state";

const fixture: PrivacyPage = {
  project: { name: "Docs", domain: "docs.remcostoeten.nl" },
  generatedAt: "2026-12-06T12:00:00.000Z",
  facts: [
    {
      id: "retention",
      group: "storage",
      statement: "Data is deleted after 90 days.",
      source: "setting",
    },
    {
      id: "no-cookies",
      group: "not-collected",
      statement: "No cookies are set to recognise you.",
      source: "always",
    },
    {
      id: "speed-insights",
      group: "collected",
      statement: "Page load and interaction timings are recorded to measure the site's speed.",
      source: "observed",
    },
  ],
};

const markdown = "# Privacy at docs.remcostoeten.nl\n";

function clientError(code: ClientError["code"], status: number): ClientError {
  return { code, message: `failed with ${status}`, status, details: null, requestId: null };
}

describe("groupFacts", () => {
  test("orders the sections and leaves out empty ones", () => {
    expect(groupFacts(fixture.facts).map((section) => section.title)).toEqual([
      "Collected",
      "Not collected",
      "Storage and retention",
    ]);
  });
});

describe("readStateOf", () => {
  test("shows the facts and the Markdown when both arrive", () => {
    expect(readStateOf(ok(fixture), ok(markdown))).toEqual({
      state: "found",
      page: fixture,
      markdown,
    });
  });

  test("is missing when the API answers 404", () => {
    expect(readStateOf(err(clientError("NOT_FOUND", 404)), null)).toEqual({ state: "missing" });
  });

  test("fails on any other error", () => {
    expect(readStateOf(err(clientError("INTERNAL", 500)), null).state).toBe("failed");
    expect(readStateOf(ok(fixture), err("down")).state).toBe("failed");
  });
});

describe("PrivacyDocument", () => {
  test("renders every fact under its section with the footer", () => {
    const html = renderToStaticMarkup(<PrivacyDocument page={fixture} markdown={markdown} />);

    expect(html).toContain("Privacy at docs.remcostoeten.nl");
    for (const fact of fixture.facts)
      expect(html).toContain(fact.statement.replaceAll("'", "&#x27;"));
    expect(html.indexOf("Not collected")).toBeLessThan(html.indexOf("Storage and retention"));
    expect(html).toContain("Copy as Markdown");
    expect(html).toContain("This is not a privacy policy.");
  });
});

describe("privacyUrl", () => {
  test("points at the page under the dashboard on the landing domain", () => {
    expect(privacyUrl("docs.remcostoeten.nl")).toEndWith("/dashboard/privacy/docs.remcostoeten.nl");
  });
});
