// The color picker that opens from the Selected color bar (custom-colors spec items 8-12): a hue/saturation
// wheel, a brightness slider, a hex field (the only place the hex code shows), an eyedropper and Cancel.
// It only reports colors; the ColorField decides what they change and what Cancel puts back.
import { useEffect, useState } from "react";
import { parseHexColor } from "../../core/hexColor";
import { type Hsv, hexToHsv, hsvToHex } from "./colorMath";

interface Props {
  /** The Selected color now, `#rrggbb`. */
  color: string;
  /** A new color, at every movement. */
  onChange(color: string): void;
  onCancel(): void;
  /** Where it opens: fixed, in window coordinates (so it can overlap the canvas). */
  position: React.CSSProperties;
  /** The platform's eyedropper (see `SavedColorsAccess.pickScreenColor`); without it, the webview's EyeDropper if any. */
  pickScreenColor?: () => Promise<string | null>;
}

const clamp = (n: number) => Math.max(0, Math.min(1, n));

/** The EyeDropper of the webview (Chromium/WebView2), when there is one. */
type EyeDropperCtor = new () => { open(): Promise<{ sRGBHex: string }> };
const eyeDropper = (): EyeDropperCtor | undefined => (window as unknown as { EyeDropper?: EyeDropperCtor }).EyeDropper;

/** Follow a pointer from a press until it is released (pointer capture keeps the drag going outside the element). */
function track(event: React.PointerEvent<HTMLElement>, at: (x: number, y: number, box: DOMRect) => void) {
  const element = event.currentTarget;
  element.setPointerCapture?.(event.pointerId);
  const box = element.getBoundingClientRect();
  const move = (e: PointerEvent) => at(e.clientX, e.clientY, box);
  at(event.clientX, event.clientY, box);
  const up = () => {
    element.removeEventListener("pointermove", move);
    element.removeEventListener("pointerup", up);
  };
  element.addEventListener("pointermove", move);
  element.addEventListener("pointerup", up);
}

export function ColorPicker({ color, onChange, onCancel, position, pickScreenColor }: Props) {
  // Hue and saturation are kept while the color is gray or black, so dragging the brightness to 0 and back keeps the hue.
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(color));
  useEffect(() => {
    if (hsvToHex(hsv) !== color) setHsv(hexToHsv(color));
  }, [color]); // eslint-disable-line react-hooks/exhaustive-deps
  const choose = (next: Hsv) => {
    setHsv(next);
    const hex = hsvToHex(next);
    if (hex !== color) onChange(hex);
  };

  const [draft, setDraft] = useState(color);
  useEffect(() => setDraft(color), [color]);
  const invalid = parseHexColor(draft) === null;

  const Dropper = eyeDropper();
  const pickColor = pickScreenColor ?? (Dropper ? async () => (await new Dropper().open()).sRGBHex : undefined);
  const angle = (hsv.h * Math.PI) / 180;

  return (
    <div className="color-picker" role="dialog" aria-label="Color picker" style={position}>
      <div
        className="color-wheel"
        role="slider"
        aria-label="Hue and saturation"
        aria-valuetext={color}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={(e) =>
          track(e, (x, y, box) => {
            const dx = x - (box.left + box.width / 2);
            const dy = y - (box.top + box.height / 2);
            choose({ ...hsv, h: ((Math.atan2(dy, dx) * 180) / Math.PI + 360) % 360, s: clamp(Math.hypot(dx, dy) / (box.width / 2)) });
          })
        }
      >
        <div className="color-wheel-dim" style={{ opacity: 1 - hsv.v }} />
        <span className="color-knob" style={{ left: `${50 + Math.cos(angle) * hsv.s * 50}%`, top: `${50 + Math.sin(angle) * hsv.s * 50}%`, background: color }} />
      </div>
      <input
        type="range"
        className="color-brightness"
        aria-label="Brightness"
        min={0}
        max={100}
        value={Math.round(hsv.v * 100)}
        style={{ background: `linear-gradient(to right, #000, ${hsvToHex({ ...hsv, v: 1 })})` }}
        onChange={(e) => choose({ ...hsv, v: Number(e.target.value) / 100 })}
      />
      <div className="color-picker-row">
        <input
          type="text"
          className={invalid ? "color-hex invalid" : "color-hex"}
          aria-label="Hex"
          aria-invalid={invalid || undefined}
          spellCheck={false}
          autoComplete="off"
          maxLength={32}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            // A complete `#rrggbb` applies as it is typed; `#rgb` waits for Enter or leaving the field (it may be the start of six).
            const parsed = parseHexColor(e.target.value);
            if (parsed && e.target.value.replace(/[#\s]/g, "").length === 6 && parsed !== color) onChange(parsed);
          }}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            const parsed = parseHexColor(draft);
            if (parsed && parsed !== color) onChange(parsed);
          }}
          onBlur={() => {
            const parsed = parseHexColor(draft);
            if (parsed && parsed !== color) onChange(parsed);
            else setDraft(color);
          }}
        />
        <button
          type="button"
          className="color-eyedropper"
          aria-label="Eyedropper"
          title={pickColor ? "Pick a color from anywhere on the screen" : "The eyedropper is not available here"}
          disabled={!pickColor}
          onClick={async () => {
            try {
              const answer = await pickColor!();
              const picked = answer === null ? null : parseHexColor(answer);
              if (picked && picked !== color) onChange(picked);
            } catch {
              // Escape in the eyedropper: nothing picked.
            }
          }}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m2 22 1-1h3l9-9" />
            <path d="M3 21v-3l9-9" />
            <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
          </svg>
        </button>
      </div>
      <button type="button" className="color-cancel" title="Put the color back (Esc)" onClick={onCancel}>
        Cancel
      </button>
    </div>
  );
}
