"use client";

import { notify } from "@remcostoeten/notifier";
import type { Insight } from "@spoar/contract";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { useProjectView } from "@/modules/analytics/use-view";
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

import { draftOf, emptyDraft } from "../draft";
import type { InsightDraft } from "../draft";
import { kindLabels } from "../insight";
import { insightsQuery } from "../queries";
import { InsightEditor } from "./insight-editor";

type Editor = { key: string; id: Insight["id"] | null; draft: InsightDraft };

export function InsightsView() {
  const { project } = useProjectView();
  const { isAdmin } = useSession();
  const queryClient = useQueryClient();
  const insights = useReadOf(insightsQuery(project));
  const [editor, setEditor] = useState<Editor | null>(null);

  async function remove(insight: Insight) {
    const confirmed = await notify.confirm(`Delete ${insight.name}? It leaves every board.`, {
      confirmLabel: "Delete",
      cancelLabel: "Keep",
    });
    if (!confirmed) return;
    const result = await browserClient().insights.remove(project, insight.id);
    if (!result.ok) {
      notify.error(failureMessage(result.error, `delete ${insight.name}`));
      return;
    }
    await invalidateRoute(queryClient, "insights");
    await invalidateRoute(queryClient, "boards");
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="Insights for">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">Saved reads to arrange on boards.</p>
            {isAdmin && !editor ? (
              <Button onClick={() => setEditor({ key: "new", id: null, draft: emptyDraft() })}>
                New insight
              </Button>
            ) : null}
          </div>
        </ProjectHeading>
        {editor ? (
          <InsightEditor
            key={editor.key}
            project={project}
            editing={editor.id}
            initial={editor.draft}
            onClose={() => setEditor(null)}
          />
        ) : null}
        <ReadSection
          read={insights}
          ghost={<GhostSection kind="list" height={ghostSizes.actionList} rows={4} />}
          what="insights"
        >
          {(page) => (
            <section className="panel-section">
              {page.data.length === 0 ? (
                <EmptyState
                  title="No insights yet"
                  description="Save a read to see it on a board."
                  illustration={<ActivityIllustration />}
                />
              ) : (
                <ul className="divide-y divide-line">
                  {page.data.map((insight) => (
                    <li
                      key={insight.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3"
                    >
                      <span className="grid min-w-0 gap-0.5">
                        <span className="text-sm font-medium">{insight.name}</span>
                        <span className="text-xs text-muted">{kindLabels[insight.kind]}</span>
                        {insight.problem ? (
                          <span className="text-xs text-err">{insight.problem}</span>
                        ) : null}
                      </span>
                      {isAdmin ? (
                        <span className="flex gap-2">
                          <Button
                            variant="ghost"
                            onClick={() =>
                              setEditor({
                                key: insight.id,
                                id: insight.id,
                                draft: draftOf(insight),
                              })
                            }
                          >
                            Edit
                          </Button>
                          <Button variant="danger" onClick={() => remove(insight)}>
                            Delete
                          </Button>
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </ReadSection>
      </div>
    </div>
  );
}
