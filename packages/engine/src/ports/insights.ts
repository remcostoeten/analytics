import type { BoardItem, ChartType, InsightKind, InsightQuery } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type InsightRecord = {
  id: string;
  projectId: ProjectID;
  name: string;
  kind: InsightKind;
  query: InsightQuery;
  chart: Nullable<ChartType>;
  savedQueryId: Nullable<string>;
  createdAt: Date;
  updatedAt: Date;
};

export type NewInsight = Pick<InsightRecord, "name" | "kind" | "query" | "chart" | "savedQueryId">;

export type BoardRecord = {
  id: string;
  projectId: ProjectID;
  name: string;
  items: BoardItem[];
  public: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type NewBoard = Pick<BoardRecord, "name" | "items" | "public">;

export type InsightStore = {
  insights: (project: ProjectID) => EngineReply<InsightRecord[]>;
  insight: (project: ProjectID, id: string) => EngineReply<Nullable<InsightRecord>>;
  createInsight: (project: ProjectID, insight: NewInsight) => EngineReply<InsightRecord>;
  updateInsight: (
    project: ProjectID,
    id: string,
    patch: Partial<NewInsight>,
  ) => EngineReply<Nullable<InsightRecord>>;
  removeInsight: (project: ProjectID, id: string) => EngineReply<boolean>;
  boards: (project: ProjectID) => EngineReply<BoardRecord[]>;
  board: (project: ProjectID, id: string) => EngineReply<Nullable<BoardRecord>>;
  createBoard: (project: ProjectID, board: NewBoard) => EngineReply<BoardRecord>;
  updateBoard: (
    project: ProjectID,
    id: string,
    patch: Partial<NewBoard>,
  ) => EngineReply<Nullable<BoardRecord>>;
  removeBoard: (project: ProjectID, id: string) => EngineReply<boolean>;
};
