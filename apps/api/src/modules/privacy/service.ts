import type { PrivacyPage } from "@spoar/contract";
import { observedEvents, observedWindowDays, privacyFacts } from "@spoar/engine";
import type { EngineError, PrivacyDeployment, PrivacyStore, ProjectRecord } from "@spoar/engine";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

export type PrivacyOptions = {
  store: PrivacyStore;
  deployment: PrivacyDeployment;
  clock: () => Date;
};

const dayMs = 24 * 60 * 60 * 1000;

/**
 * @name privacyDeployment
 * @description The deployment facts from `SPOAR_PRIVACY_HOSTING`, `SPOAR_PRIVACY_DATABASE` and
 * `SPOAR_PRIVACY_CONTACT`; an unset or blank variable leaves its fact out.
 *
 * @example
 * privacyDeployment(process.env);
 */
export function privacyDeployment(env: { [name: string]: string | undefined }): PrivacyDeployment {
  function read(name: string) {
    return env[name]?.trim() || null;
  }
  return {
    hosting: read("SPOAR_PRIVACY_HOSTING"),
    database: read("SPOAR_PRIVACY_DATABASE"),
    contact: read("SPOAR_PRIVACY_CONTACT"),
  };
}

/**
 * @name readPrivacyPage
 * @description The privacy page of a project: its name and domain, the time it was generated and
 * its facts, with the observed facts taken from the built-in events of the last 30 days.
 *
 * @example
 * await readPrivacyPage(options, project);
 */
export async function readPrivacyPage(
  options: PrivacyOptions,
  project: ProjectRecord,
): Promise<Result<PrivacyPage, EngineError>> {
  const now = options.clock();
  const since = new Date(now.getTime() - observedWindowDays * dayMs);
  const seen = await options.store.observed(project.id, observedEvents, since);
  if (!seen.ok) return seen;
  return ok({
    project: { name: project.name, domain: project.domain },
    generatedAt: now.toISOString(),
    facts: privacyFacts(project, seen.value, options.deployment),
  });
}
