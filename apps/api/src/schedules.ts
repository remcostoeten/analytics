import type { JobName } from "@spoar/engine";

export type Schedule = { cron: string; jobs: JobName[] };

export type JobRun = { job: JobName; status: number; body: string };

export type ScheduleRun = { ok: boolean; runs: JobRun[] };

/**
 * @name schedules
 * @description The Worker's Cron Triggers and the jobs each one runs, in order. `rollup` runs
 * before `cleanup`, so a failed rollup never leaves raw rows deleted before they were rolled up.
 *
 * @example
 * schedules.map((schedule) => schedule.cron); // ["7 * * * *", "17 2 * * *", "43 4 * * 1"]
 */
export const schedules: Schedule[] = [
  { cron: "7 * * * *", jobs: ["alerts"] },
  { cron: "17 2 * * *", jobs: ["rollup", "cleanup"] },
  { cron: "43 4 * * 1", jobs: ["crux"] },
];

function unconfigured(run: JobRun) {
  // The error messages of a job whose secret or plugin is missing.
  return run.status === 503 && /is not set|are off/.test(run.body);
}

/**
 * @name runSchedule
 * @description Runs the jobs of the schedule that fired through `send`, one after another. A job
 * the API answers 503 for because it is not configured counts as done; any other answer but 200
 * fails the run, and a failed `rollup` skips the jobs after it.
 *
 * @example
 * const run = await runSchedule("17 2 * * *", (job) => app.fetch(jobRequest(job)));
 */
export async function runSchedule(
  cron: string,
  send: (job: JobName) => Response | Promise<Response>,
): Promise<ScheduleRun> {
  const jobs = schedules.find((schedule) => schedule.cron === cron)?.jobs ?? [];
  async function each(rest: JobName[], runs: JobRun[]): Promise<ScheduleRun> {
    const [job, ...remaining] = rest;
    if (!job) return { ok: runs.every((run) => run.status === 200 || unconfigured(run)), runs };
    const response = await send(job);
    const run = { job, status: response.status, body: await response.text() };
    const done = [...runs, run];
    if (job === "rollup" && run.status !== 200) return { ok: false, runs: done };
    return each(remaining, done);
  }
  if (jobs.length === 0) return { ok: false, runs: [] };
  return each(jobs, []);
}
