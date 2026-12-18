import type { Annotation, AnnotationResponse, MarkRelease } from "@spoar/contract";
import type { Json } from "@spoar/shared/http";
import type { Nullable, ProjectID } from "@spoar/shared/semantic";

import { iso } from "../scope";
import type { ClientResult, Send } from "../types";
import type { AnnotationDate, WebUrl } from "./annotations";

export type ReleaseMark = Omit<MarkRelease, "date" | "url"> & {
  date?: AnnotationDate;
  url?: Nullable<WebUrl>;
};

export type ReleasesAdmin<Projects extends ProjectID> = {
  mark: (project: Projects, mark: ReleaseMark) => ClientResult<Annotation>;
};

/**
 * @name releasesAdmin
 * @description The `releases` methods: `mark` calls the deploy hook, which adds an automatic
 * `Release <release>` annotation before the release's first event arrives, or answers the release
 * annotation that already exists. It takes the project's secret key as `token`, or an admin token.
 *
 * @example
 * const releases = releasesAdmin<"skriuw">(send);
 * await releases.mark("skriuw", { release: "v1.2.0", url: "https://github.com/remcostoeten/skriuw/releases/tag/v1.2.0" });
 */
export function releasesAdmin<Projects extends ProjectID>(send: Send): ReleasesAdmin<Projects> {
  return {
    mark: (project, mark) => {
      const body: { [key: string]: Json } = { release: mark.release };
      if (mark.date !== undefined) {
        body.date = iso(mark.date);
      }
      if (mark.url !== undefined) body.url = mark.url;
      if (mark.note !== undefined) body.note = mark.note;
      return send.data<AnnotationResponse["data"]>({
        method: "POST",
        path: `/v2/projects/${encodeURIComponent(project)}/releases`,
        body,
      });
    },
  };
}
