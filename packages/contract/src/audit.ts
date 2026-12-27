import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { Role, TokenScope } from "./enums";
import { Id, listOf, nullable, oneOf, Timestamp } from "./schema";
import auditList from "../fixtures/AuditList/valid/two.json";

export const AuditAction = oneOf([
  "member.add",
  "member.update",
  "member.remove",
  "member.transfer_ownership",
  "token.create",
  "token.revoke",
  "key.rotate",
]);
export type AuditAction = Static<typeof AuditAction>;

export const AuditDetail = Type.Object(
  {
    role: Type.Optional(Role),
    projectIds: Type.Optional(nullable(Type.Array(Id))),
    name: Type.Optional(Type.String()),
    scope: Type.Optional(TokenScope),
    expiresAt: Type.Optional(nullable(Timestamp)),
    key: Type.Optional(oneOf(["public", "secret"])),
    owner: Type.Optional(Type.String({ description: "The owner's GitHub login." })),
  },
  { description: "The fields an action changed. Keys and token values are never stored." },
);
export type AuditDetail = Static<typeof AuditDetail>;

export const AuditEntry = Type.Object({
  id: Id,
  actor: Type.Object({
    kind: oneOf(["user", "token"]),
    id: Type.String({ description: "A GitHub login, or the id of an API token." }),
  }),
  action: AuditAction,
  target: Type.String({ description: "A GitHub login, token id or project id." }),
  before: nullable(AuditDetail),
  after: nullable(AuditDetail),
  createdAt: Timestamp,
});
export type AuditEntry = Static<typeof AuditEntry>;

export const AuditList = listOf(AuditEntry, { examples: [auditList] });
export type AuditList = Static<typeof AuditList>;
