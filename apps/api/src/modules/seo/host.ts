import { engineError } from "@spoar/engine";
import type { EngineError } from "@spoar/engine";
import { err, ok } from "@spoar/shared/result";
import type { Result } from "@spoar/shared/result";

const privateSuffixes = [".local", ".localhost", ".internal", ".home.arpa", ".lan"];
// A top-level domain starts with a letter, so an IPv4 address never matches.
const publicName = /^(?:[a-z0-9_-]+\.)+[a-z][a-z0-9-]*$/;

function isPublicHost(host: string) {
  return publicName.test(host) && !privateSuffixes.some((suffix) => host.endsWith(suffix));
}

/**
 * @name siteHost
 * @description The host name of a project's domain, or `VALIDATION_FAILED` when it is not a public
 * one: `localhost`, an IP address and names for local networks are never requested.
 *
 * @example
 * siteHost("https://skriuw.com/"); // ok("skriuw.com")
 * siteHost("127.0.0.1"); // err
 */
export function siteHost(domain: string): Result<string, EngineError> {
  try {
    const host = new URL(domain.includes("://") ? domain : `https://${domain}`).hostname;
    if (isPublicHost(host)) return ok(host);
  } catch {
    return err(engineError("VALIDATION_FAILED", `${domain} is not a domain`));
  }
  return err(engineError("VALIDATION_FAILED", `${domain} is not a public domain`));
}

/**
 * @name bareHost
 * @description A host without a leading `www.`.
 *
 * @example
 * bareHost("www.skriuw.com"); // "skriuw.com"
 */
export function bareHost(host: string) {
  return host.startsWith("www.") ? host.slice(4) : host;
}

/**
 * @name parentHosts
 * @description The host without `www.` and each parent domain above it, down to two labels.
 *
 * @example
 * parentHosts("docs.skriuw.com"); // ["docs.skriuw.com", "skriuw.com"]
 */
export function parentHosts(host: string): string[] {
  const labels = bareHost(host).split(".");
  return labels.slice(0, -1).map((_, index) => labels.slice(index).join("."));
}
