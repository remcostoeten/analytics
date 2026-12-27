import { describe, expect, test } from "bun:test";

import type { JobName } from "@spoar/engine";

import { armAlarm, jobsAt, nextTick, runSchedule } from "../src/schedules";

// 28 December 2026 is a Monday.
const afternoon = new Date("2026-12-28T15:07:00Z");
const night = new Date("2026-12-28T02:07:00Z");
const weekly = new Date("2026-12-28T04:07:00Z");

function answers(statuses: Partial<{ [Job in JobName]: [number, string] }>) {
  const sent: JobName[] = [];
  function send(job: JobName) {
    sent.push(job);
    const [status, body] = statuses[job] ?? [200, "{}"];
    return new Response(body, { status });
  }
  return { sent, send };
}

describe("jobsAt", () => {
  test("runs alerts every hour, the rollup at night and crux on Monday", () => {
    expect(jobsAt(afternoon)).toEqual(["alerts"]);
    expect(jobsAt(night)).toEqual(["alerts", "rollup", "cleanup"]);
    expect(jobsAt(weekly)).toEqual(["alerts", "crux"]);
    expect(jobsAt(new Date("2026-12-29T04:07:00Z"))).toEqual(["alerts"]);
  });
});

describe("runSchedule", () => {
  test("skips cleanup when rollup fails", async () => {
    const { sent, send } = answers({ rollup: [500, "{}"] });

    const run = await runSchedule(night, send);

    expect(sent).toEqual(["alerts", "rollup"]);
    expect(run.ok).toBe(false);
  });

  test("still rolls up when alerts fail, and fails the run", async () => {
    const { sent, send } = answers({ alerts: [500, "{}"] });

    const run = await runSchedule(night, send);

    expect(sent).toEqual(["alerts", "rollup", "cleanup"]);
    expect(run.ok).toBe(false);
  });

  test("counts a job that is not configured as done", async () => {
    const { send } = answers({ crux: [503, '{"message":"CRUX_API_KEY is not set"}'] });

    const run = await runSchedule(weekly, send);

    expect(run.ok).toBe(true);
  });
});

describe("the alarm", () => {
  test("ticks at minute 7 of the next hour", () => {
    expect(nextTick(new Date("2026-12-28T01:30:00Z")).toISOString()).toBe(night.toISOString());
    expect(nextTick(new Date("2026-12-28T02:07:00Z")).toISOString()).toBe(
      "2026-12-28T03:07:00.000Z",
    );
    expect(nextTick(new Date("2026-12-28T02:01:00Z")).toISOString()).toBe(night.toISOString());
  });

  test("is set only when none is pending", async () => {
    const set: number[] = [];
    let pending: number | null = null;
    const storage = {
      getAlarm: async () => pending,
      setAlarm: async (time: number) => {
        pending = time;
        set.push(time);
      },
    };

    await armAlarm(storage, new Date("2026-12-28T01:30:00Z"));
    await armAlarm(storage, new Date("2026-12-28T01:40:00Z"));

    expect(set).toEqual([night.getTime()]);
  });
});
