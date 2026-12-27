"use client";

import { useParams, useSearchParams } from "next/navigation";

import { PeriodSelect } from "@/modules/analytics/components/period-select";
import { readViewState } from "@/modules/analytics/view-state";
import { ReadSection } from "@/modules/session/components/read-section";
import { useReadOf } from "@/shared/query/read";
import { ActivityIllustration, EmptyState } from "@/shared/ui/empty-state";

import { pageOverride } from "../insight";
import { publicBoardQuery } from "../queries";
import { BoardGrid } from "./board-grid";

export function PublicBoardView() {
  const params = useParams<{ project: string }>();
  const project = decodeURIComponent(params.project);
  const state = readViewState(Object.fromEntries(useSearchParams().entries()));
  const path = `/board/${encodeURIComponent(project)}`;
  const board = useReadOf(publicBoardQuery(project));

  return (
    <main className="mx-auto grid w-full max-w-[1100px] gap-6 px-4 py-10">
      <ReadSection
        read={board}
        ghost={<div className="skeleton h-96" aria-busy="true" />}
        what="this board"
      >
        {(found) =>
          found.data ? (
            <>
              <header className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid gap-1">
                  <h1 className="text-2xl font-semibold">{found.data.board.name}</h1>
                  <p className="text-sm text-muted">{project}</p>
                </div>
                <PeriodSelect path={path} state={state} />
              </header>
              <BoardGrid
                project={project}
                items={found.data.board.items}
                insights={found.data.insights}
                override={pageOverride(state)}
              />
            </>
          ) : (
            <EmptyState
              title="No public board"
              description="This project does not share a board."
              illustration={<ActivityIllustration />}
            />
          )
        }
      </ReadSection>
    </main>
  );
}
