"use client";

import { SignInLink } from "@/modules/session/components/sign-in-link";
import { SignOutButton } from "@/modules/session/components/sign-out-button";
import { useSessionRead } from "@/modules/session/use-session";
import { ThemeToggle } from "@/modules/shell/components/theme-toggle";
import { AlertIcon } from "@/shared/ui/icons";

function Account() {
  const { known, session, failed } = useSessionRead();
  if (!known) return <div className="skeleton h-4 w-16" />;
  if (failed) {
    return (
      <span
        className="flex items-center gap-1.5 text-xs text-muted"
        title={`${failed.code}: ${failed.message}`}
      >
        <AlertIcon className="size-3.5 text-err" />
        Can't reach the API
      </span>
    );
  }
  if (!session.user) return <SignInLink className="text-sm text-fg hover:underline" />;
  return (
    <>
      <span className="text-xs text-muted">
        {session.user.login} · {session.role}
      </span>
      <SignOutButton />
    </>
  );
}

export function TopBar() {
  return (
    <header className="top-bar">
      <div className="ml-auto flex items-center gap-3">
        <ThemeToggle />
        <Account />
      </div>
    </header>
  );
}
