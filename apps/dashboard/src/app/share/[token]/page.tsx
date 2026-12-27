import type { Metadata } from "next";
import { Suspense } from "react";

import { ShareView } from "@/modules/share/share-view";

export const metadata: Metadata = { title: "Shared numbers", referrer: "no-referrer" };

export default function Page() {
  return (
    <Suspense fallback={<div className="skeleton mx-4 my-10 h-96" aria-busy="true" />}>
      <ShareView />
    </Suspense>
  );
}
