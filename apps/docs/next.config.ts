import { execSync } from "node:child_process";
import { createMDX } from "fumadocs-mdx/next";
import type { NextConfig } from "next";

const withMDX = createMDX();

const dashboard = (
  process.env.DASHBOARD_URL ?? "https://dashboard.analytics.remcostoeten.nl"
).replace(/\/+$/, "");

function releaseName() {
  const commit = process.env.VERCEL_GIT_COMMIT_SHA;
  if (commit) return commit.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD").toString().trim();
  } catch {
    return "";
  }
}

const config: NextConfig = {
  env: {
    NEXT_PUBLIC_SPOAR_RELEASE: process.env.NEXT_PUBLIC_SPOAR_RELEASE ?? releaseName(),
  },
  reactStrictMode: true,
  cacheComponents: true,
  reactCompiler: true,
  partialPrefetching: true,
  experimental: {
    inlineCss: true,
    cachedNavigations: true,
  },
  async rewrites() {
    return {
      beforeFiles: [
        { source: "/dashboard", destination: `${dashboard}/dashboard` },
        { source: "/dashboard/:path*", destination: `${dashboard}/dashboard/:path*` },
      ],
      afterFiles: [{ source: "/docs/:path*.md", destination: "/llms.mdx/docs/:path*" }],
      fallback: [],
    };
  },
  async redirects() {
    return [{ source: "/docs/changelog", destination: "/changelog", permanent: true }];
  },
};

export default withMDX(config);
