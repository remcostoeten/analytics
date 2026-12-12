"use client";

import type { LlmGroup, LlmUsage } from "@spoar/contract";

import { ReadFailure } from "@/modules/session/components/read-failure";
import { GhostSection } from "@/modules/shell/components/ghost";
import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { ProjectHeading } from "@/modules/shell/components/project-heading";
import { browserClient } from "@/shared/api/browser-client";
import { siteUrl } from "@/shared/config/site";
import { useReadOf } from "@/shared/query/read";
import { EmptyState, IconStack } from "@/shared/ui/empty-state";
import { CoinIcon } from "@/shared/ui/icons";

import { formatMetric } from "../format";
import { errorShare, llmFacts, llmQuery } from "../llm";
import { releaseViewScope } from "../scope";
import { useProjectView } from "../use-view";
import { PeriodSelect } from "./period-select";
import { SeriesChart } from "./series-chart";

type Props = {
  title: string;
  column: string;
  unnamed: string;
  rows: readonly LlmGroup[];
};

function GroupTable({ title, column, unnamed, rows }: Props) {
  return (
    <section className="panel-section grid grid-cols-1 gap-3">
      <h2>{title}</h2>
      <div className="table-scroll">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">{column}</th>
              <th scope="col" className="text-right!">
                Cost
              </th>
              <th scope="col" className="text-right!">
                Calls
              </th>
              <th scope="col" className="text-right!">
                Tokens
              </th>
              <th scope="col" className="text-right!">
                Duration
              </th>
              <th scope="col" className="text-right!">
                Failed
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name ?? ""}>
                <td className="max-w-[32ch] truncate font-mono text-xs">
                  {row.name ?? <span className="text-muted">{unnamed}</span>}
                </td>
                <td className="text-right tabular-nums">
                  {row.costUsd === 0 && row.unpricedCalls > 0 ? (
                    <span className="text-xs text-muted">unknown price</span>
                  ) : (
                    formatMetric(row.costUsd, "dollars")
                  )}
                </td>
                <td className="text-right tabular-nums">{formatMetric(row.calls, "count")}</td>
                <td className="text-right tabular-nums">
                  {formatMetric(row.inputTokens + row.outputTokens, "count", true)}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums">
                  {row.durationP50 === null ? "–" : formatMetric(row.durationP50, "millis")}
                </td>
                <td className="text-right tabular-nums">{errorShare(row)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function Usage({ data }: { data: LlmUsage["data"] }) {
  if (data.totals.calls === 0) {
    return (
      <EmptyState
        title="No AI calls yet"
        description="Calls show up here within the hour once your app records them."
        illustration={<IconStack icon={<CoinIcon />} />}
        link={{ label: "Record AI calls", href: `${siteUrl()}/docs/guides/ai-costs` }}
      />
    );
  }
  return (
    <>
      <dl className="panel-section grid grid-cols-2 gap-4 md:grid-cols-5">
        {llmFacts(data.totals).map((fact) => (
          <div key={fact.label} className="grid content-start gap-1">
            <dt className="text-xs text-muted">{fact.label}</dt>
            <dd className="metric-value">{fact.value}</dd>
            <dd className="text-xs text-muted">{fact.note}</dd>
          </div>
        ))}
      </dl>
      <section className="panel-section grid grid-cols-1 gap-3">
        <h2>Cost per day</h2>
        <SeriesChart
          series={[
            {
              label: "Cost",
              points: data.days.map((day) => ({ bucket: day.bucket, value: day.costUsd })),
            },
          ]}
          format="dollars"
          interval="day"
          label="AI cost per day"
        />
      </section>
      <GroupTable title="Features" column="Feature" unnamed="no feature" rows={data.features} />
      <GroupTable title="Models" column="Model" unnamed="unknown model" rows={data.models} />
    </>
  );
}

export function LlmView() {
  const { project, state, base } = useProjectView();
  const usage = useReadOf(llmQuery(releaseViewScope(browserClient(), project, state)));

  return (
    <div className="mx-auto grid max-w-[1200px] gap-6">
      <div className="panel">
        <ProjectHeading project={project} title="AI costs for">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted">
              What the AI calls in your app cost, in US dollars at the list price when each call was
              made.
            </p>
            <PeriodSelect path={`${base}/llm`} state={state} />
          </div>
        </ProjectHeading>
        {usage.status === "loading" ? (
          <GhostSection kind="list" height={ghostSizes.llmUsage} rows={6} />
        ) : usage.status === "failed" ? (
          <section className="panel-section">
            <ReadFailure read={usage} what="the AI costs" />
          </section>
        ) : (
          <Usage data={usage.value.data} />
        )}
      </div>
    </div>
  );
}
