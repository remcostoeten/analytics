import { engineError } from "@spoar/engine";
import type { EngineError, ProjectRecord } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { bearerToken, resolveCaller, sameSecret } from "./caller";
import { canAdmin, canAnnotate, canRead, canReadDetail, canReadLogs, canWrite } from "./rules";
import type { AccessDeps, Caller, Level } from "./types";

export type Decision = {
  caller: Caller;
  project: Nullable<ProjectRecord>;
};

const secretPrefix = "sk_";

function notFound(): Result<Decision, EngineError> {
  return err(engineError("NOT_FOUND", "Project not found"));
}

function refused(caller: Caller, message: string): Result<Decision, EngineError> {
  return caller.kind === "anonymous"
    ? err(engineError("UNAUTHORIZED", "Sign in or send an API token"))
    : err(engineError("FORBIDDEN", message));
}

function cron(headers: Headers, secret: Nullable<string>): Result<Decision, EngineError> {
  const given = bearerToken(headers);
  if (secret && given && sameSecret(given, secret))
    return ok({ caller: { kind: "cron" }, project: null });
  return err(engineError("UNAUTHORIZED", "The cron secret is missing or wrong"));
}

async function secretKey(
  given: string,
  projectId: ProjectID,
  deps: AccessDeps,
): Promise<Result<Decision, EngineError>> {
  const project = await deps.projects.find(projectId);
  if (!project.ok) return project;
  if (!project.value) return notFound();
  const matched = await deps.projects.secretMatches(projectId, await deps.hasher.sha256(given));
  if (!matched.ok) return matched;
  if (!matched.value) return err(engineError("UNAUTHORIZED", "The secret key is not valid"));
  return ok({ caller: { kind: "secret", projectId }, project: project.value });
}

function judge(
  level: Level,
  caller: Caller,
  project: Nullable<ProjectRecord>,
): Result<Decision, EngineError> {
  const decision = ok({ caller, project });
  if (level === "public") return decision;
  if (!project) {
    if (level !== "admin") return notFound();
    return canAdmin(caller, null) ? decision : refused(caller, "This needs an organization admin");
  }
  if (!canRead(caller, project)) return notFound();
  if (level === "project") return decision;
  if (level === "detail") {
    return canReadDetail(caller, project)
      ? decision
      : refused(caller, "Visitor-level data needs an analyst, admin or API token");
  }
  if (level === "logs") {
    return canReadLogs(caller, project.id)
      ? decision
      : refused(caller, "The log stream needs a project admin");
  }
  if (level === "deploy") {
    return canWrite(caller, project.id)
      ? decision
      : refused(
          caller,
          "Marking a release needs a project admin, a write token or the project's secret key",
        );
  }
  if (level === "alert") {
    return canWrite(caller, project.id)
      ? decision
      : refused(caller, "Sending an external alert needs a project admin or a write token");
  }
  if (level === "annotate") {
    return canAnnotate(caller, project.id)
      ? decision
      : refused(caller, "Adding an annotation needs a project admin");
  }
  return canAdmin(caller, project.id) ? decision : refused(caller, "This needs a project admin");
}

/**
 * @name decide
 * @description Applies one access level to a request, reading the caller and, for routes under
 * `/projects/:project`, the project. A private project the caller cannot read is `NOT_FOUND`, so
 * its name does not leak; a readable project the caller may not change or see in detail is
 * `UNAUTHORIZED` when signed out and `FORBIDDEN` otherwise. `cron` only accepts the cron secret.
 * `deploy` passes project admins, `write` tokens and the project's own secret key
 * (`Bearer sk_...`); a wrong secret key is `UNAUTHORIZED`. `alert` passes project admins and
 * `write` tokens.
 *
 * @example
 * const decision = await decide("admin", request.headers, "docs", deps);
 */
export async function decide(
  level: Level,
  headers: Headers,
  projectId: Nullable<ProjectID>,
  deps: AccessDeps,
): Promise<Result<Decision, EngineError>> {
  if (level === "cron") return cron(headers, deps.cronSecret);
  const given = bearerToken(headers);
  if (level === "deploy" && projectId && given?.startsWith(secretPrefix)) {
    return secretKey(given, projectId, deps);
  }
  const caller = await resolveCaller(headers, deps);
  if (!caller.ok) return caller;
  if (!projectId) return judge(level, caller.value, null);
  const project = await deps.projects.find(projectId);
  if (!project.ok) return project;
  if (!project.value) return notFound();
  return judge(level, caller.value, project.value);
}
