import { IngestResult, Timestamp } from "@spoar/contract";
import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { ingestErrors } from "../../plugins/error-responses";

export const IngestBody = Type.Object(
  {
    v: Type.Literal(1),
    sentAt: Timestamp,
    events: Type.Array(Type.Unknown(), { minItems: 1 }),
  },
  { description: "Each event is a WireEvent, checked on its own and rejected by index." },
);
export type IngestBody = Static<typeof IngestBody>;

export const ingestResponses = { 202: IngestResult, ...ingestErrors } as const;
