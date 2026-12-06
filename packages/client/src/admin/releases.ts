import type { Annotation, AnnotationResponse } from "@spoar/contract";
import type { Json } from "@spoar/shared/http";
import type { Nullable } from "@spoar/shared/semantic";

import type { ClientResult, Send } from "../types";
import type { AnnotationDate, WebUrl } from "./annotations";

export type ReleaseMark = {
  release: string;
  date?: AnnotationDate;
  url?: Nullable<WebUrl>;
  note?: Nullable<string>;
};

export type ReleasesAdmin<Projects extends string> = {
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
export function releasesAdmin<Projects extends string>(send: Send): ReleasesAdmin<Projects> {
  return {
    mark: async (project, mark) => {
      const body: { [key: string]: Json } = { release: mark.release };
      if (mark.date !== undefined) {
        body.date = mark.date instanceof Date ? mark.date.toISOString() : mark.date;
      }
      if (mark.url !== undefined) body.url = mark.url;
      if (mark.note !== undefined) body.note = mark.note;
      const result = await send.json<AnnotationResponse>({
        method: "POST",
        path: `/v2/projects/${encodeURIComponent(project)}/releases`,
        body,
      });
      return result.ok ? { ok: true, value: result.value.data } : result;
    },
  };
}
