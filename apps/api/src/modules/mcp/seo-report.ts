import type { SeoAudit, SeoCheck } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

type Place = { path: Nullable<string>; found: string };

type Problem = Pick<SeoCheck, "id" | "category" | "label" | "fix"> & {
  status: "fail" | "warn";
  places: Place[];
};

/**
 * @name seoReport
 * @description A site check as an agent needs it: the counts, the checks that did not pass with
 * every place they apply to, failures first, and the pages without their own checks. A check that
 * fails on one page and warns on another is listed once per status. A null `path` is the whole site.
 *
 * @example
 * seoReport(audit).problems[0]; // { id: "title", status: "fail", places: [{ path: "/old", ... }], ... }
 */
export function seoReport(audit: SeoAudit["data"]) {
  const problems = new Map<string, Problem>();

  function add({ id, category, status, label, found, fix }: SeoCheck, path: Nullable<string>) {
    if (status === "pass") return;
    const key = `${status}:${id}`;
    const known = problems.get(key);
    if (known) known.places.push({ path, found });
    else problems.set(key, { id, category, status, label, fix, places: [{ path, found }] });
  }

  for (const check of audit.site) add(check, null);
  for (const page of audit.pages) for (const check of page.checks) add(check, page.path);

  const { origin, checkedAt, summary, verification, sitemap } = audit;
  return {
    origin,
    checkedAt,
    summary,
    problems: [...problems.values()].sort(
      (left, right) =>
        Number(left.status === "warn") - Number(right.status === "warn") ||
        right.places.length - left.places.length,
    ),
    pages: audit.pages.map(({ checks: _, ...page }) => page),
    verification,
    sitemap,
  };
}
