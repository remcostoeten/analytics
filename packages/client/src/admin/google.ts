import type { ConnectSearchConsole, SearchConnection, SearchConsoleSignIn } from "@spoar/contract";
import type { Json } from "@spoar/shared/http";

import { toBody } from "../body";
import type { ClientResult, Send } from "../types";

export type GoogleAdmin = {
  status: () => ClientResult<SearchConnection>;
  connect: (options: ConnectSearchConsole) => ClientResult<SearchConsoleSignIn>;
  disconnect: () => ClientResult<null>;
};

/**
 * @name googleAdmin
 * @description The Search Console connection, owner only: `status` says whether a Google account
 * is connected, `connect` answers the address of Google's consent page, which returns to
 * `returnTo`, and `disconnect` deletes the stored token and revokes it at Google.
 *
 * @example
 * const signIn = await googleAdmin(send).connect({ returnTo: window.location.href });
 * if (signIn.ok) window.location.assign(signIn.value.data.url);
 */
export function googleAdmin(send: Send): GoogleAdmin {
  return {
    status: () => send.json<SearchConnection>({ method: "GET", path: "/v2/search-console" }),
    connect: (options) =>
      send.json<SearchConsoleSignIn>({
        method: "POST",
        path: "/v2/search-console/connect",
        body: toBody(options),
      }),
    disconnect: async () => {
      const result = await send.json<Json>({ method: "DELETE", path: "/v2/search-console" });
      return result.ok ? { ok: true, value: null } : result;
    },
  };
}
