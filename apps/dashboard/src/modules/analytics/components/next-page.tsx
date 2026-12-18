"use client";

import { Link } from "@/shared/ui/link";

import { cursorHref } from "../view-state";

type Props = { path: string; query: string; cursor: string; label?: string };

export function NextPage({ path, query, cursor, label = "Next page" }: Props) {
  return (
    <Link href={cursorHref(path, query, cursor)} className="ghost-button">
      {label}
    </Link>
  );
}
