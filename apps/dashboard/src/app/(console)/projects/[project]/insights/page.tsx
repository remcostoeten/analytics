import type { Metadata } from "next";

import { InsightsView } from "@/modules/insights/components/insights-view";

export const metadata: Metadata = { title: "Insights" };

export default function Page() {
  return <InsightsView />;
}
