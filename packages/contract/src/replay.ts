import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { maxReplaySeq } from "./limits";
import { dataOf, listOf } from "./schema";
import list from "../fixtures/ReplayList/valid/one.json";
import replay from "../fixtures/Replay/valid/two-chunks.json";

// Letters, digits, underscores and hyphens, so an id is safe inside an object key.
const SafeId = Type.String({ pattern: "^[A-Za-z0-9_-]{1,64}$" });

const Seq = Type.Integer({
  minimum: 0,
  maximum: maxReplaySeq,
  description: "The chunk's place in the recording, from 0.",
});

export const ReplayUploadParams = Type.Object({ session: SafeId, seq: Seq });
export type ReplayUploadParams = Static<typeof ReplayUploadParams>;

export const ReplayUploadQuery = Type.Object({
  visitor: SafeId,
  key: Type.Optional(Type.String({ description: "The project's public key." })),
});
export type ReplayUploadQuery = Static<typeof ReplayUploadQuery>;

export const ReplayUploaded = Type.Object({
  bytes: Type.Integer({ minimum: 0, description: "The size of the chunk as stored, gzipped." }),
});
export type ReplayUploaded = Static<typeof ReplayUploaded>;

export const ReplaySummary = Type.Object({
  session: SafeId,
  visitor: SafeId,
  startedAt: Type.String({ format: "date-time", description: "When the first chunk arrived." }),
  endedAt: Type.String({ format: "date-time", description: "When the last chunk arrived." }),
  chunks: Type.Integer({ minimum: 1 }),
  bytes: Type.Integer({ minimum: 0, description: "The stored size, gzipped." }),
});
export type ReplaySummary = Static<typeof ReplaySummary>;

export const ReplayList = listOf(ReplaySummary, { examples: [list] });
export type ReplayList = Static<typeof ReplayList>;

export const Replay = Type.Object(
  dataOf(
    Type.Object({
      ...ReplaySummary.properties,
      seqs: Type.Array(Type.Integer({ minimum: 0 }), {
        description: "The chunks to read, in order. A gap is a chunk that never arrived.",
      }),
    }),
  ).properties,
  { examples: [replay] },
);
export type Replay = Static<typeof Replay>;
