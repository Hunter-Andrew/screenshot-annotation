import { type Bindings, keyLabel } from "../shared/shortcutRegistry";
import { formatCombo } from "../settings/hotkey";
import { ToolIcon } from "./toolIcons";
import type { Tool } from "./tools";
import { PanelToggle, useCollapseVariant } from "./prototype/collapse.prototype"; // PROTOTYPE

interface Props {
  tools: readonly Tool[];
  active: string;
  disabled: boolean;
  bindings: Bindings;
  onPick(tool: string): void;
  /** The global laser pointer's toggle at the bottom (not a tool): pressed while on; the tooltip names its hotkey. */
  laserPointer?: { on: boolean; hotkey: string | null; onToggle(): void };
  /** Collapsed to icons only (names and keys hidden, still in each button's tooltip); the button at the top toggles it. */
  collapsed?: boolean;
  onToggleCollapsed?(): void;
}

/** The tool column (left): each tool's icon, name and shortcut key. */
export function ToolColumn({
  tools,
  active,
  disabled,
  bindings,
  onPick,
  laserPointer,
  collapsed = false,
  onToggleCollapsed,
}: Props) {
  const toggleLabel = collapsed ? "Expand Tools" : "Collapse Tools";
  const proto = useCollapseVariant(); // PROTOTYPE: `?collapse=` swaps the toggle below
  return (
    <nav className="tools" aria-label="Tools" data-collapsed={collapsed}>
      {proto && proto !== "now" ? (
        onToggleCollapsed ? <PanelToggle variant={proto} panel="tools" collapsed={collapsed} onToggle={onToggleCollapsed} /> : null
      ) : onToggleCollapsed ? (
        <button type="button" className="tools-chevron" aria-label={toggleLabel} title={toggleLabel} aria-expanded={!collapsed} onClick={onToggleCollapsed}>
          {collapsed ? "▸" : "◂"}
        </button>
      ) : null}
      {tools.map((tool) => {
        const name = `${tool.label} (${keyLabel(tool.shortcutAction, bindings)})`;
        return (
          <button
            key={tool.id}
            type="button"
            className="tool"
            aria-pressed={tool.id === active}
            aria-label={name}
            title={name}
            disabled={disabled}
            onClick={() => onPick(tool.id)}
          >
            <ToolIcon id={tool.id} />
            {collapsed ? null : <span className="tool-label">{tool.label}</span>}
            {collapsed ? null : <kbd>{keyLabel(tool.shortcutAction, bindings)}</kbd>}
          </button>
        );
      })}
      {laserPointer ? (
        <button
          type="button"
          className="laser-pointer-toggle"
          aria-pressed={laserPointer.on}
          aria-label="Laser Pointer"
          title={
            laserPointer.hotkey
              ? `Laser Pointer (${formatCombo(laserPointer.hotkey)})`
              : "Laser Pointer"
          }
          onClick={laserPointer.onToggle}
        >
          <span className="tool-icon" aria-hidden="true">
            ●
          </span>
          {collapsed ? null : <span className="tool-label">Laser Pointer</span>}
          {!collapsed && laserPointer.hotkey ? <kbd>{formatCombo(laserPointer.hotkey)}</kbd> : null}
        </button>
      ) : null}
    </nav>
  );
}
