import type { AuditList, PageQuery } from "@spoar/contract";

import type { ClientResult, Send } from "../types";

export type AuditAdmin = {
  list: (query?: PageQuery) => ClientResult<AuditList>;
};

/**
 * @name auditAdmin
 * @description The audit log, owner only: who changed members, API tokens and project keys, newest
 * first.
 *
 * @example
 * const changes = await auditAdmin(send).list({ limit: 50 });
 */
export function auditAdmin(send: Send): AuditAdmin {
  return {
    list: (query = {}) =>
      send.json<AuditList>({ method: "GET", path: "/v2/admin/audit", query: { ...query } }),
  };
}
