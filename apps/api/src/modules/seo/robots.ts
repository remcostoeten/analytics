export type RobotsRules = { allows: (path: string) => boolean; sitemaps: string[] };

type Rule = { allow: boolean; pattern: string };

type Group = { agents: string[]; rules: Rule[] };

function readLine(line: string) {
  const text = line.split("#")[0] ?? "";
  const colon = text.indexOf(":");
  if (colon < 0) return null;
  return { field: text.slice(0, colon).trim().toLowerCase(), value: text.slice(colon + 1).trim() };
}

function matches(pattern: string, path: string) {
  const anchored = pattern.endsWith("$");
  const [first = "", ...rest] = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(first)) return false;
  let position = first.length;
  for (const [index, part] of rest.entries()) {
    if (anchored && index === rest.length - 1) {
      return path.length - part.length >= position && path.endsWith(part);
    }
    const found = path.indexOf(part, position);
    if (found < 0) return false;
    position = found + part.length;
  }
  return !anchored || position === path.length;
}

/**
 * @name parseRobots
 * @description Reads a robots.txt the way Googlebot does: its own group when there is one,
 * otherwise `*`; the longest matching rule wins, and `Allow` wins a tie. Also lists the sitemaps.
 *
 * @example
 * parseRobots("User-agent: *\nDisallow: /admin").allows("/admin/users"); // false
 */
export function parseRobots(text: string): RobotsRules {
  const groups: Group[] = [];
  const sitemaps: string[] = [];
  let group: Group | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = readLine(raw);
    if (!line) continue;
    if (line.field === "sitemap" && line.value) sitemaps.push(line.value);
    if (line.field === "user-agent") {
      if (!group || group.rules.length > 0) {
        group = { agents: [], rules: [] };
        groups.push(group);
      }
      group.agents.push(line.value.toLowerCase());
    }
    if (group && (line.field === "allow" || line.field === "disallow")) {
      group.rules.push({ allow: line.field === "allow", pattern: line.value });
    }
  }
  const named = groups.filter((entry) => entry.agents.includes("googlebot"));
  const chosen = named.length > 0 ? named : groups.filter((entry) => entry.agents.includes("*"));
  const rules = chosen.flatMap((entry) => entry.rules).filter((rule) => rule.pattern !== "");

  function allows(path: string) {
    let best: Rule | null = null;
    for (const rule of rules) {
      if (!matches(rule.pattern, path)) continue;
      const longer = !best || rule.pattern.length > best.pattern.length;
      const tie = best !== null && rule.pattern.length === best.pattern.length && rule.allow;
      if (longer || tie) best = rule;
    }
    return best?.allow ?? true;
  }

  return { allows, sitemaps };
}
