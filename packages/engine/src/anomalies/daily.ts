import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Day, ProjectID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";
import type { AnomalySource, AnomalyStore, SavedAnomaly } from "../ports/anomalies";
import { shiftDay } from "../utilities/days";
import { defaultAnomalyOptions, findAnomalies } from "./run";
import type { AnomalyOptions } from "./run";

export type ProjectAnomalies = { project: ProjectID; saved: Result<SavedAnomaly[], EngineError> };

const activeDays = 28;

async function checkProject(
  deps: { source: AnomalySource; store: AnomalyStore },
  project: ProjectID,
  day: Day,
  options: AnomalyOptions,
): Promise<Result<SavedAnomaly[], EngineError>> {
  const found = await findAnomalies(deps.source, project, day, options);
  if (!found.ok) return found;
  return deps.store.save(project, found.value);
}

/**
 * @name runDailyAnomalies
 * @description The anomaly step of the daily rollup (decision 47): checks every project with
 * events in the 28 days before `day` (and on it) and saves what it finds, one project at a time,
 * answering the saved rows with `created` set on the new ones.
 * A failure for one project lands in that project's `saved` and the next project still runs; only
 * a failure to list the projects fails the whole step.
 *
 * @example
 * const checked = await runDailyAnomalies({ source, store }, "2026-12-05");
 * if (checked.ok) checked.value; // [{ project: "skriuw", saved: { ok: true, value: [{ id: "anm_...", created: true }] } }]
 */
export async function runDailyAnomalies(
  deps: { source: AnomalySource; store: AnomalyStore },
  day: Day,
  options: AnomalyOptions = defaultAnomalyOptions,
): Promise<Result<ProjectAnomalies[], EngineError>> {
  const projects = await deps.source.activeProjects(shiftDay(day, -activeDays), day);
  if (!projects.ok) return projects;
  const checked: ProjectAnomalies[] = [];
  for (const project of projects.value) {
    checked.push({ project, saved: await checkProject(deps, project, day, options) });
  }
  return ok(checked);
}
