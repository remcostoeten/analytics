import type { CatalogEvent, CatalogProp, EventCatalog, PropType } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import type { FailOn } from "./config";
import type { DeclaredEvent, DeclaredProp } from "./declared";

export type Rule =
  | "undeclared-event"
  | "prop-type"
  | "prop-value"
  | "undeclared-prop"
  | "missing-prop"
  | "unseen-event";

export type Severity = "error" | "warn";

export type Finding = {
  rule: Rule;
  severity: Severity;
  event: string;
  prop: Nullable<string>;
  message: string;
};

export type Summary = { error: number; warn: number };

const severities: { [rule in Rule]: Severity } = {
  "undeclared-event": "error",
  "prop-type": "error",
  "prop-value": "error",
  "undeclared-prop": "warn",
  "missing-prop": "warn",
  "unseen-event": "warn",
};

const acceptedTypes: readonly PropType[] = ["string", "number", "boolean", "null"];
const typeOrder: readonly PropType[] = ["string", "number", "boolean", "null", "object", "array"];

function finding(rule: Rule, event: string, prop: Nullable<string>, message: string): Finding {
  return { rule, severity: severities[rule], event, prop, message };
}

function times(count: number) {
  return count === 1 ? "once" : `${count.toLocaleString("en")} times`;
}

function quoted(values: readonly string[]) {
  return values.map((value) => `"${value}"`).join(", ");
}

function received(prop: CatalogProp) {
  return typeOrder.reduce((total, type) => total + prop.types[type], 0);
}

function undeclaredEvent(event: CatalogEvent): Finding {
  return finding("undeclared-event", event.name, null, `received ${times(event.count)}`);
}

function unseenEvent(event: DeclaredEvent): Finding {
  return finding("unseen-event", event.name, null, "declared but not received in the period");
}

function undeclaredProp(event: string, prop: CatalogProp): Finding {
  return finding("undeclared-prop", event, prop.key, `received ${times(received(prop))}`);
}

function unsupportedTypes(event: string, declared: DeclaredProp): Finding[] {
  const unsupported = declared.types.filter((type) => !acceptedTypes.includes(type));
  if (unsupported.length === 0) return [];
  return [
    finding(
      "prop-type",
      event,
      declared.key,
      `declared as ${unsupported.join(" or ")}, but props only hold strings, numbers, booleans and null; send a flat value`,
    ),
  ];
}

function propTypes(event: string, declared: DeclaredProp, prop: CatalogProp): Finding[] {
  return typeOrder
    .filter((type) => prop.types[type] > 0 && !declared.types.includes(type))
    .map((type) =>
      finding(
        "prop-type",
        event,
        declared.key,
        `received as ${type} ${times(prop.types[type])}, declared ${declared.types.join(" | ") || "never"}`,
      ),
    );
}

function propValues(event: string, declared: DeclaredProp, prop: CatalogProp): Finding[] {
  const { literals } = declared;
  if (!literals || !prop.samples) return [];
  const outside = prop.samples.filter((sample) => !literals.includes(sample));
  if (outside.length === 0) return [];
  return [
    finding(
      "prop-value",
      event,
      declared.key,
      `received ${quoted(outside)}, declared ${quoted(literals)}`,
    ),
  ];
}

function missingProp(event: CatalogEvent, declared: DeclaredProp, prop: Nullable<CatalogProp>) {
  if (declared.optional) return [];
  const carried = prop ? received(prop) : 0;
  if (carried >= event.count) return [];
  const missing = event.count - carried;
  return [
    finding(
      "missing-prop",
      event.name,
      declared.key,
      `missing on ${missing.toLocaleString("en")} of ${event.count.toLocaleString("en")} events`,
    ),
  ];
}

function receivedEvent(event: CatalogEvent, declared: DeclaredEvent, truncated: boolean) {
  const findings: Finding[] = [];
  for (const prop of declared.props) {
    const seen = event.props.find((candidate) => candidate.key === prop.key) ?? null;
    findings.push(...unsupportedTypes(event.name, prop));
    if (seen)
      findings.push(...propTypes(event.name, prop, seen), ...propValues(event.name, prop, seen));
    if (!truncated) findings.push(...missingProp(event, prop, seen));
  }
  for (const prop of event.props) {
    if (!declared.props.some((candidate) => candidate.key === prop.key)) {
      findings.push(undeclaredProp(event.name, prop));
    }
  }
  return findings;
}

/**
 * @name diffEvents
 * @description Compares the events an app declares with the event catalog its project received,
 * by the rules of decision 49: `undeclared-event`, `prop-type`, `prop-value`, `undeclared-prop`,
 * `missing-prop` (skipped when the catalog is `truncated`) and `unseen-event`. Props declared as
 * objects or arrays are `prop-type` findings too, as props only hold flat values. Findings come
 * grouped by event, received events first in catalog order, then the declared events that were
 * not received.
 *
 * @example
 * const findings = diffEvents(declared.events, catalog);
 * const failed = findings.some((item) => item.severity === "error");
 */
export function diffEvents(declared: readonly DeclaredEvent[], catalog: EventCatalog): Finding[] {
  const findings: Finding[] = [];
  for (const event of catalog.data) {
    const match = declared.find((candidate) => candidate.name === event.name);
    findings.push(
      ...(match ? receivedEvent(event, match, catalog.truncated) : [undeclaredEvent(event)]),
    );
  }
  for (const event of declared) {
    if (catalog.data.some((candidate) => candidate.name === event.name)) continue;
    findings.push(unseenEvent(event));
    for (const prop of event.props) findings.push(...unsupportedTypes(event.name, prop));
  }
  return findings;
}

/**
 * @name summarize
 * @description Counts findings per severity.
 *
 * @example
 * summarize(findings); // { error: 2, warn: 1 }
 */
export function summarize(findings: readonly Finding[]): Summary {
  return {
    error: findings.filter((item) => item.severity === "error").length,
    warn: findings.filter((item) => item.severity === "warn").length,
  };
}

/**
 * @name fails
 * @description Whether a summary has findings at or above the `--fail-on` level.
 *
 * @example
 * fails({ error: 0, warn: 3 }, "warn"); // true
 */
export function fails(summary: Summary, failOn: FailOn): boolean {
  return summary.error > 0 || (failOn === "warn" && summary.warn > 0);
}
