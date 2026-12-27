import { count, desc } from "drizzle-orm";

import { auditLog } from "../db/schema";
import type { AuditStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";

/**
 * @name drizzleAudit
 * @description The `AuditStore` on the `audit_log` table: who changed access, and what it was
 * before and after. Entries are only ever added, and `list` answers them newest first.
 *
 * @example
 * await drizzleAudit(db).record({ actorKind: "user", actorId: "remcostoeten", action: "token.revoke", target: "tok_1", before: null, after: null });
 */
export function drizzleAudit(db: Database): AuditStore {
  return {
    record: (entry) =>
      attempt("Could not write the audit log", async () => {
        await db.insert(auditLog).values({ id: `aud_${crypto.randomUUID()}`, ...entry });
      }),
    list: (page) =>
      attempt("Could not read the audit log", async () => {
        const [total] = await db.select({ total: count() }).from(auditLog);
        const rows = await db
          .select()
          .from(auditLog)
          .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
          .limit(page.limit)
          .offset(page.offset);
        return { rows, total: total?.total ?? 0 };
      }),
  };
}
