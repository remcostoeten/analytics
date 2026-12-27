import { engineError } from "@spoar/engine";
import type { EngineError, ProjectRecord } from "@spoar/engine";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { Caller } from "./types";

function lists(projectIds: Nullable<ProjectID[]>, project: Nullable<ProjectID>) {
  if (projectIds === null) return true;
  return project !== null && projectIds.includes(project);
}

/**
 * @name isListed
 * @description Whether a signed-in member or a token covers a project: owners cover every project,
 * other roles and tokens cover all projects when their list is null and only the listed ones
 * otherwise. Without a project, only callers with no list pass.
 *
 * @example
 * isListed(caller, "remcostoeten.nl");
 */
export function isListed(caller: Caller, project: Nullable<ProjectID>): boolean {
  if (caller.kind === "user") return caller.role === "owner" || lists(caller.projectIds, project);
  if (caller.kind === "token") return lists(caller.projectIds, project);
  return false;
}

/**
 * @name canRead
 * @description The `project` level: anyone may read a public project's aggregates; a private one
 * needs a member or token that lists it. A share link reads its one project's aggregates and
 * nothing else.
 *
 * @example
 * canRead({ kind: "anonymous" }, project); // true when the project is public
 */
export function canRead(caller: Caller, project: ProjectRecord): boolean {
  if (caller.kind === "share") return caller.projectId === project.id;
  return project.visibility === "public" || isListed(caller, project.id);
}

/**
 * @name canReadDetail
 * @description The `detail` level, for visitor-level reads: anyone when the project is public with
 * `publicVisitorData` on, otherwise owners, admins and analysts who list the project, or any token
 * that lists it. Viewers only see aggregates.
 *
 * @example
 * canReadDetail(viewer, project); // false
 */
export function canReadDetail(caller: Caller, project: ProjectRecord): boolean {
  if (project.visibility === "public" && project.publicVisitorData) return true;
  if (caller.kind === "user") return caller.role !== "viewer" && isListed(caller, project.id);
  return caller.kind === "token" && isListed(caller, project.id);
}

/**
 * @name canAdmin
 * @description The `admin` level: owners always; admins and `admin` tokens for the projects they
 * list, and for organization-wide routes (no project) only when they list no projects at all.
 * Widget tokens carry the `sql` scope, so they never pass.
 *
 * @example
 * canAdmin(caller, null); // creating projects and tokens
 */
export function canAdmin(caller: Caller, project: Nullable<ProjectID>): boolean {
  if (caller.kind === "user") {
    if (caller.role === "owner") return true;
    return caller.role === "admin" && lists(caller.projectIds, project);
  }
  if (caller.kind !== "token" || caller.scope !== "admin") return false;
  return lists(caller.projectIds, project);
}

/**
 * @name canWrite
 * @description The `deploy` and `alert` levels: everyone who passes `admin` for the project, plus
 * API tokens with the `write` scope that list it, so a deploy tool can mark releases and send
 * external alerts without the rights to change settings, keys or tokens.
 *
 * @example
 * canWrite(writeToken, "docs"); // true when the token lists docs
 */
export function canWrite(caller: Caller, project: ProjectID): boolean {
  if (canAdmin(caller, project)) return true;
  return (
    caller.kind === "token" &&
    caller.tokenKind === "api" &&
    caller.scope === "write" &&
    lists(caller.projectIds, project)
  );
}

/**
 * @name canReadLogs
 * @description The `logs` level: everyone who passes `admin` for the project, plus the debug
 * console's widget token on its one project, so the console can tail logs and read key usage without admin rights.
 *
 * @example
 * canReadLogs(widgetCaller, "docs"); // true when the token lists docs
 */
export function canReadLogs(caller: Caller, project: ProjectID): boolean {
  if (canAdmin(caller, project)) return true;
  return (
    caller.kind === "token" && caller.tokenKind === "widget" && lists(caller.projectIds, project)
  );
}

/**
 * @name canAnnotate
 * @description The `annotate` level, for adding an annotation: everyone who passes `admin` for the
 * project, plus the debug console's widget token on its one project, so an admin can mark a
 * release or a post from their own site. Changing and deleting annotations stay `admin`.
 *
 * @example
 * canAnnotate(widgetCaller, "docs"); // true when the token lists docs
 */
export function canAnnotate(caller: Caller, project: ProjectID): boolean {
  if (canAdmin(caller, project)) return true;
  return (
    caller.kind === "token" && caller.tokenKind === "widget" && lists(caller.projectIds, project)
  );
}

/**
 * @name isSignedInAdmin
 * @description A signed-in owner or admin, whose own visits are marked internal at ingest.
 *
 * @example
 * isSignedInAdmin(caller);
 */
export function isSignedInAdmin(caller: Caller): boolean {
  return caller.kind === "user" && (caller.role === "owner" || caller.role === "admin");
}

/**
 * @name canQuery
 * @description Who may run SQL on a project: owners always; admins and analysts who list it,
 * tokens with the `sql` scope that list it, and the debug console's widget token on its one
 * project, while the project's `sqlEnabled` switch is on. Never viewers or anonymous callers,
 * whatever the project's visibility.
 *
 * @example
 * canQuery(analyst, project); // true when listed and sqlEnabled
 */
export function canQuery(caller: Caller, project: ProjectRecord): boolean {
  if (caller.kind === "user") {
    if (caller.role === "owner") return true;
    return caller.role !== "viewer" && project.sqlEnabled && isListed(caller, project.id);
  }
  if (caller.kind !== "token") return false;
  const scoped = caller.scope === "sql" || caller.tokenKind === "widget";
  return scoped && project.sqlEnabled && isListed(caller, project.id);
}

/**
 * @name isOwner
 * @description The signed-in owner of the organization, the only caller who may delete a project.
 *
 * @example
 * isOwner(caller);
 */
export function isOwner(caller: Caller): boolean {
  return caller.kind === "user" && caller.role === "owner";
}

/**
 * @name projectNotFound
 * @description The error for a project that does not exist or that the caller may not see; both
 * answer `NOT_FOUND`, so a private project's id is not revealed.
 *
 * @example
 * if (!project) return err(projectNotFound());
 */
export function projectNotFound(): EngineError {
  return engineError("NOT_FOUND", "Project not found");
}

/**
 * @name signInRequired
 * @description The `UNAUTHORIZED` error for an anonymous caller on a route that needs a session or
 * an API token.
 *
 * @example
 * if (caller.kind === "anonymous") return err(signInRequired());
 */
export function signInRequired(): EngineError {
  return engineError("UNAUTHORIZED", "Sign in or send an API token");
}

/**
 * @name refusal
 * @description Why a caller may not use a route: `UNAUTHORIZED` for an anonymous caller, so they
 * know to sign in, otherwise `FORBIDDEN` with `message`.
 *
 * @example
 * return err(refusal(caller, "Recordings need an analyst, admin or API token"));
 */
export function refusal(caller: Caller, message: string): EngineError {
  return caller.kind === "anonymous" ? signInRequired() : engineError("FORBIDDEN", message);
}
