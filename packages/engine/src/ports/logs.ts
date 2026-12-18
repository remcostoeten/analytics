import type { IngestTotals, LineKind, LineLevel, LineSource, LogData } from "@spoar/contract";
import type { Nullable, ProjectID, SessionID, VisitorID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { LongPoll } from "./paging";

export type NewLogLine = {
  project: ProjectID;
  ts: Date;
  level: LineLevel;
  kind: LineKind;
  source: LineSource;
  message: string;
  data: LogData;
  visitor: Nullable<VisitorID>;
  session: Nullable<SessionID>;
};

export type LogRecord = NewLogLine & { id: string };

export type LogFilter = {
  project: ProjectID;
  level: Nullable<LineLevel>;
  kind: Nullable<LineKind>;
  source: Nullable<LineSource>;
  visitor: Nullable<VisitorID>;
  search: Nullable<string>;
};

export type LogQuery = {
  filter: LogFilter;
  after: Nullable<string>;
  limit: number;
};

export type LogPage = { lines: LogRecord[]; cursor: string };

export type LogStore = LongPoll<LogQuery, LogPage> & {
  write: (lines: NewLogLine[]) => EngineReply<null>;
  ingestTotals: (project: ProjectID, since: Date) => EngineReply<IngestTotals>;
};
