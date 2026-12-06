import type { Metadata } from "next";

import { ReleasesView } from "@/modules/analytics/components/releases-view";

export const metadata: Metadata = { title: "Releases" };

export default function Page() {
  return <ReleasesView />;
}
