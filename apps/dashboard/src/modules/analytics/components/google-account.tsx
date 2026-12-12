"use client";

import { notify } from "@remcostoeten/notifier";
import type { SearchConnection } from "@spoar/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute } from "@/shared/query/read";
import { GoogleIcon } from "@/shared/ui/google-icon";

import { formatRelative } from "../format";

type ConnectProps = { label: string; primary: boolean };

type AccountProps = { connection: SearchConnection["data"] };

export function ConnectGoogle({ label, primary }: ConnectProps) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`${primary ? "solid-button" : "ghost-button"} gap-2`}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        const signIn = await browserClient().google.connect({ returnTo: window.location.href });
        if (!signIn.ok) {
          setBusy(false);
          notify.error(failureMessage(signIn.error, "connect Google"));
          return;
        }
        window.location.assign(signIn.value.data.url);
      }}
    >
      <GoogleIcon className="size-3.5" />
      {busy ? "Opening Google…" : label}
    </button>
  );
}

export function GoogleAccount({ connection }: AccountProps) {
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);

  async function disconnect() {
    const confirmed = await notify.confirm(
      "Disconnect Google? Search Console stops working for every project.",
      { confirmLabel: "Disconnect", cancelLabel: "Keep" },
    );
    if (!confirmed) return;
    setBusy(true);
    const removed = await browserClient().google.disconnect();
    setBusy(false);
    if (!removed.ok) {
      notify.error(failureMessage(removed.error, "disconnect Google"));
      return;
    }
    notify.success("Google disconnected");
    await Promise.all(
      ["google", "searchConsole", "searchIndex"].map((route) =>
        invalidateRoute(queryClient, route),
      ),
    );
  }

  if (connection.source !== "account" || connection.connectedAt === null) return null;
  return (
    <section className="panel-section flex flex-wrap items-center justify-between gap-3">
      <div className="grid gap-1">
        <h2>Google account</h2>
        <p className="text-sm text-muted">
          Connected {formatRelative(connection.connectedAt)}, used for every project.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <ConnectGoogle label="Connect again" primary={false} />
        <button type="button" className="ghost-button" disabled={busy} onClick={disconnect}>
          {busy ? "Disconnecting…" : "Disconnect"}
        </button>
      </div>
    </section>
  );
}
