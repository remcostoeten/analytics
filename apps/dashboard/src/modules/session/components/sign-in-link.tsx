"use client";

import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { Link } from "@/shared/ui/link";

import { signInHref } from "../return-path";

type Props = { className?: string; children?: ReactNode };

export function SignInLink({ className, children = "Sign in" }: Props) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  return (
    <Link href={signInHref(pathname, search)} className={className}>
      {children}
    </Link>
  );
}
