// PROTOTYPE, throwaway: custom saved colors + an in-app color picker. Three picker variants,
// switchable with `?colorVariant=A|B|C` or the floating bar (dev builds only). The saved list is
// in memory only. Answers: "what should the saved-color row and the picker look like?"
import { useEffect, useRef, useState, useSyncExternalStore } from "react";

// ---- shared in-memory palette (all ColorFields see the same list) ----
interface Saved {
  id: number;
  color: string;
}
let nextId = 1;
const DEFAULTS = ["#e02424", "#f97316", "#ffff00", "#16a34a", "#2563eb", "#9333ea", "#111827", "#ffffff"];
let saved: Saved[] = DEFAULTS.map((color) => ({ id: nextId++, color }));
const listeners = new Set<() => void>();
const setSaved = (next: Saved[]) => {
  saved = next;
  listeners.forEach((l) => l());
};
const usePalette = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => listeners.delete(l)),
    () => saved,
  );

// ---- variant switching ----
const VARIANTS = { A: "Bar above circles", B: "Circles above bar", C: "Bar with built-in +" } as const;
type Variant = keyof typeof VARIANTS;
const variantListeners = new Set<() => void>();
const readVariant = (): Variant => {
  const v = new URLSearchParams(location.search).get("colorVariant");
  return v === "B" || v === "C" ? v : "A";
};
const setVariant = (v: Variant) => {
  const url = new URL(location.href);
  url.searchParams.set("colorVariant", v);
  history.replaceState(null, "", url);
  variantListeners.forEach((l) => l());
};
const useVariant = () =>
  useSyncExternalStore(
    (l) => (variantListeners.add(l), () => variantListeners.delete(l)),
    readVariant,
  );

// ---- color math ----
/** White or black, whichever reads better on `hex` (WCAG relative luminance). */
function contrastInk(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const l = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return (1.05) / (l + 0.05) > (l + 0.05) / 0.05 ? "#ffffff" : "#000000";
}

interface Hsv {
  h: number;
  s: number;
  v: number;
}
function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255,
    g = ((n >> 8) & 255) / 255,
    b = (n & 255) / 255;
  const max = Math.max(r, g, b),
    d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}
