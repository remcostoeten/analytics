"use client";

import { useSession } from "@/modules/session/use-session";
import { Link } from "@/shared/ui/link";

import { prefillQuery } from "../action-form";
import type { EventSource } from "../action-form";

type Props = { base: string; source: EventSource; className?: string };

export function CreateActionLink({ base, source, className = "" }: Props) {
  const { isAdmin } = useSession();
  if (!isAdmin || source.name === "pageview") return null;
  return (
    <Link href={`${base}/actions${prefillQuery(source)}`} className={`text-link ${className}`}>
      Create action
    </Link>
  );
}
