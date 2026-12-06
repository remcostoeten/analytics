// A `:name` param with an optional `(regex)` and modifier, or a `*name` splat.
const param = /:(\w+)(?:\([^)]*\))?([?*+]?)|\*(\w*)/g;

/**
 * @name patternRoute
 * @description Turns a router's path pattern into the SDK's route template, with the same labels
 * as `computeRoute`: `:name` becomes `[name]`, a repeatable `:name*` or `:name+` (Vue Router) and a
 * `*name` splat (Solid Router) become `[...name]`, an unnamed `*` becomes `[...splat]`, and custom
 * regexes and the optional `?` are dropped. An empty pattern, Solid Router's root, becomes `/`.
 *
 * @example
 * patternRoute("/blog/:slug"); // "/blog/[slug]"
 * patternRoute("/:path(.*)*"); // "/[...path]"
 * patternRoute("/files/*rest"); // "/files/[...rest]"
 */
export function patternRoute(pattern: string): string {
  const route = pattern.replace(
    param,
    (_match, name: string | undefined, modifier: string, splat) => {
      if (name === undefined) return `[...${splat || "splat"}]`;
      return modifier === "*" || modifier === "+" ? `[...${name}]` : `[${name}]`;
    },
  );
  return route || "/";
}
