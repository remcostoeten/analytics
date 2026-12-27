"use client";

import { notify } from "@remcostoeten/notifier";
import type { ShareLink } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute, readyValue, useReadOf } from "@/shared/query/read";
import { Button } from "@/shared/ui/button";
import { Code } from "@/shared/ui/code";
import { CopyButton } from "@/shared/ui/copy-button";

import { formatDay } from "../token-form";

type Props = { project: ProjectID };

function shareAddress(token: string) {
  const embed = `${window.location.origin}/dashboard/share/${token}`;
  return { link: embed, frame: `<iframe src="${embed}" width="100%" height="900"></iframe>` };
}

export function ShareLinks({ project }: Props) {
  const queryClient = useQueryClient();
  const links =
    readyValue(
      useReadOf({
        queryKey: ["admin", project, "share-links"],
        queryFn: () => browserClient().shares.list(project),
      }),
    )?.data ?? [];
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const address = token ? shareAddress(token) : null;

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    const result = await browserClient().shares.create(project, { name: name.trim() });
    setBusy(false);
    if (!result.ok) {
      notify.error(failureMessage(result.error, "create the link"));
      return;
    }
    setToken(result.value.data.token);
    setName("");
    await invalidateRoute(queryClient, "share-links");
  }

  async function revoke(link: ShareLink) {
    const confirmed = await notify.confirm(`Revoke ${link.name}? The link stops working.`, {
      confirmLabel: "Revoke",
      cancelLabel: "Keep",
    });
    if (!confirmed) return;
    const result = await browserClient().shares.remove(project, link.id);
    if (!result.ok) {
      notify.error(failureMessage(result.error, `revoke ${link.name}`));
      return;
    }
    await invalidateRoute(queryClient, "share-links");
  }

  return (
    <div className="grid gap-3">
      {address ? (
        <section className="card grid gap-3 border-accent p-4">
          <div className="flex items-center justify-between gap-4">
            <h3 className="caps">Your link</h3>
            <CopyButton value={address.link} />
          </div>
          <Code value={address.link} />
          <div className="flex items-center justify-between gap-4">
            <h3 className="caps">Embed</h3>
            <CopyButton value={address.frame} />
          </div>
          <Code value={address.frame} />
          <p className="text-muted text-xs">Shown once. Revoke it here to close it.</p>
        </section>
      ) : null}
      {links.length > 0 ? (
        <ul className="card divide-y divide-line">
          {links.map((link) => (
            <li key={link.id} className="flex items-center justify-between gap-4 px-4 py-3">
              <span className="grid gap-0.5">
                <span className="text-sm font-medium">{link.name}</span>
                <span className="caps text-muted">used {formatDay(link.lastUsedAt)}</span>
              </span>
              <Button variant="danger" onClick={() => revoke(link)}>
                Revoke
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <form
        className="flex items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void create();
        }}
      >
        <label className="grid flex-1 gap-1 text-xs text-muted">
          Name
          <input
            className="control"
            value={name}
            maxLength={64}
            placeholder="For the client"
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <Button type="submit" variant="ghost" disabled={busy}>
          {busy ? "Creating" : "Create link"}
        </Button>
      </form>
    </div>
  );
}
