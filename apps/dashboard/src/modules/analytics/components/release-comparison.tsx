"use client";

import type { ProjectScope } from "@spoar/client";
import type { Release } from "@spoar/contract";
import { useRouter } from "next/navigation";

import { ReadNotice } from "@/modules/session/components/read-notice";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { useReadOf } from "@/shared/query/read";
import { Link } from "@/shared/ui/link";
import { Select } from "@/shared/ui/select";

import { formatMetric, formatRelative } from "../format";
import { splitTitle } from "../issues";
import {
  compareReleasesQuery,
  deltaTone,
  formatReleaseDelta,
  formatReleaseValue,
  newIssuesOf,
  releaseAnalyticsHref,
  releaseIssuesQuery,
  releaseMetricRows,
  releaseQuery,
} from "../releases";
import type { ReleaseMetricRow, ReleasePair } from "../releases";
import type { ViewState } from "../view-state";

type ComparisonProps = {
  scope: ProjectScope;
  state: ViewState;
  base: string;
  pair: ReleasePair;
  releases: readonly Release[];
};

type TableProps = { rows: readonly ReleaseMetricRow[]; pair: { base: string; head: string } };

type IssuesProps = { scope: ProjectScope; base: string; release: string };

function valueCell(row: ReleaseMetricRow, side: "base" | "head") {
  const value = row.metric[side];
  if (value === null) return <span className="text-xs text-muted">{row.missing}</span>;
  return formatReleaseValue(value, row.format);
}

export function ComparisonTable({ rows, pair }: TableProps) {
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col" className="text-right">
              <span className="font-mono">{pair.base}</span>
            </th>
            <th scope="col" className="text-right">
              <span className="font-mono">{pair.head}</span>
            </th>
            <th scope="col" className="text-right">
              Change
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const tone = deltaTone(row.metric.delta, row.better);
            const delta = formatReleaseDelta(row.metric, row.format);
            return (
              <tr key={row.key}>
                <th scope="row" className="text-left font-normal">
                  <span className="grid gap-0.5">
                    <span>{row.label}</span>
                    {row.samples ? (
                      <span className="text-[11px] text-muted tabular-nums">
                        {formatMetric(row.samples.base, "count")} and{" "}
                        {formatMetric(row.samples.head, "count")} samples
                      </span>
                    ) : null}
                  </span>
                </th>
                <td className="text-right whitespace-nowrap tabular-nums">
                  {valueCell(row, "base")}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums">
                  {valueCell(row, "head")}
                </td>
                <td className="text-right whitespace-nowrap">
                  {tone === null || delta === null ? (
                    <span className="text-xs text-muted">{row.missing}</span>
                  ) : (
                    <span className="delta" data-tone={tone}>
                      {delta}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function releaseOptions(releases: readonly Release[], selected: readonly string[]) {
  const names = releases.map((release) => release.name);
  for (const name of selected) if (!names.includes(name)) names.push(name);
  return names.map((name) => ({ value: name, label: name }));
}

function NewIssues({ scope, base, release }: IssuesProps) {
  const issues = useReadOf(releaseIssuesQuery(scope));
  if (issues.data === undefined) return <p className="text-sm text-muted">Reading issues</p>;
  const read = issues.data;
  if (!read.ok) return <ReadNotice error={read.error} what="new issues" />;
  const found = newIssuesOf(read.value.data, release);
  if (found.length === 0)
    return <p className="text-sm text-muted">No issues were first seen in {release}.</p>;
  return (
    <ul className="grid gap-2">
      {found.map((issue) => {
        const { type, message } = splitTitle(issue.title);
        return (
          <li key={issue.id}>
            <Link
              href={`${base}/issues/${encodeURIComponent(issue.id)}`}
              className="grid gap-0.5 rounded-md px-2 py-1.5 hover:bg-surface"
            >
              <span className="flex items-baseline justify-between gap-3">
                <span className="font-medium">{type}</span>
                <span className="text-xs whitespace-nowrap text-muted">
                  {formatMetric(issue.count, "count")} events, first{" "}
                  {formatRelative(issue.firstSeen)}
                </span>
              </span>
              {message ? <span className="truncate text-xs text-muted">{message}</span> : null}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export function ReleaseComparison({ scope, state, base, pair, releases }: ComparisonProps) {
  const router = useRouter();
  const compared = useReadOf(compareReleasesQuery(scope, pair));
  if (compared.data === undefined)
    return <GhostSection kind="list" height={ghostSizes.releaseCompare} rows={12} />;
  const read = compared.data;
  if (!read.ok) {
    return (
      <section className="panel-section">
        {read.error.code === "NOT_FOUND" ? (
          <p className="text-sm text-muted">
            {pair.base || pair.head
              ? "These releases are not both in this time range."
              : "There is no earlier release in this time range to compare with."}
          </p>
        ) : (
          <p className="text-sm text-err">Could not compare releases: {read.error.message}</p>
        )}
      </section>
    );
  }
  const data = read.value.data;
  const names = { base: data.base.name, head: data.head.name };
  const options = releaseOptions(releases, [names.base, names.head]);
  const path = `${base}/releases`;

  function select(next: ReleasePair) {
    router.push(`${path}${releaseQuery(state, next)}`, { scroll: false });
  }

  return (
    <>
      <section className="panel-section grid gap-4">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="grid gap-1">
            <h2 className="text-base font-semibold">Compare releases</h2>
            <p className="text-sm text-muted">
              Vitals with fewer than 20 samples on either side are left out of both scores.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="control-box">
              <span className="text-xs text-muted">Base</span>
              <Select
                variant="bare"
                label="Base release"
                value={names.base}
                options={options}
                onChange={(value) => select({ base: value, head: names.head })}
              />
            </div>
            <div className="control-box">
              <span className="text-xs text-muted">Head</span>
              <Select
                variant="bare"
                label="Head release"
                value={names.head}
                options={options}
                onChange={(value) => select({ base: names.base, head: value })}
              />
            </div>
          </div>
        </header>
        <ComparisonTable rows={releaseMetricRows(data)} pair={names} />
        <div className="flex flex-wrap gap-4 text-xs">
          <Link
            href={releaseAnalyticsHref(base, state, names.head)}
            className="text-muted hover:text-fg"
          >
            Web analytics for {names.head}
          </Link>
          <Link
            href={releaseAnalyticsHref(base, state, names.base)}
            className="text-muted hover:text-fg"
          >
            Web analytics for {names.base}
          </Link>
        </div>
      </section>
      <section className="panel-section grid gap-3">
        <h2 className="text-base font-semibold">New issues in {names.head}</h2>
        <NewIssues scope={scope} base={base} release={names.head} />
      </section>
    </>
  );
}
