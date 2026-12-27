"use client";

import { useRef, useState } from "react";

import { DesktopIcon, MoonIcon, SunIcon } from "@/shared/ui/icons";
import { useDismiss } from "@/shared/ui/use-dismiss";

import { palettes } from "../palettes";
import type { PaletteID } from "../palettes";
import { setPalette, setThemeMode, usePalette, useThemeMode } from "../theme-state";
import type { ThemeMode } from "../theme-state";

const modes = [
  { id: "system", name: "System", Icon: DesktopIcon },
  { id: "light", name: "Light", Icon: SunIcon },
  { id: "dark", name: "Dark", Icon: MoonIcon },
] as const satisfies readonly { id: ThemeMode; name: string; Icon: typeof SunIcon }[];

function Preview({ palette }: { palette: PaletteID }) {
  return (
    <span
      aria-hidden="true"
      data-palette={palette}
      className="atmosphere flex h-14 overflow-hidden rounded-md border border-line"
    >
      <span className="flex w-1/4 flex-col gap-1 border-r border-line bg-surface p-1">
        <span className="h-1 rounded-full bg-accent" />
        <span className="h-1 rounded-full bg-line" />
        <span className="h-1 rounded-full bg-line" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col justify-between p-1">
        <span className="rounded-sm border border-line bg-surface p-0.5">
          <svg viewBox="0 0 60 22" preserveAspectRatio="none" className="h-6 w-full">
            <path
              d="M0 18 L12 13 L22 16 L34 7 L46 10 L60 3 L60 22 L0 22 Z"
              className="fill-(--series-1) opacity-20"
            />
            <path
              d="M0 18 L12 13 L22 16 L34 7 L46 10 L60 3"
              vectorEffect="non-scaling-stroke"
              className="fill-none stroke-(--series-1) stroke-[1.5]"
            />
          </svg>
        </span>
        <span className="flex gap-1">
          <span className="size-1.5 rounded-full bg-(--series-1)" />
          <span className="size-1.5 rounded-full bg-(--series-2)" />
          <span className="size-1.5 rounded-full bg-(--series-3)" />
        </span>
      </span>
    </span>
  );
}

export function ThemePicker() {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const mode = useThemeMode();
  const palette = usePalette();

  function close() {
    if (root.current?.contains(document.activeElement)) trigger.current?.focus();
    setOpen(false);
  }

  const root = useDismiss(open, close);

  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        className="theme-toggle"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Appearance"
        title="Appearance"
        onClick={() => setOpen(!open)}
      >
        <span className="size-4 rounded-full bg-[linear-gradient(135deg,var(--accent)_50%,var(--peach)_50%)]" />
      </button>
      {open ? (
        <div
          role="dialog"
          aria-label="Appearance"
          className="popover absolute top-full right-0 z-30 mt-2 grid w-80 max-w-[calc(100vw-2rem)] gap-3 p-3"
        >
          <fieldset className="grid grid-cols-3 gap-1 rounded-lg bg-raised p-1">
            <legend className="sr-only">Mode</legend>
            {modes.map(({ id, name, Icon }) => (
              <label
                key={id}
                className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md text-xs text-muted hover:text-fg has-checked:bg-surface has-checked:text-fg has-focus-visible:text-accent"
              >
                <input
                  type="radio"
                  name="theme-mode"
                  value={id}
                  className="sr-only"
                  checked={mode === id}
                  onChange={() => setThemeMode(id)}
                />
                <Icon className="size-3.5" />
                {name}
              </label>
            ))}
          </fieldset>
          <fieldset className="grid grid-cols-3 gap-2">
            <legend className="sr-only">Theme</legend>
            {palettes.map(({ id, name }) => (
              <label
                key={id}
                className="group grid cursor-pointer gap-1 rounded-lg border border-transparent p-1 text-muted hover:bg-raised has-checked:border-accent has-checked:text-fg has-focus-visible:bg-raised has-focus-visible:text-accent"
              >
                <input
                  type="radio"
                  name="palette"
                  value={id}
                  className="sr-only"
                  checked={palette === id}
                  onChange={() => setPalette(id)}
                />
                <Preview palette={id} />
                <span className="text-center text-xs">{name}</span>
              </label>
            ))}
          </fieldset>
        </div>
      ) : null}
    </div>
  );
}
