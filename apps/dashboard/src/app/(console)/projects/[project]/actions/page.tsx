import type { Metadata } from "next";

import { ActionsView } from "@/modules/analytics/components/actions-view";

export const metadata: Metadata = { title: "Actions" };

export default function Page() {
  return <ActionsView />;
}
