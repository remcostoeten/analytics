import { BreadcrumbKind, DeviceType, isOneOf, IssueStatus } from "@spoar/contract";
import type {
  CreateErrorRule,
  ErrorRule,
  ErrorRuleList,
  ErrorRuleResponse,
  IssueEventList,
  IssueList,
  IssueResponse,
  UpdatedIssue,
} from "@spoar/contract";
import { engineError, invalid, parseStack } from "@spoar/engine";
import type {
  EngineReply,
  IgnoreRule,
  IssueEventRecord,
  IssueRecord,
  IssueStore,
  SourceMap,
} from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import { pageOut, readChoice, readPage } from "../reads/params";
import { originalFrames } from "../source-maps/service";
import type { SourceMapDeps } from "../source-maps/service";

const isKind = isOneOf(BreadcrumbKind);
const isDeviceType = isOneOf(DeviceType);
// A breadcrumb line: Unix milliseconds, the kind, then the message.
const crumbLine = /^(\d{10,16}) (\w+) (.*)$/;

function text(value: unknown) {
  return typeof value === "string" ? value : "";
}

function shapeIssue(issue: IssueRecord) {
  return {
    id: issue.id,
    title: issue.title,
    culprit: issue.culprit,
    level: issue.level,
    status: issue.status,
    isRegression: issue.isRegression,
    count: issue.count,
    visitors: issue.visitors,
    firstSeen: issue.firstSeen.toISOString(),
    lastSeen: issue.lastSeen.toISOString(),
    firstRelease: issue.firstRelease,
    lastRelease: issue.lastRelease,
    resolvedAt: issue.resolvedAt ? issue.resolvedAt.toISOString() : null,
  };
}

function breadcrumbs(value: unknown) {
  return text(value)
    .split("\n")
    .flatMap((line) => {
      const match = crumbLine.exec(line);
      const kind = match?.[2];
      if (!match?.[1] || !kind || !isKind(kind)) return [];
      return [
        {
          ts: new Date(Number(match[1])).toISOString(),
          kind,
          message: match[3] ?? "",
        },
      ];
    })
    .slice(-20);
}

function shapeEvent(event: IssueEventRecord) {
  const type = event.device.type ?? "unknown";
  return {
    id: event.id,
    ts: event.ts.toISOString(),
    visitor: event.visitorId ?? "unknown",
    session: event.sessionId ?? null,
    release: event.release,
    environment: text(event.props.environment) || null,
    page: { path: event.path || "/" },
    error: {
      type: text(event.props.type) || "Error",
      message: text(event.props.message),
      stack: parseStack(text(event.props.stack)),
    },
    breadcrumbs: breadcrumbs(event.props.breadcrumbs),
    device: {
      type: isDeviceType(type) ? type : "unknown",
      browser: event.device.browser,
      browserVersion: event.device.browserVersion,
      os: event.device.os,
      osVersion: event.device.osVersion,
      screen: event.device.screen,
      viewport: event.device.viewport,
      language: event.device.language,
      connection: event.device.connection,
    },
  };
}

async function found(
  store: IssueStore,
  projectIds: string[],
  id: string,
): EngineReply<IssueRecord> {
  const issue = await store.get(projectIds, id);
  if (!issue.ok) return issue;
  return issue.value ? ok(issue.value) : err(engineError("NOT_FOUND", "Issue not found"));
}

/**
 * @name listIssues
 * @description Issues most recently seen first, optionally by `status`, paged with a cursor.
 *
 * @example
 * await listIssues(store, params, ["remcostoeten.nl"]);
 */
export async function listIssues(
  store: IssueStore,
  params: URLSearchParams,
  projectIds: string[],
): EngineReply<IssueList> {
  const status = readChoice(
    params,
    "status",
    IssueStatus,
    null,
    (value) => `Unknown status ${value}`,
  );
  if (!status.ok) return status;
  const page = readPage(params);
  if (!page.ok) return page;
  const listed = await store.list(projectIds, status.value, page.value);
  if (!listed.ok) return listed;
  return ok(pageOut(page.value, listed.value, shapeIssue));
}

/**
 * @name issueDetail
 * @description One issue by its `iss_` id, or `NOT_FOUND`.
 *
 * @example
 * await issueDetail(store, ["remcostoeten.nl"], "iss_42");
 */
export async function issueDetail(
  store: IssueStore,
  projectIds: string[],
  id: string,
): EngineReply<IssueResponse> {
  const issue = await found(store, projectIds, id);
  return issue.ok ? ok({ data: shapeIssue(issue.value) }) : issue;
}

/**
 * @name issueEvents
 * @description An issue's stored events newest first: the error with its parsed stack, the
 * breadcrumbs, release, environment, page and device.
 *
 * @example
 * await issueEvents(store, ["remcostoeten.nl"], "iss_42", params);
 */
