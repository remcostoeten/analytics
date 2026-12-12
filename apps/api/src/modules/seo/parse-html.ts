import type { Nullable } from "@spoar/shared/semantic";
import { Parser } from "htmlparser2";

export type HtmlFacts = {
  lang: Nullable<string>;
  title: Nullable<string>;
  meta: Map<string, string>;
  canonical: Nullable<string>;
  hasIcon: boolean;
  headings: number[];
  images: { total: number; withoutAlt: number; withoutSize: number };
  jsonLd: string[];
  insecure: string[];
  words: number;
};

const silent = new Set(["script", "style", "noscript", "template", "svg", "head"]);
const loading = new Set(["script", "img", "iframe", "source", "video", "audio"]);
const headingTag = /^h[1-6]$/;
const word = /[\p{L}\p{N}]+/gu;

function collapse(text: string) {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * @name parseHtml
 * @description Reads what the site check needs from a page's HTML, as served: title, meta tags,
 * canonical, language, headings, images, JSON-LD, resources over `http:` and the number of words
 * outside scripts. Scripts do not run, so text a page adds in the browser is not counted.
 *
 * @example
 * parseHtml("<title>Skriuw</title>").title; // "Skriuw"
 */
export function parseHtml(html: string): HtmlFacts {
  const facts: HtmlFacts = {
    lang: null,
    title: null,
    meta: new Map(),
    canonical: null,
    hasIcon: false,
    headings: [],
    images: { total: 0, withoutAlt: 0, withoutSize: 0 },
    jsonLd: [],
    insecure: [],
    words: 0,
  };
  const quiet: string[] = [];
  let capture: Nullable<"title" | "json"> = null;
  let captured = "";

  function open(name: string, attributes: { [name: string]: string }) {
    const inSvg = quiet.includes("svg");
    if (silent.has(name)) quiet.push(name);
    if (name === "html") facts.lang = attributes.lang?.trim() || null;
    if (name === "title" && facts.title === null && !inSvg) capture = "title";
    if (name === "script" && attributes.type?.toLowerCase() === "application/ld+json") {
      capture = "json";
    }
    if (name === "meta") {
      const key = (attributes.name ?? attributes.property)?.toLowerCase();
      const content = attributes.content?.trim();
      if (key && content && !facts.meta.has(key)) facts.meta.set(key, content);
    }
    if (name === "link") {
      const rel = (attributes.rel ?? "").toLowerCase().split(/\s+/);
      if (rel.includes("canonical") && facts.canonical === null) {
        facts.canonical = attributes.href?.trim() || null;
      }
      if (rel.includes("icon")) facts.hasIcon = true;
      if (rel.includes("stylesheet") && attributes.href?.startsWith("http://")) {
        facts.insecure.push(attributes.href);
      }
    }
    if (headingTag.test(name)) facts.headings.push(Number(name.slice(1)));
    if (name === "img" && !quiet.includes("noscript")) {
      facts.images.total += 1;
      if (attributes.alt === undefined) facts.images.withoutAlt += 1;
      const sized = attributes.width !== undefined && attributes.height !== undefined;
      const styled = /aspect-ratio|height|position:\s*absolute/.test(attributes.style ?? "");
      if (!sized && !styled) facts.images.withoutSize += 1;
    }
    if (loading.has(name) && attributes.src?.startsWith("http://")) {
      facts.insecure.push(attributes.src);
    }
  }

  function close(name: string) {
    if (name === "title" && capture === "title") {
      facts.title = collapse(captured) || null;
      capture = null;
      captured = "";
    }
    if (name === "script" && capture === "json") {
      facts.jsonLd.push(captured);
      capture = null;
      captured = "";
    }
    const index = quiet.lastIndexOf(name);
    if (index >= 0) quiet.splice(index);
  }

  const parser = new Parser({
    onopentag: open,
    onclosetag: close,
    ontext: (text) => {
      if (capture) captured += text;
      else if (quiet.length === 0) facts.words += text.match(word)?.length ?? 0;
    },
  });
  parser.end(html);
  return facts;
}

/**
 * @name parseSitemap
 * @description The `<loc>` addresses of a sitemap, split into pages and, for a sitemap index, the
 * sitemaps it points to.
 *
 * @example
 * parseSitemap("<urlset><url><loc>https://skriuw.com/</loc></url></urlset>").pages;
 */
export function parseSitemap(xml: string): { valid: boolean; pages: string[]; children: string[] } {
  const found = { valid: false, pages: new Array<string>(), children: new Array<string>() };
  let parent = "";
  let text: Nullable<string> = null;
  const parser = new Parser(
    {
      onopentag: (name) => {
        if (name === "urlset" || name === "sitemapindex") found.valid = true;
        if (name === "url" || name === "sitemap") parent = name;
        if (name === "loc") text = "";
      },
      ontext: (chunk) => {
        if (text !== null) text += chunk;
      },
      onclosetag: (name) => {
        if (name !== "loc" || text === null) return;
        const address = text.trim();
        if (address) (parent === "sitemap" ? found.children : found.pages).push(address);
        text = null;
      },
    },
    { xmlMode: true },
  );
  parser.end(xml);
  return found;
}
