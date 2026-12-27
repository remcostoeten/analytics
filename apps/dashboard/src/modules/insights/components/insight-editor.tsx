"use client";

import { notify } from "@remcostoeten/notifier";
import type { Insight, InsightKind } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";

import { actionsQuery, segmentsQuery } from "@/modules/analytics/queries";
import { dimensions, periods } from "@/modules/analytics/view-state";
import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute, readyValue, useReadOf } from "@/shared/query/read";
import { Button } from "@/shared/ui/button";
import { Select } from "@/shared/ui/select";

import { insightOf } from "../draft";
import type { InsightDraft } from "../draft";
import { kindLabels, metricOptions } from "../insight";
import { savedQueriesQuery } from "../queries";
import { InsightCard } from "./insight-card";

type Props = {
  project: ProjectID;
  editing: Insight["id"] | null;
  initial: InsightDraft;
  onClose: () => void;
};

type PickProps = {
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
};

const kindOptions = (Object.keys(kindLabels) as InsightKind[]).map((value) => ({
  value,
  label: kindLabels[value],
}));

const directions = [
  { value: "next", label: "Pages after it" },
  { value: "previous", label: "Pages before it" },
];

const intervals = [
  { value: "week", label: "Weeks" },
  { value: "month", label: "Months" },
];

const charts = [
  { value: "line", label: "Chart" },
  { value: "table", label: "Table" },
];

function Pick({ label, value, options, onChange }: PickProps) {
  return (
    <div className="grid w-52 gap-1 text-xs text-muted">
      {label}
      <Select label={label} value={value} options={options} onChange={onChange} />
    </div>
  );
}

function Fields({
  project,
  draft,
  set,
}: {
  project: ProjectID;
  draft: InsightDraft;
  set: (changes: Partial<InsightDraft>) => void;
}) {
  const actions = readyValue(useReadOf(actionsQuery(project)))?.data ?? [];
  const segments = readyValue(useReadOf(segmentsQuery(project)))?.data ?? [];
  const saved = readyValue(
    useReadOf(savedQueriesQuery(project), { enabled: draft.kind === "sql" }),
  );
  const none = { value: "", label: "Any" };

  return (
    <div className="flex flex-wrap items-end gap-3">
      <Pick
        label="Kind"
        value={draft.kind}
        options={kindOptions}
        onChange={(value) => set({ kind: kindOptions.find((o) => o.value === value)?.value })}
      />
      {draft.kind === "trend" || draft.kind === "breakdown" ? (
        <Pick
          label="Metric"
          value={draft.metric}
          options={metricOptions}
          onChange={(metric) => set({ metric })}
        />
      ) : null}
      {draft.kind === "breakdown" ? (
        <Pick
          label="Split by"
          value={draft.dimension}
          options={dimensions}
          onChange={(dimension) => set({ dimension })}
        />
      ) : null}
      {draft.kind === "paths" ? (
        <>
          <label className="grid w-52 gap-1 text-xs text-muted">
            Page
            <input
              className="control"
              value={draft.page}
              onChange={(event) => set({ page: event.target.value })}
            />
          </label>
          <Pick
            label="Show"
            value={draft.direction}
            options={directions}
            onChange={(direction) => set({ direction })}
          />
        </>
      ) : null}
      {draft.kind === "retention" || draft.kind === "lifecycle" ? (
        <Pick
          label="Grouped by"
          value={draft.interval}
          options={intervals}
          onChange={(interval) => set({ interval })}
        />
      ) : null}
      {draft.kind === "sql" ? (
        <Pick
          label="Saved query"
          value={draft.savedQuery}
          options={[
            { value: "", label: "Choose one" },
            ...(saved?.data ?? []).map((query) => ({ value: query.id, label: query.name })),
          ]}
          onChange={(savedQuery) => set({ savedQuery })}
        />
      ) : (
        <>
          <label className="grid w-52 gap-1 text-xs text-muted">
            Only event
            <input
              className="control"
              value={draft.event}
              placeholder="signup"
              onChange={(event) => set({ event: event.target.value })}
            />
          </label>
          {actions.length > 0 ? (
            <Pick
              label="Only action"
              value={draft.action}
              options={[none, ...actions.map((a) => ({ value: a.name, label: a.name }))]}
              onChange={(action) => set({ action })}
            />
          ) : null}
          {segments.length > 0 ? (
            <Pick
              label="Segment"
              value={draft.segment}
              options={[none, ...segments.map((s) => ({ value: s.name, label: s.name }))]}
              onChange={(segment) => set({ segment })}
            />
          ) : null}
        </>
      )}
      <Pick
        label="Period"
        value={draft.period}
        options={periods}
        onChange={(period) => set({ period })}
      />
      {draft.kind === "trend" ? (
        <Pick
          label="Show as"
          value={draft.chart}
          options={charts}
          onChange={(chart) => set({ chart: chart === "table" ? "table" : "line" })}
        />
      ) : null}
    </div>
  );
}

export function InsightEditor({ project, editing, initial, onClose }: Props) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);
  const insight = insightOf(draft);
  const preview = useDeferredValue(insight);
  const runnable = preview.kind !== "sql" || Boolean(preview.savedQuery);

  async function save() {
    if (!insight.name) {
      notify.error("Give the insight a name");
      return;
    }
    setBusy(true);
    const insights = browserClient().insights;
    const result = editing
      ? await insights.update(project, editing, insight)
      : await insights.create(project, insight);
    setBusy(false);
    if (!result.ok) {
      notify.error(failureMessage(result.error, "save the insight"));
      return;
    }
    notify.success(`Saved ${insight.name}`);
    await invalidateRoute(queryClient, "insights");
    onClose();
  }

  return (
    <form
      className="panel-section grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <h2 className="text-base font-semibold">{editing ? "Change insight" : "New insight"}</h2>
      <label className="grid max-w-md gap-1 text-xs text-muted">
        Name
        <input
          className="control"
          value={draft.name}
          maxLength={120}
          onChange={(event) => setDraft({ ...draft, name: event.target.value })}
        />
      </label>
      <Fields
        project={project}
        draft={draft}
        set={(changes) => setDraft((current) => ({ ...current, ...changes }))}
      />
      {runnable ? (
        <InsightCard
          project={project}
          insight={{
            ...preview,
            savedQuery: preview.savedQuery ?? null,
            chart: preview.chart ?? null,
          }}
          title="Preview"
        />
      ) : (
        <p className="text-sm text-muted">Choose a saved query to see a preview.</p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving" : "Save insight"}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
