import type { ErrorRuleField, IssueLevel, IssueStatus } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Counted, Offset } from "./paging";

export type { IssueStatus };

export type IssueRecord = {
  id: string;
  projectId: string;
  title: string;
  culprit: string | null;
  level: IssueLevel;
  status: IssueStatus;
  isRegression: boolean;
  count: number;
  visitors: number;
  firstSeen: Date;
  lastSeen: Date;
  firstRelease: string | null;
  lastRelease: string | null;
  resolvedAt: Date | null;
  mutedUntil: Date | null;
  muteRemaining: number | null;
};

export type IgnoreRule = {
  id: string;
  projectId: string;
  field: ErrorRuleField;
  pattern: string;
  createdAt: Date;
};

export type PendingAlert = {
  issue: IssueRecord;
  kind: "new" | "regression";
  regressedAt: Date | null;
};

export type IssueEventRecord = {
  id: string;
  ts: Date;
  visitorId: string | null;
  sessionId?: string | null;
  path: string;
  props: { [key: string]: unknown };
  release: string | null;
  device: {
    type: string | null;
    browser: string | null;
    browserVersion: string | null;
    os: string | null;
    osVersion: string | null;
    screen: string | null;
    viewport: string | null;
    language: string | null;
    connection: string | null;
  };
};

export type IssueStore = {
  list: (
    projectIds: ProjectID[],
    status: IssueStatus | null,
    page: Offset,
  ) => EngineReply<Counted<IssueRecord>>;
  get: (projectIds: ProjectID[], id: string) => EngineReply<IssueRecord | null>;
  events: (issue: IssueRecord, page: Offset) => EngineReply<Counted<IssueEventRecord>>;
  setStatus: (issue: IssueRecord, status: IssueStatus) => EngineReply<IssueRecord>;
  ignores: (projectId: ProjectID) => EngineReply<IgnoreRule[]>;
  muted: (projectId: ProjectID) => EngineReply<IssueRecord[]>;
  addIgnore: (
    projectId: ProjectID,
    field: IgnoreRule["field"],
    pattern: string,
  ) => EngineReply<IgnoreRule>;
  removeIgnore: (projectId: ProjectID, id: string) => EngineReply<boolean>;
  mute: (issue: IssueRecord, until: Date | null, count: number | null) => EngineReply<IssueRecord>;
  pendingAlerts: (limit: number) => EngineReply<PendingAlert[]>;
  markAlerted: (issues: IssueRecord[]) => EngineReply<null>;
};
