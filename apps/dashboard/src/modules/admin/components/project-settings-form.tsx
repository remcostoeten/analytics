"use client";

import { notify } from "@remcostoeten/notifier";
import type { Project } from "@spoar/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { projectsKey } from "@/modules/analytics/use-projects";

import { privacyUrl } from "@/modules/privacy/facts";

import { Button } from "@/shared/ui/button";
import { CopyButton } from "@/shared/ui/copy-button";
import { ChoiceCards } from "@/shared/ui/choice-cards";
import { Field } from "@/shared/ui/field";
import { SwitchRow } from "@/shared/ui/switch-row";
import { updateProject } from "../actions";
import { changesOf, draftOf } from "../settings-draft";
import { fieldErrors, visibilityChoices } from "../form";
import type { FieldErrors } from "../form";
import { OriginsInput } from "./origins-input";
import { failureMessage } from "@/shared/api/failure";

type Props = { project: Project; canReplay: boolean };

export function ProjectSettingsForm({ project, canReplay }: Props) {
  const [draft, setDraft] = useState(() => draftOf(project));
  const [errors, setErrors] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const changes = changesOf(project, draft);
  const dirty = Object.keys(changes).length > 0;

  return (
    <form
      className="grid gap-7"
      onSubmit={async (event) => {
        event.preventDefault();
        if (!dirty) return;
        setBusy(true);
        setErrors({});
        const result = await updateProject(project.id, changes);
        setBusy(false);
        if (!result.ok) {
          setErrors(fieldErrors(result.error));
          notify.error(failureMessage(result.error, "save the settings"));
          return;
        }
        notify.success("Settings saved");
        void queryClient.invalidateQueries({ queryKey: projectsKey });
      }}
    >
      <section className="grid gap-4">
        <h3 className="text-sm font-medium">General</h3>
        <Field label="Name" htmlFor="name" error={errors.name}>
          <input
            id="name"
            className="control"
            autoComplete="off"
            maxLength={128}
            required
            value={draft.name}
            aria-invalid={errors.name ? "true" : undefined}
            onChange={(event) => setDraft({ ...draft, name: event.target.value })}
          />
        </Field>
        <Field
          label="Domain"
          htmlFor="domain"
          tip="The site this project measures. The SEO check, Search Console and speed data from Chrome look up this address."
          error={errors.domain}
          hint="The site's host, such as example.com. If the site moved, add its new address to the allowed origins too."
        >
          <input
            id="domain"
            className="control"
            autoComplete="off"
            spellCheck={false}
            maxLength={253}
            required
            value={draft.domain}
            aria-invalid={errors.domain ? "true" : undefined}
            onChange={(event) => setDraft({ ...draft, domain: event.target.value })}
          />
        </Field>
        <ChoiceCards
          name="visibility"
          label="Visibility"
          tip="Who can read this project's numbers. Public: anyone, even signed out, sees totals like page views. Private: only team members and tokens added to this project."
          value={draft.visibility}
          choices={visibilityChoices}
          onChange={(visibility) => setDraft({ ...draft, visibility })}
          error={errors.visibility}
        />
      </section>
      <section className="grid gap-4">
        <h3 className="text-sm font-medium">Ingest</h3>
        <Field
          label="Allowed origins"
          htmlFor="allowedOrigins"
          tip="The websites allowed to send data to this project. An origin is the address a site loads from, like https://example.com. Data from any other address is turned away, so list every address your site uses, including the www version."
          error={errors.allowedOrigins}
          hint="Press Enter after each origin, matched exactly. None accepts events from every origin."
        >
          <OriginsInput
            id="allowedOrigins"
            values={draft.allowedOrigins}
            placeholder="Every origin is accepted"
            invalid={Boolean(errors.allowedOrigins)}
            onChange={(allowedOrigins) => setDraft({ ...draft, allowedOrigins })}
          />
        </Field>
      </section>
      <section className="grid gap-3">
        <h3 className="text-sm font-medium">Data retention</h3>
        <div className="settings-group">
          <SwitchRow
            id="retentionEnabled"
            label="Automatic deletion"
            tip="Off keeps all of this project's data. On makes the cleanup and rollup jobs permanently delete its events, sessions, speed samples, logs and alert history older than the chosen number of days. Deleted data cannot be restored."
            hint="Off by default. Turning this on permanently deletes data older than the chosen days."
            checked={draft.retentionEnabled}
            onChange={(retentionEnabled) => setDraft({ ...draft, retentionEnabled })}
          />
        </div>
        {draft.retentionEnabled ? (
          <Field
            label="Keep data for"
            htmlFor="retentionDays"
            error={errors.retentionDays}
            hint="Data older than this is permanently deleted and cannot be restored."
          >
            <div className="flex items-center gap-2">
              <input
                id="retentionDays"
                className="control max-w-28 font-mono [--control-focus-background:color-mix(in_srgb,var(--accent)_10%,var(--surface))]"
                type="number"
                min={1}
                max={3650}
                required
                value={draft.retentionDays}
                aria-invalid={errors.retentionDays ? "true" : undefined}
                onChange={(event) => setDraft({ ...draft, retentionDays: event.target.value })}
              />
              <span className="text-muted text-sm">days</span>
            </div>
          </Field>
        ) : null}
      </section>
      <section className="grid gap-3">
        <h3 className="text-sm font-medium">Access</h3>
        <div className="settings-group">
          <SwitchRow
            id="publicVisitorData"
            label="Public visitor data"
            tip="Only works when Visibility is set to public. Off: people who are not signed in see totals only, like page views. On: anyone can open the visitor list, see what each visitor did, who is online now, and the errors they ran into. Owners, admins and analysts on this project always see this. To share it with a few people, leave this off and add them as analysts under Members."
            hint="Lets anyone, even signed out, see individual visitors on a public project. Off shows them totals only."
            checked={draft.publicVisitorData}
            onChange={(publicVisitorData) => setDraft({ ...draft, publicVisitorData })}
          />
          <SwitchRow
            id="sqlEnabled"
            label="SQL console"
            tip="Lets trusted people type their own questions about the data in a query language called SQL. It is read only, so nothing can be changed or deleted this way."
            hint="Admins, analysts and sql tokens may run read-only SQL on this project."
            checked={draft.sqlEnabled}
            onChange={(sqlEnabled) => setDraft({ ...draft, sqlEnabled })}
          />
          <SwitchRow
            id="debugConsole"
            label="Debug console"
            tip="A hidden panel on your own site for checking this project's data while you build: SQL queries and the events the project rejected. Admins of this project open it with Ctrl+Shift+K after signing in through a popup. The site must be listed in the project's allowed origins and render the debug console. Nobody else sees it. The SQL tab needs the SQL console switch on."
            hint="Admins may open the debug console with Ctrl+Shift+K on sites that render <Analytics debugConsole />. Its SQL tab needs the SQL console on."
            checked={draft.debugConsole}
            onChange={(debugConsole) => setDraft({ ...draft, debugConsole })}
          />
        </div>
      </section>
      <section className="grid gap-3">
        <h3 className="text-sm font-medium">Features</h3>
        <div className="settings-group">
          {canReplay ? (
            <SwitchRow
              id="replayEnabled"
              label="Session replay"
              tip="Records visits so you can watch them next to their events. Needs the replay plugin from @spoar/sdk/replay on your site, and only records visitors who gave consent. Form values and page text are masked. Recordings are never public and stay until you delete them or turn on automatic deletion."
              hint="Records what visitors see and do. Needs the replay plugin and the visitor's consent."
              checked={draft.replayEnabled}
              onChange={(replayEnabled) => setDraft({ ...draft, replayEnabled })}
            />
          ) : null}
          <SwitchRow
            id="llmEnabled"
            label="AI costs"
            tip="Stores the cost, duration and errors of the AI calls your app makes, and adds an AI costs page to the sidebar. Needs observeLlm from @spoar/sdk/llm on your server. Prompts, answers and your provider key are never sent."
            hint="Records what the AI calls in your app cost. Needs a few lines of code in your app first."
            checked={draft.llmEnabled}
            onChange={(llmEnabled) => setDraft({ ...draft, llmEnabled })}
          />
        </div>
      </section>
      <section className="grid gap-3">
        <h3 className="text-sm font-medium">Privacy</h3>
        <div className="settings-group">
          <SwitchRow
            id="privacyPage"
            label="Public privacy page"
            tip="A public page that lists what this project collects, what it does not, how long data is kept and where it runs, taken from these settings and the last 30 days of data. Link it from your privacy policy. It shows no analytics numbers, so it is public even for a private project. It is not a privacy policy."
            hint="Off by default. While off, the page and its API route answer 404."
            checked={draft.privacyPage}
            onChange={(privacyPage) => setDraft({ ...draft, privacyPage })}
          />
        </div>
        {draft.privacyPage ? (
          <div className="grid gap-1.5">
            <div className="flex items-center gap-2">
              <code className="card min-w-0 flex-1 truncate px-3 py-1.5 font-mono text-xs">
                {privacyUrl(project.id)}
              </code>
              <CopyButton value={privacyUrl(project.id)} />
            </div>
            {project.privacyPage ? null : (
              <p className="text-muted text-xs">The page goes live when you save.</p>
            )}
          </div>
        ) : null}
      </section>
      <div className="flex items-center gap-3 border-line border-t pt-4">
        <Button type="submit" disabled={busy || !dirty}>
          {busy ? "Saving" : "Save"}
        </Button>
        {dirty ? (
          <Button variant="ghost" onClick={() => setDraft(draftOf(project))}>
            Reset
          </Button>
        ) : null}
        {dirty ? <span className="text-muted ml-auto text-xs">Unsaved changes</span> : null}
      </div>
    </form>
  );
}
