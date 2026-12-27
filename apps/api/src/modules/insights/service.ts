import type {
  Board,
  BoardItem,
  CreateBoard,
  CreateInsight,
  Insight,
  PublicBoard,
  UpdateBoard,
  UpdateInsight,
} from "@spoar/contract";
import { engineError, invalid } from "@spoar/engine";
import type {
  BoardRecord,
  EngineReply,
  InsightRecord,
  InsightStore,
  SavedQueryStore,
} from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { checkQuery } from "./validate";
import type { Stored } from "./validate";

export type InsightDeps = {
  store: InsightStore;
  saved: Nullable<SavedQueryStore>;
  clock: () => Date;
};

const maxInsights = 100;
const maxBoards = 20;

function missing(kind: "insight" | "board", id: string) {
  return err(engineError("NOT_FOUND", `No ${kind} ${id} in this project`));
}

async function insightShape(deps: InsightDeps, record: InsightRecord): Promise<Insight> {
  const checked = await checkQuery(deps.saved, record, deps.clock());
  return {
    id: record.id,
    name: record.name,
    kind: record.kind,
    query: record.query,
    chart: record.chart,
    savedQuery: record.savedQueryId,
    problem: checked.ok ? null : checked.error.message,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function boardShape(record: BoardRecord): Board {
  return {
    id: record.id,
    name: record.name,
    items: record.items,
    public: record.public,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/**
 * @name listInsights
 * @description A project's insights by name, each with the reason it no longer validates, if any.
 *
 * @example
 * await listInsights(deps, "skriuw");
 */
export async function listInsights(deps: InsightDeps, project: ProjectID): EngineReply<Insight[]> {
  const listed = await deps.store.insights(project);
  if (!listed.ok) return listed;
  return ok(await Promise.all(listed.value.map((record) => insightShape(deps, record))));
}

/**
 * @name createInsight
 * @description Saves a read. Parameters its route would refuse are `VALIDATION_FAILED`; a
 * project holds at most 100.
 *
 * @example
 * await createInsight(deps, "skriuw", { name: "Visitors", kind: "trend", query: { metric: "visitors" } });
 */
export async function createInsight(
  deps: InsightDeps,
  project: ProjectID,
  body: CreateInsight,
): EngineReply<Insight> {
  const insight = {
    name: body.name,
    kind: body.kind,
    query: body.query,
    chart: body.chart ?? null,
    savedQueryId: body.savedQuery ?? null,
  };
  const checked = await checkQuery(deps.saved, insight, deps.clock());
  if (!checked.ok) return checked;
  const listed = await deps.store.insights(project);
  if (!listed.ok) return listed;
  if (listed.value.length >= maxInsights) {
    return invalid(`A project holds at most ${maxInsights} insights`);
  }
  const created = await deps.store.createInsight(project, insight);
  return created.ok ? ok(await insightShape(deps, created.value)) : created;
}

/**
 * @name updateInsight
 * @description Changes the fields sent and validates the result as on create.
 *
 * @example
 * await updateInsight(deps, "skriuw", "ins_...", { name: "Visitors per day" });
 */
export async function updateInsight(
  deps: InsightDeps,
  project: ProjectID,
  id: string,
  body: UpdateInsight,
): EngineReply<Insight> {
  const current = await deps.store.insight(project, id);
  if (!current.ok) return current;
  if (!current.value) return missing("insight", id);
  const { savedQuery, ...rest } = body;
  const patch = savedQuery === undefined ? rest : { ...rest, savedQueryId: savedQuery };
  const next: Stored = { ...current.value, ...patch };
  const checked = await checkQuery(deps.saved, next, deps.clock());
  if (!checked.ok) return checked;
  const updated = await deps.store.updateInsight(project, id, patch);
  if (!updated.ok) return updated;
  return updated.value ? ok(await insightShape(deps, updated.value)) : missing("insight", id);
}

/**
 * @name deleteInsight
 * @description Removes one insight and takes it off every board.
 *
 * @example
 * await deleteInsight(deps, "skriuw", "ins_...");
 */
export async function deleteInsight(
  deps: InsightDeps,
  project: ProjectID,
  id: string,
): EngineReply<null> {
  const removed = await deps.store.removeInsight(project, id);
  if (!removed.ok) return removed;
  return removed.value ? ok(null) : missing("insight", id);
}

// A board names only its project's insights, and a public one no SQL insight.
async function checkItems(
  deps: InsightDeps,
  project: ProjectID,
  items: BoardItem[],
  isPublic: boolean,
): EngineReply<null> {
  const listed = await deps.store.insights(project);
  if (!listed.ok) return listed;
  const kinds = new Map(listed.value.map((record) => [record.id, record.kind]));
  for (const item of items) {
    const kind = kinds.get(item.insight);
    if (!kind) return invalid(`No insight ${item.insight} in this project`, "/items");
    if (isPublic && kind === "sql") {
      return invalid("A public board cannot hold a SQL insight", "/items");
    }
  }
  return ok(null);
}

/**
 * @name listBoards
 * @description A project's boards by name.
 *
 * @example
 * await listBoards(deps, "skriuw");
 */
export async function listBoards(deps: InsightDeps, project: ProjectID): EngineReply<Board[]> {
  const listed = await deps.store.boards(project);
  return listed.ok ? ok(listed.value.map(boardShape)) : listed;
}

/**
 * @name createBoard
 * @description Saves a board; a public one replaces the project's public board. A project holds
 * at most 20.
 *
 * @example
 * await createBoard(deps, "skriuw", { name: "Launch", public: true });
 */
export async function createBoard(
  deps: InsightDeps,
  project: ProjectID,
  body: CreateBoard,
): EngineReply<Board> {
  const board = { name: body.name, items: body.items ?? [], public: body.public ?? false };
  const checked = await checkItems(deps, project, board.items, board.public);
  if (!checked.ok) return checked;
  const listed = await deps.store.boards(project);
  if (!listed.ok) return listed;
  if (listed.value.length >= maxBoards)
    return invalid(`A project holds at most ${maxBoards} boards`);
  const created = await deps.store.createBoard(project, board);
  return created.ok ? ok(boardShape(created.value)) : created;
}

/**
 * @name updateBoard
 * @description Renames, reorders, resizes or publishes a board.
 *
 * @example
 * await updateBoard(deps, "skriuw", "brd_...", { public: true });
 */
export async function updateBoard(
  deps: InsightDeps,
  project: ProjectID,
  id: string,
  body: UpdateBoard,
): EngineReply<Board> {
  const current = await deps.store.board(project, id);
  if (!current.ok) return current;
  if (!current.value) return missing("board", id);
  const items = body.items ?? current.value.items;
  const checked = await checkItems(deps, project, items, body.public ?? current.value.public);
  if (!checked.ok) return checked;
  const updated = await deps.store.updateBoard(project, id, body);
  if (!updated.ok) return updated;
  return updated.value ? ok(boardShape(updated.value)) : missing("board", id);
}

/**
 * @name deleteBoard
 * @description Removes one board; its insights stay.
 *
 * @example
 * await deleteBoard(deps, "skriuw", "brd_...");
 */
export async function deleteBoard(
  deps: InsightDeps,
  project: ProjectID,
  id: string,
): EngineReply<null> {
  const removed = await deps.store.removeBoard(project, id);
  if (!removed.ok) return removed;
  return removed.value ? ok(null) : missing("board", id);
}

/**
 * @name publicBoard
 * @description The project's public board with its insights in order, without any SQL insight.
 * `NOT_FOUND` when none is public.
 *
 * @example
 * await publicBoard(deps, "skriuw");
 */
export async function publicBoard(
  deps: InsightDeps,
  project: ProjectID,
): EngineReply<PublicBoard["data"]> {
  const boards = await deps.store.boards(project);
  if (!boards.ok) return boards;
  const shown = boards.value.find((board) => board.public);
  if (!shown) return err(engineError("NOT_FOUND", "This project has no public board"));
  const listed = await listInsights(deps, project);
  if (!listed.ok) return listed;
  const byId = new Map(listed.value.map((insight) => [insight.id, insight]));
  const insights: Insight[] = [];
  const items: Nullable<BoardItem>[] = shown.items.map((item) => {
    const insight = byId.get(item.insight);
    if (!insight || insight.kind === "sql") return null;
    insights.push(insight);
    return item;
  });
  const board = boardShape({ ...shown, items: items.filter((item) => item !== null) });
  return ok({ board, insights });
}
