import type { RateLimiter } from "@spoar/engine";

import type { LimitRule } from "./rate-limits";

export type LimitBinding = {
  limit: (options: { key: string }) => Promise<{ success: boolean }>;
};

/**
 * @name bindingLimiter
 * @description A `RateLimiter` on a Cloudflare rate limiting binding, which every isolate in a
 * Cloudflare location shares. The binding counts against the limit and period it was declared
 * with, so calls with another limit or period, such as the once-a-minute log of a refused origin,
 * go to the fallback.
 *
 * @example
 * const limiter = bindingLimiter(env.INGEST_LIMIT, rateLimits.ingest, memoryLimiter(clock));
 */
export function bindingLimiter(
  binding: LimitBinding,
  rule: LimitRule,
  fallback: RateLimiter,
): RateLimiter {
  return {
    hit: async (key, limit, windowSeconds) => {
      if (limit !== rule.limit || windowSeconds !== rule.period)
        return fallback.hit(key, limit, windowSeconds);
      const { success } = await binding.limit({ key });
      return {
        allowed: success,
        hits: success ? 1 : limit + 1,
        retryAfterSeconds: success ? 0 : windowSeconds,
      };
    },
  };
}
