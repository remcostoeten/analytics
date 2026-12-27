import { JobResult } from "@spoar/contract";
import {
  engineError,
  jobLine,
  markNewReleases,
  sweepReplays,
  runDailyAnomalies,
} from "@spoar/engine";
import type {
  ActionStore,
  AnnotationStore,
  AnomalyOutcome,
  EngineReply,
  IssueStore,
  JobName,
  LogStore,
  OpsStore,
  ReadStore,
  ReleaseStore,
  ReplayStore,
  SavedAnomaly,
  SpeedStore,
} from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import {
  runAlerts,
  runActionAlerts,
  runReportAlerts,
  runAnomalyAlerts,
  runReleaseAlerts,
  runSpeedAlerts,
} from "@spoar/engine/alerts";
import type { Day, Nullable, ProjectID } from "@spoar/shared/semantic";
import { Elysia, t } from "elysia";

import type { AccessDeps } from "../../access/types";
import { access } from "../../plugins/access";
import { rejectWith } from "../../plugins/error-handler";
import type { ReplySet } from "../../plugins/error-handler";
import { sweepSourceMaps } from "../source-maps/service";
import type { SourceMapDeps } from "../source-maps/service";
import { errorResponses } from "../../plugins/error-responses";
import type { AlertsDeps } from "../alerts/service";
import type { AnomaliesDeps } from "../anomalies/service";
import { checkCrux } from "./crux";
import type { CruxOptions } from "./crux";
import { dayMs, isoDay } from "../../lib/days";

export type JobsOptions = {
  speed: SpeedStore;
  issues: IssueStore;
  ops: Nullable<OpsStore>;
  alerts: Nullable<AlertsDeps>;
  crux: Nullable<CruxOptions>;
  clock: () => Date;
  logs?: Nullable<LogStore>;
  annotations?: Nullable<AnnotationStore>;
  actions?: Nullable<ActionStore>;
  reads?: Nullable<ReadStore>;
  releases?: Nullable<ReleaseStore>;
  anomalies?: Nullable<AnomaliesDeps>;
  replay?: Nullable<ReplayStore>;
  sourceMaps?: Nullable<SourceMapDeps>;
};

type Outcome = Omit<JobResult["data"], "job" | "status" | "durationMs">;

type Checks = Map<ProjectID, AnomalyOutcome>;

const maxDays = 90;
const cleanupBatch = 50_000;
const replayBatch = 5000;

function note(outcome: Outcome): Nullable<string> {
  if (!outcome.releasesMarked) return null;
  return outcome.releasesMarked === 1
    ? "1 release marked"
    : `${outcome.releasesMarked} releases marked`;
}
// A calendar date written as YYYY-MM-DD.
const dayPattern = /^\d{4}-\d{2}-\d{2}$/;

function startOfDay(at: Date) {
  return new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
}

function previousDay(now: Date): Day {
  return isoDay(startOfDay(now).getTime() - dayMs);
}

function validDay(value: string) {
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return dayPattern.test(value) && !Number.isNaN(time) && isoDay(time) === value;
}

/**
 * @name jobsModule
 * @description Scheduled jobs behind the cron secret, each recorded in the job history:
 * `rollup?days=2` runs the session layer of bot detection over the previous UTC day, then rolls
 * the last `days` UTC days of `web_vitals` into `rollup_vitals` and drops raw speed rows past the
 * retention of projects with it on, marks releases first seen in those days with an automatic
 * release annotation, with alerts on queues speed drops and release regressions, and checks the previous UTC day for
 * traffic anomalies, queueing a `traffic.anomaly` alert for each new one; `anomalies?day=` runs only that check for one day; `cleanup` deletes events, sessions, raw speed rows,
 * log lines, traffic anomalies and finished alert deliveries past a project's retention, 50,000 of each per run, only when `retentionEnabled` is
 * on, plus expired widget tokens, day-old rate limit rows and the rows of deleted projects; `alerts` queues new
 * issues and regressions and sends due deliveries to the alert targets; `crux` compares each
 * project's p75 with the Chrome UX Report. With `logs`, every run also writes a `jobs` line to
 * each project's log.
 *
 * @example
 * app.use(jobsModule(deps, { speed, issues, ops, alerts: null, crux: null, clock }, docsBase));
 */
