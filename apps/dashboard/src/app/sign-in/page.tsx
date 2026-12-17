import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";

import { returnPath } from "@/modules/session/return-path";
import { SignInButton } from "@/modules/session/components/sign-in-button";
import { AuthFrame } from "@/modules/shell/components/auth-frame";
import { readSession } from "@/modules/session/session";
import { siteUrl } from "@/shared/config/site";

export const metadata: Metadata = { title: "Sign in" };

type Props = { searchParams: Promise<{ error?: string | string[]; next?: string | string[] }> };

async function SignedInRedirect({ searchParams }: Props) {
  const [session, { next }] = await Promise.all([readSession(), searchParams]);
  if (session.user !== null) redirect(returnPath(next) || "/");
  return null;
}

async function SignIn({ searchParams }: Props) {
  const { next } = await searchParams;
  return <SignInButton next={returnPath(next)} />;
}

async function RefusedNotice({ searchParams }: Props) {
  const { error } = await searchParams;
  if (typeof error !== "string") return null;
  return (
    <p
      role="alert"
      className="mb-5 rounded-2xl border border-err/25 bg-err/5 px-4 py-3 font-serif text-sm"
    >
      GitHub sign-in did not go through. Only logins on the allowlist can sign in.{" "}
      <code className="font-mono text-xs text-muted">{error}</code>
    </p>
  );
}

export default function Page({ searchParams }: Props) {
  const docs = siteUrl();

  return (
    <AuthFrame
      eyebrow="Spoar dashboard"
      title="Sign in"
      description={<p className="text-sm text-muted">Manage projects, keys and API tokens.</p>}
    >
      <Suspense fallback={null}>
        <SignedInRedirect searchParams={searchParams} />
        <RefusedNotice searchParams={searchParams} />
      </Suspense>

      <Suspense fallback={<SignInButton next="" />}>
        <SignIn searchParams={searchParams} />
      </Suspense>

      <p className="mt-6 text-center font-serif text-sm text-muted">
        No access yet?{" "}
        <a href={`${docs}/docs/api/auth`} className="text-fg underline hover:no-underline">
          How access works
        </a>
      </p>
    </AuthFrame>
  );
}
