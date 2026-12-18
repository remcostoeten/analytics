"use client";

import type { ProjectID } from "@spoar/shared/semantic";

import { Link } from "@/shared/ui/link";

import { browserClient } from "@/shared/api/browser-client";
import { livePolling, readyValue, useRead } from "@/shared/query/read";

import { formatMetric } from "../format";

type Props = { project: ProjectID; href: string };

export function LiveBadge({ project, href }: Props) {
  const scope = browserClient().project(project);
  const read = useRead(scope.key("realtime"), () => scope.realtime(), livePolling);
  const count = readyValue(read)?.data.visitors ?? null;
  if (count === null) return null;
  return (
    <Link href={href} className="live-badge">
      <span className="live-dot" aria-hidden="true" />
      {formatMetric(count, "count")} online now
    </Link>
  );
}
