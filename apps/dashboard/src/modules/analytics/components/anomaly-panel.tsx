import type { TrafficAnomaly } from "@spoar/contract";

import {
  anomalyDimensionLabel,
  anomalyFilter,
  botShareNote,
  explainAnomaly,
  formatAnomalyDay,
  formatShare,
} from "../anomalies";
import { formatDimensionValue, formatMetric } from "../format";
import type { FilterDimension } from "../view-state";

type Props = {
  anomaly: TrafficAnomaly;
  admin: boolean;
  onFilter: (dimension: FilterDimension, value: string) => void;
  onDismiss: () => void;
  onRestore: () => void;
  onClose: () => void;
};

function count(value: number) {
  return formatMetric(Math.round(value), "count");
}

export function AnomalyPanel({ anomaly, admin, onFilter, onDismiss, onRestore, onClose }: Props) {
  const { dimension, contributors } = anomaly.explanation;
  const filter = dimension === null ? null : anomalyFilter(dimension);
  const bots = botShareNote(anomaly);
  const dismissed = anomaly.status === "dismissed";
  return (
    <section
      className="grid gap-3 rounded-lg border border-line bg-surface p-4 text-sm"
      aria-label={`Unusual traffic on ${formatAnomalyDay(anomaly.day)}`}
    >
      <header className="flex items-start justify-between gap-3">
        <div className="grid gap-0.5">
          <h3 className="flex items-center gap-2 font-medium">
            <span
              className={`size-2 rounded-full ${anomaly.direction === "up" ? "bg-ok" : "bg-err"}`}
            />
            {anomaly.direction === "up" ? "Spike" : "Drop"} on {formatAnomalyDay(anomaly.day)}
          </h3>
          <p className="text-muted">{explainAnomaly(anomaly)}</p>
        </div>
        <button type="button" className="chip-remove" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </header>

      <dl className="flex flex-wrap gap-x-6 gap-y-2">
        <div className="grid gap-0.5">
          <dt className="text-xs text-muted">Observed</dt>
          <dd className="font-medium tabular-nums">{count(anomaly.observed)}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs text-muted">Expected</dt>
          <dd className="font-medium tabular-nums">{count(anomaly.expected)}</dd>
        </div>
        <div className="grid gap-0.5">
          <dt className="text-xs text-muted">Usual range</dt>
          <dd className="font-medium tabular-nums">
            {count(Math.max(0, anomaly.low))} to {count(anomaly.high)}
          </dd>
        </div>
      </dl>

      {dimension !== null && contributors.length > 0 ? (
        <table className="w-full text-left">
          <thead className="text-xs text-muted">
            <tr>
              <th scope="col" className="py-1 font-normal">
                {anomalyDimensionLabel(dimension)}
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Before
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                On the day
              </th>
              <th scope="col" className="py-1 text-right font-normal">
                Share
              </th>
            </tr>
          </thead>
          <tbody>
            {contributors.map((contributor) => {
              const label = formatDimensionValue(dimension, contributor.value);
              return (
                <tr key={contributor.value} className="border-t border-line">
                  <td className="max-w-0 py-1.5 pr-3">
                    {filter === null ? (
                      <span className="block truncate" title={label}>
                        {label}
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="-mx-1 block max-w-full truncate rounded px-1 text-left text-link outline-none hover:bg-line focus-visible:bg-line"
                        title={`Filter the view on ${label}`}
                        onClick={() => onFilter(filter, contributor.value)}
                      >
                        {label}
                      </button>
                    )}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{count(contributor.before)}</td>
                  <td className="py-1.5 text-right tabular-nums">{count(contributor.after)}</td>
                  <td className="py-1.5 text-right tabular-nums">
                    {formatShare(contributor.share)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      ) : null}

      {bots === null ? null : <p className="text-muted">{bots}</p>}

      {admin ? (
        <div className="flex items-center justify-end gap-3">
          {dismissed ? <span className="text-xs text-muted">Dismissed</span> : null}
          <button
            type="button"
            className="ghost-button"
            onClick={dismissed ? onRestore : onDismiss}
          >
            {dismissed ? "Restore" : "Dismiss"}
          </button>
        </div>
      ) : null}
    </section>
  );
}
