import type { eventWithTime, serializedNodeWithId } from "@rrweb/types";

import { redact, tokenLike } from "../core/redact";

type Attributes = { [name: string]: unknown };

export type ScrubOptions = { maskAllText: boolean };

const fullSnapshot = 2;
const incremental = 3;
const meta = 4;
const mutation = 0;
const element = 2;
const document = 0;

const links = new Set(["href", "xlink:href", "action", "formaction", "cite"]);
const sources = new Set(["src", "poster", "data"]);
const spoken = new Set(["title", "alt", "placeholder", "aria-label"]);
const dropped = new Set(["value", "srcdoc", "nonce"]);
const inline = /^(?:data|blob):/i;

/**
 * @name maskText
 * @description Replaces every visible character with an asterisk and keeps the spaces, so a masked
 * page keeps its shape.
 *
 * @example
 * maskText("Jane Doe"); // "**** ***"
 */
export function maskText(text: string) {
  return text.replace(/\S/g, "*");
}

function withoutQuery(url: string) {
  return inline.test(url) ? url : url.replace(/[?#].*$/s, "");
}

function scrubLink(url: string) {
  const bare = withoutQuery(url);
  if (inline.test(bare)) return bare;
  // Splits a URL into its scheme with host and its path, so only the path is redacted.
  const [, origin = "", path = ""] = /^([a-z][a-z\d+.-]*:(?:\/\/[^/]*)?)?(.*)$/is.exec(bare) ?? [];
  return /^(?:mailto|tel|sms):$/i.test(origin) ? origin : origin + redact(path);
}

function scrubSrcset(srcset: string) {
  return srcset
    .split(/,\s+/)
    .map((entry) => entry.trim().replace(/^\S+/, withoutQuery))
    .join(", ");
}

function scrubAttributes(attributes: Attributes, { maskAllText }: ScrubOptions, tag = "") {
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value !== "string") continue;
    if (dropped.has(name)) delete attributes[name];
    // A stylesheet's query picks its content, as with Google Fonts, and names no visitor.
    else if (tag === "link") continue;
    else if (links.has(name)) attributes[name] = scrubLink(value);
    else if (sources.has(name)) attributes[name] = withoutQuery(value);
    else if (name === "srcset") attributes[name] = scrubSrcset(value);
    else if (maskAllText && spoken.has(name)) attributes[name] = maskText(value);
    else if (name.startsWith("data-") && tokenLike.test(value)) attributes[name] = "";
  }
}

function scrubNode(node: serializedNodeWithId, options: ScrubOptions) {
  if (node.type === element) scrubAttributes(node.attributes, options, node.tagName);
  if (node.type === element || node.type === document)
    for (const child of node.childNodes) scrubNode(child, options);
}

/**
 * @name scrubEvent
 * @description Removes what text masking does not reach from a recorded event, in place: the query
 * and hash of every URL, token-like parts of links, form values, inline documents, `data-*` values
 * that look like an id or an address and, with `maskAllText`, the text in `title`, `alt`,
 * `placeholder` and `aria-label`.
 *
 * @example
 * scrubEvent(event, { maskAllText: true });
 */
export function scrubEvent(event: eventWithTime, options: ScrubOptions): eventWithTime {
  if (event.type === meta) event.data.href = scrubLink(event.data.href);
  if (event.type === fullSnapshot) scrubNode(event.data.node, options);
  if (event.type === incremental && event.data.source === mutation) {
    for (const { node } of event.data.adds) scrubNode(node, options);
    for (const { attributes } of event.data.attributes) scrubAttributes(attributes, options);
  }
  return event;
}
