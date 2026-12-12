import type { Metadata } from "next";

import { SeoView } from "@/modules/analytics/components/seo-view";

export const metadata: Metadata = { title: "SEO" };

export default function Page() {
  return <SeoView />;
}
