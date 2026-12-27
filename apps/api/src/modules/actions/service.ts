import type {
  Action,
  ActionMatcher,
  ActionPreview,
  CreateAction,
  UpdateAction,
} from "@spoar/contract";
import { engineError, invalid } from "@spoar/engine";
import type { ActionRecord, ActionStore, EngineReply } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { ProjectID } from "@spoar/shared/semantic";

import { dayMs } from "../../lib/days";

const maxActions = 50;
const previewDays = 7;

function actionShape(record: ActionRecord): Action {
  return {
    id: record.id,
    name: record.name,
    matchers: record.matchers,
    trigger: record.trigger,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

function taken(name: string) {
  return err(engineError("CONFLICT", `An action named ${name} already exists in this project`));
}

function missing(id: string) {
  return err(engineError("NOT_FOUND", `No action ${id} in this project`));
}

/**
 * @name listActions
 * @description A project's actions by name. They are few, so the list is one page.
 *
 * @example
 * await listActions(store, "skriuw");
 */
export async function listActions(store: ActionStore, project: ProjectID): EngineReply<Action[]> {
  const listed = await store.list(project);
  return listed.ok ? ok(listed.value.map(actionShape)) : listed;
}

/**
 * @name createAction
 * @description Adds an action. A name already in use is `CONFLICT`; a project holds at most 50.
 *
 * @example
 * await createAction(store, "skriuw", { name: "signup", matchers: [{ event: "signup" }] });
 */
export async function createAction(
  store: ActionStore,
  project: ProjectID,
  body: CreateAction,
): EngineReply<Action> {
  const listed = await store.list(project);
  if (!listed.ok) return listed;
  if (listed.value.length >= maxActions) {
    return invalid(`A project holds at most ${maxActions} actions`);
  }
  const created = await store.create(project, {
    name: body.name,
    matchers: body.matchers,
    trigger: body.trigger ?? null,
  });
  if (!created.ok) return created;
  return created.value ? ok(actionShape(created.value)) : taken(body.name);
}

/**
 * @name updateAction
 * @description Changes the fields sent; `trigger: null` stops its alerts. `NOT_FOUND` for an
 * unknown id and `CONFLICT` for a name another action holds.
 *
 * @example
 * await updateAction(store, "skriuw", "act_...", { name: "signup-pro" });
 */
export async function updateAction(
  store: ActionStore,
  project: ProjectID,
  id: string,
  body: UpdateAction,
): EngineReply<Action> {
  const current = await store.get(project, id);
  if (!current.ok) return current;
  if (!current.value) return missing(id);
  if (body.name !== undefined && body.name !== current.value.name) {
    const used = await store.nameTaken(project, body.name);
    if (!used.ok) return used;
    if (used.value) return taken(body.name);
  }
  const updated = await store.update(project, id, body);
  if (!updated.ok) return updated;
  return updated.value ? ok(actionShape(updated.value)) : missing(id);
}

/**
 * @name deleteAction
 * @description Removes one action; `NOT_FOUND` when the project has none with this id.
 *
 * @example
 * await deleteAction(store, "skriuw", "act_...");
 */
export async function deleteAction(
  store: ActionStore,
  project: ProjectID,
  id: string,
): EngineReply<null> {
  const removed = await store.remove(project, id);
  if (!removed.ok) return removed;
  return removed.value ? ok(null) : missing(id);
}

/**
 * @name previewAction
 * @description How many human production events of the last 7 days the matchers hit, before the
 * action is saved.
 *
 * @example
 * await previewAction(store, "skriuw", [{ pageview: { path: "/pricing" } }], new Date());
 */
export async function previewAction(
  store: ActionStore,
  project: ProjectID,
  matchers: ActionMatcher[],
  now: Date,
): EngineReply<ActionPreview["data"]> {
  const from = new Date(now.getTime() - previewDays * dayMs);
  const counted = await store.countMatches(project, matchers, from, now);
  if (!counted.ok) return counted;
  return ok({ matches: counted.value, from: from.toISOString(), to: now.toISOString() });
}
