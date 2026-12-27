import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type SourceMapRecord = {
  projectId: ProjectID;
  release: string;
  file: string;
  bytes: number;
  createdAt: Date;
};

export type SourceMapKey = Pick<SourceMapRecord, "projectId" | "release" | "file">;

export type SourceMapIndex = {
  add: (map: SourceMapKey & { bytes: number }, at: Date) => EngineReply<void>;
  list: (project: ProjectID, release: Nullable<string>) => EngineReply<SourceMapRecord[]>;
  has: (map: SourceMapKey) => EngineReply<boolean>;
  due: (now: Date, batch: number) => EngineReply<SourceMapKey[]>;
  remove: (maps: SourceMapKey[]) => EngineReply<number>;
};
