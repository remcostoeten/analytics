import type { SegmentFilters } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";

export type SegmentRecord = {
  id: string;
  projectId: ProjectID;
  name: string;
  filters: SegmentFilters;
  createdAt: Date;
  updatedAt: Date;
};

export type NewSegment = Pick<SegmentRecord, "name" | "filters">;

export type SegmentStore = {
  list: (project: ProjectID) => EngineReply<SegmentRecord[]>;
  byName: (project: ProjectID, name: string) => EngineReply<Nullable<SegmentRecord>>;
  get: (project: ProjectID, id: string) => EngineReply<Nullable<SegmentRecord>>;
  create: (project: ProjectID, segment: NewSegment) => EngineReply<Nullable<SegmentRecord>>;
  update: (
    project: ProjectID,
    id: string,
    patch: Partial<NewSegment>,
  ) => EngineReply<Nullable<SegmentRecord>>;
  remove: (project: ProjectID, id: string) => EngineReply<boolean>;
};
