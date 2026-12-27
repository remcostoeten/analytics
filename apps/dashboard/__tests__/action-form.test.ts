import { describe, expect, test } from "bun:test";

import {
  draftFromQuery,
  emptyMatcher,
  matchersOf,
  prefillQuery,
  triggerOf,
} from "../src/modules/analytics/action-form";
import type { ActionDraft } from "../src/modules/analytics/action-form";

const draft: ActionDraft = { name: "x", matchers: [], trigger: "off", threshold: "10" };

describe("action form", () => {
  test("drops empty rows and keeps a prop's JSON type", () => {
    const matchers = matchersOf({
      ...draft,
      matchers: [
        { ...emptyMatcher("event"), event: "signup", prop: "seats", value: "2" },
        emptyMatcher("page"),
        { ...emptyMatcher("element"), text: " Upgrade " },
      ],
    });

    expect(matchers).toEqual([
      { event: "signup", props: { seats: 2 } },
      { autocapture: { text: "Upgrade" } },
    ]);
  });

  test("refuses a threshold that is not a whole number", () => {
    expect(triggerOf({ ...draft, trigger: "hourly", threshold: "2.5" })).toBeNull();
    expect(triggerOf({ ...draft, trigger: "hourly", threshold: "0" })).toEqual({
      mode: "hourly",
      threshold: 0,
    });
  });

  test("fills a new form from a clicked element", () => {
    const query = prefillQuery({
      name: "autocapture",
      path: "/pricing",
      props: { selector: 'button[id="upgrade"]', text: "Upgrade" },
    });

    expect(matchersOf(draftFromQuery(new URLSearchParams(query)))).toEqual([
      { autocapture: { selector: 'button[id="upgrade"]', text: "Upgrade" } },
    ]);
  });
});
