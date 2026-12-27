import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { Count, dataOf, Id, listOf, nullable, Timestamp } from "./schema";
import actionList from "../fixtures/ActionList/valid/two.json";
import createAction from "../fixtures/CreateAction/valid/upgrade.json";

const Glob = Type.String({
  minLength: 1,
  maxLength: 512,
  description: "Matches the whole value; `*` stands for any run of characters.",
});

const PropValue = Type.Union([Type.String(), Type.Number(), Type.Boolean(), Type.Null()]);

const closed = { additionalProperties: false };

export const ActionMatcher = Type.Union(
  [
    Type.Object(
      {
        event: Type.String({ minLength: 1, maxLength: 64 }),
        props: Type.Optional(
          Type.Record(Type.String(), PropValue, {
            description:
              "Every listed prop must be on the event with the same JSON type and value.",
          }),
        ),
      },
      closed,
    ),
    Type.Object(
      {
        autocapture: Type.Object(
          {
            selector: Type.Optional(
              Type.String({
                minLength: 1,
                maxLength: 512,
                description: 'The whole selector or its end, such as `button[id="upgrade"]`.',
              }),
            ),
            text: Type.Optional(Glob),
            href: Type.Optional(Glob),
          },
          { ...closed, minProperties: 1 },
        ),
      },
      closed,
    ),
    Type.Object({ pageview: Type.Object({ path: Glob }, closed) }, closed),
  ],
  { description: "One way an event counts for an action." },
);
export type ActionMatcher = Static<typeof ActionMatcher>;

export const ActionMatchers = Type.Array(ActionMatcher, {
  minItems: 1,
  maxItems: 10,
  description: "An event counts when any one of these matches it.",
});

export const ActionName = Type.String({
  minLength: 1,
  maxLength: 64,
  // Not starting with "!" or "(", which filters read as exclusion and as "(none)".
  pattern: "^[^!(].*$",
  description: "Unique within the project; the value of `filter[action]`.",
});

export const ActionTrigger = Type.Union(
  [
    Type.Object({ mode: Type.Literal("daily") }, closed),
    Type.Object({ mode: Type.Literal("each") }, closed),
    Type.Object({ mode: Type.Literal("hourly"), threshold: Type.Integer({ minimum: 0 }) }, closed),
  ],
  {
    description:
      "When `action.triggered` alerts: `daily` on the first match of a UTC day, `hourly` when one hour holds more than `threshold` matches, `each` once for every match, sent by the hourly alerts job, at most 100 per run.",
  },
);
export type ActionTrigger = Static<typeof ActionTrigger>;

export const Action = Type.Object({
  id: Id,
  name: ActionName,
  matchers: ActionMatchers,
  trigger: nullable(ActionTrigger),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Action = Static<typeof Action>;

export const ActionList = listOf(Action, { examples: [actionList] });
export type ActionList = Static<typeof ActionList>;

export const ActionResponse = Type.Object(dataOf(Action).properties);
export type ActionResponse = Static<typeof ActionResponse>;

export const CreateAction = Type.Object(
  {
    name: ActionName,
    matchers: ActionMatchers,
    trigger: Type.Optional(nullable(ActionTrigger)),
  },
  { examples: [createAction] },
);
export type CreateAction = Static<typeof CreateAction>;

export const UpdateAction = Type.Partial(CreateAction, { minProperties: 1 });
export type UpdateAction = Static<typeof UpdateAction>;

export const PreviewAction = Type.Object({ matchers: ActionMatchers });
export type PreviewAction = Static<typeof PreviewAction>;

export const ActionPreview = Type.Object(
  dataOf(
    Type.Object({
      matches: Count,
      from: Timestamp,
      to: Timestamp,
    }),
  ).properties,
);
export type ActionPreview = Static<typeof ActionPreview>;
