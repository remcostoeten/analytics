import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type ShareLinkRecord = {
  id: string;
  projectId: ProjectID;
  name: string;
  lastUsedAt: Nullable<Date>;
  createdAt: Date;
};

export type ShareLinkStore = {
  list: (project: ProjectID) => EngineReply<ShareLinkRecord[]>;
  byHash: (hash: string) => EngineReply<Nullable<ShareLinkRecord>>;
  create: (
    project: ProjectID,
    link: { name: string; tokenHash: string },
  ) => EngineReply<ShareLinkRecord>;
  remove: (project: ProjectID, id: string) => EngineReply<boolean>;
  touch: (id: string, at: Date) => EngineReply<void>;
};
