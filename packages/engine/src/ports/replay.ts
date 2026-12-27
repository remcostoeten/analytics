import type { Nullable, ProjectID, SessionID, VisitorID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Counted, Offset } from "./paging";

export type ReplayChunk = { projectId: ProjectID; session: SessionID; seq: number };

export type NewReplayChunk = ReplayChunk & { visitor: VisitorID; bytes: number };

export type ReplayAdded = "added" | "full" | "taken";

export type ReplayRecord = {
  session: SessionID;
  visitor: VisitorID;
  startedAt: Date;
  endedAt: Date;
  chunks: number;
  bytes: number;
};

export type ReplayFilters = {
  visitor: Nullable<VisitorID>;
  sessions?: SessionID[];
  page?: Nullable<string>;
  country?: Nullable<string>;
  errors?: boolean;
  minSeconds?: Nullable<number>;
};

export type ReplayPage = Offset & ReplayFilters;

export type ReplayBucket = {
  put: (key: string, body: Uint8Array<ArrayBuffer>) => EngineReply<null>;
  get: (key: string) => EngineReply<Nullable<Uint8Array<ArrayBuffer>>>;
  remove: (keys: string[]) => EngineReply<null>;
};

export type ReplayIndex = {
  add: (chunk: NewReplayChunk, at: Date, dailyBytes: number) => EngineReply<ReplayAdded>;
  list: (project: ProjectID, page: ReplayPage) => EngineReply<Counted<ReplayRecord>>;
  find: (
    project: ProjectID,
    session: SessionID,
  ) => EngineReply<Nullable<ReplayRecord & { seqs: number[] }>>;
  due: (now: Date, batch: number) => EngineReply<ReplayChunk[]>;
  remove: (chunks: ReplayChunk[]) => EngineReply<number>;
};
