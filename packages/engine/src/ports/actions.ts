import type { ActionMatcher, ActionTrigger } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type ActionRecord = {
  id: string;
  projectId: ProjectID;
  name: string;
  matchers: ActionMatcher[];
  trigger: Nullable<ActionTrigger>;
  createdAt: Date;
  updatedAt: Date;
};

export type NewAction = Pick<ActionRecord, "name" | "matchers" | "trigger">;

export type ActionMatch = { id: string; name: string; path: string; at: Date };

export type ActionStore = {
  list: (project: ProjectID) => EngineReply<ActionRecord[]>;
  get: (project: ProjectID, id: string) => EngineReply<Nullable<ActionRecord>>;
  create: (project: ProjectID, action: NewAction) => EngineReply<Nullable<ActionRecord>>;
  update: (
    project: ProjectID,
    id: string,
    patch: Partial<NewAction>,
  ) => EngineReply<Nullable<ActionRecord>>;
  remove: (project: ProjectID, id: string) => EngineReply<boolean>;
  nameTaken: (project: ProjectID, name: string) => EngineReply<boolean>;
  triggered: (projects: ProjectID[]) => EngineReply<ActionRecord[]>;
  matches: (
    project: ProjectID,
    matchers: ActionMatcher[],
    from: Date,
    to: Date,
    limit: number,
  ) => EngineReply<ActionMatch[]>;
  countMatches: (
    project: ProjectID,
    matchers: ActionMatcher[],
    from: Date,
    to: Date,
  ) => EngineReply<number>;
};
