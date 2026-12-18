import { describe, expect, test } from "bun:test";
import type { SessionEvent } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { describeEvent, visitStory } from "../src/modules/analytics/story";

function event(
  second: number,
  name: string,
  path: string,
  props: SessionEvent["props"] = {},
  referrer: Nullable<string> = null,
): SessionEvent {
  return {
    id: `${second}-${name}`,
    name,
    ts: new Date(Date.UTC(2026, 11, 12, 10, 0, second)).toISOString(),
    page: { path, route: null, title: null, referrer },
    props,
  };
}

const start = { kind: "click", text: "Start", tag: "button", selector: "button.cta" };
const events = [
  event(0, "pageview", "/pricing", {}, "https://www.google.com/"),
  event(5, "autocapture", "/pricing", start),
  event(6, "autocapture", "/pricing", start),
  event(7, "web_vital", "/pricing", { metric: "lcp" }),
  event(8, "error", "/pricing", { message: "x is undefined", type: "TypeError" }),
  event(20, "pageview", "/docs"),
  event(40, "signup", "/docs", { plan: "pro" }),
];
const whole = { domain: "example.com", complete: true };

describe("visitStory", () => {
  test("tells where a visit came from, what happened and where it ended", () => {
    expect(visitStory(events, whole)).toEqual([
      "Came from google.com and landed on /pricing.",
      "Then viewed /docs.",
      'Clicked "Start" (2 times) and triggered signup.',
      'Hit an error on /pricing: "x is undefined".',
      "Left from /docs after 40s.",
    ]);
  });

  test("leaves the project's own referrer and an unread ending out", () => {
    const own = [event(0, "pageview", "/", {}, "https://www.example.com/a"), event(3, "a", "/")];
    expect(visitStory(own, { ...whole, complete: false })).toEqual([
      "Landed on /.",
      "Triggered a.",
    ]);
  });

  test("shortens long lists and counts repeated pages", () => {
    const pages = ["/", "/a", "/b", "/a", "/c", "/d"].map((path, at) =>
      event(at, "pageview", path),
    );
    expect(visitStory(pages, whole)[1]).toBe("Then viewed /a (2 times), /b, /c and 1 more.");
  });

  test("is empty without events and short for one pageview", () => {
    expect(visitStory([], whole)).toEqual([]);
    expect(visitStory([event(0, "pageview", "/")], whole)).toEqual(["Landed on /."]);
  });
});

describe("describeEvent", () => {
  test("words autocapture by kind", () => {
    expect(describeEvent("autocapture", start)).toEqual({
      title: 'Clicked "Start"',
      detail: "button.cta",
    });
    expect(describeEvent("autocapture", { ...start, kind: "rage" }).title).toBe(
      'Clicked "Start" repeatedly',
    );
    expect(describeEvent("autocapture", { kind: "click", href: "/docs", tag: "a" }).title).toBe(
      "Clicked the link to /docs",
    );
    expect(describeEvent("autocapture", { kind: "submit", selector: "form" }).title).toBe(
      "Submitted a form",
    );
  });

  test("keeps a custom event's name and props", () => {
    expect(describeEvent("signup", { plan: "pro" })).toEqual({
      title: "signup",
      detail: "plan: pro",
    });
    expect(describeEvent("click", { label: "upgrade", plan: "pro" })).toEqual({
      title: 'Clicked "upgrade"',
      detail: "plan: pro",
    });
  });
});
