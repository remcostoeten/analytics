import type { EventID } from "@spoar/shared/semantic";

import type { EventDraft } from "../draft";
import type { EngineReply } from "../errors";

export type InsertOutcome = {
  inserted: EventID[];
  duplicates: EventID[];
};

export type EventStore = {
  insertEvents: (drafts: EventDraft[]) => EngineReply<InsertOutcome>;
  upsertSessions: (drafts: EventDraft[]) => EngineReply<void>;
};
