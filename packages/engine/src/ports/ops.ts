import type { BotReason, CruxMetric, JobName, JobStatus } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type { JobName };

export type IngestCount = {
  requests: number;
  accepted: number;
  duplicates: number;
  rejected: number;
  rateLimited: number;
};

export type JobRunRecord = {
  job: JobName;
  startedAt: Date;
  status: JobStatus;
  durationMs: number;
  rowsWritten: Nullable<number>;
  rowsDeleted: Nullable<number>;
  message: Nullable<string>;
};

export type SpeedCheck = {
  projectId: ProjectID;
  metric: CruxMetric;
  checkedAt: Date;
  ours: Nullable<number>;
  crux: Nullable<number>;
  gap: Nullable<number>;
  flagged: boolean;
};

export type OpsMetrics = {
  ingest: IngestCount;
  bots: { scoredAbove50: number; topReasons: { reason: BotReason; events: number }[] };
  jobs: JobRunRecord[];
  speedChecks: SpeedCheck[];
};

export type CheckTarget = { projectId: ProjectID; domain: string };

export type OpsStore = {
  countIngest: (at: Date, count: IngestCount) => EngineReply<null>;
  recordJob: (run: JobRunRecord) => EngineReply<null>;
  metrics: (since: Date) => EngineReply<OpsMetrics>;
  cleanup: (now: Date, batch: number) => EngineReply<{ rowsDeleted: number }>;
  scoreSessions: (from: Date, to: Date) => EngineReply<{ velocity: number; fanout: number }>;
  checkTargets: () => EngineReply<CheckTarget[]>;
  saveChecks: (checks: SpeedCheck[]) => EngineReply<null>;
};
