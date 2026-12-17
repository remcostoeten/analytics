import { describe, expect, test } from "bun:test";

import type { JobName } from "@spoar/engine";

import { runSchedule, schedules } from "../src/schedules";

function answers(statuses: Partial<{ [Job in JobName]: [number, string] }>) {
  const sent: JobName[] = [];
  function send(job: JobName) {
    sent.push(job);
    const [status, body] = statuses[job] ?? [200, "{}"];
    return new Response(body, { status });
  }
  return { sent, send };
}

describe("schedules", () => {
  test("keep the crons of the former jobs workflow", () => {
    expect(schedules.map((schedule) => schedule.cron)).toEqual([
      "7 * * * *",
      "17 2 * * *",
      "43 4 * * 1",
    ]);
  });
});

describe("runSchedule", () => {
  test("runs rollup and then cleanup at night", async () => {
    const { sent, send } = answers({});

    const run = await runSchedule("17 2 * * *", send);

    expect(sent).toEqual(["rollup", "cleanup"]);
    expect(run.ok).toBe(true);
  });

  test("skips cleanup when rollup fails", async () => {
    const { sent, send } = answers({ rollup: [500, "{}"] });

    const run = await runSchedule("17 2 * * *", send);

    expect(sent).toEqual(["rollup"]);
    expect(run.ok).toBe(false);
  });

  test("counts a job that is not configured as done", async () => {
    const { send } = answers({ crux: [503, '{"message":"CRUX_API_KEY is not set"}'] });

    const run = await runSchedule("43 4 * * 1", send);

    expect(run.ok).toBe(true);
  });

  test("fails a cron it does not know", async () => {
    const { sent, send } = answers({});

    const run = await runSchedule("0 0 * * *", send);

    expect(sent).toEqual([]);
    expect(run.ok).toBe(false);
  });
});
