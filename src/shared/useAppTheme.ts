import { useEffect, useState } from "react";
import type { PlatformBridge } from "../platform/bridge";
import type { AppTheme } from "./imageSettings";

/** The theme a window actually shows. */
export type ShownTheme = "dark" | "light";

const SYSTEM_DARK = "(prefers-color-scheme: dark)";

/** Whether Windows (the system) is in dark mode; false where the page cannot tell (tests). */
export function systemIsDark(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(SYSTEM_DARK).matches;
}

/** The theme shown for a setting: "system" follows Windows. */
export function shownTheme(setting: AppTheme, systemDark: boolean): ShownTheme {
  return setting === "system" ? (systemDark ? "dark" : "light") : setting;
}

/** Colours this window: theme.css keys the dark palette on `<html data-theme="dark">`. */
export function applyTheme(theme: ShownTheme): void {
  document.documentElement.dataset.theme = theme;
}

/** Follows Windows' light/dark mode as it changes. */
export function useSystemDark(): boolean {
  const [dark, setDark] = useState(systemIsDark);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const query = window.matchMedia(SYSTEM_DARK);
    const onChange = () => setDark(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);
  return dark;
}

/**
 * Keeps this window in the App theme: reads the setting, hears every change to it (from the editor's sun/moon
 * button in any window) and follows Windows while it is "system". Every window's root calls this once.
 */
export function useAppTheme(bridge: PlatformBridge): ShownTheme {
  const [setting, setSetting] = useState<AppTheme>("system");
  const systemDark = useSystemDark();
  useEffect(() => {
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void bridge.onImageSettings((value) => alive && setSetting(value.appTheme)).then((off) => {
      if (alive) unsubscribe = off;
      else off();
    });
    bridge.getImageSettings().then(
      (value) => alive && setSetting(value.appTheme),
      () => {},
    );
    return () => {
      alive = false;
      unsubscribe?.();
    };
  }, [bridge]);
  const theme = shownTheme(setting, systemDark);
  useEffect(() => applyTheme(theme), [theme]);
  return theme;
}
