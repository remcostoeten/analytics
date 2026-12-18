"use client";

import { notify } from "@remcostoeten/notifier";
import { useEffect, useState } from "react";
import type { ProjectID } from "@spoar/shared/semantic";

import { Button } from "@/shared/ui/button";
import { Tip } from "@/shared/ui/tip";
import { removeProject } from "../actions";
import { failureMessage } from "@/shared/api/failure";

type Props = { project: ProjectID; name: string };

export function DeleteProjectPanel({ project, name }: Props) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!asking || busy) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setAsking(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [asking, busy]);

  async function remove() {
    setBusy(true);
    const result = await removeProject(project);
    setBusy(false);
    if (!result.ok) notify.error(failureMessage(result.error, "delete the project"));
  }

  return (
    <section className="card grid gap-3 p-4">
      <div className="flex items-center justify-between gap-4">
        <h2 className="caps flex items-center gap-1.5">
          Delete project
          <Tip label="About deleting a project">
            Removes the project and all of its collected data for good. This cannot be undone, and
            your site stops being tracked.
          </Tip>
        </h2>
        <Button
          variant={asking ? "ghost" : "danger"}
          disabled={busy}
          aria-expanded={asking}
          onClick={() => setAsking(!asking)}
        >
          {asking ? "Keep" : "Delete"}
        </Button>
      </div>
      <p className="text-muted text-xs">
        Owner only. The id stays reserved until the cleanup job has purged the project's rows.
      </p>
      {asking ? (
        <div className="grid gap-3 border-line border-t pt-3">
          <p role="alert" className="text-sm">
            Delete {name}? Its keys stop working at once, and all its events, sessions and visitors
            are deleted for good.
          </p>
          <div>
            <Button variant="danger" disabled={busy} onClick={remove}>
              {busy ? "Deleting" : "Delete project"}
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
