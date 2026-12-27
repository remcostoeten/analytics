import { describe, expect, test } from "bun:test";

import { compilePipeline } from "../src/live/pipeline";

function compiled(text: string) {
  const result = compilePipeline(text);
  return result.ok ? result.value : result.error;
}

describe("compilePipeline", () => {
  test("filters, groups, orders and limits", () => {
    const sql = compiled(
      `events
       | where name == "signup" and props.seats > 2 and path contains "/pri|cing"
       | summarize signups = count(), count_distinct(visitor_id) by country, bin(ts, 1d)
       | order by signups desc
       | limit 20`,
    );

    expect(sql).toBe(
      [
        "select country, date_trunc('day', ts) as bucket, count(*) as signups, count(distinct visitor_id) as count_distinct",
        "from events",
        "where ts >= :from",
        "  and ts < :to",
        "  and name = 'signup'",
        "  and (props->>'seats')::numeric > 2",
        "  and position('/pri|cing' in path) > 0",
        "group by 1, 2",
        "order by signups desc",
        "limit 20",
      ].join("\n"),
    );
  });

  test("escapes quotes in values", () => {
    expect(compiled(`pageviews | where title == "it's"`)).toContain("title = 'it''s'");
  });

  test("refuses anything it does not know instead of passing it through", () => {
    expect(compiled("secrets")).toBe("A pipeline starts with events or pageviews");
    expect(compiled("events | where 1; drop table events")).toContain("Cannot read");
    expect(compiled("events | summarize pg_sleep(1)")).toBe('"1" is not a field');
    expect(compiled("events | join sessions")).toContain("Unknown stage");
  });
});
