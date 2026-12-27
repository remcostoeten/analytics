import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

const sources = new Set(["events", "pageviews"]);
const units = new Map([
  ["1h", "hour"],
  ["1d", "day"],
  ["1w", "week"],
]);
const comparisons = new Map([
  ["==", "="],
  ["!=", "<>"],
  [">=", ">="],
  ["<=", "<="],
  [">", ">"],
  ["<", "<"],
]);
const percentiles = new Map([
  ["p50", "0.5"],
  ["p75", "0.75"],
  ["p95", "0.95"],
]);

// A column such as `path`, or one prop as `props.plan`.
const fieldPattern = /^(?:props\.([\w-]{1,64})|[a-z_][a-z0-9_]*)$/;
// `field == value`, `field != value`, `field > value` and the like, or `field contains "text"`.
const conditionPattern = /^([\w.-]+)\s*(==|!=|>=|<=|>|<|\bcontains\b)\s*(.+)$/;
// A double or single quoted string, a number, or `true`, `false` or `null`.
const literalPattern = /^(?:"([^"]*)"|'([^']*)'|(-?\d+(?:\.\d+)?)|(true|false|null))$/;
// An aggregate such as `count()`, `avg(time_on_page_ms)` or `visitors = count_distinct(visitor_id)`.
const aggregatePattern = /^(?:([a-z_]\w*)\s*=\s*)?([a-z0-9_]+)\(\s*([\w.-]*)\s*\)$/;
// A time bucket such as `bin(ts, 1d)`.
const binPattern = /^bin\(\s*ts\s*,\s*(1h|1d|1w)\s*\)$/;

type Plan = {
  source: string;
  filters: string[];
  columns: string[];
  groups: number;
  order: string[];
  limit: number | null;
};

// Splits on a separator that is outside quotes and brackets.
function split(text: string, separator: "|" | "," | " and ") {
  const parts: string[] = [];
  let quote = "";
  let depth = 0;
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index] ?? "";
    if (quote) {
      if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth -= 1;
    else if (
      depth === 0 &&
      text.slice(index, index + separator.length).toLowerCase() === separator
    ) {
      parts.push(text.slice(start, index));
      start = index + separator.length;
      index = start - 1;
    }
  }
  parts.push(text.slice(start));
  return parts.map((part) => part.trim());
}

function column(name: string): Result<string, string> {
  const match = fieldPattern.exec(name);
  if (!match) return err(`"${name}" is not a field`);
  return ok(match[1] === undefined ? name : `props->>'${match[1]}'`);
}

function quoted(text: string) {
  return `'${text.replaceAll("'", "''")}'`;
}

function condition(text: string): Result<string, string> {
  const bare = column(text);
  if (bare.ok) return ok(bare.value);
  const [, name = "", operator = "", value = ""] = conditionPattern.exec(text) ?? [];
  const field = column(name);
  const literal = literalPattern.exec(value.trim());
  if (!field.ok || !literal) return err(`Cannot read the condition "${text}"`);
  const [, double, single, number, word] = literal;
  const string = double ?? single;
  if (operator === "contains") {
    return string === undefined
      ? err(`contains takes a quoted string`)
      : ok(`position(${quoted(string)} in ${field.value}) > 0`);
  }
  if (word === "null") {
    return ok(`${field.value} is ${operator === "!=" ? "not " : ""}null`);
  }
  const written = string !== undefined ? quoted(string) : (number ?? word ?? "");
  // A prop reads as text, so a number compares as a number.
  const left =
    number !== undefined && field.value.startsWith("props")
      ? `(${field.value})::numeric`
      : field.value;
  return ok(`${left} ${comparisons.get(operator)} ${written}`);
}

function aggregate(text: string): Result<string, string> {
  const match = aggregatePattern.exec(text);
  if (!match) return err(`Cannot read the aggregate "${text}"`);
  const [, alias, name = "", argument = ""] = match;
  const as = ` as ${alias ?? name}`;
  if (name === "count" && !argument) return ok(`count(*)${as}`);
  const field = column(argument);
  if (!field.ok) return field;
  if (name === "count_distinct") return ok(`count(distinct ${field.value})${as}`);
  const numeric = field.value.startsWith("props") ? `(${field.value})::numeric` : field.value;
  const percentile = percentiles.get(name);
  if (percentile) {
    return ok(`percentile_cont(${percentile}) within group (order by ${numeric})${as}`);
  }
  if (["sum", "avg", "min", "max"].includes(name)) return ok(`${name}(${numeric})${as}`);
  return err(`Unknown aggregate ${name}`);
}

