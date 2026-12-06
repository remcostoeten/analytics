import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { Range } from "./common";
import { Period } from "./enums";
import { oneOf } from "./schema";
import catalogPublic from "../fixtures/EventCatalog/valid/public.json";
import catalogSignup from "../fixtures/EventCatalog/valid/signup.json";

export const catalogScanLimit = 100_000;
export const catalogSampleLimit = 5;

export const propTypes = ["string", "number", "boolean", "null", "object", "array"] as const;
export const PropType = oneOf(propTypes, {
  description: "A prop value's JSON type, as `jsonb_typeof` reports it.",
});
export type PropType = Static<typeof PropType>;

const TypeCount = Type.Integer({ minimum: 0 });

export const CatalogProp = Type.Object({
  key: Type.String({ description: "The prop key." }),
  types: Type.Object(
    {
      string: TypeCount,
      number: TypeCount,
      boolean: TypeCount,
      null: TypeCount,
      object: TypeCount,
      array: TypeCount,
    },
    { description: "Events that carried this key, per value type." },
  ),
  samples: Type.Optional(
    Type.Array(Type.String(), {
      maxItems: catalogSampleLimit,
      description: `Up to ${catalogSampleLimit} distinct string values, most frequent first. Only for callers with a \`read\` or \`admin\` API token, as values can hold personal data.`,
    }),
  ),
});
export type CatalogProp = Static<typeof CatalogProp>;

export const CatalogEvent = Type.Object({
  name: Type.String({ description: "The event name." }),
  count: Type.Integer({ minimum: 0, description: "Events with this name." }),
  firstSeen: Type.String({ format: "date-time", description: "The oldest event in the range." }),
  lastSeen: Type.String({ format: "date-time", description: "The newest event in the range." }),
  props: Type.Array(CatalogProp, { description: "Most used first." }),
});
export type CatalogEvent = Static<typeof CatalogEvent>;

export const EventCatalog = Type.Object(
  {
    data: Type.Array(CatalogEvent, { description: "Most used first." }),
    builtin: Type.Boolean({
      description: "Whether events the SDK sends on its own, such as `pageview`, are included.",
    }),
    truncated: Type.Boolean({
      description: `True when the range held more than the ${catalogScanLimit.toLocaleString("en")} newest events one read scans; counts then cover those events only.`,
    }),
    range: Range,
  },
  { examples: [catalogSignup, catalogPublic] },
);
export type EventCatalog = Static<typeof EventCatalog>;

export const EventCatalogQuery = Type.Object({
  period: Type.Optional(Period),
  builtin: Type.Optional(
    oneOf(["true", "false"], {
      description: "`true` includes the events the SDK sends on its own; default `false`.",
    }),
  ),
});
export type EventCatalogQuery = Static<typeof EventCatalogQuery>;
