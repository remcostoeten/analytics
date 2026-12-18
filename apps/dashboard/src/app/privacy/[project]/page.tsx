import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { ProjectID } from "@spoar/shared/semantic";

import { PrivacyDocument } from "@/modules/privacy/components/privacy-document";
import { readPrivacy } from "@/modules/privacy/reads";

type Props = { params: Promise<{ project: ProjectID }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { project } = await params;
  const read = await readPrivacy(decodeURIComponent(project));
  if (read.state !== "found") return { title: "Privacy" };
  return {
    title: { absolute: `Privacy at ${read.page.project.domain}` },
    description: `What the analytics on ${read.page.project.name} collect and keep.`,
    robots: { index: true, follow: true },
  };
}

async function Facts({ params }: Props) {
  const { project } = await params;
  const read = await readPrivacy(decodeURIComponent(project));
  if (read.state === "missing") notFound();
  if (read.state === "failed") {
    return <p className="text-err text-sm">Could not load this privacy page: {read.message}</p>;
  }
  return <PrivacyDocument page={read.page} markdown={read.markdown} />;
}

export default function Page({ params }: Props) {
  return (
    <main className="mx-auto w-full max-w-2xl px-4 py-12 sm:py-16 print:max-w-none print:bg-white print:p-0 print:text-black">
      <Suspense
        fallback={
          <div className="grid gap-4" aria-busy="true">
            <div className="skeleton h-4 w-16" />
            <div className="skeleton h-9 w-2/3" />
            <div className="skeleton h-4 w-full" />
          </div>
        }
      >
        <Facts params={params} />
      </Suspense>
    </main>
  );
}
