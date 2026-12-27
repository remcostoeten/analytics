import type { Action, ActionMatcher, ActionTrigger } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

export type MatcherKind = "event" | "element" | "page";

export type MatcherDraft = {
  kind: MatcherKind;
  event: string;
  prop: string;
  value: string;
  selector: string;
  text: string;
  href: string;
  path: string;
};

export type TriggerMode = "off" | "daily" | "each" | "hourly";

export type ActionDraft = {
  name: string;
  matchers: MatcherDraft[];
  trigger: TriggerMode;
  threshold: string;
};

export type EventSource = {
  name: string;
  path: string;
  props: { [key: string]: string | number | boolean | null | undefined };
};

export const matcherKinds = [
  { value: "event", label: "Custom event" },
  { value: "element", label: "Clicked element" },
  { value: "page", label: "Page visit" },
] as const satisfies readonly { value: MatcherKind; label: string }[];

export const triggerModes = [
  { value: "off", label: "No alert" },
  { value: "daily", label: "First match of the day" },
  { value: "hourly", label: "More than a number in an hour" },
  { value: "each", label: "Every match, sent hourly" },
] as const satisfies readonly { value: TriggerMode; label: string }[];

export function emptyMatcher(kind: MatcherKind = "event"): MatcherDraft {
  return { kind, event: "", prop: "", value: "", selector: "", text: "", href: "", path: "" };
}

// A typed value keeps its JSON type, since matchers compare `1` and `"1"` as different values.
function propValue(text: string) {
  if (text === "true" || text === "false") return text === "true";
  return text.trim() !== "" && Number.isFinite(Number(text)) ? Number(text) : text;
}

function matcherOf(draft: MatcherDraft): Nullable<ActionMatcher> {
  if (draft.kind === "page") {
    const path = draft.path.trim();
    return path ? { pageview: { path } } : null;
  }
  if (draft.kind === "event") {
    const event = draft.event.trim();
    if (!event) return null;
    const prop = draft.prop.trim();
    return prop ? { event, props: { [prop]: propValue(draft.value) } } : { event };
  }
  const element = {
    ...(draft.selector.trim() ? { selector: draft.selector.trim() } : {}),
    ...(draft.text.trim() ? { text: draft.text.trim() } : {}),
    ...(draft.href.trim() ? { href: draft.href.trim() } : {}),
  };
  return Object.keys(element).length > 0 ? { autocapture: element } : null;
}

/**
 * @name matchersOf
 * @description The matchers a form holds, without the rows still empty.
 *
 * @example
 * matchersOf({ ...draft, matchers: [{ ...emptyMatcher("page"), path: "/docs/*" }] });
 */
export function matchersOf(draft: ActionDraft): ActionMatcher[] {
  return draft.matchers.map(matcherOf).filter((matcher) => matcher !== null);
}

/**
 * @name triggerOf
 * @description The alert trigger a form holds; null for no alert or a threshold that is not a
 * whole number.
 *
 * @example
 * triggerOf({ ...draft, trigger: "hourly", threshold: "20" }); // { mode: "hourly", threshold: 20 }
 */
export function triggerOf(draft: ActionDraft): Nullable<ActionTrigger> {
  if (draft.trigger === "daily" || draft.trigger === "each") return { mode: draft.trigger };
  const threshold = Number(draft.threshold);
  if (draft.trigger === "off" || !Number.isInteger(threshold) || threshold < 0) return null;
  return { mode: "hourly", threshold };
}

function draftOfMatcher(matcher: ActionMatcher): MatcherDraft {
  if ("pageview" in matcher) return { ...emptyMatcher("page"), path: matcher.pageview.path };
  if ("autocapture" in matcher) {
    const { selector = "", text = "", href = "" } = matcher.autocapture;
    return { ...emptyMatcher("element"), selector, text, href };
  }
  const [prop = ""] = Object.keys(matcher.props ?? {});
  const value = prop ? String(matcher.props?.[prop]) : "";
  return { ...emptyMatcher("event"), event: matcher.event, prop, value };
}

/**
 * @name draftOfAction
 * @description A saved action as a form. A matcher with several props keeps the first one.
 *
 * @example
 * draftOfAction(action).name;
 */
export function draftOfAction(action: Action): ActionDraft {
  return {
    name: action.name,
    matchers: action.matchers.map(draftOfMatcher),
    trigger: action.trigger?.mode ?? "off",
    threshold: action.trigger?.mode === "hourly" ? String(action.trigger.threshold) : "10",
  };
}

function textOf(props: EventSource["props"], key: string) {
  const value = props[key];
  return typeof value === "string" ? value : "";
}

function matcherFromEvent(source: EventSource): MatcherDraft {
  if (source.name === "pageview") return { ...emptyMatcher("page"), path: source.path };
  if (source.name !== "autocapture") return { ...emptyMatcher("event"), event: source.name };
  const selector = textOf(source.props, "selector");
  return { ...emptyMatcher("element"), selector, text: textOf(source.props, "text") };
}

const prefillKeys = ["kind", "event", "selector", "text", "path"] as const;

/**
 * @name prefillQuery
 * @description The query string that opens the actions page with a form filled from a stored
 * event.
 *
 * @example
 * prefillQuery({ name: "signup", path: "/join", props: {} }); // "?kind=event&event=signup"
 */
export function prefillQuery(source: EventSource): string {
  const matcher = matcherFromEvent(source);
  const query = new URLSearchParams();
  for (const key of prefillKeys) if (matcher[key]) query.set(key, matcher[key]);
  return `?${query}`;
}

/**
 * @name draftFromQuery
 * @description The new action form, filled from the query string `prefillQuery` wrote; empty
 * without one.
 *
 * @example
 * draftFromQuery(new URLSearchParams("kind=page&path=/docs")).matchers[0]?.path; // "/docs"
 */
export function draftFromQuery(query: URLSearchParams): ActionDraft {
  const asked = query.get("kind");
  const kind = matcherKinds.find((entry) => entry.value === asked)?.value;
  const matcher = emptyMatcher(kind ?? "event");
  for (const key of ["event", "selector", "text", "path"] as const) {
    matcher[key] = query.get(key) ?? "";
  }
  return { name: "", matchers: [matcher], trigger: "off", threshold: "10" };
}

/**
 * @name describeMatcher
 * @description One matcher as a short phrase for the list of actions.
 *
 * @example
 * describeMatcher({ pageview: { path: "/docs/*" } }); // "visits /docs/*"
 */
export function describeMatcher(matcher: ActionMatcher): string {
  if ("pageview" in matcher) return `visits ${matcher.pageview.path}`;
  if ("autocapture" in matcher) {
    const { selector, text, href } = matcher.autocapture;
    return `clicks ${[text && `"${text}"`, selector, href && `a link to ${href}`].filter(Boolean).join(" ")}`;
  }
  const props = Object.entries(matcher.props ?? {}).map(([key, value]) => `${key}=${value}`);
  return `sends ${[matcher.event, ...props].join(" ")}`;
}
