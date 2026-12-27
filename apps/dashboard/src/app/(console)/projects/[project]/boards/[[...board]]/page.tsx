import type { Metadata } from "next";

import { BoardsView } from "@/modules/insights/components/boards-view";

export const metadata: Metadata = { title: "Boards" };

export default function Page() {
  return <BoardsView />;
}
