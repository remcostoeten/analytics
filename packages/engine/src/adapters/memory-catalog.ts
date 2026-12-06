import { botThreshold, builtInEvents, catalogSampleLimit, catalogScanLimit } from "@spoar/contract";
import type { PropType } from "@spoar/contract";
import { ok } from "@spoar/shared/result";

import type { EventDraft } from "../draft";
import type { CatalogEntry, CatalogOptions, CatalogScope, ReadStore } from "../ports";

type Tally = {
  key: string;
  types: { [type in PropType]: number };
  values: Map<string, number>;
};

const builtins = new Set<string>(builtInEvents);

function propType(value: EventDraft["event"]["props"][string]): PropType {
  if (value === null) return "null";
  if (typeof value === "string") return "string";
  if (typeof value === "number") return "number";
  return "boolean";
}

function inScope(draft: EventDraft, scope: CatalogScope) {
  const at = new Date(draft.ts).getTime();
  return (
    draft.projectId === scope.projectId &&
    at >= scope.from.getTime() &&
    at < scope.to.getTime() &&
    draft.bot.score < botThreshold &&
    !draft.flags.internal &&
    !draft.flags.localhost &&
    !draft.flags.preview
  );
}

function tallied(tally: Tally, samples: boolean): CatalogEntry["props"][number] {
  const ranked = [...tally.values.entries()]
    .sort(([a, left], [b, right]) => right - left || a.localeCompare(b))
    .slice(0, catalogSampleLimit)
    .map(([value]) => value);
  return { key: tally.key, types: tally.types, samples: samples ? ranked : [] };
}

function total(tally: Tally) {
  return Object.values(tally.types).reduce((sum, count) => sum + count, 0);
}

function catalog(drafts: EventDraft[], options: CatalogOptions) {
  const events = new Map<string, { entry: CatalogEntry; props: Map<string, Tally> }>();
  for (const draft of drafts) {
    const { name, props } = draft.event;
    if (!options.builtin && builtins.has(name)) continue;
    const at = new Date(draft.ts);
    const found = events.get(name) ?? {
      entry: { name, count: 0, firstSeen: at, lastSeen: at, props: [] },
      props: new Map<string, Tally>(),
    };
    found.entry.count += 1;
    if (at < found.entry.firstSeen) found.entry.firstSeen = at;
    if (at > found.entry.lastSeen) found.entry.lastSeen = at;
    for (const [key, value] of Object.entries(props)) {
      const tally = found.props.get(key) ?? {
        key,
        types: { string: 0, number: 0, boolean: 0, null: 0, object: 0, array: 0 },
        values: new Map<string, number>(),
      };
      tally.types[propType(value)] += 1;
      if (typeof value === "string") tally.values.set(value, (tally.values.get(value) ?? 0) + 1);
      found.props.set(key, tally);
    }
    events.set(name, found);
  }
  return [...events.values()]
    .map(({ entry, props }) => ({
      ...entry,
      props: [...props.values()]
        .sort((a, b) => total(b) - total(a) || a.key.localeCompare(b.key))
        .map((tally) => tallied(tally, options.samples)),
    }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
}

/**
 * @name memoryCatalog
 * @description The `eventCatalog` read over drafts held in memory, such as `memoryStore().events`,
 * with the same rules as the database read: human production events of the project in the range,
 * the newest `scanLimit` only, the SDK's own events left out unless `builtin` is set, and up to
 * five string samples per prop when `samples` is set.
 *
 * @example
 * const store = memoryStore();
 * const reads = memoryCatalog(store.events);
 * await reads.eventCatalog(scope, { builtin: false, samples: true });
 */
export function memoryCatalog(
  drafts: Map<string, EventDraft>,
  scanLimit = catalogScanLimit,
): Pick<ReadStore, "eventCatalog"> {
  return {
    eventCatalog: async (scope, options) => {
      const matching = [...drafts.values()]
        .filter((draft) => inScope(draft, scope))
        .sort((a, b) => new Date(b.ts).getTime() - new Date(a.ts).getTime());
      const scanned = matching.slice(0, scanLimit);
      return ok({
        events: catalog(scanned, options),
        truncated: scanned.length >= scanLimit,
      });
    },
  };
}
