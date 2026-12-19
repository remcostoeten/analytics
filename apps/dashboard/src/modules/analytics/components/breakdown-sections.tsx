"use client";

import type { ProjectScope } from "@spoar/client";
import { useRouter } from "next/navigation";

import { ghostSizes } from "@/modules/shell/components/ghost-sizes";
import { GhostList, GhostSection } from "@/modules/shell/components/ghost";
import { ReadFailure } from "@/modules/session/components/read-failure";
import { useReadOf } from "@/shared/query/read";
import type { Prefetchable } from "@/shared/query/read";

import type { MetricView } from "../metrics";
import { topListQuery } from "../queries";
import { clearFiltersHref, dimensionLabel, viewQuery, withFilter } from "../view-state";
import type { FilterDimension, ViewProps, ViewState } from "../view-state";
import { HeatMap } from "./heat-map";
import { ListSizeSelect } from "./list-size-select";
import { TopList } from "./top-list";

type Props = ViewProps & { view: MetricView };

const countryRows = 10;
const mapRows = 100;

const sources = [
  { dimension: "utm_source", title: "UTM sources" },
  { dimension: "utm_medium", title: "UTM mediums" },
  { dimension: "utm_campaign", title: "UTM campaigns" },
  { dimension: "entry_page", title: "Entry pages" },
  { dimension: "exit_page", title: "Exit pages" },
  { dimension: "referrer_domain", title: "Referrers" },
  { dimension: "page", title: "Paths" },
  { dimension: "host", title: "Hosts" },
  { dimension: "browser", title: "Browsers" },
  { dimension: "os", title: "Operating systems" },
  { dimension: "device", title: "Device types" },
] as const satisfies readonly { dimension: FilterDimension; title: string }[];

function ranking(dimension: FilterDimension, view: MetricView) {
  return dimension === "entry_page" || dimension === "exit_page" ? "sessions" : view.count;
}
function hrefFor(path: string, state: ViewState, dimension: FilterDimension) {
  return (value: string) => `${path}${viewQuery(withFilter(state, dimension, value))}`;
}

/**
 * @name useTopList
 * @description The top values of one dimension on a scope, ranked by a metric's count, as a
 * query on the breakdown route's key.
 *
 * @example
 * const countries = useTopList(scope, "country", "visitors", 10);
 */
export function useTopList(
  scope: ProjectScope,
  dimension: FilterDimension,
  count: MetricView["count"],
  limit: number,
) {
  return useReadOf(topListQuery(scope, dimension, count, limit));
}

/**
 * @name breakdownReads
 * @description The country map and source list reads of the web analytics page for a view, for
 * warming the cache before a navigation to it.
 *
 * @example
 * prefetchReads(queryClient, breakdownReads(scope, view, state.items));
 */
export function breakdownReads(
  scope: ProjectScope,
  view: MetricView,
  items: number,
): Prefetchable[] {
  return [
    topListQuery(scope, "country", view.count, mapRows),
    ...sources.map((source) =>
      topListQuery(scope, source.dimension, ranking(source.dimension, view), items),
    ),
  ];
}

export function CountrySection({ scope, view, state, path }: Props) {
  const router = useRouter();
  const countries = useTopList(scope, "country", view.count, mapRows);
  const href = hrefFor(path, state, "country");
  if (countries.status === "loading") return <GhostSection kind="map" rows={8} />;
  return (
    <section className="panel-section grid gap-4">
      <h2 className="text-base font-semibold">
        {view.label} by {dimensionLabel("country").toLowerCase()}
      </h2>
      {countries.status === "failed" ? (
        <ReadFailure
          read={countries}
          what="countries"
          clear={clearFiltersHref(path, state)}
          className="min-h-80"
        />
      ) : (
        <div className="country-grid">
          <HeatMap
            rows={countries.value.data}
            count={view.count}
            active={state.filters.country}
            onSelect={(code) =>
              router.push(
                `${path}${viewQuery(withFilter(state, "country", state.filters.country === code ? null : code))}`,
                { scroll: false },
              )
            }
          />
          <div className="grid content-start gap-3">
            <TopList
              view={view}
              title={view.format === "count" ? "Top countries" : "Top countries by sessions"}
              dimension="country"
              rows={countries.value.data.slice(0, countryRows)}
              count={view.count}
              hrefFor={href}
            />
            {countries.value.data.length > countryRows ? (
              <p className="text-xs text-muted">
                Top {countryRows} of {countries.value.data.length} countries
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}

type SourceProps = Props & { dimension: FilterDimension; title: string };

function SourceCell({ scope, view, state, path, dimension, title }: SourceProps) {
  const count = ranking(dimension, view);
  const list = useTopList(scope, dimension, count, state.items);
  if (list.status === "loading") return <GhostList height={ghostSizes.sourceList} rows={5} />;
  if (list.status === "failed") {
    return (
      <div className="grid content-start gap-2">
        <h3 className="text-sm font-semibold">{title}</h3>
        <ReadFailure read={list} what={title.toLowerCase()} layout="inline" />
      </div>
    );
  }
  return (
    <TopList
      view={view}
      title={count === "sessions" ? title + " by sessions" : title}
      dimension={dimension}
      rows={list.value.data}
      count={count}
      hrefFor={hrefFor(path, state, dimension)}
    />
  );
}

export function SourcesSection(props: Props) {
  const { view, state, path } = props;
  return (
    <section className="panel-section grid gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">{view.label} by source</h2>
        <ListSizeSelect path={path} state={state} />
      </header>
      <div className="source-grid">
        {sources.map((source) => (
          <div key={source.dimension} className="source-cell">
            <SourceCell {...props} dimension={source.dimension} title={source.title} />
          </div>
        ))}
      </div>
    </section>
  );
}
