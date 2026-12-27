"use client";

import { notify } from "@remcostoeten/notifier";
import type { Action } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useDeferredValue, useState } from "react";

import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { isOption } from "@/shared/options";
import { invalidateRoute, useReadOf } from "@/shared/query/read";
import { Button } from "@/shared/ui/button";
import { Select } from "@/shared/ui/select";

import { emptyMatcher, matcherKinds, matchersOf, triggerModes, triggerOf } from "../action-form";
import type { ActionDraft, MatcherDraft } from "../action-form";
import { actionPreviewQuery } from "../queries";

type Props = {
  project: ProjectID;
  editing: Action["id"] | null;
  initial: ActionDraft;
  onClose: () => void;
};

type FieldProps = {
  label: string;
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
};

const isKind = isOption(matcherKinds);
const isMode = isOption(triggerModes);

function Field({ label, value, placeholder, onChange }: FieldProps) {
  return (
    <label className="grid min-w-0 flex-1 gap-1 text-xs text-muted">
      {label}
      <input
        className="control"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

function MatcherFields({
  matcher,
  onChange,
}: {
  matcher: MatcherDraft;
  onChange: (changes: Partial<MatcherDraft>) => void;
}) {
  if (matcher.kind === "page") {
    return (
      <Field
        label="Path"
        value={matcher.path}
        placeholder="/docs/*"
        onChange={(path) => onChange({ path })}
      />
    );
  }
  if (matcher.kind === "element") {
    return (
      <>
        <Field
          label="Text"
          value={matcher.text}
          placeholder="Upgrade*"
          onChange={(text) => onChange({ text })}
        />
        <Field
          label="Selector"
          value={matcher.selector}
          placeholder={'button[id="upgrade"]'}
          onChange={(selector) => onChange({ selector })}
        />
        <Field
          label="Link to"
          value={matcher.href}
          placeholder="/checkout/*"
          onChange={(href) => onChange({ href })}
        />
      </>
    );
  }
  return (
    <>
      <Field
        label="Event"
        value={matcher.event}
        placeholder="signup"
        onChange={(event) => onChange({ event })}
      />
      <Field
        label="Prop (optional)"
        value={matcher.prop}
        placeholder="plan"
        onChange={(prop) => onChange({ prop })}
      />
      <Field
        label="Equals"
        value={matcher.value}
        placeholder="pro"
        onChange={(value) => onChange({ value })}
      />
    </>
  );
}

function Matches({ project, draft }: { project: ProjectID; draft: ActionDraft }) {
  const matchers = useDeferredValue(matchersOf(draft));
  const preview = useReadOf(actionPreviewQuery(project, matchers), {
    enabled: matchers.length > 0,
  });
  if (matchers.length === 0) return <p className="text-xs text-muted">Fill in a matcher.</p>;
  if (preview.status === "failed") {
    return <p className="text-xs text-err">{failureMessage(preview.error, "count the matches")}</p>;
  }
  return (
    <p className="text-xs text-muted" aria-live="polite">
      {preview.status === "loading"
        ? "Counting matches"
        : `${preview.value.data.matches} matching events in the last 7 days`}
    </p>
  );
}

export function ActionEditor({ project, editing, initial, onClose }: Props) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [busy, setBusy] = useState(false);

  function change(index: number, changes: Partial<MatcherDraft>) {
    setDraft((current) => ({
      ...current,
      matchers: current.matchers.map((matcher, at) =>
        at === index ? { ...matcher, ...changes } : matcher,
      ),
    }));
  }

  async function save() {
    const matchers = matchersOf(draft);
    const name = draft.name.trim();
    const trigger = triggerOf(draft);
    if (!name || matchers.length === 0) {
      notify.error("Give the action a name and at least one matcher");
      return;
    }
    if (draft.trigger === "hourly" && !trigger) {
      notify.error("The number of matches must be a whole number");
      return;
    }
    setBusy(true);
    const actions = browserClient().actions;
    const input = { name, matchers, trigger };
    const result = editing
      ? await actions.update(project, editing, input)
      : await actions.create(project, input);
    setBusy(false);
    if (!result.ok) {
      notify.error(failureMessage(result.error, "save the action"));
      return;
    }
    notify.success(`Saved ${name}`);
    await invalidateRoute(queryClient, "actions");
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
      <h2 className="text-base font-semibold">{editing ? "Change action" : "New action"}</h2>
      <div className="flex max-w-md">
        <Field
          label="Name"
          value={draft.name}
          placeholder="upgrade-click"
          onChange={(name) => setDraft({ ...draft, name })}
        />
      </div>
      <fieldset className="grid gap-3">
        <legend className="text-sm text-muted">An event counts when any of these match</legend>
        {draft.matchers.map((matcher, index) => (
          <div key={index} className="flex flex-wrap items-end gap-2">
            <div className="grid w-44 gap-1 text-xs text-muted">
              Match
              <Select
                label={`Kind of matcher ${index + 1}`}
                value={matcher.kind}
                options={matcherKinds}
                onChange={(kind) => {
                  if (isKind(kind)) change(index, { kind });
                }}
              />
            </div>
            <MatcherFields matcher={matcher} onChange={(changes) => change(index, changes)} />
            {draft.matchers.length > 1 ? (
              <Button
                variant="ghost"
                onClick={() =>
                  setDraft({ ...draft, matchers: draft.matchers.filter((_, at) => at !== index) })
                }
              >
                Remove
              </Button>
            ) : null}
          </div>
        ))}
        {draft.matchers.length < 10 ? (
          <div>
            <Button
              variant="ghost"
              onClick={() => setDraft({ ...draft, matchers: [...draft.matchers, emptyMatcher()] })}
            >
              Add matcher
            </Button>
          </div>
        ) : null}
      </fieldset>
      <Matches project={project} draft={draft} />
      <div className="flex flex-wrap items-end gap-2">
        <div className="grid w-72 gap-1 text-xs text-muted">
          Alert
          <Select
            label="Alert"
            value={draft.trigger}
            options={triggerModes}
            onChange={(trigger) => {
              if (isMode(trigger)) setDraft({ ...draft, trigger });
            }}
          />
        </div>
        {draft.trigger === "hourly" ? (
          <label className="grid w-32 gap-1 text-xs text-muted">
            More than
            <input
              className="control"
              type="number"
              min={0}
              value={draft.threshold}
              onChange={(event) => setDraft({ ...draft, threshold: event.target.value })}
            />
          </label>
        ) : null}
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? "Saving" : "Save action"}
        </Button>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