export function jobsModule(deps: AccessDeps, options: JobsOptions, docsBase: string) {
  const reject = rejectWith(docsBase);

  async function run(
    job: JobName,
    set: ReplySet,
    work: () => EngineReply<Outcome>,
    checks: Nullable<Checks> = null,
  ) {
    const startedAt = options.clock();
    const started = performance.now();
    const result = await work();
    const durationMs = Math.round(performance.now() - started);
    await options.ops?.recordJob({
      job,
      startedAt,
      status: result.ok ? "ok" : "failed",
      durationMs,
      rowsWritten: result.ok ? (result.value.rowsWritten ?? null) : null,
      rowsDeleted: result.ok ? (result.value.rowsDeleted ?? null) : null,
      message: result.ok ? note(result.value) : result.error.message,
    });
    await logRun(
      job,
      startedAt,
      {
        ok: result.ok,
        durationMs,
        rowsWritten: result.ok ? (result.value.rowsWritten ?? null) : null,
        rowsDeleted: result.ok ? (result.value.rowsDeleted ?? null) : null,
        releasesMarked: result.ok ? (result.value.releasesMarked ?? null) : null,
      },
      result.ok && checks && checks.size > 0 ? checks : null,
    );
    if (!result.ok) return reject(result.error, set);
    return { data: { job, status: "ok" as const, ...result.value, durationMs } };
  }

  async function logRun(
    job: JobName,
    at: Date,
    outcome: {
      ok: boolean;
      durationMs: number;
      rowsWritten: Nullable<number>;
      rowsDeleted: Nullable<number>;
      releasesMarked: Nullable<number>;
    },
    checks: Nullable<Checks>,
  ) {
    if (!options.logs) return;
    const projects = await deps.projects.list(null);
    if (!projects.ok) return;
    await options.logs.write(
      projects.value.map((project) =>
        jobLine(project.id, at, {
          job,
          ...outcome,
          anomalies: checks ? (checks.get(project.id) ?? { saved: 0 }) : undefined,
        }),
      ),
    );
  }

  function unset(name: string): EngineReply<Outcome> {
    return Promise.resolve(err(engineError("UNAVAILABLE", `${name} is not set`)));
  }

  async function scoreYesterday(now: Date): EngineReply<number> {
    if (!options.ops) return ok(0);
    const to = startOfDay(now);
    const scored = await options.ops.scoreSessions(new Date(to.getTime() - dayMs), to);
    return scored.ok ? ok(scored.value.velocity + scored.value.fanout) : scored;
  }

  async function markReleases(from: Date, to: Date): EngineReply<number> {
    if (!options.annotations) return ok(0);
    return markNewReleases(options.annotations, from, to);
  }

  async function queueSpeedDrops(now: Date): EngineReply<{ queued: number }> {
    if (!options.alerts) return ok({ queued: 0 });
    return runSpeedAlerts(
      options.alerts.plugin,
      {
        issues: options.issues,
        speed: options.speed,
        alerts: options.alerts.store,
        links: options.alerts.links,
      },
      now,
    );
  }

  async function queueReleaseRegressions(now: Date): EngineReply<{ queued: number }> {
    if (!options.alerts || !options.releases) return ok({ queued: 0 });
    return runReleaseAlerts(
      options.alerts.plugin,
      { releases: options.releases, alerts: options.alerts.store, links: options.alerts.links },
      now,
    );
  }

  async function queueDailyReports(now: Date): EngineReply<{ queued: number }> {
    if (!options.alerts || !options.reads) return ok({ queued: 0 });
    return runReportAlerts(
      options.alerts.plugin,
      { reads: options.reads, alerts: options.alerts.store, links: options.alerts.links },
      now,
    );
  }

  async function checkAnomalies(day: Day, checks: Checks): EngineReply<SavedAnomaly[]> {
    if (!options.anomalies) return ok([]);
    const checked = await runDailyAnomalies(options.anomalies, day);
    if (!checked.ok) return checked;
    for (const one of checked.value) {
      checks.set(
        one.project,
        one.saved.ok ? { saved: one.saved.value.length } : { failed: one.saved.error.message },
      );
    }
    return ok(checked.value.flatMap((one) => (one.saved.ok ? one.saved.value : [])));
  }

  function anomalyCount(saved: SavedAnomaly[]): { anomalies?: number } {
    return options.anomalies ? { anomalies: saved.length } : {};
  }

  async function queueAnomalies(saved: SavedAnomaly[], now: Date): EngineReply<{ queued: number }> {
    if (!options.alerts) return ok({ queued: 0 });
    return runAnomalyAlerts(
      options.alerts.plugin,
      { alerts: options.alerts.store, links: options.alerts.links },
      saved,
      now,
    );
  }

  const route = { access: "cron" as const, response: { 200: JobResult, ...errorResponses } };
  const tags = ["Jobs"];

  return new Elysia({ name: "jobs" })
    .use(access(deps, docsBase))
    .post(
      "/admin/jobs/rollup",
      async ({ query, set }) => {
        const days = Number(query.days ?? 2);
        if (!Number.isInteger(days) || days < 1 || days > maxDays) {
          return reject(
            engineError("VALIDATION_FAILED", `days must be a whole number from 1 to ${maxDays}`),
            set,
          );
        }
        const checks: Checks = new Map();
        return run(
          "rollup",
          set,
          async () => {
            const now = options.clock();
            const to = new Date(startOfDay(now).getTime() + dayMs);
            const from = new Date(to.getTime() - days * dayMs);
            const scored = await scoreYesterday(now);
            if (!scored.ok) return scored;
            const result = await options.speed.rollup(from, to, now);
            if (!result.ok) return result;
            const marked = await markReleases(from, now);
            if (!marked.ok) return marked;
            const reported = await queueDailyReports(now);
            if (!reported.ok) return reported;
            const slower = await queueSpeedDrops(now);
            if (!slower.ok) return slower;
            const worse = await queueReleaseRegressions(now);
            if (!worse.ok) return worse;
            const found = await checkAnomalies(previousDay(now), checks);
            if (!found.ok) return found;
            const changed = await queueAnomalies(found.value, now);
            if (!changed.ok) return changed;
            return ok({
              startDay: isoDay(from),
              days,
              rowsWritten: result.value.rowsWritten + scored.value,
              rowsDeleted: result.value.rowsDeleted,
              releasesMarked: marked.value,
              ...anomalyCount(found.value),
            });
          },
          checks,
        );
      },
      {
        ...route,
        query: t.Object({
          days: t.Optional(
            t.String({
              description:
                "How many past UTC days of speed samples to roll up, from 1 to 90; 2 by default.",
            }),
          ),
        }),
        detail: {
          summary: "Roll up speed",
          description:
            "Runs the session bot signals (`session_velocity`, `ip_fanout`) over the previous UTC day first, which adds each reason once, so a rerun changes nothing, and copies session bot scores onto their speed rows. Then writes daily p50 to p99 and rating counts per project, route, device and metric and drops raw speed rows past `retentionDays` for projects with `retentionEnabled` on. Then adds a `release` annotation (`source: auto`, title `Release <name>`, dated at its first sighting) for every release seen on production human events in those days that has none yet; a manual release annotation with the same title keeps it from being added, and `releasesMarked` counts the new ones. With `alerts()` in the config it then queues the daily report over yesterday, and on Mondays the weekly one, for targets that subscribe to them, then speed drops (yesterday's Real Experience Score against the 7 days before it) and release regressions (a release first seen in the last 7 days, live for 24 hours or past 500 pageviews, against the release before it) for the next alerts run to send. Last it checks the previous UTC day's human, production visitors and pageviews of every project with events in the 28 days before for traffic anomalies and saves them; `anomalies` is how many were saved, and a project whose check fails gets a `warn` line in its log while the others still run. With `alerts()` in the config each newly found anomaly that is open queues a `traffic.anomaly` for the next alerts run to send; a rerun that only updates a row queues nothing. `rowsWritten` counts rollup rows plus events the session signals raised. Needs the cron secret.",
          tags,
        },
      },
    )
    .post(
      "/admin/jobs/anomalies",
      ({ query, set }) => {
        const day = query.day ?? previousDay(options.clock());
        if (!validDay(day) || day >= isoDay(options.clock())) {
          return reject(
            engineError("VALIDATION_FAILED", "day must be a past UTC date written as YYYY-MM-DD"),
            set,
          );
        }
        const checks: Checks = new Map();
        return run(
          "anomalies",
          set,
          async () => {
            if (!options.anomalies) return unset("The anomaly store");
            const found = await checkAnomalies(day, checks);
            if (!found.ok) return found;
            return ok({
              startDay: day,
              days: 1,
              rowsWritten: found.value.length,
              anomalies: found.value.length,
            });
          },
          checks,
        );
      },
      {
        ...route,
        query: t.Object({
          day: t.Optional(
            t.String({
              description:
                "The UTC day to check as `YYYY-MM-DD`, before today; the previous UTC day by default.",
            }),
          ),
        }),
        detail: {
          summary: "Check one day for traffic anomalies",
          description:
            "Runs only the anomaly step of the rollup job for one UTC day, to backfill a day or check it again. A rerun updates the saved numbers and explanation and keeps a dismissed anomaly dismissed. `anomalies` and `rowsWritten` are how many were saved. Needs the cron secret.",
          tags,
        },
      },
    )
    .post(
      "/admin/jobs/cleanup",
      ({ set }) =>
        run("cleanup", set, async () => {
          if (!options.ops) return unset("The operations store");
          const now = options.clock();
          const cleaned = await options.ops.cleanup(now, cleanupBatch);
          if (!cleaned.ok) return cleaned;
          const replays = options.replay
            ? await sweepReplays(options.replay, now, replayBatch)
            : ok(0);
          if (!replays.ok) return replays;
          const maps = options.sourceMaps
            ? await sweepSourceMaps(options.sourceMaps, now, replayBatch)
            : ok(0);
          if (!maps.ok) return maps;
          const rowsDeleted = cleaned.value.rowsDeleted + replays.value + maps.value;
          return ok({ ...cleaned.value, rowsDeleted });
        }),
      {
        ...route,
        detail: {
          summary: "Delete expired rows",
          description:
            "For projects with `retentionEnabled` on, deletes events, sessions, raw speed rows, log lines, traffic anomalies and finished alert deliveries older than `retentionDays`, up to 50,000 of each per run. Other projects keep them. Also deletes expired widget tokens, ingest and sign-in rate limit rows older than a day and the rows of deleted projects. With a bucket it deletes the recordings and source maps of the same projects too, up to 5,000 chunks and maps per run. `rowsDeleted` is the total. Needs the cron secret.",
          tags,
        },
      },
    )
    .post(
      "/admin/jobs/alerts",
      ({ set }) =>
        run("alerts", set, async () => {
          if (!options.alerts) {
            return err(
              engineError("UNAVAILABLE", "Alerts are off: alerts() is not in analytics.config.ts"),
            );
          }
          if (options.actions) {
            const fired = await runActionAlerts(
              options.alerts.plugin,
              {
                actions: options.actions,
                alerts: options.alerts.store,
                links: options.alerts.links,
              },
              options.clock(),
            );
            if (!fired.ok) return fired;
          }
          const result = await runAlerts(
            options.alerts.plugin,
            {
              issues: options.issues,
              speed: options.speed,
              alerts: options.alerts.store,
              links: options.alerts.links,
            },
            options.clock(),
          );
          return result.ok ? ok({ rowsWritten: result.value.sent }) : result;
        }),
      {
        ...route,
        detail: {
          summary: "Queue and send alerts",
          description:
            "Queues new issues and regressions, up to 100 per run, and fired action triggers, as one delivery per subscribed alert target, then sends every due delivery, speed drops the rollup job queued included, one mail or request per target, retrying failures by the retry policy; `rowsWritten` is the number sent. Answers 503 when `alerts()` is not in the config. Needs the cron secret.",
          tags,
        },
      },
    )
    .post(
      "/admin/jobs/crux",
      ({ set }) =>
        run("crux", set, async () => {
          if (!options.crux) return unset("CRUX_API_KEY");
          if (!options.ops) return unset("The operations store");
          const targets = await options.ops.checkTargets();
          if (!targets.ok) return targets;
          const checks = await checkCrux(
            options.speed,
            targets.value,
            options.crux,
            options.clock(),
          );
          if (!checks.ok) return checks;
          const saved = await options.ops.saveChecks(checks.value);
          return saved.ok ? ok({ rowsWritten: checks.value.length }) : saved;
        }),
      {
        ...route,
        detail: {
          summary: "Compare speed with the Chrome UX Report",
          description:
            "For each project, compares the p75 of LCP, INP, CLS and FCP over 28 days with the Chrome UX Report for its origin and flags a gap over 25% in `/v2/admin/metrics`. Run it weekly. Needs `CRUX_API_KEY` and the cron secret.",
          tags,
        },
      },
    );
}
