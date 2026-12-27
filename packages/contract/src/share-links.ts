import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { dataOf, Id, listOf, nullable, Timestamp } from "./schema";
import shareLinkList from "../fixtures/ShareLinkList/valid/one.json";

const ShareName = Type.String({ minLength: 1, maxLength: 64 });

export const ShareLink = Type.Object({
  id: Id,
  name: ShareName,
  lastUsedAt: nullable(Timestamp),
  createdAt: Timestamp,
});
export type ShareLink = Static<typeof ShareLink>;

export const ShareLinkList = listOf(ShareLink, { examples: [shareLinkList] });
export type ShareLinkList = Static<typeof ShareLinkList>;

export const CreateShareLink = Type.Object({ name: ShareName });
export type CreateShareLink = Static<typeof CreateShareLink>;

export const CreatedShareLink = Type.Object(
  dataOf(
    Type.Intersect([
      ShareLink,
      Type.Object({
        token: Type.String({
          minLength: 1,
          description:
            "The `sl_` token in the shared address. Shown only here; it is stored as a hash.",
        }),
      }),
    ]),
  ).properties,
);
export type CreatedShareLink = Static<typeof CreatedShareLink>;

export const SharedProject = Type.Object(
  dataOf(Type.Object({ id: Type.String(), name: Type.String(), domain: Type.String() })).properties,
);
export type SharedProject = Static<typeof SharedProject>;
