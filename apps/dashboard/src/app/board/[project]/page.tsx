import type { Metadata } from "next";
import { Suspense } from "react";

import { PublicBoardView } from "@/modules/insights/components/public-board-view";

export const metadata: Metadata = { title: "Board" };

export default function Page() {
  return (
    <Suspense fallback={<div className="skeleton mx-4 my-10 h-96" aria-busy="true" />}>
      <PublicBoardView />
    </Suspense>
  );
}
