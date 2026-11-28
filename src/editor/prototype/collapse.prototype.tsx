// PROTOTYPE (throwaway): alternatives to the two collapse/expand buttons (tool column and Library Strip).
// Plan: four variants on the existing editor route, switchable via `?collapse=`. Every variant treats both panels the
// same way. Remove this file, its CSS and the hooks in ToolColumn/LibraryStrip/Editor once a variant wins.
import { useVariant } from "./useVariant";
import type { VariantInfo } from "./PrototypeSwitcher";
import "./collapse.prototype.css";

// Round 1 tried rail / header / topbar; Andrew picked "header", with the Library header moved to the strip's right,
// above All Captures. Round 2 confirms that design against today's buttons.
export const COLLAPSE_VARIANTS: VariantInfo[] = [
  { key: "now", name: "Today (for comparison)" },
  { key: "header", name: "Header + panel icon (Library on the right)" },
];

export type Panel = "tools" | "library";

export function useCollapseVariant() {
  return useVariant("collapse");
}

/** A panel-layout icon: a window outline with the panel's region filled while it is shown. */
export function PanelIcon({ panel, shown }: { panel: Panel; shown: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="proto-panel-icon">
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      {panel === "tools" ? (
        <>
          <line x1="6" y1="2.5" x2="6" y2="13.5" stroke="currentColor" strokeWidth="1.3" />
          {shown && <rect x="2.2" y="3.2" width="3.2" height="9.6" rx="1" fill="currentColor" className="proto-panel-fill" />}
        </>
      ) : (
        <>
          <line x1="1.5" y1="9.5" x2="14.5" y2="9.5" stroke="currentColor" strokeWidth="1.3" />
          {shown && <rect x="2.2" y="10.1" width="11.6" height="2.7" rx="1" fill="currentColor" className="proto-panel-fill" />}
        </>
      )}
    </svg>
  );
}

/** A thin chevron pointing in `dir`. */
export function Chevron({ dir }: { dir: "left" | "right" | "up" | "down" }) {
  const rot = { right: 0, down: 90, left: 180, up: 270 }[dir];
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" style={{ transform: `rotate(${rot}deg)` }}>
      <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/**
 * The panel's own toggle for the active variant, or null when that variant has none in the panel (`now` keeps the
 * existing button, `topbar` moves it to the top bar).
 */
export function PanelToggle({ variant, panel, collapsed, onToggle, count }: { variant: string; panel: Panel; collapsed: boolean; onToggle(): void; count?: number }) {
  const noun = panel === "tools" ? "Tools" : "Library Strip";
  const label = `${collapsed ? "Expand" : "Collapse"} ${noun}`;
  if (variant === "rail") {
    const dir = panel === "tools" ? (collapsed ? "right" : "left") : collapsed ? "up" : "down";
    return (
      <button type="button" className={`proto-rail proto-rail-${panel}`} aria-label={label} title={label} aria-expanded={!collapsed} onClick={onToggle}>
        <span className="proto-rail-grip">
          <Chevron dir={dir} />
        </span>
      </button>
    );
  }
  if (variant === "header") {
    return (
      <div className={`proto-head proto-head-${panel}`}>
        <span className="proto-head-label">
          {panel === "tools" ? "Tools" : "Library"}
          {panel === "library" && count !== undefined && collapsed ? <span className="proto-head-count"> · {count}</span> : null}
        </span>
        <button type="button" className="proto-head-btn" aria-label={label} title={label} aria-expanded={!collapsed} onClick={onToggle}>
          <PanelIcon panel={panel} shown={!collapsed} />
        </button>
      </div>
    );
  }
  return null;
}

/** The `topbar` variant: both toggles together at the right of the top bar, pressed while the panel is shown. */
export function LayoutToggles({ toolsCollapsed, libraryCollapsed, onTools, onLibrary }: { toolsCollapsed: boolean; libraryCollapsed: boolean; onTools(): void; onLibrary(): void }) {
  return (
    <span className="proto-layout" role="group" aria-label="Layout">
      <button type="button" className="proto-layout-btn" aria-pressed={!toolsCollapsed} title={toolsCollapsed ? "Show tool names" : "Icons only"} onClick={onTools}>
        <PanelIcon panel="tools" shown={!toolsCollapsed} />
      </button>
      <button type="button" className="proto-layout-btn" aria-pressed={!libraryCollapsed} title={libraryCollapsed ? "Show Library Strip" : "Hide Library Strip"} onClick={onLibrary}>
        <PanelIcon panel="library" shown={!libraryCollapsed} />
      </button>
    </span>
  );
}
