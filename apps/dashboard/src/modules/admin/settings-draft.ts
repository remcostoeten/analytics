import type { Project, UpdateProject } from "@spoar/contract";

import { hostOf } from "./form";

type Draft = {
  name: string;
  domain: string;
  visibility: Project["visibility"];
  allowedOrigins: string[];
  retentionEnabled: boolean;
  retentionDays: string;
  publicVisitorData: boolean;
  sqlEnabled: boolean;
  widgetReports: boolean;
  debugConsole: boolean;
  replayEnabled: boolean;
  llmEnabled: boolean;
  privacyPage: boolean;
};

/**
 * @name draftOf
 * @description The editable copy of a project's settings that the settings form starts from.
 *
 * @example
 * const [draft, setDraft] = useState(() => draftOf(project));
 */
export function draftOf(project: Project): Draft {
  return {
    name: project.name,
    domain: project.domain,
    visibility: project.visibility,
    allowedOrigins: project.allowedOrigins,
    retentionEnabled: project.retentionEnabled,
    retentionDays: String(project.retentionDays),
    publicVisitorData: project.publicVisitorData,
    sqlEnabled: project.sqlEnabled,
    widgetReports: project.widgetReports,
    debugConsole: project.debugConsole,
    replayEnabled: project.replayEnabled,
    llmEnabled: project.llmEnabled,
    privacyPage: project.privacyPage,
  };
}

/**
 * @name changesOf
 * @description The settings the draft changes, as the partial update the API takes. Unchanged
 * settings are left out, so an empty object means nothing to save.
 *
 * @example
 * await updateProject(project.id, changesOf(project, draft));
 */
export function changesOf(project: Project, draft: Draft): UpdateProject {
  const changes: UpdateProject = {};
  const name = draft.name.trim();
  if (name !== project.name) changes.name = name;
  if (draft.domain !== project.domain) changes.domain = hostOf(draft.domain);
  if (draft.visibility !== project.visibility) changes.visibility = draft.visibility;
  if (draft.allowedOrigins.join("\n") !== project.allowedOrigins.join("\n"))
    changes.allowedOrigins = draft.allowedOrigins;
  if (draft.retentionEnabled !== project.retentionEnabled)
    changes.retentionEnabled = draft.retentionEnabled;
  const retention = Number(draft.retentionDays);
  if (draft.retentionEnabled && retention !== project.retentionDays)
    changes.retentionDays = retention;
  if (draft.publicVisitorData !== project.publicVisitorData)
    changes.publicVisitorData = draft.publicVisitorData;
  if (draft.sqlEnabled !== project.sqlEnabled) changes.sqlEnabled = draft.sqlEnabled;
  if (draft.widgetReports !== project.widgetReports) changes.widgetReports = draft.widgetReports;
  if (draft.debugConsole !== project.debugConsole) changes.debugConsole = draft.debugConsole;
  if (draft.replayEnabled !== project.replayEnabled) changes.replayEnabled = draft.replayEnabled;
  if (draft.llmEnabled !== project.llmEnabled) changes.llmEnabled = draft.llmEnabled;
  if (draft.privacyPage !== project.privacyPage) changes.privacyPage = draft.privacyPage;
  return changes;
}
