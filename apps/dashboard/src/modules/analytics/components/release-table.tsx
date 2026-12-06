import type { Release } from "@spoar/contract";

import { siteUrl } from "@/shared/config/site";
import { EmptyState, IconStack } from "@/shared/ui/empty-state";
import { TagIcon } from "@/shared/ui/icons";
import { Link } from "@/shared/ui/link";

import { formatDateTime, formatMetric, formatRelative } from "../format";
import {
  formatReleaseValue,
  previousRelease,
  releaseAnalyticsHref,
  releaseQuery,
} from "../releases";
import { rateScore } from "../speed";
import type { ViewState } from "../view-state";

type Props = {
  releases: readonly Release[];
  base: string;
  state: ViewState;
  current: string | undefined;
  now?: number;
};

export function ReleasesEmpty() {
  return (
    <EmptyState
      title="No releases yet"
      description="Releases show up here once your events carry a release name."
      illustration={<IconStack icon={<TagIcon />} />}
      link={{ label: "Set a release", href: `${siteUrl()}/docs/guides/releases` }}
    />
  );
}

export function ReleaseTable({ releases, base, state, current, now }: Props) {
  const path = `${base}/releases`;
  return (
    <div className="table-scroll">
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Release</th>
            <th scope="col" className="text-right">
              First seen
            </th>
            <th scope="col" className="text-right">
              Visitors
            </th>
            <th scope="col" className="text-right">
              Error rate
            </th>
            <th scope="col" className="text-right">
              New issues
            </th>
            <th scope="col" className="text-right">
              Score
            </th>
            <th scope="col">
              <span className="sr-only">Web analytics</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {releases.map((release, index) => {
            const pair = { head: release.name, base: previousRelease(releases, index)?.name };
            return (
              <tr
                key={release.name}
                aria-current={release.name === current ? "true" : undefined}
                className="aria-[current=true]:bg-surface"
              >
                <td className="max-w-[32ch]">
                  <Link
                    href={`${path}${releaseQuery(state, pair)}`}
                    scroll={false}
                    title={
                      pair.base ? `Compare with ${pair.base}` : "Compare with the release before"
                    }
                    className="block truncate font-mono text-xs font-medium hover:underline"
                  >
                    {release.name}
                  </Link>
                </td>
                <td
                  className="text-right text-xs whitespace-nowrap text-muted"
                  title={formatDateTime(release.firstSeen)}
                >
                  {formatRelative(release.firstSeen, now)}
                </td>
                <td className="text-right tabular-nums">
                  {formatMetric(release.visitors, "count")}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums">
                  {release.errorRate === null ? (
                    <span className="text-muted">–</span>
                  ) : (
                    formatReleaseValue(release.errorRate, "rate")
                  )}
                </td>
                <td className="text-right tabular-nums">
                  {formatMetric(release.newIssues, "count")}
                </td>
                <td className="text-right whitespace-nowrap tabular-nums">
                  {release.score === null ? (
                    <span className="text-xs text-muted">not enough samples</span>
                  ) : (
                    <span className={`vital-${rateScore(release.score)}`}>{release.score}</span>
                  )}
                </td>
                <td className="text-right whitespace-nowrap">
                  <Link
                    href={releaseAnalyticsHref(base, state, release.name)}
                    className="text-xs text-muted hover:text-fg"
                  >
                    Web analytics
                  </Link>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
