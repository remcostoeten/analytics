"use client";

import { notify } from "@remcostoeten/notifier";
import { annotationKinds } from "@spoar/contract/values";
import type { AnnotationKind } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import { browserClient } from "@/shared/api/browser-client";
import { invalidateRoute } from "@/shared/query/read";
import { isOption } from "@/shared/options";
import { PlusCircleIcon } from "@/shared/ui/icons";
import { Select } from "@/shared/ui/select";
import { useDismiss } from "@/shared/ui/use-dismiss";

import { calendarDay, isCalendarDate, kindLabels } from "../annotations";
import { failureMessage } from "@/shared/api/failure";

type Props = { project: ProjectID };

const isKind = isOption(annotationKinds);

export function AddAnnotation({ project }: Props) {
  const queryClient = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  const root = useDismiss(open, () => setOpen(false));
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(() => calendarDay(new Date().toISOString()));
  const [endDate, setEndDate] = useState("");
  const [kind, setKind] = useState<AnnotationKind>("release");
  const [note, setNote] = useState("");

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        className="filter-button"
        onClick={() => setOpen((value) => !value)}
      >
        <PlusCircleIcon className="size-3.5" />
        Annotate
      </button>
      {open ? (
        <form
          id={id}
          className="popover absolute top-[calc(100%+6px)] right-0 z-20 grid w-72 gap-3 p-3"
          onSubmit={async (event) => {
            event.preventDefault();
            const trimmed = title.trim();
            if (!trimmed || !isCalendarDate(date)) return;
            setBusy(true);
            const result = await browserClient().annotations.create(project, {
              title: trimmed,
              date,
              endDate: isCalendarDate(endDate) ? endDate : null,
              kind,
              note: note.trim() ? note.trim() : null,
            });
            setBusy(false);
            if (!result.ok) {
              notify.error(failureMessage(result.error, "add the annotation"));
              return;
            }
            notify.success("Annotation added");
            setOpen(false);
            setTitle("");
            setNote("");
            setEndDate("");
            await invalidateRoute(queryClient, "annotations");
          }}
        >
          <label className="grid gap-1 text-xs text-muted">
            Title
            <input
              className="control"
              value={title}
              maxLength={120}
              required
              autoFocus
              onChange={(event) => setTitle(event.target.value)}
              placeholder="v2.0 released"
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className="grid gap-1 text-xs text-muted">
              Date (UTC)
              <input
                className="control"
                type="date"
                value={date}
                required
                onChange={(event) => setDate(event.target.value)}
              />
            </label>
            <label className="grid gap-1 text-xs text-muted">
              End date
              <input
                className="control"
                type="date"
                value={endDate}
                min={date}
                onChange={(event) => setEndDate(event.target.value)}
              />
            </label>
          </div>
          <div className="grid gap-1 text-xs text-muted">
            Kind
            <Select
              label="Kind"
              value={kind}
              options={annotationKinds.map((entry) => ({
                value: entry,
                label: kindLabels[entry],
              }))}
              onChange={(next) => {
                if (isKind(next)) setKind(next);
              }}
            />
          </div>
          <label className="grid gap-1 text-xs text-muted">
            Note
            <textarea
              className="control min-h-16"
              value={note}
              maxLength={2000}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" className="ghost-button" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="solid-button" disabled={busy}>
              {busy ? "Adding…" : "Add"}
            </button>
          </div>
        </form>
      ) : null}
    </div>
  );
}
