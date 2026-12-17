import type {
  EventRow,
  Person,
  PersonRow,
  SessionEvents,
  SessionRow,
  Visit,
  VisitorDetail,
  VisitorRow,
} from "@spoar/contract";
import type { Nullable, ProjectID, SessionID, VisitorID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Offset } from "./paging";
import type { ReadScope } from "./reads";

export type Keyset = { ts: string; id: string };

export type Page<Row> = { rows: Row[]; next: Nullable<Keyset>; total: Nullable<number> };

export type MarkedVisitor = { eventsUpdated: number; sessionsUpdated: number };

export type DetailStore = {
  events: (
    scope: ReadScope,
    name: Nullable<string>,
    limit: number,
    after: Nullable<Keyset>,
  ) => EngineReply<Page<EventRow>>;
  visitors: (scope: ReadScope, page: Offset) => EngineReply<Page<VisitorRow>>;
  visitor: (
    project: ProjectID,
    visitor: VisitorID,
    now: Date,
  ) => EngineReply<Nullable<VisitorDetail["data"]>>;
  markVisitor: (
    project: ProjectID,
    visitor: VisitorID,
    internal: boolean,
  ) => EngineReply<Nullable<MarkedVisitor>>;
  sessions: (scope: ReadScope, page: Offset) => EngineReply<Page<SessionRow>>;
  sessionEvents: (
    project: ProjectID,
    session: SessionID,
    limit: number,
    after: Nullable<Keyset>,
  ) => EngineReply<
    Nullable<{ session: SessionEvents["session"]; page: Page<SessionEvents["data"][number]> }>
  >;
  visits: (project: ProjectID, visitor: VisitorID, page: Offset) => EngineReply<Page<Visit>>;
  people: (projects: ProjectID[], page: Offset) => EngineReply<Page<PersonRow>>;
  person: (projects: ProjectID[], userId: string) => EngineReply<Nullable<Person>>;
};
