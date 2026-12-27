"use client";

import { notify } from "@remcostoeten/notifier";
import type { Action } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { ReadSection } from "@/modules/session/components/read-section";
import { useSession } from "@/modules/session/use-session";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { ProjectHeading } from "@/modules/shell/components/project-heading";
import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute, useReadOf } from "@/shared/query/read";
import { Button } from "@/shared/ui/button";
import { ActivityIllustration, EmptyState } from "@/shared/ui/empty-state";
import { Link } from "@/shared/ui/link";

import { describeMatcher, draftFromQuery, draftOfAction, triggerModes } from "../action-form";
import type { ActionDraft } from "../action-form";
import { actionsQuery } from "../queries";
import { useProjectView } from "../use-view";
import { ActionEditor } from "./action-editor";

type Editor = { key: string; id: Action["id"] | null; draft: ActionDraft };

function triggerText(action: Action) {
  if (!action.trigger) return "No alert";
  if (action.trigger.mode === "hourly") return `Alerts past ${action.trigger.threshold} an hour`;
  if (action.trigger.mode === "each") return "Alerts on every match";
  return `Alerts on the ${triggerModes[1].label.toLowerCase()}`;
}

function ActionRow({
  project,
  base,
  action,
  onEdit,
}: {
  project: ProjectID;
  base: string;
  action: Action;
  onEdit: () => void;
}) {
  const queryClient = useQueryClient();

  async function remove() {
    const confirmed = await notify.confirm(`Delete ${action.name}? Stored events stay.`, {
      confirmLabel: "Delete",
      cancelLabel: "Keep",
    });
    if (!confirmed) return;
    const result = await browserClient().actions.remove(project, action.id);
    if (!result.ok) {
      notify.error(failureMessage(result.error, `delete ${action.name}`));
      return;
    }
    notify.success(`Deleted ${action.name}`);
    await invalidateRoute(queryClient, "actions");
  }

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3">
      <span className="grid min-w-0 gap-0.5">
        <Link
          href={`${base}?${new URLSearchParams({ action: action.name })}`}
          className="text-link text-sm font-medium"
        >
          {action.name}
        </Link>
        <span className="break-words font-mono text-xs text-muted">
          {action.matchers.map(describeMatcher).join(" or ")}
        </span>
        <span className="text-xs text-muted">{triggerText(action)}</span>
      </span>
      <span className="flex gap-2">
        <Button variant="ghost" onClick={onEdit}>
          Edit
        </Button>
        <Button variant="danger" onClick={remove}>
          Delete
        </Button>
      </span>
    </li>
  );
}

export function ActionsView() {
  const { project, base } = useProjectView();
  const search = useSearchParams();
  const { isAdmin } = useSession();
  const actions = useReadOf(actionsQuery(project), { enabled: isAdmin });
  const [editor, setEditor] = useState<Editor | null>(() =>
    search.has("kind")
      ? { key: "new", id: null, draft: draftFromQuery(new URLSearchParams(search.toString())) }
      : null,
  );

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="Actions for">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              Names for the events you care about. Filter and break down reports on them, also over
              events stored before.
            </p>
            {isAdmin && !editor ? (
              <Button
                onClick={() =>
                  setEditor({ key: "new", id: null, draft: draftFromQuery(new URLSearchParams()) })
                }
              >
                New action
              </Button>
            ) : null}
          </div>
        </ProjectHeading>
        {isAdmin ? null : (
          <section className="panel-section">
            <p className="text-sm text-muted">Only project admins can manage actions.</p>
          </section>
        )}
        {isAdmin && editor ? (
          <ActionEditor
            key={editor.key}
            project={project}
            editing={editor.id}
            initial={editor.draft}
            onClose={() => setEditor(null)}
          />
        ) : null}
        {isAdmin ? (
          <ReadSection
            read={actions}
            ghost={<GhostSection kind="list" height={ghostSizes.actionList} rows={4} />}
            what="actions"
          >
            {(page) => (
              <section className="panel-section">
                {page.data.length === 0 ? (
                  <EmptyState
                    title="No actions yet"
                    description="Name an event here, or use Create action on a row in the event log."
                    illustration={<ActivityIllustration />}
                  />
                ) : (
                  <ul className="divide-y divide-line">
                    {page.data.map((action) => (
                      <ActionRow
                        key={action.id}
                        project={project}
                        base={base}
                        action={action}
                        onEdit={() =>
                          setEditor({ key: action.id, id: action.id, draft: draftOfAction(action) })
                        }
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}
          </ReadSection>
        ) : null}
      </div>
    </div>
  );
}
