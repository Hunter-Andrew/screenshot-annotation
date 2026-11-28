// The one color control of the Style panel (custom-colors spec): the Saved colors as circles, the + circle,
// and the Selected color bar that opens the ColorPicker. Every color in the panel (Stroke, Fill, Border,
// Font and run color, Text outline) uses it, so they all share the same Saved colors.
//
// - A circle sets the Selected color (`onPick`); the circle equal to it is ringed.
// - Right-click a circle: Replace with selected color, Delete (undoable, through the editor).
// - Drag a circle to reorder (not undoable). Pointer events, not HTML5 drag and drop: in the Windows app the
//   webview's drag and drop belongs to Tauri's file drop handling and never reaches the page.
// - + saves the Selected color when it is not saved yet.
// - The bar opens the picker. It changes the color live; a click outside keeps it, Escape or Cancel puts back
//   the color it opened with. Its edits to the selected Annotation are one undo step.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSavedColors } from "../../shared/savedColors";
import { ColorPicker } from "./ColorPicker";
import { contrastInk } from "./colorMath";
import { useSavedColorsAccess } from "./savedColorsAccess";

export interface ColorFieldProps {
  /** Names the control for assistive tech and tests: "Color", "Fill color", "Text color"... */
  label: string;
  /** The current (Selected) color, `#rrggbb`. */
  color: string;
  /** Called with a normalized `#rrggbb` (a circle is called even when equal). */
  onPick(color: string): void;
  /** Circles are named `${swatchLabel} #rrggbb`; defaults to `label`. */
  swatchLabel?: string;
  /** The characters being styled have different colors: the bar says "mixed". `color` is then only where the picker starts. */
  mixed?: boolean;
}

/** About as wide as the right-click menu: it opens to the left of the pointer when it would not fit to the right. */
const MENU_WIDTH = 230;
/** The picker's width; it may overlap the canvas (aligned to the bar's right edge). */
const PICKER_WIDTH = 248;
/** About the picker's height, to keep it inside the window. */
const PICKER_HEIGHT = 316;
/** How far (CSS px) a press must move before it is a drag and not a click. */
const DRAG_THRESHOLD = 4;

