"use client";

import type { ComponentProps, ReactNode } from "react";

import type { ReadState } from "@/shared/query/read";

import { ReadFailure } from "./read-failure";

type Props<Value> = Pick<ComponentProps<typeof ReadFailure>, "what" | "clear" | "layout"> & {
  read: ReadState<Value>;
  ghost: ReactNode;
  children: (value: Value) => ReactNode;
};

/**
 * @name ReadSection
 * @description One read rendered as a section: the ghost while it loads, a `panel-section` with
 * `ReadFailure` when it failed, and the children with the value once it is ready.
 *
 * @example
 * <ReadSection read={issues} ghost={<GhostSection kind="list" />} what="issues">
 *   {(page) => <IssueTable rows={page.data} />}
 * </ReadSection>
 */
export function ReadSection<Value>({ read, ghost, what, clear, layout, children }: Props<Value>) {
  if (read.status === "loading") return ghost;
  if (read.status === "failed") {
    return (
      <section className="panel-section">
        <ReadFailure read={read} what={what} clear={clear} layout={layout} />
      </section>
    );
  }
  return children(read.value);
}
