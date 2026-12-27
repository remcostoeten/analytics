import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { dataOf, listOf, Timestamp } from "./schema";
import sourceMapList from "../fixtures/SourceMapList/valid/one.json";

export const SourceMapFile = Type.Object({
  release: Type.String({ minLength: 1 }),
  file: Type.String({ minLength: 1, description: "The script's file name." }),
  bytes: Type.Integer({ minimum: 0, description: "The stored, compressed size." }),
  createdAt: Timestamp,
});
export type SourceMapFile = Static<typeof SourceMapFile>;

export const SourceMapList = listOf(SourceMapFile, { examples: [sourceMapList] });
export type SourceMapList = Static<typeof SourceMapList>;

export const SourceMapUploaded = dataOf(SourceMapFile);
export type SourceMapUploaded = Static<typeof SourceMapUploaded>;
