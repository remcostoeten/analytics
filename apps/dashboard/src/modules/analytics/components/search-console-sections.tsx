"use client";

import type { ProjectScope } from "@spoar/client";
import type {
  SearchConnection,
  SearchConsole,
  SearchIndexPage,
  SearchRow,
  SearchSitemap,
  SearchTotals,
} from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

import { ReadFailure, RefreshNote } from "@/modules/session/components/read-failure";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { browserClient } from "@/shared/api/browser-client";
import { siteUrl } from "@/shared/config/site";
import { readyValue, useReadOf } from "@/shared/query/read";
import { CopyButton } from "@/shared/ui/copy-button";
import { EmptyState, IconStack } from "@/shared/ui/empty-state";
import { SearchIcon } from "@/shared/ui/icons";

import { formatDateTime, formatDimensionValue, formatMetric, formatRelative } from "../format";
import {
  disconnectedText,
  formatPosition,
  googleQuery,
  indexNote,
  onDemand,
  pathOf,
  searchChange,
  searchConsoleQuery,
  searchIndexQuery,
  searchPoints,
  verdictLabels,
} from "../seo";
import type { SearchMetric } from "../seo";
import { ChangeBadge } from "./change-badge";
import { ConnectGoogle, GoogleAccount } from "./google-account";
import { SeriesChart } from "./series-chart";

type Data = SearchConsole["data"];

type Props = { scope: ProjectScope; pages: ProjectScope };

const tiles = [
  { metric: "clicks", label: "Clicks", lowerIsBetter: false },
  { metric: "impressions", label: "Impressions", lowerIsBetter: false },
  { metric: "ctr", label: "Click-through rate", lowerIsBetter: false },
  { metric: "position", label: "Average position", lowerIsBetter: true },
] as const satisfies readonly {
  metric: keyof SearchTotals;
  label: string;
  lowerIsBetter: boolean;
}[];

const chartMetrics = [
  { value: "clicks", label: "Clicks" },
  { value: "impressions", label: "Impressions" },
] as const;

const verdictClasses = {
  indexed: "rating rating-good",
  "not-indexed": "rating rating-poor",
  unknown: "rating rating-none",
} as const satisfies { [Verdict in SearchIndexPage["verdict"]]: string };

function formatTotal(totals: SearchTotals, metric: keyof SearchTotals) {
  if (metric === "position") return formatPosition(totals);
  return formatMetric(totals[metric], metric === "ctr" ? "percent" : "count");
}

function Disconnected({
  data,
  connection,
}: {
  data: Data;
  connection: Nullable<SearchConnection["data"]>;
}) {
  const outcome = useSearchParams().get("google");
  const { title, description } = disconnectedText(data, connection, outcome);
  return (
    <section className="panel-section">
      <EmptyState
        title={title}
        description={description}
        illustration={<IconStack icon={<SearchIcon />} />}
        link={{ label: "How to connect it", href: `${siteUrl()}/docs/guides/seo` }}
      >
        {data.state === "not-configured" && connection?.canConnect ? (
          <ConnectGoogle label="Connect with Google" primary />
        ) : null}
        {data.state === "no-property" && data.account ? (
          <>
            <code className="max-w-full self-center font-mono text-xs break-all">
              {data.account}
            </code>
            <CopyButton value={data.account} />
          </>
        ) : null}
      </EmptyState>
    </section>
  );
}