export async function issueEvents(
  store: IssueStore,
  projectIds: string[],
  id: string,
  params: URLSearchParams,
  maps: Nullable<SourceMapDeps> = null,
): EngineReply<IssueEventList> {
  const page = readPage(params);
  if (!page.ok) return page;
  const issue = await found(store, projectIds, id);
  if (!issue.ok) return issue;
  const listed = await store.events(issue.value, page.value);
  if (!listed.ok) return listed;
  const shaped = pageOut(page.value, listed.value, shapeEvent);
  if (!maps) return ok(shaped);
  const cache = new Map<string, Promise<Nullable<SourceMap>>>();
  const data = await Promise.all(
    shaped.data.map(async (event) => {
      const { stack } = event.error;
      const { projectId } = issue.value;
      const frames = await originalFrames(maps, projectId, event.release, stack, cache);
      return { ...event, error: { ...event.error, stack: frames } };
    }),
  );
  return ok({ ...shaped, data });
}

/**
 * @name updateIssue
 * @description Sets an issue's status; resolving stamps `resolvedAt` and a later occurrence
 * reopens it as a regression.
 *
 * @example
 * await updateIssue(store, ["remcostoeten.nl"], "iss_42", "resolved");
 */
export async function updateIssue(
  store: IssueStore,
  projectIds: string[],
  id: string,
  status: IssueStatus,
): EngineReply<UpdatedIssue> {
  const issue = await found(store, projectIds, id);
  if (!issue.ok) return issue;
  const updated = await store.setStatus(issue.value, status);
  if (!updated.ok) return updated;
  return ok({
    data: {
      id: updated.value.id,
      status: updated.value.status,
      resolvedAt: updated.value.resolvedAt ? updated.value.resolvedAt.toISOString() : null,
    },
  });
}

const mutePrefix = "mute_";

function ignoreRule(rule: IgnoreRule): ErrorRule {
  return {
    id: rule.id,
    kind: "ignore",
    field: rule.field,
    pattern: rule.pattern,
    issue: null,
    until: null,
    remaining: null,
    createdAt: rule.createdAt.toISOString(),
  };
}

function muteRule(issue: IssueRecord): ErrorRule {
  return {
    id: `${mutePrefix}${issue.id}`,
    kind: "mute",
    field: null,
    pattern: null,
    issue: issue.id,
    until: issue.mutedUntil ? issue.mutedUntil.toISOString() : null,
    remaining: issue.muteRemaining,
    createdAt: null,
  };
}

/**
 * @name listErrorRules
 * @description A project's ignore patterns, then its muted issues as `mute_<issue>` rules.
 *
 * @example
 * await listErrorRules(store, "remcostoeten.nl");
 */
export async function listErrorRules(
  store: IssueStore,
  projectId: string,
): EngineReply<ErrorRuleList> {
  const ignores = await store.ignores(projectId);
  if (!ignores.ok) return ignores;
  const muted = await store.muted(projectId);
  if (!muted.ok) return muted;
  return ok({
    data: [...ignores.value.map(ignoreRule), ...muted.value.map(muteRule)],
    nextCursor: null,
  });
}

/**
 * @name createErrorRule
 * @description Adds an ignore pattern, matched case-insensitively against new errors' message or
 * stack, or mutes an issue until a date, a number of further occurrences, or whichever comes
 * first.
 *
 * @example
 * await createErrorRule(store, "remcostoeten.nl", { kind: "mute", issue: "iss_42", count: 100 }, now);
 */
export async function createErrorRule(
  store: IssueStore,
  projectId: string,
  body: CreateErrorRule,
  now: Date,
): EngineReply<ErrorRuleResponse> {
  if (body.kind === "ignore") {
    const added = await store.addIgnore(projectId, body.field, body.pattern);
    return added.ok ? ok({ data: ignoreRule(added.value) }) : added;
  }
  if (body.until === undefined && body.count === undefined) {
    return invalid("A mute needs until, count or both");
  }
  const until = body.until === undefined ? null : new Date(body.until);
  if (until && until <= now) {
    return invalid("until must be in the future");
  }
  const issue = await found(store, [projectId], body.issue);
  if (!issue.ok) return issue;
  const muted = await store.mute(issue.value, until, body.count ?? null);
  return muted.ok ? ok({ data: muteRule(muted.value) }) : muted;
}

/**
 * @name deleteErrorRule
 * @description Removes an ignore pattern by its `rule_` id, or unmutes an issue by its
 * `mute_iss_` id, which reopens it.
 *
 * @example
 * await deleteErrorRule(store, "remcostoeten.nl", "mute_iss_42");
 */
export async function deleteErrorRule(
  store: IssueStore,
  projectId: string,
  id: string,
): EngineReply<null> {
  if (id.startsWith(mutePrefix)) {
    const issue = await found(store, [projectId], id.slice(mutePrefix.length));
    if (!issue.ok) return issue;
    if (issue.value.status !== "ignored") {
      return err(engineError("NOT_FOUND", "Error rule not found"));
    }
    const reopened = await store.setStatus(issue.value, "open");
    return reopened.ok ? ok(null) : reopened;
  }
  const removed = await store.removeIgnore(projectId, id);
  if (!removed.ok) return removed;
  return removed.value ? ok(null) : err(engineError("NOT_FOUND", "Error rule not found"));
}
