import { eq } from "drizzle-orm";

import { googleConnections } from "../db/schema";
import type { GoogleConnectionStore } from "../ports";
import type { Database } from "./drizzle";
import { attempt } from "./drizzle-rows";

const id = "search-console";

/**
 * @name drizzleGoogle
 * @description The `GoogleConnectionStore` on `google_connections`: the one Google account the API
 * reads Search Console with. It only sees the sealed refresh token. Saving replaces the account
 * before it.
 *
 * @example
 * await drizzleGoogle(db).save(sealedToken, new Date());
 */
export function drizzleGoogle(db: Database): GoogleConnectionStore {
  return {
    find: () =>
      attempt("Could not read the Google connection", async () => {
        const [row] = await db
          .select({
            sealedToken: googleConnections.sealedToken,
            updatedAt: googleConnections.updatedAt,
          })
          .from(googleConnections)
          .where(eq(googleConnections.id, id));
        return row ?? null;
      }),
    save: (sealedToken, at) =>
      attempt("Could not store the Google connection", async () => {
        await db
          .insert(googleConnections)
          .values({ id, sealedToken, createdAt: at, updatedAt: at })
          .onConflictDoUpdate({
            target: googleConnections.id,
            set: { sealedToken, updatedAt: at },
          });
      }),
    remove: () =>
      attempt("Could not remove the Google connection", async () => {
        await db.delete(googleConnections).where(eq(googleConnections.id, id));
      }),
  };
}