function Totals({ data, totals }: { data: Data; totals: SearchTotals }) {
  return (
    <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.metric} className="grid content-start gap-1">
          <dt className="text-xs text-muted">{tile.label}</dt>
          <dd className="flex flex-wrap items-baseline gap-2">
            <span className="metric-value">{formatTotal(totals, tile.metric)}</span>
            <ChangeBadge
              change={searchChange(data, tile.metric)}
              lowerIsBetter={tile.lowerIsBetter}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DayChart({ data }: { data: Data }) {
  const [metric, setMetric] = useState<SearchMetric>("clicks");
  return (
    <section className="panel-section grid grid-cols-1 gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>Per day</h2>
        <div role="group" aria-label="Chart" className="segmented">
          {chartMetrics.map((entry) => (
            <button
              key={entry.value}
              type="button"
              aria-pressed={entry.value === metric}
              className="segment"
              onClick={() => setMetric(entry.value)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      <SeriesChart
        series={[
          {
            label: metric === "clicks" ? "Clicks" : "Impressions",
            points: searchPoints(data.days, metric),
          },
        ]}
        format="count"
        interval="day"
        label={`Search ${metric} per day`}
      />
    </section>
  );
}

function RowTable({
  title,
  column,
  rows,
  show,
}: {
  title: string;
  column: string;
  rows: readonly SearchRow[];
  show: (value: string) => string;
}) {
  return (
    <section className="panel-section grid grid-cols-1 content-start gap-3">
      <h2>{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-muted">Google reported nothing for this period.</p>
      ) : (
        <div className="table-scroll max-h-96 overflow-y-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">{column}</th>
                {tiles.map((tile) => (
                  <th key={tile.metric} scope="col" className="text-right">
                    {tile.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.value}>
                  <td className="max-w-[40ch] truncate" title={row.value}>
                    {show(row.value)}
                  </td>
                  {tiles.map((tile) => (
                    <td key={tile.metric} className="text-right tabular-nums">
                      {formatTotal(row, tile.metric)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function When({ at }: { at: Nullable<string> }) {
  if (at === null) return <span className="text-muted">Never</span>;
  return (
    <time dateTime={at} title={formatDateTime(at)}>
      {formatRelative(at)}
    </time>
  );
}

function IndexStatus({ scope }: { scope: ProjectScope }) {
  const index = useReadOf(searchIndexQuery(scope), onDemand);
  if (index.status === "loading") {
    return <GhostSection kind="list" height={ghostSizes.searchList} rows={6} />;
  }
  return (
    <section className="panel-section grid grid-cols-1 gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2>In Google's index</h2>
        {index.status === "ready" ? (
          <button
            type="button"
            className="ghost-button"
            disabled={index.retrying}
            onClick={index.retry}
          >
            {index.retrying ? "Checking…" : "Check again"}
          </button>
        ) : null}
      </div>
      {index.status === "failed" ? (
        <ReadFailure read={index} what="the index status" />
      ) : (
        <>
          <RefreshNote reads={[index]} />
          <div className="table-scroll relative">
            <table className="data-table">
              <thead>
                <tr>
                  <th scope="col">Page</th>
                  <th scope="col">Status</th>
                  <th scope="col">What Google says</th>
                  <th scope="col" className="text-right">
                    Last crawled
                  </th>
                  <th scope="col">
                    <span className="sr-only">Search Console</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {index.value.data.pages.map((page) => (
                  <tr key={page.url}>
                    <td className="max-w-[32ch] truncate font-mono text-xs" title={page.url}>
                      {page.path}
                    </td>
                    <td className="whitespace-nowrap">
                      <span className={verdictClasses[page.verdict]}>
                        {verdictLabels[page.verdict]}
                      </span>
                    </td>
                    <td className="min-w-48 text-xs break-words text-muted">{indexNote(page)}</td>
                    <td className="text-right text-xs whitespace-nowrap text-muted">
                      <When at={page.crawledAt} />
                    </td>
                    <td className="text-right whitespace-nowrap">
                      {page.inspectionUrl ? (
                        <a
                          href={page.inspectionUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-muted hover:text-fg"
                        >
                          Inspect
                        </a>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}

function SitemapTable({ sitemaps }: { sitemaps: readonly SearchSitemap[] }) {
  return (
    <section className="panel-section grid grid-cols-1 gap-3">
      <h2>Submitted sitemaps</h2>
      {sitemaps.length === 0 ? (
        <p className="text-sm text-muted">No sitemap was submitted for this site.</p>
      ) : (
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">Sitemap</th>
                <th scope="col" className="text-right">
                  Addresses
                </th>
                <th scope="col" className="text-right">
                  Errors
                </th>
                <th scope="col" className="text-right">
                  Warnings
                </th>
                <th scope="col" className="text-right">
                  Read by Google
                </th>
              </tr>
            </thead>
            <tbody>
              {sitemaps.map((sitemap) => (
                <tr key={sitemap.url}>
                  <td className="max-w-[40ch] truncate" title={sitemap.url}>
                    {pathOf(sitemap.url)}
                  </td>
                  <td className="text-right tabular-nums">{formatMetric(sitemap.urls, "count")}</td>
                  <td className="text-right tabular-nums">
                    {formatMetric(sitemap.errors, "count")}
                  </td>
                  <td className="text-right tabular-nums">
                    {formatMetric(sitemap.warnings, "count")}
                  </td>
                  <td className="text-right whitespace-nowrap">
                    {sitemap.pending ? "Pending" : <When at={sitemap.readAt} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

export function SearchConsoleSections({ scope, pages }: Props) {
  const search = useReadOf(searchConsoleQuery(scope), onDemand);
  const google = useReadOf(googleQuery(browserClient()), onDemand);
  const connection = readyValue(google)?.data ?? null;
  const account = connection ? <GoogleAccount connection={connection} /> : null;
  if (search.status === "loading" || google.status === "loading") {
    return (
      <>
        <GhostSection kind="stats" height={ghostSizes.seoSummary} />
        <GhostSection kind="chart" height={ghostSizes.searchChart} />
        <GhostSection kind="list" height={ghostSizes.searchList} rows={6} />
      </>
    );
  }
  if (search.status === "failed") {
    return (
      <>
        <section className="panel-section">
          <ReadFailure read={search} what="Search Console" />
        </section>
        {account}
      </>
    );
  }
  const { data } = search.value;
  if (data.state !== "connected" || !data.totals) {
    return (
      <>
        <Disconnected data={data} connection={connection} />
        {account}
      </>
    );
  }

  return (
    <>
      <section className="panel-section grid grid-cols-1 gap-5">
        <p className="text-sm text-muted">
          Google Search from {data.range.from} to {data.range.to}, from the property{" "}
          <span className="font-mono text-xs">{data.property?.id}</span>. Google publishes its
          numbers about three days late.
        </p>
        <RefreshNote reads={[search]} />
        <Totals data={data} totals={data.totals} />
      </section>
      <DayChart data={data} />
      <IndexStatus scope={pages} />
      <RowTable title="Queries" column="Query" rows={data.queries} show={(value) => value} />
      <RowTable title="Pages" column="Page" rows={data.pages} show={pathOf} />
      <RowTable
        title="Countries"
        column="Country"
        rows={data.countries}
        show={(value) => formatDimensionValue("country", value)}
      />
      <RowTable
        title="Devices"
        column="Device"
        rows={data.devices}
        show={(value) => formatDimensionValue("device", value)}
      />
      <SitemapTable sitemaps={data.sitemaps} />
      {account}
    </>
  );
}
