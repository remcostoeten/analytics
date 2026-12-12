import { gunzipSync } from "node:zlib";

import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

import { dashboardPort } from "../dashboard-port";
import { adminCookie, apiPort } from "../ports";
import { newRun } from "./rows";

const replays = `http://localhost:${apiPort}/v2/projects/site/replays`;
const headers = { cookie: `${adminCookie}=1` };

function sessionId(page: Page) {
  return page.evaluate<string | null>(
    'JSON.parse(sessionStorage.getItem("__ra_session") ?? "null")?.id ?? null',
  );
}

type Recorded = { data: { seqs: number[]; visitor: string } };

for (const scenario of ["replay", "replay-proxy"]) {
  test(`${scenario} records a masked visit after consent`, async ({ page, request }) => {
    await page.goto(`/${scenario}/${newRun()}`);
    await page.waitForTimeout(300);
    expect(await sessionId(page)).toBeNull();
    await page.click("#grant");
    await page.fill("#name", "typed-secret");
    await page.click("#more");
    const id = await sessionId(page);
    await page.waitForTimeout(500);
    await page.goto("about:blank");
    await expect
      .poll(async () => (await request.get(`${replays}/${id}`, { headers })).status())
      .toBe(200);
    expect((await request.get(`${replays}/${id}`)).status()).toBe(401);
    const recorded = (await (
      await request.get(`${replays}/${id}`, { headers })
    ).json()) as Recorded;
    expect(recorded.data.seqs[0]).toBe(0);
    const chunks = await Promise.all(
      recorded.data.seqs.map(async (seq) => {
        const chunk = await request.get(`${replays}/${id}/chunks/${seq}`, { headers });
        return gunzipSync(await chunk.body()).toString("utf8");
      }),
    );
    const text = chunks.join("");
    expect(text).toContain("Public menu");
    for (const secret of ["Jane", "typed-secret", "sesame", "a8f3k2m9x1", "Blocked", "Later"])
      expect(text).not.toContain(secret);
  });
}

test("a recording plays on the session page and follows the trail", async ({
  context,
  page,
  request,
}) => {
  await page.goto(`/replay/${newRun()}`);
  await page.click("#grant");
  await page.waitForTimeout(500);
  await page.click("#more");
  await page.waitForTimeout(1500);
  await page.click("#more");
  const id = await sessionId(page);
  await page.waitForTimeout(500);
  await page.goto("about:blank");
  await expect
    .poll(async () => (await request.get(`${replays}/${id}`, { headers })).status())
    .toBe(200);
  const dashboard = `http://localhost:${dashboardPort}`;
  await context.addCookies([{ name: adminCookie, value: "1", url: dashboard }]);
  await page.goto(`${dashboard}/dashboard/projects/site/sessions/${id}`);
  await page.getByRole("button", { name: "Play recording" }).click();
  const recorded = page.frameLocator(".replay-frame iframe");
  await expect(recorded.getByText("Public menu")).toBeVisible();
  const added = recorded.getByText("***** *****", { exact: true });
  await expect(added).toHaveCount(2, { timeout: 10_000 });
  await page.getByTitle("Show this moment in the recording").first().click();
  await expect(added).not.toHaveCount(2);
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Delete recording" }).click();
  await expect(page.getByRole("heading", { name: "Recording" })).toHaveCount(0);
  expect((await request.get(`${replays}/${id}`, { headers })).status()).toBe(404);
});
