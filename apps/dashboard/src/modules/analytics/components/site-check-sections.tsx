"use client";

import type { ProjectScope } from "@spoar/client";
import type { SeoAudit, SeoCheck, SeoPage } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";
import { Fragment, useState } from "react";

import { ReadFailure, RefreshNote } from "@/modules/session/components/read-failure";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { useReadOf } from "@/shared/query/read";
import { ChevronDownIcon } from "@/shared/ui/icons";

import { formatDateTime, formatMetric, formatRelative } from "../format";
import {
  bySeverity,
  categoryLabels,
  onDemand,
  openCount,
  openFindings,
  seoQuery,
  statusLabels,
  verificationText,
} from "../seo";

type CheckData = SeoAudit["data"];

const badgeClasses = {
  fail: "rating rating-poor",
  warn: "rating rating-needs-improvement",
  pass: "rating rating-good",
} as const satisfies { [Status in SeoCheck["status"]]: string };

function StatusMark({ status }: { status: SeoCheck["status"] }) {
  return <span className={badgeClasses[status]}>{statusLabels[status]}</span>;
}

function Count({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="grid content-start gap-1">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="metric-value">{value}</dd>
      {note ? <dd className="text-xs text-muted">{note}</dd> : null}
    </div>
  );
}

function Findings({ data }: { data: CheckData }) {
  const findings = openFindings(data);
  if (findings.length === 0) {
    return <p className="text-sm text-muted">Every check passed.</p>;
  }
  return (
    <ul className="grid grid-cols-1">
      {findings.map((finding) => (
        <li key={finding.id} className="border-b border-line last:border-b-0">
          <details className="group">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 py-3 outline-none hover:bg-fg/5 focus-visible:bg-fg/5">
              <span className="w-17 shrink-0">
                <StatusMark status={finding.status} />
              </span>
              <span className="text-sm font-medium">{finding.label}</span>
              <span className="text-xs text-muted">{categoryLabels[finding.category]}</span>
              <span className="ml-auto flex items-center gap-2 text-xs text-muted tabular-nums">
                {finding.places[0]?.path === null
                  ? "Whole site"
                  : `${finding.places.length} of ${data.pages.length} pages`}
                <ChevronDownIcon className="size-3.5 transition-transform group-open:rotate-180" />
              </span>
            </summary>
            <div className="grid grid-cols-1 gap-3 pb-4 text-sm sm:pl-20">
              {finding.fix ? <p className="max-w-[75ch]">{finding.fix}</p> : null}
              <ul className="grid grid-cols-1 gap-1 text-xs text-muted">
                {finding.places.map((place) => (
                  <li key={place.path ?? "site"} className="flex flex-wrap gap-x-3">
                    {place.path === null ? null : (
                      <span className="font-mono text-fg break-all">{place.path}</span>
                    )}
                    <span className="min-w-0 break-words">{place.found}</span>
                  </li>
                ))}
              </ul>
            </div>
          </details>
        </li>
      ))}
    </ul>
  );
}

function CheckList({ checks }: { checks: readonly SeoCheck[] }) {
  return (
    <ul className="grid grid-cols-1 gap-2">
      {bySeverity(checks).map((check) => (
        <li key={check.id} className="grid gap-x-3 sm:grid-cols-[4.25rem_14rem_minmax(0,1fr)]">
          <span>
            <StatusMark status={check.status} />
          </span>
          <span className="text-sm">{check.label}</span>
          <span className="text-xs leading-5 break-words text-muted">{check.found}</span>
        </li>
      ))}
    </ul>
  );
}

function PageFacts({ page }: { page: SeoPage }) {
  return (
    <div className="grid gap-4 py-2 whitespace-normal">
      <dl className="grid gap-x-3 gap-y-1 text-xs sm:grid-cols-[6rem_minmax(0,1fr)]">
        <dt className="text-muted">Title</dt>
        <dd className="break-words">{page.title ?? "–"}</dd>
        <dt className="text-muted">Description</dt>
        <dd className="break-words">{page.description ?? "–"}</dd>
        <dt className="text-muted">Canonical</dt>
        <dd className="break-all">{page.canonical ?? "–"}</dd>
        <dt className="text-muted">Structured data</dt>
        <dd>{page.structuredData.join(", ") || "–"}</dd>
        <dt className="text-muted">Text</dt>
        <dd>{formatMetric(page.words, "count")} words</dd>
      </dl>
      <CheckList checks={page.checks} />
    </div>
  );
}

