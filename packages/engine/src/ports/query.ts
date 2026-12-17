import type { ChartType, QueryActorKind } from "@spoar/contract";
import type { ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { PreparedQuery } from "../query/guard";

export type Cell = string | number | boolean | null;

export type QueryOutput = { columns: string[]; rows: Cell[][]; truncated: boolean };

export type QueryPlan = { totalCost: number; estimatedRows: number; plan: unknown };

export type QueryActor = { kind: QueryActorKind; id: string };

export type QueryRun = {
  actor: QueryActor;
  projectIds: ProjectID[];
  statement: string;
  durationMs: number | null;
  rowCount: number | null;
  blocked: boolean;
  error: string | null;
};

export type QueryRunRecord = QueryRun & { id: string; createdAt: Date };

export type QueryRunner = {
  run: (query: PreparedQuery, projectIds: ProjectID[]) => EngineReply<QueryOutput>;
  explain: (query: PreparedQuery, projectIds: ProjectID[]) => EngineReply<QueryPlan>;
};

export type QueryLog = {
  record: (run: QueryRun) => EngineReply<null>;
  history: (actor: QueryActor | null, limit: number) => EngineReply<QueryRunRecord[]>;
};

export type Chart = ChartType;

export type SavedQuery = {
  id: string;
  name: string;
  sql: string;
  description: string | null;
  chart: Chart | null;
  createdBy: QueryActor;
  createdAt: Date;
  updatedAt: Date;
};

export type NewSavedQuery = Pick<
  SavedQuery,
  "name" | "sql" | "description" | "chart" | "createdBy"
>;

export type SavedQueryPatch = Partial<Pick<SavedQuery, "name" | "sql" | "description" | "chart">>;

export type SavedQueryStore = {
  list: () => EngineReply<SavedQuery[]>;
  get: (id: string) => EngineReply<SavedQuery | null>;
  create: (query: NewSavedQuery) => EngineReply<SavedQuery>;
  update: (id: string, patch: SavedQueryPatch) => EngineReply<SavedQuery | null>;
  remove: (id: string) => EngineReply<boolean>;
};
