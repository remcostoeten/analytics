import { Type } from "@sinclair/typebox";
import type { Static } from "@sinclair/typebox";

import { oneOf, Timestamp } from "./schema";
import privacyPage from "../fixtures/PrivacyPage/valid/retention-on.json";

export const PrivacyFactSource = oneOf(["setting", "observed", "deployment", "always"], {
  description:
    "Where the fact comes from: a project `setting`, events `observed` in the last 30 days, the API's `deployment` environment, or a rule that holds `always` for every install.",
});
export type PrivacyFactSource = Static<typeof PrivacyFactSource>;

export const PrivacyFactGroup = oneOf(
  ["collected", "not-collected", "storage", "runs", "choices"],
  {
    description:
      "The section the fact belongs to: Collected, Not collected, Storage and retention, Where it runs, or Your choices.",
  },
);
export type PrivacyFactGroup = Static<typeof PrivacyFactGroup>;

export const PrivacyFact = Type.Object({
  id: Type.String({ minLength: 1, description: "A stable id for the fact, such as `retention`." }),
  group: PrivacyFactGroup,
  statement: Type.String({ minLength: 1, description: "One plain English sentence or two." }),
  source: PrivacyFactSource,
});
export type PrivacyFact = Static<typeof PrivacyFact>;

export const PrivacyPage = Type.Object(
  {
    project: Type.Object({
      name: Type.String({ minLength: 1 }),
      domain: Type.String({ minLength: 1 }),
    }),
    generatedAt: Timestamp,
    facts: Type.Array(PrivacyFact),
  },
  {
    description:
      "Facts about how this project handles visitor data, taken from its settings, the last 30 days of events, the API's environment and rules that hold for every install. Facts the API cannot know are left out.",
    examples: [privacyPage],
  },
);
export type PrivacyPage = Static<typeof PrivacyPage>;

export const PrivacyQuery = Type.Object({
  format: Type.Optional(
    oneOf(["json", "md"], {
      description: "`json` (the default) or `md` for the same facts as Markdown.",
    }),
  ),
});
export type PrivacyQuery = Static<typeof PrivacyQuery>;
