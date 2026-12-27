import { sql } from "drizzle-orm";

import { defineDimension } from "../define";

const ofEvent = sql.raw(
  "a.project_id = e.project_id AND action_matches(a.matchers, e.name, e.meta, e.path)",
);

/**
 * @name actionDimension
 * @description The project's actions an event matches, by name. An event that matches several
 * counts once under each, one that matches none is left out, and `filter[action]` with an unknown
 * name matches nothing.
 *
 * @example
 * findDimension("action");
 */
export const actionDimension = defineDimension({
  name: "action",
  label: "Action",
  join: null,
  expression: () => sql`unnest(ARRAY(SELECT a.name FROM actions a WHERE ${ofEvent}))`,
  matches: (value) => sql`EXISTS (SELECT 1 FROM actions a WHERE a.name = ${value} AND ${ofEvent})`,
});
