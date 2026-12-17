import type { ActiveVisitor, LiveSession } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type ActiveVisitorRow = ActiveVisitor;

export type LiveSessionRow = LiveSession;

export type ReleaseRow = {
  current: string;
  deployedAt: Date;
  newIssuesSince: number;
};

export type WidgetStore = {
  active: (
    project: ProjectID,
    from: Date,
    to: Date,
    limit: number,
  ) => EngineReply<ActiveVisitorRow[]>;
  sessions: (
    project: ProjectID,
    from: Date,
    to: Date,
    limit: number,
  ) => EngineReply<LiveSessionRow[]>;
  perMinute: (project: ProjectID, to: Date, minutes: number) => EngineReply<number[]>;
  release: (project: ProjectID) => EngineReply<Nullable<ReleaseRow>>;
};
