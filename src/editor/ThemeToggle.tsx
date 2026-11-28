import type { ShownTheme } from "../shared/useAppTheme";

/**
 * The small sun/moon button at the right end of the top bar. It shows the theme a click switches TO: a sun while
 * dark, a moon while light.
 */
export function ThemeToggle({ theme, onToggle }: { theme: ShownTheme; onToggle(): void }) {
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  return (
    <button type="button" className="theme-toggle" aria-label={label} title={label} onClick={onToggle}>
      {theme === "dark" ? (
        <svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">
          <circle cx="8" cy="8" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
            <line key={angle} x1="8" y1="1.2" x2="8" y2="2.9" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" transform={`rotate(${angle} 8 8)`} />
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
