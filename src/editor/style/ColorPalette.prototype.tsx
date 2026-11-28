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
const VARIANTS = { A: "Compact popover", B: "Inline panel", C: "Wheel popover" } as const;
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

// ---- the field ----
type Editing = { index: number | "new"; original: string } | null;

export function PrototypeColorField({
  label,
  color,
  onPick,
  mixed = false,
}: {
  label: string;
  color: string;
  onPick(color: string): void;
  mixed?: boolean;
}) {
  const palette = usePalette();
  const variant = useVariant();
  const [editing, setEditing] = useState<Editing>(null);
  const [draft, setDraft] = useState(color);
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = color.toLowerCase();
  const inPalette = palette.some((p) => p.color === current);

  const open = (index: number | "new") => {
    const start = index === "new" ? current : palette[index].color;
    setDraft(start);
    setEditing({ index, original: start });
    setMenu(null);
  };
  const live = (next: string) => {
    setDraft(next);
    if (editing && editing.index !== "new") {
      setSaved(palette.map((p, i) => (i === editing.index ? { ...p, color: next } : p)));
    }
    onPick(next); // the chosen color follows the picker live
  };
  const close = (keep: boolean) => {
    if (editing && keep && editing.index === "new") setSaved([...palette, { id: nextId++, color: draft }]);
    if (editing && !keep) {
      if (editing.index !== "new") setSaved(palette.map((p, i) => (i === editing.index ? { ...p, color: editing.original } : p)));
      onPick(editing.index === "new" ? current === draft ? editing.original : current : editing.original);
    }
    setEditing(null);
  };

  useEffect(() => {
    if (!editing && !menu) return;
    const down = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setMenu(null);
        if (editing) close(true);
      }
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenu(null);
        if (editing) close(false);
      }
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key, true);
    };
  });

  const Picker = variant === "A" ? CompactPicker : variant === "B" ? InlinePicker : WheelPicker;

  return (
    <div className="color-field proto-field" ref={rootRef}>
      <div className="swatches" role="group" aria-label={label}>
        {palette.map((p, i) => (
          <button
            key={p.id}
            type="button"
            draggable
            className={"swatch" + (dragFrom === i ? " proto-dragging" : "") + (editing?.index === i ? " proto-editing" : "")}
            style={{ background: p.color }}
            title={`${p.color} — click again to edit, right-click for more, drag to reorder`}
            aria-label={`${label} ${p.color}`}
            aria-pressed={!mixed && current === p.color}
            onClick={() => (!mixed && current === p.color ? open(i) : onPick(p.color))}
            onContextMenu={(e) => {
              e.preventDefault();
              const box = rootRef.current!.getBoundingClientRect();
              setMenu({ index: i, x: e.clientX - box.left, y: e.clientY - box.top });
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
        <button
          type="button"
          className={"swatch proto-add" + (editing?.index === "new" ? " proto-editing" : "")}
          title={inPalette || mixed ? "Add a color" : `Save ${current} as a color`}
          aria-label="Add color"
          onClick={() => open("new")}
        >
          {!inPalette && !mixed && <span className="proto-add-dot" style={{ background: current }} />}+
        </button>
      </div>
      {menu && (
        <div className="context-menu proto-menu" role="menu" style={{ left: menu.x, top: menu.y }}>
          <button type="button" role="menuitem" onClick={() => open(menu.index)}>
            Edit
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              const next = [...palette];
              next.splice(menu.index + 1, 0, { id: nextId++, color: palette[menu.index].color });
              setSaved(next);
              setMenu(null);
            }}
          >
            Duplicate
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
      {editing && <Picker color={draft} onChange={live} onDone={() => close(true)} isNew={editing.index === "new"} />}
    </div>
  );
}

// ---- shared bits used by the pickers ----
interface PickerProps {
  color: string;
  onChange(color: string): void;
  onDone(): void;
  isNew: boolean;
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

function SvSquare({ hsv, set, size }: { hsv: Hsv; set(h: Hsv): void; size: number }) {
  return (
    <div
      className="proto-sv"
      style={{ width: "100%", height: size, background: `hsl(${hsv.h} 100% 50%)` }}
      onPointerDown={(e) =>
        drag(e, (x, y, box) => set({ ...hsv, s: clamp((x - box.left) / box.width), v: 1 - clamp((y - box.top) / box.height) }))
      }
    >
      <span className="proto-knob" style={{ left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: hsvToHex(hsv) }} />
    </div>
  );
}
function HueBar({ hsv, set }: { hsv: Hsv; set(h: Hsv): void }) {
  return (
    <div className="proto-hue" onPointerDown={(e) => drag(e, (x, _y, box) => set({ ...hsv, h: clamp((x - box.left) / box.width) * 359.9 }))}>
      <span className="proto-knob" style={{ left: `${(hsv.h / 360) * 100}%`, top: "50%", background: `hsl(${hsv.h} 100% 50%)` }} />
    </div>
  );
}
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

// ---- Variant A: compact floating popover under the row ----
function CompactPicker({ color, onChange, onDone, isNew }: PickerProps) {
  const [hsv, set] = useHsv(color, onChange);
  return (
    <div className="proto-popover proto-a" role="dialog" aria-label="Color picker">
      <SvSquare hsv={hsv} set={set} size={200} />
      <HueBar hsv={hsv} set={set} />
      <div className="proto-row">
        <span className="proto-preview" style={{ background: color }} />
        <HexBox color={color} onChange={onChange} />
        <EyedropperButton onChange={onChange} />
      </div>
      {isNew && (
        <button type="button" className="proto-done" onClick={onDone}>
          Add color
        </button>
      )}
    </div>
  );
}

// ---- Variant B: inline panel that pushes the Style panel down, with RGB fields ----
function InlinePicker({ color, onChange, onDone, isNew }: PickerProps) {
  const [hsv, set] = useHsv(color, onChange);
  const n = parseInt(color.slice(1), 16);
  const rgb = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return (
    <div className="proto-inline proto-b" role="dialog" aria-label="Color picker">
      <div className="proto-b-top">
        <SvSquare hsv={hsv} set={set} size={150} />
        <div className="proto-b-side">
          <span className="proto-b-swatch" style={{ background: color }} />
          <EyedropperButton onChange={onChange} />
        </div>
      </div>
      <HueBar hsv={hsv} set={set} />
      <div className="proto-b-fields">
        <label>
          Hex
          <HexBox color={color} onChange={onChange} />
        </label>
        {["R", "G", "B"].map((name, i) => (
          <label key={name}>
            {name}
            <input
              type="number"
              min={0}
              max={255}
              value={rgb[i]}
              onChange={(e) => {
                const next = [...rgb];
                next[i] = Math.max(0, Math.min(255, Number(e.target.value) || 0));
                onChange("#" + next.map((x) => x.toString(16).padStart(2, "0")).join(""));
              }}
            />
          </label>
        ))}
      </div>
      <button type="button" className="proto-done" onClick={onDone}>
        {isNew ? "Add color" : "Done"}
      </button>
    </div>
  );
}

// ---- Variant C: hue/saturation wheel + brightness, hex and eyedropper in the middle row ----
function WheelPicker({ color, onChange, onDone, isNew }: PickerProps) {
  const [hsv, set] = useHsv(color, onChange);
  const size = 180;
  const angle = (hsv.h * Math.PI) / 180;
  return (
    <div className="proto-popover proto-c" role="dialog" aria-label="Color picker">
      <div
        className="proto-wheel"
        style={{ width: size, height: size }}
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
        <div className="proto-c-compare">
          <span style={{ background: color }} />
        </div>
        {isNew && (
          <button type="button" className="proto-done" onClick={onDone}>
            Add color
          </button>
        )}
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
