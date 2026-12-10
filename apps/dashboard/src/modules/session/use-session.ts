import type { ClientError } from "@spoar/client";
import type { AuthSession } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { browserClient } from "@/shared/api/browser-client";
import { useHydrated } from "@/shared/query/hydrated";
import { useRead } from "@/shared/query/read";

const sessionKey = ["spoar", "session"] as const;

const signedOut: AuthSession = { user: null, session: null, role: null, isAdmin: false };

const sessionStaleMs = 5 * 60_000;

export type SessionRead = { known: boolean; session: AuthSession; failed: Nullable<ClientError> };

/**
 * @name useSessionRead
 * @description Who the browser's cookie belongs to, asked from the browser and refreshed every
 * five minutes, with whether the answer has arrived. The shell waits for `known` before it shows
 * the sign-in link, so a signed-in reload never flashes it. When the API cannot be asked, the
 * session reads as signed out with `failed` set, and a failed refresh keeps the last answer, so an
 * outage never looks like a sign-out.
 *
 * @example
 * const { known, session } = useSessionRead();
 * if (!known) return <Skeleton />;
 */
export function useSessionRead(): SessionRead {
  const read = useRead(sessionKey, () => browserClient().system.session(), {
    staleTime: sessionStaleMs,
  });
  const hydrated = useHydrated();
  if (!hydrated || read.status === "loading")
    return { known: false, session: signedOut, failed: null };
  if (read.status === "failed") return { known: true, session: signedOut, failed: read.error };
  return { known: true, session: read.value, failed: null };
}

/**
 * @name useSession
 * @description Who the browser's cookie belongs to, shared with the shell's read. Until the first
 * answer the session reads as signed out, so admin controls appear once it is known and never
 * flash on for a viewer.
 *
 * @example
 * const session = useSession();
 * if (session.isAdmin) showAnnotate();
 */
export function useSession(): AuthSession {
  return useSessionRead().session;
}
