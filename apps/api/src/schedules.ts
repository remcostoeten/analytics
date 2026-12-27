import type { JobName } from "@spoar/engine";

export type JobRun = { job: JobName; status: number; body: string };

export type ScheduleRun = { ok: boolean; runs: JobRun[] };

const hourMs = 3_600_000;
const minuteOfTick = 7;

const nightlyHour = 2;
const weeklyHour = 4;
const monday = 1;

/**
 * @name jobsAt
 * @description The jobs due at the hourly tick `time`, in order: `alerts`
 * every hour, then `rollup` and `cleanup` at 02:00 UTC and `crux` on Mondays at 04:00 UTC.
 * `rollup` runs before `cleanup`, so a failed rollup never leaves raw rows deleted before they
 * were rolled up.
 *
 * @example
 * jobsAt(new Date("2026-12-28T02:07:00Z")); // ["alerts", "rollup", "cleanup"]
 */
export function jobsAt(time: Date): JobName[] {
  const hour = time.getUTCHours();
  const jobs: JobName[] = ["alerts"];
  if (hour === nightlyHour) jobs.push("rollup", "cleanup");
  if (hour === weeklyHour && time.getUTCDay() === monday) jobs.push("crux");
  return jobs;
}

/**
 * @name nextTick
 * @description The first minute 7 of an hour after `time`, when the scheduler wakes next.
 *
 * @example
 * nextTick(new Date("2026-12-28T01:30:00Z")); // 2026-12-28T02:07:00.000Z
 */
export function nextTick(time: Date): Date {
  const offset = minuteOfTick * 60_000;
  return new Date(Math.floor((time.getTime() - offset) / hourMs + 1) * hourMs + offset);
}

export type AlarmStorage = {
  getAlarm: () => Promise<number | null>;
  setAlarm: (time: number) => Promise<void>;
};

/**
 * @name armAlarm
 * @description Sets the first alarm when none is pending, so calling it again changes nothing.
 *
 * @example
 * await armAlarm(context.storage, new Date());
 */
export async function armAlarm(storage: AlarmStorage, now: Date): Promise<void> {
  if ((await storage.getAlarm()) === null) await storage.setAlarm(nextTick(now).getTime());
}

function unconfigured(run: JobRun) {
  // The error messages of a job whose secret or plugin is missing.
  return run.status === 503 && /is not set|are off/.test(run.body);
}

/**
 * @name runSchedule
 * @description Runs the jobs due at `time` through `send`, one after another. A job the API
 * answers 503 for because it is not configured counts as done; any other answer but 200 fails
 * the run, and a failed `rollup` skips the jobs after it.
 *
 * @example
 * const run = await runSchedule(new Date(), (job) => app.fetch(jobRequest(job)));
 */
export async function runSchedule(
  time: Date,
  send: (job: JobName) => Response | Promise<Response>,
): Promise<ScheduleRun> {
  async function each(rest: JobName[], runs: JobRun[]): Promise<ScheduleRun> {
    const [job, ...remaining] = rest;
    if (!job) return { ok: runs.every((run) => run.status === 200 || unconfigured(run)), runs };
    const response = await send(job);
    const run = { job, status: response.status, body: await response.text() };
    const done = [...runs, run];
    if (job === "rollup" && run.status !== 200) return { ok: false, runs: done };
    return each(remaining, done);
  }
  return each(jobsAt(time), []);
}
