import type { Day, IssueID, ProjectID } from "@spoar/shared/semantic";

import { dayMs, dayStart } from "../utilities/days";

export type AlertLinks = {
  issue: (project: ProjectID, issue: IssueID) => string;
  speed: (project: ProjectID) => string;
  release: (project: ProjectID, base: string, head: string) => string;
  anomalies: (project: ProjectID, day: Day) => string;
  action: (project: ProjectID, name: string, from: Date, to: Date) => string;
  report: (project: ProjectID, from: Date, to: Date) => string;
};

/**
 * @name apiLinks
 * @description The links alerts point to, on the API's issue, speed, release compare and anomaly
 * routes, the anomaly link with its day selected.
 * The one place alert links are built.
 *
 * @example
 * apiLinks("https://api.analytics.remcostoeten.nl").issue("remcostoeten.nl", "iss_42");
 * // "https://api.analytics.remcostoeten.nl/v2/projects/remcostoeten.nl/issues/iss_42"
 */
export function apiLinks(base: string): AlertLinks {
  let root = base;
  while (root.endsWith("/")) root = root.slice(0, -1);
  return {
    issue: (project, issue) =>
      `${root}/v2/projects/${encodeURIComponent(project)}/issues/${encodeURIComponent(issue)}`,
    speed: (project) => `${root}/v2/projects/${encodeURIComponent(project)}/speed`,
    release: (project, base, head) =>
      `${root}/v2/projects/${encodeURIComponent(project)}/releases/compare?${new URLSearchParams({ base, head })}`,
    anomalies: (project, day) => {
      const start = dayStart(day);
      const from = start.toISOString();
      const to = new Date(start.getTime() + dayMs).toISOString();
      return `${root}/v2/projects/${encodeURIComponent(project)}/anomalies?${new URLSearchParams({ from, to, status: "all" })}`;
    },
    report: (project, from, to) => {
      const query = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
      return `${root}/v2/projects/${encodeURIComponent(project)}/stats?${query}`;
    },
    action: (project, name, from, to) => {
      const query = new URLSearchParams({
        "filter[action]": name,
        from: from.toISOString(),
        to: to.toISOString(),
      });
      return `${root}/v2/projects/${encodeURIComponent(project)}/events?${query}`;
    },
  };
}
