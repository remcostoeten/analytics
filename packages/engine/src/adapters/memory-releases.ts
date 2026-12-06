import { err, ok } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { engineError } from "../errors";
import type { ReleaseFacts, ReleaseScope, ReleaseStore } from "../ports/releases";
import { releasePair } from "../releases/pair";

export type MemoryRelease = ReleaseFacts & { project: ProjectID };

function inScope(scope: ReleaseScope, rows: MemoryRelease[]) {
  return rows
    .filter(
      (row) =>
        scope.projectIds.includes(row.project) &&
        row.firstSeen < scope.to &&
        row.lastSeen >= scope.from,
    )
    .sort(
      (left, right) =>
        right.firstSeen.getTime() - left.firstSeen.getTime() || left.name.localeCompare(right.name),
    );
}

function facts(row: MemoryRelease): ReleaseFacts {
  return {
    name: row.name,
    firstSeen: row.firstSeen,
    lastSeen: row.lastSeen,
    visitors: row.visitors,
    sessions: row.sessions,
    pageviews: row.pageviews,
    errors: row.errors,
    newIssues: row.newIssues,
    vitals: row.vitals,
  };
}

/**
 * @name memoryReleases
 * @description A `ReleaseStore` over release rows already counted, one per project and release,
 * for tests. Lists newest `firstSeen` first and picks comparison pairs like the Drizzle store.
 *
 * @example
 * await memoryReleases([{ project: "docs", name: "v1.0.0", ...counts }]).list(scope, page);
 */
export function memoryReleases(rows: MemoryRelease[]): ReleaseStore {
  return {
    list: async (scope, page) => {
      const found = inScope(scope, rows);
      return ok({
        rows: found.slice(page.offset, page.offset + page.limit).map(facts),
        total: found.length,
      });
    },
    compare: async (scope, base, head) => {
      const found = inScope(scope, rows);
      const pair = releasePair(found, base, head);
      if (!pair.ok) return pair;
      const byName = new Map(found.map((row) => [row.name, facts(row)]));
      const baseFacts = byName.get(pair.value.base);
      const headFacts = byName.get(pair.value.head);
      if (!baseFacts || !headFacts) {
        return err(engineError("NOT_FOUND", "The release has no events in the range"));
      }
      return ok({ base: baseFacts, head: headFacts });
    },
  };
}
