"use client";

import { formatMetric } from "@/modules/analytics/format";
import { browserClient } from "@/shared/api/browser-client";
import { livePolling, readyValue, useRead } from "@/shared/query/read";

export function OnlineCount() {
  const api = browserClient();
  const read = useRead(api.key("realtime"), () => api.realtime(), livePolling);
  const count = readyValue(read)?.data.visitors ?? null;
  return <span className="home-figure">{count === null ? "–" : formatMetric(count, "count")}</span>;
}
