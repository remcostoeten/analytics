import type { Metadata } from "next";

import { LlmView } from "@/modules/analytics/components/llm-view";

export const metadata: Metadata = { title: "AI costs" };

export default function Page() {
  return <LlmView />;
}
