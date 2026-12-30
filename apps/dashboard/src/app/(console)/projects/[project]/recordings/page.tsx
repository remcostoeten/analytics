import type { Metadata } from "next";

import { RecordingsView } from "@/modules/analytics/components/recordings-view";

export const metadata: Metadata = { title: "Recordings" };

export default function Page() {
  return <RecordingsView />;
}
