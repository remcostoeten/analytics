import { ApiError } from "@spoar/contract";
import { err } from "@spoar/shared/result";
import { Elysia } from "elysia";

import { decide, decideProject } from "../access/decide";
import { projectNotFound } from "../access/rules";
import type { AccessDeps, Level, ProjectLevel } from "../access/types";
import { failure } from "./error-handler";

// The project id segment of /v2/projects/:project and anything below it.
const projectPath = /^\/v2\/projects\/([^/]+)/;

const signedIn: Record<string, string[]>[] = [{ apiToken: [] }, { session: [] }];

const security: Record<Level, Record<string, string[]>[]> = {
  public: [{}, ...signedIn],
  project: [{}, ...signedIn],
  detail: signedIn,
  logs: signedIn,
  annotate: signedIn,
  deploy: signedIn,
  alert: signedIn,
  admin: signedIn,
  cron: [{ cronSecret: [] }],
};

function projectOf(url: string) {
  const segment = projectPath.exec(new URL(url).pathname)?.[1];
  if (!segment) return null;
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * @name access
 * @description The `access` and `projectAccess` route options: `{ access: "admin" }` and the other
 * levels run `decide` before the handler, answer with the error envelope when the caller may not
 * pass, and give the handler `caller` and, on `/projects/:project` routes, `project`.
 * `{ projectAccess: "detail" }` is for routes under `/projects/:project`: a missing project is
 * `NOT_FOUND`, so the handler always gets the `project` record. Each level documents the
 * credentials it accepts as the route's OpenAPI `security`. It also registers the `ApiError` model
 * that `errorResponses` refers to, so the OpenAPI document holds it once.
 *
 * @example
 * app.use(access(deps, docsBase)).get("/projects/:project", ({ project }) => project, { projectAccess: "project" });
 */
export function access(deps: AccessDeps, docsBase: string) {
  return new Elysia({ name: "access" }).model({ ApiError }).macro({
    access: (level: Level) => ({
      detail: { security: security[level] },
      resolve: async ({ request, set, status }) => {
        const decision = await decide(level, request.headers, projectOf(request.url), deps);
        if (decision.ok) return decision.value;
        const failed = failure(decision.error, set.headers, docsBase);
        // Resolve cannot answer with a typed error body; a thrown status is Elysia's early exit.
        throw status(failed.status, failed.body);
      },
    }),
    projectAccess: (level: ProjectLevel) => ({
      detail: { security: security[level] },
      resolve: async ({ request, set, status }) => {
        const projectId = projectOf(request.url);
        const decision = projectId
          ? await decideProject(level, request.headers, projectId, deps)
          : err(projectNotFound());
        if (decision.ok) return decision.value;
        const failed = failure(decision.error, set.headers, docsBase);
        // Resolve cannot answer with a typed error body; a thrown status is Elysia's early exit.
        throw status(failed.status, failed.body);
      },
    }),
  });
}
