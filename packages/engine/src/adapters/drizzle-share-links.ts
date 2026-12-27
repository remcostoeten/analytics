import { and, asc, eq, isNull, lt, or } from "drizzle-orm";

import { shareLinks } from "../db/schema";
import type { ShareLinkStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";

const hourMs = 3_600_000;

/**
 * @name drizzleShareLinks
 * @description The `ShareLinkStore` on the `share_links` table, which holds only the hash of each
 * token. `touch` writes `last_used_at` at most once an hour, since a shared page reads often.
 *
 * @example
 * await drizzleShareLinks(db).byHash(await hasher.sha256(token));
 */
export function drizzleShareLinks(db: Database): ShareLinkStore {
  const columns = {
    id: shareLinks.id,
    projectId: shareLinks.projectId,
    name: shareLinks.name,
    lastUsedAt: shareLinks.lastUsedAt,
    createdAt: shareLinks.createdAt,
  };

  return {
    list: (project) =>
      attempt("Could not list the share links", () =>
        db
          .select(columns)
          .from(shareLinks)
          .where(eq(shareLinks.projectId, project))
          .orderBy(asc(shareLinks.createdAt)),
      ),
    byHash: (hash) =>
      attempt("Could not read the share link", async () => {
        const [row] = await db
          .select(columns)
          .from(shareLinks)
          .where(eq(shareLinks.tokenHash, hash));
        return row ?? null;
      }),
    create: (project, link) =>
      attempt("Could not save the share link", async () => {
        const [row] = await db
          .insert(shareLinks)
          .values({ id: `shr_${crypto.randomUUID()}`, projectId: project, ...link })
          .returning(columns);
        if (!row) throw new Error("The share link was not stored");
        return row;
      }),
    remove: (project, id) =>
      attempt("Could not delete the share link", async () => {
        const rows = await db
          .delete(shareLinks)
          .where(and(eq(shareLinks.projectId, project), eq(shareLinks.id, id)))
          .returning({ id: shareLinks.id });
        return rows.length > 0;
      }),
    touch: (id, at) =>
      attempt("Could not record the share link use", async () => {
        const stale = or(
          isNull(shareLinks.lastUsedAt),
          lt(shareLinks.lastUsedAt, new Date(at.getTime() - hourMs)),
        );
        await db
          .update(shareLinks)
          .set({ lastUsedAt: at })
          .where(and(eq(shareLinks.id, id), stale));
      }),
  };
}
