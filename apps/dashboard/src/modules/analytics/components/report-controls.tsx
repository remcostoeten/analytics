"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useSession } from "@/modules/session/use-session";
import { Select } from "@/shared/ui/select";
import { readViewState, viewQuery } from "../view-state";
import type { ViewState } from "../view-state";

type Props = { project: string; state: ViewState; path: string };
const day = 86400000;

function SavedFilters({
  storageKey,
  state,
  path,
}: {
  storageKey: string;
  state: ViewState;
  path: string;
}) {
  const router = useRouter();
  const [error, setError] = useState(false);
  const [saved, setSaved] = useState(() => {
    try {
      return new URLSearchParams(localStorage.getItem(storageKey) ?? "");
    } catch {
      return null;
    }
  });
  function persist(next: URLSearchParams) {
    try {
      localStorage.setItem(storageKey, next.toString());
      setSaved(next);
      setError(false);
    } catch {
      setError(true);
    }
  }
  if (!saved) return <p>Browser storage unavailable</p>;
  return (
    <details className="relative">
      <summary className="filter-button cursor-pointer">Saved filters</summary>
      <div className="popover absolute left-0 z-20 mt-1 grid w-64 gap-3 p-3">
        {[...saved].map(([name, value]) => (
          <div key={name} className="flex justify-between gap-2">
            <button
              className="truncate text-link"
              onClick={() => {
                const { filters, bots } = readViewState(
                  Object.fromEntries(new URLSearchParams(value)),
                );
                router.push(path + viewQuery({ ...state, filters, bots }), { scroll: false });
              }}
            >
              {name}
            </button>
            <button
              className="ghost-button"
              aria-label={`Delete ${name}`}
              onClick={() => {
                const next = new URLSearchParams(saved);
                next.delete(name);
                persist(next);
              }}
            >
              Delete
            </button>
          </div>
        ))}
        <form
          className="grid gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            const name = event.currentTarget.querySelector("input")?.value.trim();
            if (!name) return;
            const next = new URLSearchParams(saved);
            next.set(
              name,
              viewQuery({ ...readViewState({}), filters: state.filters, bots: state.bots }),
            );
            persist(next);
            event.currentTarget.reset();
          }}
        >
          <input
            name="name"
            required
            maxLength={60}
            aria-label="Filter name"
            placeholder="Filter name"
            className="control-box min-w-0"
          />
          <button className="solid-button">Save current filters</button>
        </form>
        <p className="text-xs text-muted">
          {error ? "Could not save changes." : "Saved in this browser for this project."}
        </p>
      </div>
    </details>
  );
}

export function ReportControls({ state, path, project }: Props) {
  const router = useRouter();
  const user = useSession().user;
  const key = JSON.stringify(["spoar", project, user?.id, "filters"]);
  const [error, setError] = useState(false);
  return (
    <>
      {user ? <SavedFilters key={key} storageKey={key} path={path} state={state} /> : null}
      <details className="relative" key={viewQuery(state)}>
        <summary className="filter-button cursor-pointer">Custom dates</summary>
        <form
          className="popover absolute right-0 z-20 mt-1 grid w-60 gap-3 p-3"
          onSubmit={(event) => {
            event.preventDefault();
            const from =
              event.currentTarget.querySelector<HTMLInputElement>('[name="from"]')?.valueAsNumber ??
              NaN;
            const to =
              (event.currentTarget.querySelector<HTMLInputElement>('[name="to"]')?.valueAsNumber ??
                NaN) + day;
            if (!(from < to && to - from <= 367 * day)) {
              setError(true);
              return;
            }
            setError(false);
            event.currentTarget.closest("details")?.removeAttribute("open");
            router.push(
              path +
                viewQuery({
                  ...state,
                  range: { from: new Date(from).toISOString(), to: new Date(to).toISOString() },
                }),
              { scroll: false },
            );
          }}
        >
          <label className="grid gap-1">
            From (UTC)
            <input type="date" name="from" required defaultValue={state.range?.from.slice(0, 10)} />
          </label>
          <label className="grid gap-1">
            Through (UTC)
            <input
              type="date"
              name="to"
              required
              defaultValue={
                state.range
                  ? new Date(Date.parse(state.range.to) - 1).toISOString().slice(0, 10)
                  : undefined
              }
            />
          </label>
          {error ? <p role="alert">Choose 1 to 367 days.</p> : null}
          <button className="solid-button">Apply dates</button>
        </form>
      </details>
      <Select
        label="Compare with"
        value={state.comparison ?? "previous"}
        options={[
          { value: "previous", label: "Previous period" },
          { value: "year", label: "Previous year" },
        ]}
        onChange={(value) =>
          router.push(
            path + viewQuery({ ...state, comparison: value === "year" ? "year" : undefined }),
            { scroll: false },
          )
        }
      />
    </>
  );
}
