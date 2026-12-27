"use client";

import { notify } from "@remcostoeten/notifier";
import type { Board, BoardItem, Insight, UpdateBoard } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";
import { useQueryClient } from "@tanstack/react-query";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";

import { AddFilter } from "@/modules/analytics/components/add-filter";
import { FilterChips } from "@/modules/analytics/components/filter-chips";
import { PeriodSelect } from "@/modules/analytics/components/period-select";
import { SegmentMenu } from "@/modules/analytics/components/segment-menu";
import { useProjectView } from "@/modules/analytics/use-view";
import { viewQuery } from "@/modules/analytics/view-state";
import type { ViewState } from "@/modules/analytics/view-state";
import { ReadSection } from "@/modules/session/components/read-section";
import { useSession } from "@/modules/session/use-session";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { ProjectHeading } from "@/modules/shell/components/project-heading";
import { browserClient } from "@/shared/api/browser-client";
import { failureMessage } from "@/shared/api/failure";
import { invalidateRoute, readyValue, useReadOf } from "@/shared/query/read";
import { Button } from "@/shared/ui/button";
import { ActivityIllustration, EmptyState } from "@/shared/ui/empty-state";
import { Link } from "@/shared/ui/link";
import { Select } from "@/shared/ui/select";

import { pageOverride } from "../insight";
import { boardsQuery, insightsQuery } from "../queries";
import { BoardGrid } from "./board-grid";

type Props = {
  project: ProjectID;
  board: Board;
  insights: Insight[];
  state: ViewState;
};

function useBoardChange(project: ProjectID) {
  const queryClient = useQueryClient();
  return async function change(id: string, changes: UpdateBoard) {
    const result = await browserClient().boards.update(project, id, changes);
    if (!result.ok) {
      notify.error(failureMessage(result.error, "change the board"));
      return false;
    }
    await invalidateRoute(queryClient, "boards");
    return true;
  };
}

function NameField({ board, onRename }: { board: Board; onRename: (name: string) => void }) {
  const [name, setName] = useState(board.name);
  return (
    <form
      className="flex items-end gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() && name.trim() !== board.name) onRename(name.trim());
      }}
    >
      <label className="grid gap-1 text-xs text-muted">
        Board name
        <input
          className="control"
          value={name}
          maxLength={120}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <Button type="submit" variant="ghost">
        Rename
      </Button>
    </form>
  );
}

function BoardPanel({ project, board, insights, state }: Props) {
  const { isAdmin } = useSession();
  const [editing, setEditing] = useState(false);
  const change = useBoardChange(project);
  const queryClient = useQueryClient();
  const router = useRouter();
  const unused = insights.filter(
    (insight) => !board.items.some((item) => item.insight === insight.id),
  );

  function items(next: BoardItem[]) {
    void change(board.id, { items: next });
  }

  async function remove() {
    const confirmed = await notify.confirm(`Delete the board ${board.name}? Its insights stay.`, {
      confirmLabel: "Delete",
      cancelLabel: "Keep",
    });
    if (!confirmed) return;
    const result = await browserClient().boards.remove(project, board.id);
    if (!result.ok) {
      notify.error(failureMessage(result.error, "delete the board"));
      return;
    }
    await invalidateRoute(queryClient, "boards");
    router.push(`/projects/${encodeURIComponent(project)}/boards`);
  }

  return (
    <section className="panel-section grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-muted">
          {board.public ? (
            <Link href={`/board/${encodeURIComponent(project)}`} className="text-link underline">
              Public board
            </Link>
          ) : (
            "Only members see this board"
          )}
        </span>
        {isAdmin ? (
          <Button variant="ghost" onClick={() => setEditing(!editing)}>
            {editing ? "Done" : "Edit board"}
          </Button>
        ) : null}
      </div>
      {isAdmin && editing ? (
        <div className="flex flex-wrap items-end gap-3">
          <NameField board={board} onRename={(name) => void change(board.id, { name })} />
          {unused.length > 0 ? (
            <div className="grid w-60 gap-1 text-xs text-muted">
              Add an insight
              <Select
                label="Add an insight"
                value=""
                options={[
                  { value: "", label: "Choose one" },
                  ...unused.map((insight) => ({ value: insight.id, label: insight.name })),
                ]}
                onChange={(id) => {
                  if (id) items([...board.items, { insight: id, width: "half" }]);
                }}
              />
            </div>
          ) : null}
          <Button variant="ghost" onClick={() => void change(board.id, { public: !board.public })}>
            {board.public ? "Stop sharing" : "Make public"}
          </Button>
          <Button variant="danger" onClick={remove}>
            Delete board
          </Button>
        </div>
      ) : null}
      {board.items.length === 0 ? (
        <EmptyState
          title="An empty board"
          description="Use Edit board to add insights."
          illustration={<ActivityIllustration />}
        />
      ) : (
        <BoardGrid
          project={project}
          items={board.items}
          insights={insights}
          override={pageOverride(state)}
          onChange={editing ? items : undefined}
        />
      )}
    </section>
  );
}

export function BoardsView() {
  const { project, state, base } = useProjectView();
  const params = useParams<{ board?: string[] }>();
  const { isAdmin } = useSession();
  const router = useRouter();
  const queryClient = useQueryClient();
  const boards = useReadOf(boardsQuery(project));
  const insights = readyValue(useReadOf(insightsQuery(project)))?.data ?? [];
  const selected = params.board?.[0];
  const list = readyValue(boards)?.data ?? [];
  const shown = list.find((board) => board.id === selected) ?? list[0];
  const path = shown ? `${base}/boards/${shown.id}` : `${base}/boards`;

  async function create() {
    const result = await browserClient().boards.create(project, {
      name: `Board ${list.length + 1}`,
    });
    if (!result.ok) {
      notify.error(failureMessage(result.error, "create a board"));
      return;
    }
    await invalidateRoute(queryClient, "boards");
    router.push(`${base}/boards/${result.value.data.id}`);
  }

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="Boards for">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <nav aria-label="Boards" className="segmented">
              {list.map((board) => (
                <Link
                  key={board.id}
                  href={`${base}/boards/${board.id}${viewQuery(state)}`}
                  className="segment"
                  aria-current={board.id === shown?.id ? "page" : undefined}
                >
                  {board.name}
                </Link>
              ))}
            </nav>
            {isAdmin ? (
              <Button variant="ghost" onClick={create}>
                New board
              </Button>
            ) : null}
          </div>
          {shown ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <AddFilter path={path} state={state} />
                  <SegmentMenu project={project} path={path} state={state} />
                </div>
                <PeriodSelect path={path} state={state} />
              </div>
              <FilterChips path={path} state={state} traffic={false} />
            </>
          ) : null}
        </ProjectHeading>
        <ReadSection
          read={boards}
          ghost={<GhostSection kind="list" height={ghostSizes.actionList} rows={4} />}
          what="boards"
        >
          {() =>
            shown ? (
              <BoardPanel
                key={shown.id}
                project={project}
                board={shown}
                insights={insights}
                state={state}
              />
            ) : (
              <section className="panel-section">
                <EmptyState
                  title="No boards yet"
                  description="A board puts saved insights together."
                  illustration={<ActivityIllustration />}
                />
              </section>
            )
          }
        </ReadSection>
      </div>
    </div>
  );
}
