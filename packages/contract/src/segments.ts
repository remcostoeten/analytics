import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { dataOf, Id, listOf, Timestamp } from "./schema";
import segmentList from "../fixtures/SegmentList/valid/one.json";
import createSegment from "../fixtures/CreateSegment/valid/dutch-mobile.json";

export const SegmentName = Type.String({
  minLength: 1,
  maxLength: 64,
  description: "Unique within the project; the value of the `segment` query parameter.",
});

export const SegmentFilters = Type.Record(Type.String(), Type.String({ maxLength: 512 }), {
  minProperties: 1,
  maxProperties: 20,
  description:
    "One value per dimension, as `filter[<dimension>]` takes it; a leading `!` excludes it.",
});
export type SegmentFilters = Static<typeof SegmentFilters>;

export const Segment = Type.Object({
  id: Id,
  name: SegmentName,
  filters: SegmentFilters,
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Segment = Static<typeof Segment>;

export const SegmentList = listOf(Segment, { examples: [segmentList] });
export type SegmentList = Static<typeof SegmentList>;

export const SegmentResponse = Type.Object(dataOf(Segment).properties);
export type SegmentResponse = Static<typeof SegmentResponse>;

export const CreateSegment = Type.Object(
  { name: SegmentName, filters: SegmentFilters },
  { examples: [createSegment] },
);
export type CreateSegment = Static<typeof CreateSegment>;

export const UpdateSegment = Type.Partial(CreateSegment, { minProperties: 1 });
export type UpdateSegment = Static<typeof UpdateSegment>;
