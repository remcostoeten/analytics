import type { InsightQuery, PublicBoard } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { ok } from "@spoar/shared/result";

import { browserClient } from "@/shared/api/browser-client";

import { runInsight } from "./insight";
import type { Runnable } from "./insight";

export function insightsQuery(project: ProjectID) {
  return {
    queryKey: ["admin", project, "insights"],
    queryFn: () => browserClient().insights.list(project),
  };
}

export function boardsQuery(project: ProjectID) {
  return {
    queryKey: ["admin", project, "boards"],
    queryFn: () => browserClient().boards.list(project),
  };
}

export function savedQueriesQuery(project: ProjectID) {
  return {
    queryKey: ["admin", project, "saved-queries"],
    queryFn: () => browserClient().sql.saved(),
  };
}

export function publicBoardQuery(project: ProjectID) {
  return {
    queryKey: ["board", project, "public-board"],
    queryFn: async () => {
      const found = await browserClient().boards.published(project);
      if (found.ok || found.error.code !== "NOT_FOUND") return found;
      return ok<PublicBoard | { data: null }>({ data: null });
    },
  };
}

export function insightQuery(project: ProjectID, insight: Runnable, override: InsightQuery) {
  const { kind, query, savedQuery } = insight;
  return {
    queryKey: ["insight", project, "run", kind, query, savedQuery, override],
    queryFn: () => runInsight(browserClient(), project, insight, override),
  };
}