function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return "#" + [f(5), f(3), f(1)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function parseHex(text: string): string | null {
  const t = text.trim().replace(/^#?/, "#").toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(t)) return t;
  if (/^#[0-9a-f]{3}$/.test(t)) return "#" + [...t.slice(1)].map((c) => c + c).join("");
  return null;
}

// ---- the field (Paint model: one selected color, saved colors only pick it) ----
export function PrototypeColorField({
  label,
  color,
  onPick,
  mixed = false,
  readOnlyPalette = false,
}: {
  label: string;
  color: string;
  onPick(color: string): void;
  mixed?: boolean;
  readOnlyPalette?: boolean;
}) {
  const palette = usePalette();
  const variant = useVariant();
  const [original, setOriginal] = useState<string | null>(null); // non-null while the picker is open
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = color.toLowerCase();
  const inPalette = palette.some((p) => p.color === current);
  const canAdd = !readOnlyPalette && !mixed && !inPalette;

  const close = (keep: boolean) => {
    if (original !== null && !keep && original !== current) onPick(original);
    setOriginal(null);
  };
  const add = () => setSaved([...palette, { id: nextId++, color: current }]);

  useEffect(() => {
    if (original === null && !menu) return;
    const down = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenu(null);
        if (original !== null) close(true);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenu(null);
        if (original !== null) close(false);
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  });

  const bar = (
    <div className="proto-bar-wrap">
      <button
        type="button"
        className={"proto-bar" + (mixed ? " proto-mixed" : "") + (original !== null ? " proto-open" : "")}
        style={mixed ? undefined : { background: current }}
        aria-label={`${label}: ${mixed ? "mixed" : current}. Click to change`}
        title="Selected color: click to change"
        onClick={() => (original === null ? setOriginal(current) : close(true))}
      >
        {mixed && <span>mixed</span>}
      </button>
      {variant === "C" && canAdd && (
        <button type="button" className="proto-bar-add" title="Save the selected color" aria-label="Save selected color" onClick={add}>
          +
        </button>
      )}
    </div>
  );
  const circles = (
    <div className="swatches" role="group" aria-label={`${label} saved colors`}>
      {palette.map((p, i) => (
        <button
          key={p.id}
          type="button"
          draggable={!readOnlyPalette}
          className={"swatch" + (dragFrom === i ? " proto-dragging" : "")}
          style={{ background: p.color }}
          title={readOnlyPalette ? p.color : `${p.color}: right-click for more, drag to reorder`}
          aria-label={`${label} ${p.color}`}
          aria-pressed={!mixed && current === p.color}
          onClick={() => onPick(p.color)}
          onContextMenu={(e) => {
            e.preventDefault();
            if (readOnlyPalette) return;
            // Keep the menu inside the window: near the right edge it opens to the left of the pointer.
            const x = e.clientX + 230 > window.innerWidth ? e.clientX - 230 : e.clientX;
            setMenu({ index: i, x, y: e.clientY });
          }}
          onDragStart={(e) => {
            setDragFrom(i);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => {
            e.preventDefault();
            if (dragFrom === null || dragFrom === i) return;
            const next = [...palette];
            const [moved] = next.splice(dragFrom, 1);
            next.splice(i, 0, moved);
            setSaved(next);
            setDragFrom(i);
          }}
          onDragEnd={() => setDragFrom(null)}
        />
      ))}
      {variant !== "C" && canAdd && (
        <button
          type="button"
          className="swatch proto-add"
          style={{ background: current, color: contrastInk(current) }}
          title={`Save ${current}`}
          aria-label="Save selected color"
          onClick={add}
        >
          +
        </button>
      )}
    </div>
  );

  return (
    <div className="color-field proto-field" ref={rootRef}>
      {variant === "B" ? (
        <>
          {circles}
          {bar}
        </>
      ) : (
        <>
          {bar}
          {circles}
        </>
      )}
      {readOnlyPalette && <div className="proto-note">Uses the editor's saved colors.</div>}
      {menu && (
        <div className="context-menu proto-menu" role="menu" style={{ position: "fixed", left: menu.x, top: menu.y }}>
          <button
            type="button"
            role="menuitem"
            disabled={mixed || palette[menu.index].color === current}
            onClick={() => {
              setSaved(palette.map((p, i) => (i === menu.index ? { ...p, color: current } : p)));
              setMenu(null);
            }}
          >
            Replace with selected color
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setSaved(palette.filter((_, i) => i !== menu.index));
              setMenu(null);
            }}
          >
            Delete
          </button>
        </div>
      )}
      {original !== null && (
        <WheelPicker color={current} onChange={onPick} onCancel={() => close(false)} below />
      )}
    </div>
  );
}

// ---- shared bits used by the pickers ----
interface PickerProps {
  color: string;
  onChange(color: string): void;
  onCancel(): void;
  below: boolean;
}

function useHsv(color: string, onChange: (c: string) => void) {
  // Keep hue/saturation when the color goes gray or black, so dragging does not snap the hue to 0.
  const [hsv, setHsv] = useState(() => hexToHsv(color));
  useEffect(() => {
    if (hsvToHex(hsv) !== color) setHsv(hexToHsv(color));
  }, [color]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (next: Hsv) => {
    setHsv(next);
    onChange(hsvToHex(next));
  };
  return [hsv, set] as const;
}

function drag(e: React.PointerEvent<HTMLElement>, at: (x: number, y: number, box: DOMRect) => void) {
  const el = e.currentTarget;
  el.setPointerCapture(e.pointerId);
  const box = el.getBoundingClientRect();
  const move = (ev: PointerEvent) => at(ev.clientX, ev.clientY, box);
  move(e.nativeEvent);
  const up = () => {
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
  };
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
}
const clamp = (n: number) => Math.max(0, Math.min(1, n));

function HexBox({ color, onChange }: { color: string; onChange(c: string): void }) {
  const [text, setText] = useState(color);
  useEffect(() => setText(color), [color]);
  const bad = parseHex(text) === null;
  return (
    <input
      className={"hex-input proto-hex" + (bad ? " invalid" : "")}
      aria-label="Hex"
      spellCheck={false}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const p = parseHex(e.target.value);
        if (p) onChange(p);
      }}
      onBlur={() => setText(color)}
    />
  );
}
function EyedropperButton({ onChange }: { onChange(c: string): void }) {
  const Api = (window as unknown as { EyeDropper?: new () => { open(): Promise<{ sRGBHex: string }> } }).EyeDropper;
  return (
    <button
      type="button"
      className="proto-icon-btn"
      title={Api ? "Pick a color from the screen" : "Eyedropper (not supported in this browser)"}
      aria-label="Eyedropper"
      disabled={!Api}
      onClick={async () => {
        try {
          const r = await new Api!().open();
          const p = parseHex(r.sRGBHex);
          if (p) onChange(p);
        } catch {
          /* cancelled */
        }
      }}
    >
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="m2 22 1-1h3l9-9" />
        <path d="M3 21v-3l9-9" />
        <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
      </svg>
    </button>
  );
}

// ---- the picker (prototype C's wheel; the selected-color bar in the panel is its preview) ----
function WheelPicker({ color, onChange, onCancel, below }: PickerProps) {
  const [hsv, set] = useHsv(color, onChange);
  const angle = (hsv.h * Math.PI) / 180;
  return (
    <div className={"proto-popover proto-c" + (below ? "" : " proto-above")} role="dialog" aria-label="Color picker">
      <div
        className="proto-wheel"
        style={{ width: 180, height: 180 }}
        onPointerDown={(e) =>
          drag(e, (x, y, box) => {
            const dx = x - (box.left + box.width / 2),
              dy = y - (box.top + box.height / 2);
            set({ ...hsv, h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, s: clamp(Math.hypot(dx, dy) / (box.width / 2)) });
          })
        }
      >
        <div className="proto-wheel-dim" style={{ opacity: 1 - hsv.v }} />
        <span
          className="proto-knob"
          style={{ left: `${50 + Math.cos(angle) * hsv.s * 50}%`, top: `${50 + Math.sin(angle) * hsv.s * 50}%`, background: color }}
        />
      </div>
      <div className="proto-c-side">
        <input
          type="range"
          className="proto-vrange"
          aria-label="Brightness"
          min={0}
          max={100}
          value={Math.round(hsv.v * 100)}
          style={{ background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv, v: 1 })})` }}
          onChange={(e) => set({ ...hsv, v: Number(e.target.value) / 100 })}
        />
        <div className="proto-row">
          <HexBox color={color} onChange={onChange} />
          <EyedropperButton onChange={onChange} />
        </div>
        <button type="button" className="proto-cancel" title="Put the color back (Esc)" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// ---- floating variant switcher (dev only) ----
export function ColorVariantSwitcher() {
  const variant = useVariant();
  const keys = Object.keys(VARIANTS) as Variant[];
  const step = (d: number) => setVariant(keys[(keys.indexOf(variant) + d + keys.length) % keys.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("input, textarea, [contenteditable]")) return;
      if (e.altKey && e.key === "ArrowLeft") step(-1);
      if (e.altKey && e.key === "ArrowRight") step(1);
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  if (!import.meta.env.DEV) return null;
  return (
    <div className="proto-switcher">
      <button type="button" onClick={() => step(-1)} aria-label="Previous color variant">
        ‹
      </button>
      <span>
        Color picker {variant} ({VARIANTS[variant]})
      </span>
      <button type="button" onClick={() => step(1)} aria-label="Next color variant">
        ›
      </button>
    </div>
  );
}
