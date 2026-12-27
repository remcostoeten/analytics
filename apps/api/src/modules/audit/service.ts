import type { AuditEntry, AuditList } from "@spoar/contract";
import { engineError } from "@spoar/engine";
import type { AuditRecord, EngineReply } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";

import { isOwner } from "../../access/rules";
import type { AccessDeps, Caller } from "../../access/types";
import { pageOut, readPage } from "../reads/params";

function entryShape(record: AuditRecord): AuditEntry {
  return {
    id: record.id,
    actor: { kind: record.actorKind, id: record.actorId },
    action: record.action,
    target: record.target,
    before: record.before,
    after: record.after,
    createdAt: record.createdAt.toISOString(),
  };
}

/**
 * @name listAudit
 * @description The audit log, newest first, paged with `limit` and `cursor`. Owner only.
 *
 * @example
 * await listAudit(deps, caller, new URLSearchParams("limit=50"));
 */
export async function listAudit(
  deps: AccessDeps,
  caller: Caller,
  params: URLSearchParams,
): EngineReply<AuditList> {
  if (!isOwner(caller)) {
    return err(engineError("FORBIDDEN", "Reading the audit log needs the owner"));
  }
  const page = readPage(params);
  if (!page.ok) return page;
  const found = await deps.audit.list(page.value);
  return found.ok ? ok(pageOut(page.value, found.value, entryShape)) : found;
}
