import type {
  Annotation,
  AnnotationKind,
  AnnotationList,
  AnnotationResponse,
  AnnotationsQuery,
} from "@spoar/contract";
import type { Json } from "@spoar/shared/http";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { iso } from "../scope";
import type { ClientResult, Send } from "../types";

export type CalendarDate = `${number}-${number}-${number}`;

export type AnnotationDate = Date | CalendarDate | `${CalendarDate}T${string}`;

export type WebUrl = `http://${string}` | `https://${string}`;

export type AnnotationInput = {
  title: string;
  date: AnnotationDate;
  endDate?: Nullable<AnnotationDate>;
  kind?: AnnotationKind;
  note?: Nullable<string>;
  url?: Nullable<WebUrl>;
};

export type AnnotationChanges = {
  [Key in keyof AnnotationInput]-?: Required<Pick<AnnotationInput, Key>> & Partial<AnnotationInput>;
}[keyof AnnotationInput];

export type AnnotationsAdmin<Projects extends ProjectID> = {
  list: (project: Projects, query?: AnnotationsQuery) => ClientResult<AnnotationList>;
  create: (project: Projects, annotation: AnnotationInput) => ClientResult<Annotation>;
  update: (project: Projects, id: string, changes: AnnotationChanges) => ClientResult<Annotation>;
  remove: (project: Projects, id: string) => ClientResult<null>;
};

function annotationBody(fields: Partial<AnnotationInput>) {
  const body: { [key: string]: Json } = {};
  if (fields.title !== undefined) body.title = fields.title;
  if (fields.date !== undefined) body.date = iso(fields.date);
  if (fields.endDate !== undefined) {
    body.endDate = fields.endDate === null ? null : iso(fields.endDate);
  }
  if (fields.kind !== undefined) body.kind = fields.kind;
  if (fields.note !== undefined) body.note = fields.note;
  if (fields.url !== undefined) body.url = fields.url;
  return body;
}

/**
 * @name annotationsAdmin
 * @description The `admin.annotations` methods over the annotation routes of one API: `list` by
 * date range, and `create`, `update` and `remove` by id. Dates are `Date` objects, calendar dates
 * such as `"2026-10-01"` (the start of that day in UTC) or ISO 8601 timestamps.
 *
 * @example
 * const annotations = annotationsAdmin<"skriuw">(send);
 * await annotations.create("skriuw", { title: "v2.0 released", date: new Date(), kind: "release" });
 */
export function annotationsAdmin<Projects extends ProjectID>(
  send: Send,
): AnnotationsAdmin<Projects> {
  function listPath(project: Projects) {
    return `/v2/projects/${encodeURIComponent(project)}/annotations`;
  }

  function onePath(project: Projects, id: string) {
    return `${listPath(project)}/${encodeURIComponent(id)}`;
  }

  return {
    list: (project, query = {}) =>
      send.json<AnnotationList>({ method: "GET", path: listPath(project), query }),
    create: (project, annotation) =>
      send.data<AnnotationResponse["data"]>({
        method: "POST",
        path: listPath(project),
        body: annotationBody(annotation),
      }),
    update: (project, id, changes) =>
      send.data<AnnotationResponse["data"]>({
        method: "PATCH",
        path: onePath(project, id),
        body: annotationBody(changes),
      }),
    remove: (project, id) => send.remove(onePath(project, id)),
  };
}
