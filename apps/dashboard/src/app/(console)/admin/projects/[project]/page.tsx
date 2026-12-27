import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { ProjectID } from "@spoar/shared/semantic";

import { ConnectionStatus } from "@/modules/admin/components/connection-status";
import { KeyCheck } from "@/modules/admin/components/key-check";
import { DeleteProjectPanel } from "@/modules/admin/components/delete-project-panel";
import { KeysPanel } from "@/modules/admin/components/keys-panel";
import { ProjectSettingsForm } from "@/modules/admin/components/project-settings-form";
import { readProject, readReplaySupport } from "@/modules/admin/reads";
import { AccessNotice } from "@/modules/session/components/access-notice";
import { ServerReadFailure } from "@/modules/session/components/read-failure";
import { readAccess } from "@/modules/session/session";
import { ConnectionSkeleton } from "@/modules/shell/components/skeletons";
import { serverClient } from "@/shared/api/server-client";
import { Heading } from "@/shared/ui/heading";
import { ShareLinks } from "@/modules/admin/components/share-links";
import { Tip } from "@/shared/ui/tip";

type Props = { params: Promise<{ project: ProjectID }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { project } = await params;
  return { title: decodeURIComponent(project) };
}

async function Connection({ project }: { project: ProjectID }) {
  const api = await serverClient();
  const overview = await api.project(project).overview();
  return overview.ok ? (
    <ConnectionStatus ingest={overview.value.ingest.last24h} />
  ) : (
    <ServerReadFailure error={overview.error} what="the connection status" layout="inline" />
  );
}

async function KeyCheckSection({ project }: { project: ProjectID }) {
  const api = await serverClient();
  const status = await api.projects.keyStatus(project);
  return status.ok ? (
    <KeyCheck project={project} status={status.value.data} />
  ) : (
    <ServerReadFailure error={status.error} what="the key check" layout="inline" />
  );
}

export default async function Page({ params }: Props) {
  const { project: id } = await params;
  const access = await readAccess();
  if (access.state !== "admin") {
    return <AccessNotice access={access} from={`/admin/projects/${id}`} />;
  }
  const found = await readProject(decodeURIComponent(id));
  if (!found.ok) {
    if (found.error.code === "NOT_FOUND") notFound();
    return <ServerReadFailure error={found.error} what="this project" />;
  }
  const project = found.value;
  if (!("publicKey" in project)) notFound();
  return (
    <>
      <Heading title={project.name} meta={project.id} />
      <div className="grid gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="grid content-start gap-4">
          <h2 className="caps text-muted flex items-center gap-1.5">
            Settings
            <Tip label="About settings">
              Choose who can see this project's numbers, which sites may send data and how long it
              is kept.
            </Tip>
          </h2>
          <ProjectSettingsForm project={project} canReplay={await readReplaySupport()} />
        </section>
        <section className="grid content-start gap-4">
          <h2 className="caps text-muted flex items-center gap-1.5">
            Connection
            <Tip label="About the connection">
              Shows whether your site is successfully sending visits to this project right now.
            </Tip>
          </h2>
          <Suspense fallback={<ConnectionSkeleton />}>
            <Connection project={project.id} />
          </Suspense>
          <h2 className="caps text-muted flex items-center gap-1.5">
            Keys
            <Tip label="About keys">
              Keys prove that data really comes from your site. You need them once to connect it.
            </Tip>
          </h2>
          <Suspense fallback={<ConnectionSkeleton />}>
            <KeyCheckSection project={project.id} />
          </Suspense>
          <KeysPanel project={project.id} publicKey={project.publicKey} usage={project.keyUsage} />
          <h2 className="caps text-muted flex items-center gap-1.5">
            Share links
            <Tip label="About share links">
              Anyone with the link sees this project's totals and charts without signing in. No
              visitor or event details.
            </Tip>
          </h2>
          <ShareLinks project={project.id} />
          {access.session.role === "owner" ? (
            <DeleteProjectPanel project={project.id} name={project.name} />
          ) : null}
        </section>
      </div>
    </>
  );
}
