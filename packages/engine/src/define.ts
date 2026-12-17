import type { SQL } from "drizzle-orm";
import type { BotReason } from "@spoar/contract";
import type { Result } from "@spoar/shared/result";

import type { Enrichment, EventDraft } from "./draft";
import type { EngineError } from "./errors";
import type { Ports } from "./ports";

export type Settings = {
  ipSecret: string;
  rateLimit: { limit: number; windowSeconds: number };
};

export type StageContext = {
  ports: Ports;
  registry: Registry;
  settings: Settings;
};

export type StageResult = Result<EventDraft, EngineError>;

export type Stage = {
  name: string;
  rescores: boolean;
  run: (draft: EventDraft, context: StageContext) => StageResult | Promise<StageResult>;
};

export type Signal = {
  name: BotReason;
  weight: number;
  replayable: boolean;
  detect: (draft: EventDraft) => boolean;
};

export type Enricher = {
  name: string;
  enrich: (
    draft: EventDraft,
    context: StageContext,
  ) => Partial<Enrichment> | Promise<Partial<Enrichment>>;
};

export type DimensionJoin = "session" | "visitor";

export type DimensionScope = { from: Date };

export type Dimension = {
  name: string;
  label: string;
  join: DimensionJoin | null;
  expression: (scope: DimensionScope) => SQL;
  matches?: (value: string, scope: DimensionScope) => SQL;
};

export type Registry = {
  stages: Stage[];
  signals: Signal[];
  enrichers: Enricher[];
  dimensions: Dimension[];
};

/**
 * @name defineStage
 * @description Declares a pipeline stage: a function from a draft to a refined draft or an
 * `EngineError`. `rescores` marks the stages `engine.rescore` reruns over stored events.
 *
 * @example
 * const flags = defineStage({ name: "flags", rescores: false, run: (draft) => ok(draft) });
 */
export function defineStage(stage: Stage): Stage {
  return stage;
}

/**
 * @name defineSignal
 * @description Declares a bot signal: a named, weighted check the bot score stage sums.
 * `replayable` says its inputs are stored with the event, so a rescore runs `detect` again;
 * otherwise a rescore keeps the reason the event was stored with.
 *
 * @example
 * const webdriver = defineSignal({ name: "client_webdriver", weight: 60, replayable: false, detect: (draft) => (draft.event.signals ?? 0) > 0 });
 */
export function defineSignal(signal: Signal): Signal {
  return signal;
}

/**
 * @name defineEnricher
 * @description Declares an enricher: it reads the draft, the ports and the settings, and returns
 * the enrichment fields it fills, which the enrich stage merges in registration order.
 *
 * @example
 * const network = defineEnricher({ name: "network", enrich: (draft, { ports }) => ({ network: ports.geo.network(draft.enrichment.client.ip ?? "") }) });
 */
export function defineEnricher(enricher: Enricher): Enricher {
  return enricher;
}

/**
 * @name defineDimension
 * @description Declares a report dimension: the name the breakdown and filter routes accept, the
 * SQL expression it reads over `events e` (with `sessions s` or `visitors v` joined when `join`
 * asks for them), and, for multi-valued columns, how a filter value matches.
 *
 * @example
 * const page = defineDimension({ name: "page", label: "Page", join: null, expression: () => sql`e.path` });
 */
export function defineDimension<const Name extends string>(
  dimension: Dimension & { name: Name },
): Dimension & { name: Name } {
  return dimension;
}
