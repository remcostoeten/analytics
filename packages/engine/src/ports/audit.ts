import type { AuditAction, AuditDetail } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Counted, Offset } from "./paging";

export type AuditRecord = {
  id: string;
  actorKind: "user" | "token";
  actorId: string;
  action: AuditAction;
  target: string;
  before: Nullable<AuditDetail>;
  after: Nullable<AuditDetail>;
  createdAt: Date;
};

export type NewAuditRecord = Omit<AuditRecord, "id" | "createdAt">;

export type AuditStore = {
  record: (entry: NewAuditRecord) => EngineReply<void>;
  list: (page: Offset) => EngineReply<Counted<AuditRecord>>;
};
