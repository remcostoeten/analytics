"use client";

import type { ClientError } from "@spoar/client";
import { useRouter } from "next/navigation";
import { useTransition } from "react";

import { describeFailure } from "@/shared/api/failure";
import type { FailedRead, ReadState } from "@/shared/query/read";
import { CopyButton } from "@/shared/ui/copy-button";
import { AlertIcon, LockIcon } from "@/shared/ui/icons";
import { Link } from "@/shared/ui/link";

import { SignInLink } from "./sign-in-link";

type Layout = "block" | "inline";

type Props = {
  read: FailedRead;
  what: string;
  layout?: Layout;
  clear?: string;
  className?: string;
};

const retryButton =
  "ghost-button disabled:cursor-wait disabled:text-muted disabled:hover:border-line";

const quietButton =
  "cursor-pointer text-fg underline underline-offset-2 hover:text-link focus-visible:text-link disabled:cursor-wait disabled:text-muted disabled:no-underline";

function Details({ error }: { error: ClientError }) {
  return (
    <details className="w-full max-w-sm text-xs text-muted">
      <summary className="mx-auto w-fit cursor-pointer list-none rounded-sm px-1.5 select-none hover:text-fg focus-visible:text-fg">
        Details
      </summary>
      <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md bg-fg/5 p-3 text-left font-mono">
        <dt>Code</dt>
        <dd className="text-fg">
          {error.code}
          {error.status === null ? null : ` (${error.status})`}
        </dd>
        {error.requestId ? (
          <>
            <dt>Request</dt>
            <dd className="flex min-w-0 items-center gap-2 text-fg">
              <span className="truncate">{error.requestId}</span>
              <CopyButton value={error.requestId} className="h-6 px-2" />
            </dd>
          </>
        ) : null}
        <dt>Message</dt>
        <dd className="break-words text-fg">{error.message}</dd>
      </dl>
    </details>
  );
}

/**
 * @name ReadFailure
 * @description What a section shows when its read failed: a title naming what is missing, why in
 * one sentence, and the action that can fix it, which is trying again for a failure that may
 * pass, signing in and returning to this view for members-only data, or clearing the filters the
 * API refused. The code, status, request id and API message sit behind Details. `inline` is a
 * single line for list cells; `block` fills the section.
 *
 * @example
 * if (read.status === "failed") return <ReadFailure read={read} what="countries" />;
 */
export function ReadFailure({ read, what, layout = "block", clear, className = "" }: Props) {
  const copy = describeFailure(read.error, what);
  const clearable = clear !== undefined && read.error.code === "VALIDATION_FAILED";
  const Icon = copy.tone === "access" ? LockIcon : AlertIcon;

  if (layout === "inline") {
    return (
      <p
        className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 py-2 text-xs text-muted ${className}`}
        title={`${read.error.code}: ${read.error.message}`}
      >
        <Icon className={`size-3.5 shrink-0 ${copy.tone === "error" ? "text-err" : ""}`} />
        <span className="text-fg">{copy.title}.</span>
        {copy.action === "retry" ? (
          <button
            type="button"
            className={quietButton}
            disabled={read.retrying}
            onClick={read.retry}
          >
            {read.retrying ? "Trying again…" : "Try again"}
          </button>
        ) : null}
        {copy.action === "sign-in" ? <SignInLink className={quietButton} /> : null}
      </p>
    );
  }

  return (
    <div
      data-tone={copy.tone}
      className={`grid min-h-44 w-full place-content-center justify-items-center gap-4 px-4 py-8 text-center transition-opacity duration-200 starting:opacity-0 ${className}`}
    >
      <span
        className={`grid size-9 place-items-center rounded-full ${copy.tone === "error" ? "bg-err/10 text-err" : "bg-fg/5 text-muted"}`}
      >
        <Icon className="size-4" />
      </span>
      <div className="grid justify-items-center gap-1">
        <p className="text-sm font-medium text-fg">{copy.title}</p>
        <p className="max-w-80 text-xs text-balance text-muted">{copy.detail}</p>
      </div>
      {copy.action !== "none" || clearable ? (
        <div className="flex flex-wrap justify-center gap-2">
          {copy.action === "retry" ? (
            <button
              type="button"
              className={retryButton}
              disabled={read.retrying}
              onClick={read.retry}
            >
              {read.retrying ? "Trying again…" : "Try again"}
            </button>
          ) : null}
          {copy.action === "sign-in" ? <SignInLink className="solid-button" /> : null}
          {clearable ? (
            <Link href={clear} className="ghost-button" scroll={false}>
              Clear filters
            </Link>
          ) : null}
        </div>
      ) : null}
      {copy.tone === "error" ? <Details error={read.error} /> : null}
    </div>
  );
}

/**
 * @name RefreshNote
 * @description One quiet line for a view whose last answer is still on screen while the newest
 * refresh failed, with a way to try again. Takes every read the view polls and names the first
 * that failed; renders nothing while they all succeed.
 *
 * @example
 * <RefreshNote reads={[summary, events]} />
 */
export function RefreshNote({ reads }: { reads: readonly ReadState<object>[] }) {
  const failed = reads.find((read) => read.status === "ready" && read.refreshFailed !== null);
  if (failed?.status !== "ready" || failed.refreshFailed === null) return null;
  return (
    <p
      className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted"
      title={`${failed.refreshFailed.code}: ${failed.refreshFailed.message}`}
    >
      <AlertIcon className="size-3.5 shrink-0 text-warn" />
      <span>Couldn't refresh. Showing the last answer.</span>
      <button
        type="button"
        className={quietButton}
        disabled={failed.retrying}
        onClick={failed.retry}
      >
        {failed.retrying ? "Trying again…" : "Try again"}
      </button>
    </p>
  );
}

/**
 * @name ServerReadFailure
 * @description `ReadFailure` for a read a server page made, such as the admin lists. Try again
 * refreshes the route, and the button reads as busy until the new render arrives.
 *
 * @example
 * if (!listed.ok) return <ServerReadFailure error={listed.error} what="API tokens" />;
 */
export function ServerReadFailure({
  error,
  what,
  layout = "block",
}: {
  error: ClientError;
  what: string;
  layout?: Layout;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const read: FailedRead = {
    status: "failed",
    error,
    retry: () => startTransition(() => router.refresh()),
    retrying: pending,
  };
  if (layout === "inline") return <ReadFailure read={read} what={what} layout="inline" />;
  return (
    <section className="card max-w-3xl">
      <ReadFailure read={read} what={what} />
    </section>
  );
}
