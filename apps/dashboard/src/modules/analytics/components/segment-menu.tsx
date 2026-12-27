"use client";

import { notify } from "@remcostoeten/notifier";
import type { Segment } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";

import { useSession } from "@/modules/session/use-session";
import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute, readyValue, useReadOf } from "@/shared/query/read";
import { Select } from "@/shared/ui/select";
import { useDismiss } from "@/shared/ui/use-dismiss";

import { segmentsQuery } from "../queries";
import { viewQuery } from "../view-state";
import type { ControlProps } from "../view-state";

type Props = ControlProps & { project: ProjectID };

type SaveProps = Props & { segments: Segment[] };

function SaveSegment({ project, path, state, segments }: SaveProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  async function save() {
    const trimmed = name.trim();
    if (!trimmed) return;
    setBusy(true);
    const filters = Object.fromEntries(Object.entries(state.filters));
    const existing = segments.find((segment) => segment.name === trimmed);
    const admin = browserClient().segments;
    const result = existing
      ? await admin.update(project, existing.id, { filters })
      : await admin.create(project, { name: trimmed, filters });
    setBusy(false);
    if (!result.ok) {
      notify.error(failureMessage(result.error, "save the segment"));
      return;
    }
    notify.success(existing ? `Updated ${trimmed}` : `Saved ${trimmed}`);
    setOpen(false);
    setName("");
    await invalidateRoute(queryClient, "segments");
    router.push(`${path}${viewQuery({ ...state, filters: {}, segment: trimmed })}`);
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        className="filter-button"
        onClick={() => setOpen((value) => !value)}
      >
        Save segment
      </button>
      {open ? (
        <form
          id={id}
          className="popover absolute top-[calc(100%+6px)] left-0 z-20 grid w-64 gap-3 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <label className="grid gap-1 text-xs text-muted">
            Name
            <input
              className="control"
              value={name}
              maxLength={64}
              required
              autoFocus
              placeholder="dutch-mobile"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="ghost-button" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="solid-button" disabled={busy}>
              {busy ? "Saving" : "Save"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

export function SegmentMenu({ project, path, state }: Props) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { isAdmin } = useSession();
  const segments = readyValue(useReadOf(segmentsQuery(project)))?.data ?? [];
  const applied = segments.find((segment) => segment.name === state.segment);
  const filtered = Object.keys(state.filters).length > 0;

  async function remove(segment: Segment) {
    const confirmed = await notify.confirm(`Delete the segment ${segment.name}?`, {
      confirmLabel: "Delete",
      cancelLabel: "Keep",
    });
    if (!confirmed) return;
    const result = await browserClient().segments.remove(project, segment.id);
    if (!result.ok) {
      notify.error(failureMessage(result.error, `delete ${segment.name}`));
      return;
    }
    await invalidateRoute(queryClient, "segments");
    router.push(`${path}${viewQuery({ ...state, segment: undefined })}`);
  }

  return (
    <>
      {segments.length > 0 ? (
        <Select
          label="Segment"
          className="h-8 w-44 py-0"
          value={state.segment ?? ""}
          options={[
            { value: "", label: "All traffic" },
            ...segments.map((segment) => ({ value: segment.name, label: segment.name })),
          ]}
          onChange={(name) =>
            router.push(`${path}${viewQuery({ ...state, segment: name || undefined })}`)
          }
        />
      ) : null}
      {isAdmin && filtered ? (
        <SaveSegment project={project} path={path} state={state} segments={segments} />
      ) : null}
      {isAdmin && applied ? (
        <button type="button" className="filter-button" onClick={() => remove(applied)}>
          Delete segment
        </button>
      ) : null}
    </>
  );
}
