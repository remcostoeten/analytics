import type { PrivacyFact, PrivacyFactGroup, PrivacyFactSource } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import { basePath, siteUrl } from "@/shared/config/site";

type FactGroup = { group: PrivacyFactGroup; title: string; facts: PrivacyFact[] };

const groupTitles: Record<PrivacyFactGroup, string> = {
  collected: "Collected",
  "not-collected": "Not collected",
  storage: "Storage and retention",
  runs: "Where it runs",
  choices: "Your choices",
};

const groupOrder: PrivacyFactGroup[] = ["collected", "not-collected", "storage", "runs", "choices"];

const sourceLabels: Record<PrivacyFactSource, string> = {
  setting: "From a project setting",
  observed: "Seen in the last 30 days",
  deployment: "From the server setup",
  always: "True for every Spoar install",
};

/**
 * @name groupFacts
 * @description Sorts privacy facts into the page's sections in a fixed order, keeping the API's
 * order inside each section and leaving out sections without facts.
 *
 * @example
 * for (const section of groupFacts(page.facts)) console.log(section.title, section.facts.length);
 */
export function groupFacts(facts: PrivacyFact[]): FactGroup[] {
  return groupOrder
    .map((group) => ({
      group,
      title: groupTitles[group],
      facts: facts.filter((fact) => fact.group === group),
    }))
    .filter((section) => section.facts.length > 0);
}

/**
 * @name sourceLabel
 * @description The short line under a fact that says where it comes from.
 *
 * @example
 * const line = sourceLabel(fact.source);
 */
export function sourceLabel(source: PrivacyFactSource): string {
  return sourceLabels[source];
}

/**
 * @name privacyUrl
 * @description The public address of a project's privacy page on the landing domain.
 *
 * @example
 * const href = privacyUrl("example.com");
 */
export function privacyUrl(project: ProjectID): string {
  return `${siteUrl()}${basePath}/privacy/${encodeURIComponent(project)}`;
}

/**
 * @name privacyTag
 * @description The cache tag of one project's privacy page, so a settings change shows at once.
 *
 * @example
 * updateTag(privacyTag("example.com"));
 */
export function privacyTag(project: ProjectID): string {
  return `privacy:${project}`;
}
