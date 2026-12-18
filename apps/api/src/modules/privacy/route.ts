import { PrivacyPage, PrivacyQuery, ProjectParams } from "@spoar/contract";
import { privacyMarkdown } from "@spoar/engine";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import { errorResponses } from "../../plugins/error-responses";
import { readPrivacyPage } from "./service";
import type { PrivacyOptions } from "./service";
import { projectNotFound } from "../../access/rules";

const markdown = t.String({ description: "The same facts as Markdown, with `format=md`." });

/**
 * @name privacyModule
 * @description `GET /v2/projects/:project/privacy`: the project's privacy facts for anyone while
 * its `privacyPage` switch is on, also for a private project, and 404 otherwise, the same answer
 * as for a project that does not exist. `format=md` answers Markdown. Answers are cached for an
 * hour.
 *
 * @example
 * app.use(privacyModule(deps, options, docsBase));
 */
export function privacyModule(deps: AccessDeps, options: PrivacyOptions, docsBase: string) {
  const reject = rejectWith(docsBase);

  return new Elysia({ name: "privacy" }).use(access(deps, docsBase)).get(
    "/projects/:project/privacy",
    async ({ project, query, set }) => {
      if (!project.privacyPage) return reject(projectNotFound(), set);
      const page = await readPrivacyPage(options, project);
      if (!page.ok) return reject(page.error, set);
      set.headers["cache-control"] = "public, max-age=3600";
      if (query.format !== "md") return page.value;
      set.headers["content-type"] = "text/markdown; charset=utf-8";
      return privacyMarkdown(page.value);
    },
    {
      params: ProjectParams,
      query: PrivacyQuery,
      projectAccess: "public",
      response: { 200: t.Union([PrivacyPage, markdown]), ...errorResponses },
      detail: {
        summary: "Read the privacy page",
        description:
          "Facts about how the project handles visitor data, from its settings, the built-in events of the last 30 days, the API's `SPOAR_PRIVACY_*` variables and rules that hold for every install. Public while the project's `privacyPage` switch is on, also for a private project; 404 while it is off. Cached for an hour.",
        tags: ["Projects"],
      },
    },
  );
}
