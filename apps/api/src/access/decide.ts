import { engineError } from "@spoar/engine";
import type { EngineError, EngineReply, ProjectRecord } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { bearerToken, resolveCaller, sameSecret } from "./caller";
import {
  canAdmin,
  canAnnotate,
  canRead,
  canReadDetail,
  canReadLogs,
  canWrite,
  projectNotFound,
  refusal,
} from "./rules";
import type { AccessDeps, Caller, Level, ProjectLevel } from "./types";

export type Decision = {
  caller: Caller;
  project: Nullable<ProjectRecord>;
};

export type ProjectDecision = {
  caller: Caller;
  project: ProjectRecord;
};

const secretPrefix = "sk_";

function notFound(): Result<never, EngineError> {
  return err(projectNotFound());
}

function refused(caller: Caller, message: string): Result<never, EngineError> {
  return err(refusal(caller, message));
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
): EngineReply<ProjectDecision> {
  const project = await deps.projects.find(projectId);
  if (!project.ok) return project;
  if (!project.value) return notFound();
  const matched = await deps.projects.secretMatches(projectId, await deps.hasher.sha256(given));
  if (!matched.ok) return matched;
  if (!matched.value) return err(engineError("UNAUTHORIZED", "The secret key is not valid"));
  return ok({ caller: { kind: "secret", projectId }, project: project.value });
}

function judge(
  level: ProjectLevel,
  caller: Caller,
  project: ProjectRecord,
): Result<ProjectDecision, EngineError> {
  const decision = ok({ caller, project });
  if (level === "public") return decision;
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

function judgeOrganization(level: ProjectLevel, caller: Caller): Result<Decision, EngineError> {
  const decision = ok({ caller, project: null });
  if (level === "public") return decision;
  if (level !== "admin") return notFound();
  return canAdmin(caller, null) ? decision : refused(caller, "This needs an organization admin");
}

/**
 * @name decideProject
 * @description Applies one access level to a request under `/projects/:project`, reading the
 * caller and the project. Answers like `decide`, and a missing project is always `NOT_FOUND`, so
 * a passing decision always holds the project.
 *
 * @example
 * const decision = await decideProject("detail", request.headers, "docs", deps);
 */
export async function decideProject(
  level: ProjectLevel,
  headers: Headers,
  projectId: ProjectID,
  deps: AccessDeps,
): EngineReply<ProjectDecision> {
  const given = bearerToken(headers);
  if (level === "deploy" && given?.startsWith(secretPrefix)) {
    return secretKey(given, projectId, deps);
  }
  const caller = await resolveCaller(headers, deps);
  if (!caller.ok) return caller;
  const project = await deps.projects.find(projectId);
  if (!project.ok) return project;
  if (!project.value) return notFound();
  return judge(level, caller.value, project.value);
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
): EngineReply<Decision> {
  if (level === "cron") return cron(headers, deps.cronSecret);
  if (projectId) return decideProject(level, headers, projectId, deps);
  const caller = await resolveCaller(headers, deps);
  if (!caller.ok) return caller;
  return judgeOrganization(level, caller.value);
}
