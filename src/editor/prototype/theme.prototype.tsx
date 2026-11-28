// PROTOTYPE (throwaway): a light/dark toggle in the top-right corner, and a re-think of which colour does which job.
// Round 1 (`?palette=`) compared light palettes; Andrew kept today's colours but wants the roles re-assigned:
//   dark:  green = important actions (top bar); purple = selections (style-panel toggles too) and checkboxes/sliders.
//   light: the two swap: purple = important actions; pale mint = selections; checkboxes/sliders stay purple.
// Variants on the existing editor route via `?roles=`; flip the theme with the sun/moon button.
// Round 3: Andrew took `swap` (with Fit staying green in dark) and wants the purple buttons restyled: translucent in
// dark (`?dark=`, the Style panel toggles), glassier with a fade to white in light (`?light=`, the top-bar actions).
import { useEffect, useState } from "react";
import { useVariant } from "./useVariant";
import type { VariantInfo } from "./PrototypeSwitcher";
import "./theme.prototype.css";

export const ROLE_VARIANTS: VariantInfo[] = [
  { key: "now", name: "Today's colours" },
  { key: "swap", name: "Roles swapped, as asked" },
  { key: "swap-lib", name: "…and Library selection is a selection too" },
];

// Round 4: dark is settled on Tool Tint (one variant, to confirm); light gets four darker gradient-to-white options.
export const DARK_BUTTON_VARIANTS: VariantInfo[] = [{ key: "tint", name: "Tool Tint, tool column matched (confirm)" }];

export const LIGHT_BUTTON_VARIANTS: VariantInfo[] = [
  { key: "deeper", name: "Deeper Lilac (Lilac Fade, darker)" },
  { key: "twilight", name: "Twilight (deep purple up to white)" },
  { key: "rim", name: "Glass Rim (soft sheen + white rim)" },
  { key: "halo", name: "Halo (glow from the top-left corner)" },
];

type Theme = "light" | "dark";

export function useRolesVariant() {
  return useVariant("roles");
}

/** Applies the theme and palette to <html> so theme.css's variables (and the prototype overrides) follow. */
export function useProtoTheme(palette: string | null) {
  const darkBtn = useVariant("dark");
  const lightBtn = useVariant("light");
  const [theme, setTheme] = useState<Theme>(() => (window.matchMedia?.("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
  useEffect(() => {
    const root = document.documentElement;
    if (palette === null) {
      delete root.dataset.theme;
      delete root.dataset.roles;
      return;
    }
    root.dataset.theme = theme;
    root.dataset.roles = palette;
    root.dataset.darkBtn = darkBtn ?? "";
    root.dataset.lightBtn = lightBtn ?? "";
  }, [theme, palette, darkBtn, lightBtn]);
  return { theme, toggle: () => setTheme((t) => (t === "dark" ? "light" : "dark")) };
}

/** The small sun/moon button: shows the theme you would switch TO (a sun in dark mode, a moon in light). */
export function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle(): void }) {
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" className="icon proto-theme-toggle" aria-label={label} title={label} onClick={onToggle}>
      {theme === "dark" ? (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((a) => (
            <line key={a} x1="8" y1="1.2" x2="8" y2="2.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" transform={`rotate(${a} 8 8)`} />
          ))}
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <path d="M13.2 10.1A5.6 5.6 0 0 1 5.9 2.8a5.6 5.6 0 1 0 7.3 7.3Z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      )}
    </button>
  );
}
