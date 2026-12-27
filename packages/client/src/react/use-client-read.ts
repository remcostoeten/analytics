import type { Nullable } from "@spoar/shared/semantic";
import { useCallback, useEffect, useState } from "react";

import type { ClientError, ClientResult } from "../types";

export type ClientRead<Value> = {
  status: "loading" | "ready" | "failed";
  value: Nullable<Value>;
  error: Nullable<ClientError>;
  refresh: () => void;
};

type State<Value> = Pick<ClientRead<Value>, "status" | "value" | "error"> & { key: string };

/**
 * @name useClientRead
 * @description One client read, reads and admin reads alike, as React state: `loading`, then
 * `ready` with the value or `failed` with the `ClientError`. It reads again when `key` changes or
 * on `refresh`, keeps the last value while it does, and drops answers that arrive for an older
 * key. In a browser use a client with `credentials: "include"`; never ship an API token.
 *
 * @example
 * const api = createClient({ endpoint, credentials: "include" });
 * const failed = useClientRead(() => api.alerts.deliveries("skriuw", { status: "failed" }), ["deliveries", "skriuw"]);
 */
export function useClientRead<Value>(
  read: () => ClientResult<Value>,
  key: readonly (string | number | boolean | null)[],
): ClientRead<Value> {
  const id = JSON.stringify(key);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State<Value>>({
    key: id,
    status: "loading",
    value: null,
    error: null,
  });

  useEffect(() => {
    let current = true;
    setState((last) => ({
      key: id,
      status: "loading",
      value: last.key === id ? last.value : null,
      error: null,
    }));
    void read().then((result) => {
      if (!current) return;
      setState((last) =>
        result.ok
          ? { key: id, status: "ready", value: result.value, error: null }
          : { key: id, status: "failed", value: last.value, error: result.error },
      );
    });
    return () => {
      current = false;
    };
    // `read` is a new closure on every render; `key` says when the read changed.
  }, [id, attempt]);

  const refresh = useCallback(() => setAttempt((last) => last + 1), []);
  const fresh = state.key === id;
  return {
    status: fresh ? state.status : "loading",
    value: fresh ? state.value : null,
    error: fresh ? state.error : null,
    refresh,
  };
}
