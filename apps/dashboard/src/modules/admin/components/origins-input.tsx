"use client";

import type { ComponentProps } from "react";

import { TagInput } from "@/shared/ui/tag-input";

import { isOrigin, originOf } from "../form";

type Props = Omit<ComponentProps<typeof TagInput>, "normalize" | "isValid">;

export function OriginsInput(props: Props) {
  return <TagInput {...props} normalize={originOf} isValid={isOrigin} />;
}
