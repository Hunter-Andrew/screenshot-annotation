/** Which panel a collapse toggle belongs to: the tool column (left) or the Library Strip (bottom). */
export type Panel = "tools" | "library";

/**
 * The panel-layout icon on a panel's collapse toggle: a window outline with the panel's region drawn in, filled while
 * the panel is open. The tool column and the Library Strip use the same icon, pointing at their own side.
 */
export function PanelIcon({ panel, open }: { panel: Panel; open: boolean }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" className="panel-icon">
      <rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.3" />
      {panel === "tools" ? (
        <>
          <line x1="6" y1="2.5" x2="6" y2="13.5" stroke="currentColor" strokeWidth="1.3" />
          {open && <rect className="panel-icon-fill" x="2.2" y="3.2" width="3.2" height="9.6" rx="1" />}
        </>
      ) : (
        <>
          <line x1="1.5" y1="9.5" x2="14.5" y2="9.5" stroke="currentColor" strokeWidth="1.3" />
          {open && <rect className="panel-icon-fill" x="2.2" y="10.1" width="11.6" height="2.7" rx="1" />}
        </>
      )}
    </svg>
  );
}

/** A panel's small header: its name and the collapse toggle (the panel icon). `extra` follows the name (e.g. a count). */
export function PanelHeader({ panel, name, extra, collapsed, onToggle }: { panel: Panel; name: string; extra?: string; collapsed: boolean; onToggle(): void }) {
  const label = `${collapsed ? "Expand" : "Collapse"} ${panel === "tools" ? "Tools" : "Library Strip"}`;
  return (
    <div className={`panel-header panel-header-${panel}`}>
      <span className="panel-header-name">
        {name}
        {extra ? <span className="panel-header-extra"> · {extra}</span> : null}
      </span>
      <button type="button" className="panel-toggle" aria-label={label} title={label} aria-expanded={!collapsed} onClick={onToggle}>
        <PanelIcon panel={panel} open={!collapsed} />
      </button>
    </div>
  );
}