function PageTable({ pages }: { pages: readonly SeoPage[] }) {
  const [open, setOpen] = useState<Nullable<string>>(null);
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Page</th>
            <th scope="col" className="text-right">
              Visitors, 30 days
            </th>
            <th scope="col" className="text-right">
              Answer
            </th>
            <th scope="col">Can be indexed</th>
            <th scope="col">In sitemap</th>
            <th scope="col" className="text-right">
              Response
            </th>
            <th scope="col" className="text-right">
              To fix
            </th>
          </tr>
        </thead>
        <tbody>
          {pages.map((page, index) => {
            const expanded = open === page.path;
            const id = `seo-page-${index}`;
            return (
              <Fragment key={page.path}>
                <tr>
                  <td className="max-w-[36ch]">
                    <button
                      type="button"
                      aria-expanded={expanded}
                      aria-controls={id}
                      onClick={() => setOpen(expanded ? null : page.path)}
                      className="flex w-full items-center gap-2 text-left font-mono text-xs outline-none hover:underline focus-visible:bg-fg/10"
                    >
                      <ChevronDownIcon
                        className={`size-3.5 shrink-0 transition-transform ${expanded ? "" : "-rotate-90"}`}
                      />
                      <span className="truncate" title={page.path}>
                        {page.path}
                      </span>
                    </button>
                  </td>
                  <td className="text-right tabular-nums">
                    {page.visitors === null ? "–" : formatMetric(page.visitors, "count")}
                  </td>
                  <td className="text-right tabular-nums">{page.status ?? "None"}</td>
                  <td>{page.indexable ? "Yes" : <span className="text-warn">No</span>}</td>
                  <td>{page.inSitemap === null ? "–" : page.inSitemap ? "Yes" : "No"}</td>
                  <td className="text-right whitespace-nowrap tabular-nums">
                    {page.responseMs === null ? "–" : formatMetric(page.responseMs, "millis")}
                  </td>
                  <td className="text-right tabular-nums">{openCount(page)}</td>
                </tr>
                <tr id={id} hidden={!expanded}>
                  <td colSpan={7}>{expanded ? <PageFacts page={page} /> : null}</td>
                </tr>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function SiteCheckSections({ scope }: { scope: ProjectScope }) {
  const audit = useReadOf(seoQuery(scope), onDemand);
  if (audit.status === "loading") {
    return (
      <>
        <p role="status" className="sr-only">
          Checking the site
        </p>
        <GhostSection kind="stats" height={ghostSizes.seoSummary} />
        <GhostSection kind="list" height={ghostSizes.seoList} rows={8} />
      </>
    );
  }
  if (audit.status === "failed") {
    return (
      <section className="panel-section">
        <ReadFailure read={audit} what="the site check" />
      </section>
    );
  }
  const { data } = audit.value;
  const indexable = data.pages.filter((page) => page.indexable).length;

  return (
    <>
      <section className="panel-section grid grid-cols-1 gap-5" aria-busy={audit.retrying}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="min-w-0 flex-1 basis-64 text-sm text-muted">
            <a href={data.origin} className="text-link">
              {data.origin}
            </a>{" "}
            checked{" "}
            <time dateTime={data.checkedAt} title={formatDateTime(data.checkedAt)}>
              {formatRelative(data.checkedAt)}
            </time>
            . The most visited pages come first, then pages from the sitemap.
          </p>
          <button
            type="button"
            className="ghost-button"
            disabled={audit.retrying}
            onClick={audit.retry}
          >
            {audit.retrying ? "Checking…" : "Check again"}
          </button>
        </div>
        <RefreshNote reads={[audit]} />
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Count label="Failed" value={formatMetric(data.summary.fail, "count")} />
          <Count label="Warnings" value={formatMetric(data.summary.warn, "count")} />
          <Count label="Passed" value={formatMetric(data.summary.pass, "count")} />
          <Count
            label="Pages that can be indexed"
            value={`${indexable} of ${data.pages.length}`}
            note={
              data.sitemap
                ? `${formatMetric(data.sitemap.urls.count, "count")}${data.sitemap.urls.complete ? "" : "+"} in the sitemap`
                : "No sitemap"
            }
          />
        </dl>
        {data.verification.length > 0 ? (
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-muted">
            {data.verification.map((entry) => (
              <li key={entry.engine}>{verificationText(entry)}</li>
            ))}
          </ul>
        ) : null}
      </section>
      <section className="panel-section grid grid-cols-1 gap-3">
        <h2>To fix</h2>
        <Findings data={data} />
      </section>
      {data.pages.length > 0 ? (
        <section className="panel-section grid grid-cols-1 gap-3">
          <h2>Pages</h2>
          <PageTable pages={data.pages} />
        </section>
      ) : null}
      <section className="panel-section grid grid-cols-1 gap-3">
        <h2>Whole site</h2>
        <CheckList checks={data.site} />
      </section>
    </>
  );
}
