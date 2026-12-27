import type { Client, ProjectScope } from "@spoar/client";
import type { ProjectID } from "@spoar/shared/semantic";

import { speedFilters } from "./speed";
import type { ViewState } from "./view-state";

/**
 * @name viewScope
 * @description The read scope for one project and the view in the URL: its period, traffic and
 * filters. Every page builds it the same way, so their reads share cache keys.
 *
 * @example
 * const scope = viewScope(browserClient(), "skriuw", state);
 * useQuery({ queryKey: scope.key("stats"), queryFn: () => scope.stats() });
 */
export function viewScope(
  api: Client<ProjectID>,
  project: ProjectID,
  state: ViewState,
): ProjectScope {
  const projectScope = api.project(project);
  const filtered = (
    state.range
      ? projectScope.between(state.range.from, state.range.to)
      : projectScope.period(state.period)
  )
    .traffic(state.bots ? "all" : "human")
    .where(state.filters);
  return state.segment ? filtered.segment(state.segment) : filtered;
}

/**
 * @name speedViewScope
 * @description The read scope for the speed routes of one project: its period and only the
 * route, path and country filters, which are the ones speed accepts. Traffic is always human
 * there.
 *
 * @example
 * const scope = speedViewScope(browserClient(), "skriuw", state);
 * const vitals = await scope.speed({ percentile: state.percentile, device: "all" });
 */
export function speedViewScope(
  api: Client<ProjectID>,
  project: ProjectID,
  state: ViewState,
): ProjectScope {
  const scope = api.project(project);
  return (
    state.range ? scope.between(state.range.from, state.range.to) : scope.period(state.period)
  ).where(speedFilters(state.filters));
}

/**
 * @name releaseViewScope
 * @description The read scope for the release routes of one project: only its period, since
 * they fix traffic, environment and filters themselves.
 *
 * @example
 * const scope = releaseViewScope(browserClient(), "skriuw", state);
 * const releases = await scope.releases();
 */
export function releaseViewScope(
  api: Client<ProjectID>,
  project: ProjectID,
  state: ViewState,
): ProjectScope {
  return api.project(project).period(state.period);
}
