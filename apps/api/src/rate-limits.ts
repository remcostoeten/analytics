export type LimitName = "ingest" | "reads" | "replay";

export type LimitRule = { limit: number; period: 10 | 60 };

/**
 * @name rateLimits
 * @description The default per-minute limits of ingest, anonymous reads and replay uploads. The
 * Worker's rate limiting bindings are declared with these numbers, so a limit set through the
 * environment only applies where it matches its binding.
 *
 * @example
 * rateLimits.ingest.limit; // 100
 */
export const rateLimits = {
  ingest: { limit: 100, period: 60 },
  reads: { limit: 120, period: 60 },
  replay: { limit: 60, period: 60 },
} as const satisfies { [Name in LimitName]: LimitRule };
