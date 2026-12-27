import type { ChannelName } from "@spoar/contract";
import { ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";
import type { Nullable } from "@spoar/shared/semantic";

import type { EngineError } from "../errors";
import type { AlertStore } from "../ports/alerts";
import type { SavedAnomaly } from "../ports/anomalies";
import type { IssueStore } from "../ports/issues";
import type { ActionStore } from "../ports/actions";
import type { ReadStore } from "../ports/reads";
import type { ReleaseStore } from "../ports/releases";
import type { SpeedStore } from "../ports/speed";
import { dispatchAlerts } from "./dispatch";
import type { DispatchSummary } from "./dispatch";
import type { AlertLinks } from "./links";
import { queueActionAlerts } from "./queue-actions";
import { queueAnomalyAlerts } from "./queue-anomalies";
import { queueReports } from "./queue-reports";
import { queueIssueAlerts } from "./queue-issues";
import { defaultReleaseRegression, queueReleaseAlerts } from "./queue-releases";
import type { ReleaseRegression } from "./queue-releases";
import { defaultSpeedDrop, queueSpeedAlerts } from "./queue-speed";
import type { SpeedDrop } from "./queue-speed";
import type { ChannelDriver, RetryPolicy } from "./types";

export type AlertsOptions = {
  channels: ChannelDriver[];
  retry?: Partial<RetryPolicy>;
  speedDrop?: Partial<SpeedDrop>;
  releaseRegression?: Partial<ReleaseRegression>;
};

export type AlertsPlugin = {
  name: "alerts";
  channels: ChannelDriver[];
  retry: Partial<RetryPolicy>;
  speedDrop: SpeedDrop;
  releaseRegression: ReleaseRegression;
  channel: (name: ChannelName) => Nullable<ChannelDriver>;
};

export type AlertsJob = {
  issues: IssueStore;
  speed: SpeedStore;
  alerts: AlertStore;
  links: AlertLinks;
};

export type AlertsRun = DispatchSummary & { queued: number };

/**
 * @name alerts
 * @description The alerts plugin: lists the channels this deployment allows, the retry policy
 * for all of them, when a `speed.drop` fires (`speedDrop`, over `defaultSpeedDrop`) and when a
 * `release.regression` fires (`releaseRegression`, over `defaultReleaseRegression`). With it in the config the API adds the alert routes and the alerts job; a
 * channel left out answers `VALIDATION_FAILED` for targets on it.
 *
 * @example
 * defineConfig({ plugins: [alerts({ channels: [webhook(), discord()], retry: { maxAge: "6h" } })] });
 */
export function alerts(options: AlertsOptions): AlertsPlugin {
  return {
    name: "alerts",
    channels: options.channels,
    retry: options.retry ?? {},
    speedDrop: { ...defaultSpeedDrop, ...options.speedDrop },
    releaseRegression: { ...defaultReleaseRegression, ...options.releaseRegression },
    channel: (name) => options.channels.find((channel) => channel.name === name) ?? null,
  };
}

/**
 * @name runAlerts
 * @description One run of the alerts job: queue the new issues and regressions, then dispatch
 * every due batch, speed drops queued by `runSpeedAlerts` included.
 *
 * @example
 * await runAlerts(plugin, { issues, speed, alerts: store, links: apiLinks(apiUrl) }, new Date());
 */
export async function runAlerts(
  plugin: AlertsPlugin,
  job: AlertsJob,
  now: Date,
): Promise<Result<AlertsRun, EngineError>> {
  const channels = plugin.channels.map((channel) => channel.name);
  const queued = await queueIssueAlerts(job.issues, job.alerts, {
    links: job.links,
    channels,
    now,
  });
  if (!queued.ok) return queued;
  const sent = await dispatchAlerts(job.alerts, plugin, now);
  if (!sent.ok) return sent;
  return ok({ queued: queued.value.queued, ...sent.value });
}

/**
 * @name runSpeedAlerts
 * @description Queues a `speed.drop` for each subscribed project whose score fell yesterday. The
 * comparison covers whole UTC days, so its answer changes once a day and the daily rollup job
 * runs it; the next alerts run sends what it queued.
 *
 * @example
 * await runSpeedAlerts(plugin, { issues, speed, alerts: store, links: apiLinks(apiUrl) }, new Date());
 */
export async function runSpeedAlerts(
  plugin: AlertsPlugin,
  job: AlertsJob,
  now: Date,
): Promise<Result<{ queued: number }, EngineError>> {
  const slower = await queueSpeedAlerts(job.speed, job.alerts, {
    links: job.links,
    channels: plugin.channels.map((channel) => channel.name),
    now,
    drop: plugin.speedDrop,
  });
  return slower.ok ? ok({ queued: slower.value.queued }) : slower;
}

/**
 * @name runReleaseAlerts
 * @description Queues a `release.regression` for each release of a subscribed project that is
 * worse than the release before it. The daily rollup job runs it next to `runSpeedAlerts`; the
 * next alerts run sends what it queued.
 *
 * @example
 * await runReleaseAlerts(plugin, { releases, alerts: store, links: apiLinks(apiUrl) }, new Date());
 */
export async function runReleaseAlerts(
  plugin: AlertsPlugin,
  job: { releases: ReleaseStore; alerts: AlertStore; links: AlertLinks },
  now: Date,
): Promise<Result<{ queued: number }, EngineError>> {
  const worse = await queueReleaseAlerts(job.releases, job.alerts, {
    links: job.links,
    channels: plugin.channels.map((channel) => channel.name),
    now,
    rules: plugin.releaseRegression,
  });
  return worse.ok ? ok({ queued: worse.value.queued }) : worse;
}

/**
 * @name runReportAlerts
 * @description Queues the daily report, and on Mondays the weekly one, for each subscribed
 * project. The rollup job runs it once the previous day is complete.
 *
 * @example
 * await runReportAlerts(plugin, { reads, alerts: store, links: apiLinks(apiUrl) }, new Date());
 */
export async function runReportAlerts(
  plugin: AlertsPlugin,
  job: { reads: ReadStore; alerts: AlertStore; links: AlertLinks },
  now: Date,
): Promise<Result<{ queued: number }, EngineError>> {
  const reported = await queueReports(job.reads, job.alerts, {
    links: job.links,
    channels: plugin.channels.map((channel) => channel.name),
    now,
  });
  return reported.ok ? ok({ queued: reported.value.queued }) : reported;
}

/**
 * @name runActionAlerts
 * @description Queues an `action.triggered` for each action whose trigger fired. The alerts job
 * runs it before it sends what is due.
 *
 * @example
 * await runActionAlerts(plugin, { actions, alerts: store, links: apiLinks(apiUrl) }, new Date());
 */
export async function runActionAlerts(
  plugin: AlertsPlugin,
  job: { actions: ActionStore; alerts: AlertStore; links: AlertLinks },
  now: Date,
): Promise<Result<{ queued: number }, EngineError>> {
  const fired = await queueActionAlerts(job.actions, job.alerts, {
    links: job.links,
    channels: plugin.channels.map((channel) => channel.name),
    now,
  });
  return fired.ok ? ok({ queued: fired.value.queued }) : fired;
}

/**
 * @name runAnomalyAlerts
 * @description Queues a `traffic.anomaly` for each anomaly the daily rollup job just created and
 * that is still open. The rollup job runs it right after its anomaly step saves the rows; the next
 * alerts run sends what it queued.
 *
 * @example
 * await runAnomalyAlerts(plugin, { alerts: store, links: apiLinks(apiUrl) }, saved, new Date());
 */
export async function runAnomalyAlerts(
  plugin: AlertsPlugin,
  job: { alerts: AlertStore; links: AlertLinks },
  saved: SavedAnomaly[],
  now: Date,
): Promise<Result<{ queued: number }, EngineError>> {
  const changed = await queueAnomalyAlerts(saved, job.alerts, {
    links: job.links,
    channels: plugin.channels.map((channel) => channel.name),
    now,
  });
  return changed.ok ? ok({ queued: changed.value.queued }) : changed;
}