function group(text: string): Result<string, string> {
  const bucket = binPattern.exec(text)?.[1];
  if (bucket) return ok(`date_trunc('${units.get(bucket)}', ts) as bucket`);
  const field = column(text);
  if (!field.ok) return field;
  return ok(field.value === text ? text : `${field.value} as ${text.slice("props.".length)}`);
}

function all(parts: string[], read: (part: string) => Result<string, string>) {
  const read_: string[] = [];
  for (const part of parts) {
    const one = read(part);
    if (!one.ok) return one;
    read_.push(one.value);
  }
  return ok(read_);
}

function ordering(text: string): Result<string, string> {
  const [name = "", direction = "asc", ...rest] = text.split(/\s+/);
  const way = direction.toLowerCase();
  const field = column(name);
  if (!field.ok || rest.length > 0 || (way !== "asc" && way !== "desc")) {
    return err(`Cannot read the order "${text}"`);
  }
  return ok(`${field.value} ${way}`);
}

function stage(plan: Plan, text: string): Result<Plan, string> {
  const [, verb = "", rest = ""] = /^(\w+(?:\s+by)?)\s*([\s\S]*)$/i.exec(text) ?? [];
  const name = verb.toLowerCase().replace(/\s+/, " ");
  if (name === "where") {
    const filters = all(split(rest, " and "), condition);
    return filters.ok ? ok({ ...plan, filters: [...plan.filters, ...filters.value] }) : filters;
  }
  if (name === "summarize") {
    const [measures = "", by] = rest.split(/\s+by\s+/i);
    const groups = all(by ? split(by, ",") : [], group);
    if (!groups.ok) return groups;
    const aggregates = all(split(measures, ","), aggregate);
    if (!aggregates.ok) return aggregates;
    const columns = [...groups.value, ...aggregates.value];
    return ok({ ...plan, columns, groups: groups.value.length });
  }
  if (name === "project") {
    const columns = all(split(rest, ","), group);
    return columns.ok ? ok({ ...plan, columns: columns.value }) : columns;
  }
  if (name === "order by" || name === "sort by") {
    const order = all(split(rest, ","), ordering);
    return order.ok ? ok({ ...plan, order: order.value }) : order;
  }
  if (name === "limit" || name === "take") {
    const limit = Number(rest.trim());
    return Number.isInteger(limit) && limit > 0 && limit <= 10_000
      ? ok({ ...plan, limit })
      : err("limit takes a whole number from 1 to 10000");
  }
  return err(`Unknown stage "${text}"`);
}

/**
 * @name compilePipeline
 * @description Turns a pipeline such as `events | where name == "signup" | summarize count() by
 * path | order by count desc` into the SQL the console runs, over the console's `:from` and `:to`.
 * The sources are `events` and `pageviews`; the stages `where`, `summarize`, `project`, `order by`
 * and `limit`. Anything it does not know is an error rather than passed through.
 *
 * @example
 * compilePipeline("pageviews | summarize count() by bin(ts, 1d)");
 */
export function compilePipeline(text: string): Result<string, string> {
  const [source = "", ...stages] = split(text.trim(), "|");
  if (!sources.has(source.toLowerCase())) {
    return err("A pipeline starts with events or pageviews");
  }
  let plan: Plan = {
    source: source.toLowerCase(),
    filters: [],
    columns: [],
    groups: 0,
    order: [],
    limit: null,
  };
  for (const part of stages) {
    const next = stage(plan, part);
    if (!next.ok) return next;
    plan = next.value;
  }
  const where = ["ts >= :from", "ts < :to", ...plan.filters].join("\n  and ");
  const lines = [
    `select ${plan.columns.join(", ") || "*"}`,
    `from ${plan.source}`,
    `where ${where}`,
  ];
  if (plan.groups > 0) {
    lines.push(
      `group by ${Array.from({ length: plan.groups }, (_, index) => index + 1).join(", ")}`,
    );
  }
  if (plan.order.length > 0) lines.push(`order by ${plan.order.join(", ")}`);
  lines.push(`limit ${plan.limit ?? 1000}`);
  return ok(lines.join("\n"));
}
