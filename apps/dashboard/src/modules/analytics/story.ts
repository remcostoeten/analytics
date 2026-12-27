import type { SessionEvent } from "@spoar/contract";
import type { Nullable } from "@spoar/shared/semantic";

import { formatDuration } from "./format";
import { formatProps, trailSteps } from "./trail";
import type { TrailStep } from "./trail";

type Line = { title: string; detail: Nullable<string> };
type Visited = { path: string; times: number };

const listed = 3;

function textOf(props: SessionEvent["props"], key: string) {
  const value = props[key];
  return typeof value === "string" ? value.trim() : "";
}

function quoted(text: string) {
  return text.length > 80 ? `"${text.slice(0, 79)}…"` : `"${text}"`;
}

function hostOf(url: Nullable<string>) {
  if (!url) return null;
  return URL.canParse(url) ? new URL(url).hostname.replace(/^www\./, "") : null;
}

function autocaptured(props: SessionEvent["props"]): Line {
  const text = textOf(props, "text");
  const href = textOf(props, "href");
  const selector = textOf(props, "selector");
  const target = text ? quoted(text) : href ? `the link to ${href}` : `a ${textOf(props, "tag")}`;
  const detail = [text && href, selector].filter(Boolean).join(" · ") || null;
  switch (textOf(props, "kind")) {
    case "submit":
      return { title: href ? `Submitted a form to ${href}` : "Submitted a form", detail: selector };
    case "change":
      return { title: "Changed a field", detail: selector };
    case "rage":
      return { title: `Clicked ${target} repeatedly`, detail };
    case "dead":
      return { title: `Clicked ${target} and nothing happened`, detail };
    default:
      return { title: `Clicked ${target}`, detail };
  }
}

/**
 * @name describeEvent
 * @description One stored event as a sentence with an optional detail line: built-in events get
 * their own wording, a custom event keeps its name with its props as the detail.
 *
 * @example
 * describeEvent("autocapture", { kind: "click", text: "Upgrade", selector: "button.cta" });
 * // { title: 'Clicked "Upgrade"', detail: "button.cta" }
 */
export function describeEvent(name: string, props: SessionEvent["props"]): Line {
  const all = formatProps(props).join(" · ") || null;
  switch (name) {
    case "autocapture":
      return autocaptured(props);
    case "click":
      return {
        title: textOf(props, "label") ? `Clicked ${quoted(textOf(props, "label"))}` : "Clicked",
        detail: formatProps({ ...props, label: null }).join(" · ") || null,
      };
    case "outbound_click":
      return {
        title: `Followed a link to ${textOf(props, "host") || "another site"}`,
        detail: textOf(props, "url") || null,
      };
    case "file_download":
      return { title: "Downloaded a file", detail: textOf(props, "url") || null };
    case "form_submit":
      return {
        title: textOf(props, "form")
          ? `Submitted the form ${quoted(textOf(props, "form"))}`
          : "Submitted a form",
        detail: textOf(props, "action") || null,
      };
    case "error":
      return {
        title: `Hit an error: ${textOf(props, "message") || "no message"}`,
        detail: textOf(props, "type") || null,
      };
    case "not_found":
      return { title: "Landed on a page that does not exist", detail: all };
    case "identify":
      return { title: `Was identified as ${textOf(props, "userId") || "a user"}`, detail: null };
    case "experiment_exposure":
      return {
        title: `Saw variant ${textOf(props, "variant")} of ${textOf(props, "experiment")}`,
        detail: null,
      };
    default:
      return { title: name, detail: all };
  }
}

function arrival(events: SessionEvent[], first: TrailStep, domain: Nullable<string>) {
  const entry = events.find((event) => event.id === first.id);
  const from = hostOf(entry?.page.referrer ?? null);
  const own = domain?.replace(/^www\./, "");
  return from && from !== own
    ? `Came from ${from} and landed on ${first.path}.`
    : `Landed on ${first.path}.`;
}

function visitedAfter(pages: TrailStep[]) {
  const visited: Visited[] = [];
  for (const page of pages.slice(1)) {
    const known = visited.find((entry) => entry.path === page.path);
    if (known) known.times += 1;
    else visited.push({ path: page.path, times: 1 });
  }
  return visited;
}

function listOf(items: string[]) {
  const shown = items.slice(0, listed);
  const hidden = items.length - shown.length;
  if (hidden > 0) return `${shown.join(", ")} and ${hidden} more`;
  const last = shown.pop() ?? "";
  return shown.length > 0 ? `${shown.join(", ")} and ${last}` : last;
}

function lowerFirst(text: string) {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function upperFirst(text: string) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function actionSentence(steps: TrailStep[]) {
  const counts = new Map<string, number>();
  for (const step of steps) {
    if (step.kind === "pageview" || step.name === "error") continue;
    const { title } = describeEvent(step.name, step.props);
    const action = title === step.name ? `triggered ${title}` : lowerFirst(title);
    counts.set(action, (counts.get(action) ?? 0) + 1);
  }
  const actions = [...counts].map(([action, times]) =>
    times > 1 ? `${action} (${times} times)` : action,
  );
  return actions.length > 0 ? `${upperFirst(listOf(actions))}.` : null;
}

function errorSentence(steps: TrailStep[]) {
  const failed = steps.filter((step) => step.name === "error");
  const [first] = failed;
  if (!first) return null;
  const message = quoted(textOf(first.props, "message") || "no message");
  return failed.length === 1
    ? `Hit an error on ${first.path}: ${message}.`
    : `Hit ${failed.length} errors, the first on ${first.path}: ${message}.`;
}

/**
 * @name visitStory
 * @description A visit as a few plain sentences: where it came from and landed, the pages after
 * that, what the visitor did, the errors they hit and the last page. A referrer on the project's
 * own domain is not named. With `complete` false the ending is left out, because later events were
 * not read. Empty without a pageview or an event.
 *
 * @example
 * visitStory(events, { domain: "example.com", complete: true });
 * // ["Came from google.com and landed on /pricing.", 'Clicked "Start" (3 times).', "Left from /pricing after 40s."]
 */
export function visitStory(
  events: SessionEvent[],
  context: { domain: Nullable<string>; complete: boolean },
): string[] {
  const steps = trailSteps(events);
  const [first] = steps;
  const last = steps.at(-1);
  if (!first || !last) return [];
  const pages = steps.filter((step) => step.kind === "pageview");
  const next = visitedAfter(pages).map(({ path, times }) =>
    times > 1 ? `${path} (${times} times)` : path,
  );
  return [
    arrival(events, pages[0] ?? first, context.domain),
    next.length > 0 ? `Then viewed ${listOf(next)}.` : null,
    actionSentence(steps),
    errorSentence(steps),
    context.complete && last.offsetMs > 0
      ? `Left from ${last.path} after ${formatDuration(last.offsetMs)}.`
      : null,
  ].filter((sentence) => sentence !== null);
}
