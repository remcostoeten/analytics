import { redirect } from "next/navigation";

import { basePath } from "@/shared/config/site";
import { AlertIcon } from "@/shared/ui/icons";

import type { Access } from "../session";

type Props = { access: Exclude<Access, { state: "admin" }>; from: string };

export function AccessNotice({ access, from }: Props) {
  if (access.state === "signed-out") redirect(`/sign-in?next=${encodeURIComponent(from)}`);
  if (access.state === "unavailable") {
    return (
      <section className="card grid max-w-xl justify-items-start gap-3 p-5">
        <span className="grid size-9 place-items-center rounded-full bg-err/10 text-err">
          <AlertIcon className="size-4" />
        </span>
        <div className="grid gap-1">
          <h1 className="text-base font-medium">Couldn't check your session</h1>
          <p className="text-muted text-sm">
            The API didn't answer, so this page can't tell who you are. You're still signed in.
          </p>
        </div>
        <a href={`${basePath}${from}`} className="ghost-button">
          Try again
        </a>
        <details className="text-muted text-xs">
          <summary className="hover:text-fg focus-visible:text-fg cursor-pointer list-none select-none">
            Details
          </summary>
          <code className="bg-fg/5 text-fg mt-2 block rounded-md p-3 font-mono break-words">
            {access.message}
          </code>
        </details>
      </section>
    );
  }
  const { user, role } = access.session;
  return (
    <section className="card grid max-w-xl gap-3 p-5">
      <h1 className="text-base font-medium">No access</h1>
      <p className="text-muted text-sm">
        Signed in as <b className="text-fg">{user?.login}</b> with the role{" "}
        <code className="font-mono">{role}</code>. Creating projects and reading keys needs the
        owner or an admin.
      </p>
    </section>
  );
}
