"use client";

import { notify } from "@remcostoeten/notifier";
import type { ApiToken } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";
import { useState } from "react";

import { Button } from "@/shared/ui/button";
import { EmptyState, KeyIllustration } from "@/shared/ui/empty-state";
import { revokeToken } from "../actions";
import { formatDay } from "../token-form";
import { failureMessage } from "@/shared/api/failure";

type Props = { tokens: ApiToken[] };

export function TokenList({ tokens }: Props) {
  const [busy, setBusy] = useState<Nullable<string>>(null);

  if (tokens.length === 0) {
    return (
      <EmptyState
        className="[--es-surface:var(--bg)]"
        title="No tokens yet"
        description="Create a token below to read your analytics from scripts, CI or another frontend."
        illustration={<KeyIllustration />}
      />
    );
  }

  async function revoke(token: ApiToken) {
    const confirmed = await notify.confirm(
      `Revoke ${token.name}? Requests with it fail from then on.`,
      { confirmLabel: "Revoke", cancelLabel: "Keep" },
    );
    if (!confirmed) return;
    setBusy(token.id);
    const result = await revokeToken(token.id);
    setBusy(null);
    if (!result.ok) {
      notify.error(failureMessage(result.error, `revoke ${token.name}`));
      return;
    }
    notify.success(`Revoked ${token.name}`);
  }

  return (
    <ul className="card divide-y divide-line">
      {tokens.map((token) => (
        <li key={token.id} className="flex items-center justify-between gap-4 px-4 py-3">
          <span className="grid gap-0.5">
            <span className="text-sm font-medium">{token.name}</span>
            <span className="text-muted font-mono text-xs">
              {token.scope} ·{" "}
              {token.projectIds === null ? "every project" : token.projectIds.join(", ")}
            </span>
          </span>
          <span className="flex items-center gap-4">
            <span className="caps text-muted hidden sm:inline">
              used {formatDay(token.lastUsedAt)} · expires {formatDay(token.expiresAt)}
            </span>
            <Button variant="danger" disabled={busy !== null} onClick={() => revoke(token)}>
              {busy === token.id ? "Revoking" : "Revoke"}
            </Button>
          </span>
        </li>
      ))}
    </ul>
  );
}
