import type { Nullable } from "@spoar/shared/semantic";

import { readEnv } from "./config";

type Environment = { [name: string]: string | undefined };

const order = [
  "NEXT_PUBLIC_SPOAR_RELEASE",
  "SPOAR_RELEASE",
  "NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA",
  "VERCEL_GIT_COMMIT_SHA",
  "CF_PAGES_COMMIT_SHA",
  "WORKERS_CI_COMMIT_SHA",
  "GITHUB_SHA",
];

// A full git commit SHA: exactly 40 hexadecimal characters.
const fullSha = /^[0-9a-f]{40}$/i;

/**
 * @name releaseFromEnvironment
 * @description The release from build variables, in the order of decision 48:
 * `NEXT_PUBLIC_SPOAR_RELEASE`, `SPOAR_RELEASE`, `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`,
 * `VERCEL_GIT_COMMIT_SHA`, `CF_PAGES_COMMIT_SHA`, `WORKERS_CI_COMMIT_SHA` and `GITHUB_SHA`. Empty
 * values are skipped, a 40-character hex SHA is shortened to its first 7 characters, and null
 * means none is set.
 *
 * @example
 * releaseFromEnvironment({ GITHUB_SHA: "4f9c2e1d7a3b5c6d8e9f0a1b2c3d4e5f6a7b8c9d" }); // "4f9c2e1"
 */
export function releaseFromEnvironment(env: Environment): Nullable<string> {
  for (const name of order) {
    const release = shorten(env[name]);
    if (release) return release;
  }
  return null;
}

function shorten(value: string | undefined): Nullable<string> {
  const trimmed = value?.trim();
  if (!trimmed) return null;
  return fullSha.test(trimmed) ? trimmed.slice(0, 7) : trimmed;
}

/**
 * @name serverRelease
 * @description The release from every build variable of decision 48, each read with a literal
 * `process.env` access, for server code where the whole environment is available.
 *
 * @example
 * serverRelease(); // "4f9c2e1" on a Vercel deployment
 */
export function serverRelease(): Nullable<string> {
  return releaseFromEnvironment({
    NEXT_PUBLIC_SPOAR_RELEASE: readEnv(() => process.env.NEXT_PUBLIC_SPOAR_RELEASE),
    SPOAR_RELEASE: readEnv(() => process.env.SPOAR_RELEASE),
    NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA: readEnv(() => process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA),
    VERCEL_GIT_COMMIT_SHA: readEnv(() => process.env.VERCEL_GIT_COMMIT_SHA),
    CF_PAGES_COMMIT_SHA: readEnv(() => process.env.CF_PAGES_COMMIT_SHA),
    WORKERS_CI_COMMIT_SHA: readEnv(() => process.env.WORKERS_CI_COMMIT_SHA),
    GITHUB_SHA: readEnv(() => process.env.GITHUB_SHA),
  });
}

/**
 * @name browserRelease
 * @description The release from the two build variables Next.js inlines into client bundles,
 * `NEXT_PUBLIC_SPOAR_RELEASE` and `NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA`, each read with a literal
 * `process.env` access so the bundler replaces it.
 *
 * @example
 * browserRelease(); // "4f9c2e1"
 */
export function browserRelease(): Nullable<string> {
  return shorten(
    readEnv(
      () => process.env.NEXT_PUBLIC_SPOAR_RELEASE || process.env.NEXT_PUBLIC_VERCEL_GIT_COMMIT_SHA,
    ),
  );
}
