import type { ComponentProps } from "react";

import { AuthFrame } from "./auth-frame";

type Props = ComponentProps<typeof AuthFrame>;

export function StatusPage({ eyebrow, title, description, children }: Props) {
  return (
    <AuthFrame
      eyebrow={eyebrow}
      title={title}
      description={<div className="text-sm text-muted">{description}</div>}
    >
      <div className="flex flex-wrap justify-center gap-2">{children}</div>
    </AuthFrame>
  );
}
