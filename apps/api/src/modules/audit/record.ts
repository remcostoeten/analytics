import type { AuditAction, AuditDetail } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { AccessDeps, Caller } from "../../access/types";

export type AuditedChange = {
  action: AuditAction;
  target: string;
  before?: Nullable<AuditDetail>;
  after?: Nullable<AuditDetail>;
};

function actorOf(caller: Caller) {
  if (caller.kind === "user") {
    return { actorKind: "user" as const, actorId: caller.signedIn.login ?? caller.signedIn.userId };
  }
  return caller.kind === "token" ? { actorKind: "token" as const, actorId: caller.tokenId } : null;
}

/**
 * @name recordAudit
 * @description Writes one audit log entry for a change that has already happened. A failed write is
 * logged and does not fail the request, since the answer may carry a key that is shown only once.
 *
 * @example
 * await recordAudit(deps, caller, { action: "token.revoke", target: "tok_1" });
 */
export async function recordAudit(
  deps: AccessDeps,
  caller: Caller,
  change: AuditedChange,
): Promise<void> {
  const actor = actorOf(caller);
  if (!actor) return;
  const { action, target, before = null, after = null } = change;
  const written = await deps.audit.record({ ...actor, action, target, before, after });
  if (!written.ok) console.error(`[audit] ${action} ${target}: ${written.error.message}`);
}
