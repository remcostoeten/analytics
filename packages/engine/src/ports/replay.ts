import type { Result } from "@spoar/shared/result";
import type { Nullable, ProjectID, SessionID, VisitorID } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";

type Answer<Value> = Promise<Result<Value, EngineError>>;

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

export type ReplayPage = { visitor: Nullable<VisitorID>; limit: number; offset: number };

export type ReplayBucket = {
  put: (key: string, body: Uint8Array<ArrayBuffer>) => Answer<null>;
  get: (key: string) => Answer<Nullable<Uint8Array<ArrayBuffer>>>;
  remove: (keys: string[]) => Answer<null>;
};

export type ReplayIndex = {
  add: (chunk: NewReplayChunk, at: Date, dailyBytes: number) => Answer<ReplayAdded>;
  list: (project: ProjectID, page: ReplayPage) => Answer<{ rows: ReplayRecord[]; total: number }>;
  find: (
    project: ProjectID,
    session: SessionID,
  ) => Answer<Nullable<ReplayRecord & { seqs: number[] }>>;
  due: (now: Date, batch: number) => Answer<ReplayChunk[]>;
  remove: (chunks: ReplayChunk[]) => Answer<number>;
};