export function ColorField({ label, color, onPick, swatchLabel = label, mixed = false }: ColorFieldProps) {
  const access = useSavedColorsAccess();
  const saved = useSavedColors(access.store);
  const current = color.toLowerCase();
  const isSaved = saved.some((c) => c.color === current);

  const root = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLButtonElement>(null);
  /** While the picker is open: the color it opened with (what Cancel puts back) and where it shows. */
  const [picking, setPicking] = useState<{ original: string; position: React.CSSProperties } | null>(null);
  const [menu, setMenu] = useState<{ id: number; x: number; y: number } | null>(null);
  /** A circle being dragged, and where it would land. */
  const [drag, setDrag] = useState<{ id: number; to: number } | null>(null);
  /** A drag just ended: the click that follows the release must not also pick the color. */
  const dragEnded = useRef(false);

  /** Follow a press on circle `id` (shown at `index`): past the threshold it drags; the release moves it. */
  const pressCircle = (e: React.PointerEvent, id: number, index: number) => {
    if (e.button !== 0) return;
    const start = { x: e.clientX, y: e.clientY };
    let to: number | null = null;
    const slotAt = (x: number, y: number) => {
      const hit = document.elementFromPoint?.(x, y)?.closest<HTMLElement>("[data-slot]");
      return hit && root.current?.contains(hit) ? Number(hit.dataset.slot) : null;
    };
    const move = (ev: PointerEvent) => {
      if (to === null && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < DRAG_THRESHOLD) return;
      to = slotAt(ev.clientX, ev.clientY) ?? to ?? index;
      setDrag({ id, to });
    };
    const stop = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (to !== null) {
        dragEnded.current = true;
        setTimeout(() => (dragEnded.current = false), 0);
        if (commit) access.store.move(id, to);
      }
      setDrag(null);
    };
    const up = () => stop(true);
    const cancel = () => stop(false);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  // The latest values, for the window listeners below.
  const latest = useRef({ picking, current, onPick, access });
  latest.current = { picking, current, onPick, access };

  const closePicker = (keep: boolean) => {
    const { picking: open, current: now, onPick: pick, access: env } = latest.current;
    if (!open) return;
    // Cancel: the selected Annotation's edits are taken back as a whole (a mixed text selection too); a tool's
    // color is simply picked back.
    const revertedImage = env.endPicker(!keep);
    if (!keep && !revertedImage && now !== open.original) pick(open.original);
    setPicking(null);
  };
  const closePickerRef = useRef(closePicker);
  closePickerRef.current = closePicker;

  const openPicker = () => {
    const box = bar.current!.getBoundingClientRect();
    // Below the bar if it fits, else above it, else as low as the window allows (it then covers the bar).
    const top =
      box.bottom + 6 + PICKER_HEIGHT <= window.innerHeight
        ? box.bottom + 6
        : box.top - 6 - PICKER_HEIGHT >= 0
          ? box.top - 6 - PICKER_HEIGHT
          : Math.max(4, window.innerHeight - PICKER_HEIGHT - 4);
    const position: React.CSSProperties = { position: "fixed", width: PICKER_WIDTH, left: Math.max(4, box.right - PICKER_WIDTH), top };
    access.beginPicker();
    setMenu(null);
    setPicking({ original: current, position });
  };

  // The picker and the menu close on a press outside them (the picker keeps its color) and on Escape (the
  // picker puts it back). Escape is taken before the editor sees it, so it does not also deselect.
  const open = picking !== null || menu !== null;
  useEffect(() => {
    if (!open) return;
    const press = (e: PointerEvent) => {
      if (root.current?.contains(e.target as Node)) return;
      setMenu(null);
      closePickerRef.current(true);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setMenu(null);
      closePickerRef.current(false);
    };
    window.addEventListener("pointerdown", press, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", press, true);
      window.removeEventListener("keydown", key, true);
    };
  }, [open]);
  // The field going away (another tool, the Annotation deselected) keeps what the picker did.
  useEffect(() => () => closePickerRef.current(true), []);

  // The menu stays inside the window.
  const menuRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = menuRef.current;
    if (!element || !menu) return;
    const box = element.getBoundingClientRect();
    if (box.bottom > window.innerHeight) element.style.top = `${Math.max(4, window.innerHeight - box.height - 4)}px`;
  }, [menu]);

  const order = (() => {
    if (!drag) return saved;
    const from = saved.findIndex((c) => c.id === drag.id);
    if (from < 0) return saved;
    const next = saved.slice();
    const [moved] = next.splice(from, 1);
    next.splice(drag.to, 0, moved!);
    return next;
  })();
  const menuColor = menu ? saved.find((c) => c.id === menu.id) : undefined;

  return (
    <div className="color-field" ref={root}>
      <div className="swatches" role="group" aria-label={label}>
        {order.map((saved, index) => (
          <button
            key={saved.id}
            type="button"
            className={drag?.id === saved.id ? "swatch dragging" : "swatch"}
            style={{ background: saved.color }}
            aria-label={`${swatchLabel} ${saved.color}`}
            aria-pressed={!mixed && current === saved.color}
            title={`${saved.color}: right-click for more, drag to reorder`}
            data-slot={index}
            onPointerDown={(e) => pressCircle(e, saved.id, index)}
            onClick={() => {
              if (!dragEnded.current) onPick(saved.color);
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              closePicker(true);
              setMenu({ id: saved.id, x: e.clientX + MENU_WIDTH > window.innerWidth ? Math.max(4, e.clientX - MENU_WIDTH) : e.clientX, y: e.clientY });
            }}
          />
        ))}
        {!isSaved && !mixed && (
          <button
            type="button"
            className="swatch add-color"
            style={{ background: current, color: contrastInk(current) }}
            aria-label={`Save ${label.toLowerCase()} ${current}`}
            title={`Save ${current} as a color`}
            onClick={() => access.store.add(current)}
          >
            <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
              <path d="M7 1v12M1 7h12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
            </svg>
          </button>
        )}
      </div>
      <button
        ref={bar}
        type="button"
        className={mixed ? "selected-color mixed" : "selected-color"}
        style={mixed ? undefined : { background: current }}
        aria-label={`${label}: ${mixed ? "mixed" : current}`}
        aria-expanded={picking !== null}
        aria-haspopup="dialog"
        title="Selected color: click to change it"
        onClick={() => (picking ? closePicker(true) : openPicker())}
      >
        {mixed && "mixed"}
      </button>
      {picking && (
        <ColorPicker
          color={current}
          position={picking.position}
          onChange={(next) => onPick(next)}
          onCancel={() => closePicker(false)}
          pickScreenColor={access.pickScreenColor}
        />
      )}
      {menu && menuColor && (
        <div className="context-menu color-menu" role="menu" aria-label={`Saved color ${menuColor.color}`} ref={menuRef} style={{ position: "fixed", left: menu.x, top: menu.y }} onContextMenu={(e) => e.preventDefault()}>
          <button
            type="button"
            role="menuitem"
            disabled={mixed || menuColor.color === current}
            onClick={() => {
              access.change({ op: "set", id: menuColor.id, color: current });
              setMenu(null);
            }}
          >
            Replace with selected color
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              access.change({ op: "remove", id: menuColor.id });
              setMenu(null);
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
