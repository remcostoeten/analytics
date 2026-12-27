"use client";

import { createClient } from "@spoar/client";
import type { BreakdownResponse, StatsResponse } from "@spoar/contract";
import { useParams, useSearchParams } from "next/navigation";
import { useMemo } from "react";

import { PeriodSelect } from "@/modules/analytics/components/period-select";
import { SeriesChart } from "@/modules/analytics/components/series-chart";
import { readViewState } from "@/modules/analytics/view-state";
import { ReadSection } from "@/modules/session/components/read-section";
import { apiEndpoint } from "@/shared/api/endpoint";
import { useReadOf } from "@/shared/query/read";

const lists = [
  { dimension: "page", title: "Pages" },
  { dimension: "referrer_domain", title: "Referrers" },
  { dimension: "country", title: "Countries" },
  { dimension: "device", title: "Devices" },
] as const;

function Totals({ stats }: { stats: StatsResponse }) {
  const { data } = stats;
  const tiles = [
    { label: "Visitors", value: data.visitors.value.toLocaleString("en-US") },
    { label: "Pageviews", value: data.pageviews.value.toLocaleString("en-US") },
    { label: "Visits", value: data.sessions.value.toLocaleString("en-US") },
    { label: "Bounce rate", value: `${Math.round(data.bounceRate.value * 100)}%` },
  ];
  return (
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.label} className="card p-4">
          <dt className="text-xs text-muted">{tile.label}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{tile.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function List({ title, rows }: { title: string; rows: BreakdownResponse["data"] }) {
  return (
    <section className="card grid content-start gap-2 p-4">
      <h2 className="text-sm font-semibold">{title}</h2>
      <ul className="grid gap-1 text-sm">
        {rows.map((row) => (
          <li key={String(row.value)} className="flex justify-between gap-3">
            <span className="truncate">{row.value || "(none)"}</span>
            <span className="tabular-nums text-muted">{row.visitors ?? 0}</span>
          </li>
        ))}
        {rows.length === 0 ? <li className="text-muted">No data in this range.</li> : null}
      </ul>
    </section>
  );
}

export function ShareView() {
  const { token } = useParams<{ token: string }>();
  const state = readViewState(Object.fromEntries(useSearchParams().entries()));
  const client = useMemo(() => createClient({ endpoint: apiEndpoint(), token }), [token]);
  const shared = useReadOf({
    queryKey: ["share", token, "project"],
    queryFn: () => client.shares.current(),
  });

  return (
    <main className="mx-auto grid w-full max-w-[1100px] gap-6 px-4 py-8">
      <ReadSection
        read={shared}
        ghost={<div className="skeleton h-96" aria-busy="true" />}
        what="this shared link"
      >
        {({ data }) => <Numbers token={token} project={data.id} name={data.name} state={state} />}
      </ReadSection>
    </main>
  );
}

function Numbers({
  token,
  project,
  name,
  state,
}: {
  token: string;
  project: string;
  name: string;
  state: ReturnType<typeof readViewState>;
}) {
  const client = useMemo(() => createClient({ endpoint: apiEndpoint(), token }), [token]);
  const scope = client.project(project).period(state.period);
  const stats = useReadOf({ queryKey: scope.key("stats"), queryFn: () => scope.stats() });
  const series = useReadOf({
    queryKey: scope.key("timeseries", "visitors"),
    queryFn: () => scope.timeseries("visitors"),
  });

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">{name}</h1>
        <PeriodSelect path={`/share/${token}`} state={state} />
      </header>
      <ReadSection read={stats} ghost={<div className="skeleton h-24" />} what="the totals">
        {(found) => <Totals stats={found} />}
      </ReadSection>
      <ReadSection read={series} ghost={<div className="skeleton h-64" />} what="the chart">
        {(found) => (
          <section className="card p-4">
            <SeriesChart
              series={[{ label: "Visitors", points: found.data }]}
              format="count"
              interval={found.interval}
              label="Visitors"
            />
          </section>
        )}
      </ReadSection>
      <div className="grid gap-3 md:grid-cols-2">
        {lists.map((list) => (
          <Breakdown key={list.dimension} token={token} project={project} state={state} {...list} />
        ))}
      </div>
    </>
  );
}

function Breakdown({
  token,
  project,
  state,
  dimension,
  title,
}: {
  token: string;
  project: string;
  state: ReturnType<typeof readViewState>;
  dimension: (typeof lists)[number]["dimension"];
  title: string;
}) {
  const client = useMemo(() => createClient({ endpoint: apiEndpoint(), token }), [token]);
  const scope = client.project(project).period(state.period);
  const options = { metrics: ["visitors"], limit: 8 } as const;
  const rows = useReadOf({
    queryKey: scope.key("breakdown", dimension, options),
    queryFn: () => scope.breakdown(dimension, options),
  });
  return (
    <ReadSection read={rows} ghost={<div className="skeleton h-48" />} what={title.toLowerCase()}>
      {(found) => <List title={title} rows={found.data} />}
    </ReadSection>
  );
}
