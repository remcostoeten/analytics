import type { AnnotationKind, AnnotationSource } from "@spoar/contract";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import type { EngineReply } from "../errors";
import type { Counted, Offset, Range } from "./paging";

export type { AnnotationKind, AnnotationSource };

export type AnnotationRecord = {
  id: string;
  projectId: ProjectID;
  title: string;
  date: Date;
  endDate: Nullable<Date>;
  kind: AnnotationKind;
  note: Nullable<string>;
  url: Nullable<string>;
  source: AnnotationSource;
  createdAt: Date;
  updatedAt: Date;
};

export type NewAnnotation = Pick<
  AnnotationRecord,
  "title" | "date" | "endDate" | "kind" | "note" | "url"
>;

export type AnnotationPatch = Partial<NewAnnotation>;

export type ReleaseSighting = { projectId: ProjectID; release: string; firstSeen: Date };

export type AnnotationWindow = Range & Offset;

export type AnnotationStore = {
  list: (project: ProjectID, window: AnnotationWindow) => EngineReply<Counted<AnnotationRecord>>;
  get: (project: ProjectID, id: string) => EngineReply<Nullable<AnnotationRecord>>;
  create: (project: ProjectID, annotation: NewAnnotation) => EngineReply<AnnotationRecord>;
  update: (
    project: ProjectID,
    id: string,
    patch: AnnotationPatch,
  ) => EngineReply<Nullable<AnnotationRecord>>;
  remove: (project: ProjectID, id: string) => EngineReply<boolean>;
  findRelease: (project: ProjectID, title: string) => EngineReply<Nullable<AnnotationRecord>>;
  createAuto: (
    project: ProjectID,
    annotation: NewAnnotation,
  ) => EngineReply<Nullable<AnnotationRecord>>;
  releaseSightings: (from: Date, to: Date) => EngineReply<ReleaseSighting[]>;
};
