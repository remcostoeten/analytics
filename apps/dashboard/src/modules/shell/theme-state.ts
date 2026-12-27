"use client";

import { noop } from "@spoar/shared/noop";
import type { Nullable } from "@spoar/shared/semantic";
import { useSyncExternalStore } from "react";

import { defaultPalette, palettes } from "./palettes";
import type { PaletteID } from "./palettes";
import {
  paletteAttribute,
  paletteStorageKey,
  themeAttribute,
  themeStorageKey,
} from "./theme-bootstrap";

export type Theme = "light" | "dark";
export type ThemeMode = Theme | "system";

const listeners = new Set<() => void>();
function systemDark() {
  return matchMedia("(prefers-color-scheme: dark)");
}

function stored(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    noop();
  }
}

function storedTheme(): Nullable<Theme> {
  const theme = stored(themeStorageKey);
  return theme === "light" || theme === "dark" ? theme : null;
}

function toPalette(value: Nullable<string>): PaletteID {
  return palettes.find((palette) => palette.id === value)?.id ?? defaultPalette;
}

function systemTheme(): Theme {
  return systemDark().matches ? "dark" : "light";
}

function readMode(): ThemeMode {
  return storedTheme() ?? "system";
}

function serverMode(): ThemeMode {
  return "system";
}

function readPalette() {
  return toPalette(document.documentElement.getAttribute(paletteAttribute));
}

function serverPalette() {
  return defaultPalette;
}

function notify() {
  listeners.forEach((listener) => listener());
}

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  root.classList.remove("light", "dark");
  root.classList.add(theme);
  root.setAttribute(themeAttribute, theme);
  root.style.colorScheme = theme;
  notify();
}

function applyPalette(palette: PaletteID) {
  document.documentElement.setAttribute(paletteAttribute, palette);
  notify();
}

function crossfade(change: () => void) {
  if ("startViewTransition" in document) document.startViewTransition(change);
  else change();
}

function followSystem() {
  if (storedTheme()) return;
  applyTheme(systemTheme());
}

function followOtherTabs(event: StorageEvent) {
  if (event.key === null || event.key === themeStorageKey) {
    applyTheme(storedTheme() ?? systemTheme());
  }
  if (event.key === null || event.key === paletteStorageKey) {
    applyPalette(toPalette(stored(paletteStorageKey)));
  }
}

function subscribe(listener: () => void) {
  if (listeners.size === 0) {
    systemDark().addEventListener("change", followSystem);
    window.addEventListener("storage", followOtherTabs);
  }
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size > 0) return;
    systemDark().removeEventListener("change", followSystem);
    window.removeEventListener("storage", followOtherTabs);
  };
}

/**
 * @name setThemeMode
 * @description Switches the console to light, dark or the operating system setting and remembers
 * the choice under the `theme` localStorage key the docs site also uses, so both apps on the origin
 * share one preference. Notifies every mounted `useThemeMode` subscriber.
 *
 * @example
 * setThemeMode("system");
 */
export function setThemeMode(mode: ThemeMode) {
  remember(themeStorageKey, mode);
  crossfade(() => applyTheme(mode === "system" ? systemTheme() : mode));
}

/**
 * @name setPalette
 * @description Recolours the console with one of the themes in `palettes`, in both light and dark,
 * and remembers it under the `palette` localStorage key.
 *
 * @example
 * setPalette("moss");
 */
export function setPalette(palette: PaletteID) {
  remember(paletteStorageKey, palette);
  crossfade(() => applyPalette(palette));
}

export function useThemeMode() {
  return useSyncExternalStore(subscribe, readMode, serverMode);
}

export function usePalette() {
  return useSyncExternalStore(subscribe, readPalette, serverPalette);
}
