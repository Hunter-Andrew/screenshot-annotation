// The shared property groups of the Annotation model (ADR 0005). Each tool opts into the groups it
// uses (`AnnotationKind.groups`); an Annotation stores each group it uses under the group's key.
//
// To add a group (see `PropertyGroups` below for the current set): declare its value type here, add it to `PropertyGroups`, and
// register its Style panel editor in `src/editor/style/groups.tsx`.

/** Stroke thickness limits in Capture pixels: the Style panel and the stored-style reader share them. */
export const MIN_STROKE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 30;

export interface Stroke {
  /** CSS hex color, e.g. "#e02424". Strokes are always solid. */
  color: string;
  /** MIN_STROKE_WIDTH-MAX_STROKE_WIDTH (1-30) px, in Capture pixels. */
  width: number;
}

export interface Arrowheads {
  /** "end": one head at the end point (the default). "both": a head at each end. */
  ends: "end" | "both";
}

/** Where a text's lines sit inside its box. */
export type TextAlign = "left" | "center" | "right";
export const TEXT_ALIGNS: readonly TextAlign[] = ["left", "center", "right"];

/** Where a text sits inside its box when the box is taller than the text (a dragged-out area, a resized box). */
export type VerticalAlign = "top" | "middle" | "bottom";
export const VERTICAL_ALIGNS: readonly VerticalAlign[] = ["top", "middle", "bottom"];

export interface Font {
  /** 8-200 px, in Capture pixels. */
  size: number;
  bold: boolean;
  italic: boolean;
  /** The text's own color (CSS hex). Segoe UI is the only family in v1, so there is no family field. */
  color: string;
  /** Alignment of the lines in the box; absent in images and settings saved before it existed, which means left. */
  align?: TextAlign;
  /**
   * Where the text sits in a box taller than it. Absent in images and settings saved before it existed, which means
   * top (so an older text keeps its look); a NEW Text or Callout starts with "middle" from its default style.
   */
  valign?: VerticalAlign;
  /** The whole text underlined. Absent in images and settings saved before it existed, which means off. */
  underline?: boolean;
  /** The whole text struck through (a line through the middle). Absent in images and settings saved before it existed, which means off. */
  strikethrough?: boolean;
}

/** The vertical alignment of a font: a missing one is "top", because that is how older texts were drawn. */
export const valignOf = (font: Font): VerticalAlign => font.valign ?? "top";

/** Whether a font is underlined: a missing value is off. */
export const isUnderlined = (font: Font): boolean => font.underline === true;

/** Whether a font is struck through: a missing value is off. */
export const isStruckThrough = (font: Font): boolean => font.strikethrough === true;

export interface TextOutline {
  /** Text is red with a white outline by default; the outline can be switched off. */
  enabled: boolean;
  color: string;
  /** How far the outline reaches past the letters, 1-10 px in Capture pixels. */
  width: number;
}

export interface Fill {
  /** "none": see-through. "solid": the color, opaque. "semi": the color at `opacity`. */
  mode: "none" | "solid" | "semi";
  /** CSS hex color, e.g. "#facc15". Kept while the mode is "none", so switching back restores it. */
  color: string;
  /** 0-1; only used by "semi". */
  opacity: number;
}

/** Whole-object see-through-ness (the Highlighter now, pasted images in ticket 38): 10-100%, stored as a fraction. */
export const MIN_OPACITY = 0.1;
export const MAX_OPACITY = 1;

/** The opacities the Style panel offers (25, 40, 60, 80, 100%); a stored value between MIN_OPACITY and MAX_OPACITY that is none of them is kept as stored. */
export const OPACITY_PRESETS: readonly number[] = [0.25, 0.4, 0.6, 0.8, 1];

export interface Opacity {
  /** MIN_OPACITY-1; 1 is fully opaque. */
  value: number;
}

/** A pasted image's border (ticket 38): drawn inside the image's edge, always solid, off by default. */
export interface Border {
  enabled: boolean;
  /** CSS hex color. Kept while the border is off, so switching it on again restores it. */
  color: string;
  /** MIN_STROKE_WIDTH-MAX_STROKE_WIDTH (1-30) px, in Capture pixels. */
  width: number;
}

/** The Blur's pixel block size in Capture pixels: bigger blocks hide more. */
export const MIN_STRENGTH = 4;
export const MAX_STRENGTH = 40;

export interface Strength {
  /** MIN_STRENGTH-MAX_STRENGTH (4-40) px: the side of each pixelated square, in Capture pixels. */
  blockSize: number;
}

/** The Pen's Eraser size (the circle's diameter) in Capture pixels: the Style panel and the stored-style reader share the limits. */
export const MIN_ERASER_SIZE = 4;
export const MAX_ERASER_SIZE = 100;
export const DEFAULT_ERASER_SIZE = 20;

export interface Eraser {
  /** What the Pen tool does while it is active: draw ("pen") or erase parts of Pen strokes ("eraser"). */
  mode: "pen" | "eraser";
  /** MIN_ERASER_SIZE-MAX_ERASER_SIZE (4-100) px: the eraser circle's diameter, in Capture pixels. */
  size: number;
}

/**
 * The Pen's Stroke assist: Smoothing and Mouse speed, two settings of the editor's Pen TOOL only (like the Mode). They
 * change the points a stroke is made of while it is drawn, and are never stored in a stroke.
 */
export const MIN_SMOOTHING = 0;
export const MAX_SMOOTHING = 100;
export const MIN_MOUSE_SPEED = -100;
export const MAX_MOUSE_SPEED = 100;

export interface StrokeAssist {
  /** MIN_SMOOTHING-MAX_SMOOTHING (0-100, 20 on a fresh install): how much a stroke's wobble is evened out; 0 is off. */
  smoothing: number;
  /**
   * Experimental. MIN_MOUSE_SPEED-MAX_MOUSE_SPEED (-100 to 100): how far the ink, and the pointer with it, travels for the
   * mouse's movement while drawing. 0 is the mouse's own speed; negative is slower (finer control), positive faster.
   */
  mouseSpeed: number;
}

/** How many pixels of ink one pixel of mouse movement makes: half at -100, double at +100, the same at 0. */
export const mouseSpeedFactor = (amount: number): number =>
  2 ** (Math.max(MIN_MOUSE_SPEED, Math.min(MAX_MOUSE_SPEED, amount)) / 100);

export interface PropertyGroups {
  eraser: Eraser;
  assist: StrokeAssist;
  strength: Strength;
  stroke: Stroke;
  border: Border;
  opacity: Opacity;
  arrowheads: Arrowheads;
  fill: Fill;
  font: Font;
  textOutline: TextOutline;
}

export type GroupId = keyof PropertyGroups;

/** A (possibly partial) set of group values: a tool's default style, or a restyle patch. */
export type Style = Partial<PropertyGroups>;

/** The CSS color a Fill paints with, or null when it paints nothing. The one definition the canvas and the Export share. */
export function fillPaint(fill: Fill): string | null {
  if (fill.mode === "none") return null;
  const alpha = fill.mode === "solid" ? 1 : fill.opacity;
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(fill.color.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

// --- reading a stored style (settings.json holds each tool's last style) --------------------------

import { MAX_FONT_SIZE, MAX_OUTLINE_WIDTH, MIN_FONT_SIZE, MIN_OUTLINE_WIDTH } from "./annotations/text";

export const HEX = /^#[0-9a-fA-F]{6}$/;
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** The stored object with a valid hex `color`, or undefined: the start of every reader of a group that has a color. */
const readColor = (raw: unknown): (Record<string, unknown> & { color: string }) | undefined =>
  isRecord(raw) && typeof raw.color === "string" && HEX.test(raw.color) ? (raw as Record<string, unknown> & { color: string }) : undefined;

/** One reader per group: the valid value, or undefined to drop it. A new group adds one entry. */
const GROUP_READERS: { [K in GroupId]: (raw: unknown) => PropertyGroups[K] | undefined } = {
  stroke: (raw) => {
    const stored = readColor(raw);
    if (!stored || typeof stored.width !== "number") return;
    const width = Math.round(stored.width);
    return width >= MIN_STROKE_WIDTH && width <= MAX_STROKE_WIDTH ? { color: stored.color, width } : undefined;
  },
  eraser: (raw) => {
    if (!isRecord(raw) || (raw.mode !== "pen" && raw.mode !== "eraser") || typeof raw.size !== "number") return;
    const size = Math.round(raw.size);
    return size >= MIN_ERASER_SIZE && size <= MAX_ERASER_SIZE ? { mode: raw.mode, size } : undefined;
  },
  assist: (raw) => {
    if (!isRecord(raw) || typeof raw.smoothing !== "number" || typeof raw.mouseSpeed !== "number") return;
    const smoothing = Math.round(raw.smoothing);
    const mouseSpeed = Math.round(raw.mouseSpeed);
    if (smoothing < MIN_SMOOTHING || smoothing > MAX_SMOOTHING || mouseSpeed < MIN_MOUSE_SPEED || mouseSpeed > MAX_MOUSE_SPEED) return;
    return { smoothing, mouseSpeed };
  },
  strength: (raw) => {
    if (!isRecord(raw) || typeof raw.blockSize !== "number") return;
    const blockSize = Math.round(raw.blockSize);
    return blockSize >= MIN_STRENGTH && blockSize <= MAX_STRENGTH ? { blockSize } : undefined;
  },
  border: (raw) => {
    const stored = readColor(raw);
    if (!stored || typeof stored.enabled !== "boolean" || typeof stored.width !== "number") return;
    const width = Math.round(stored.width);
    return width >= MIN_STROKE_WIDTH && width <= MAX_STROKE_WIDTH ? { enabled: stored.enabled, color: stored.color, width } : undefined;
  },
  opacity: (raw) =>
    isRecord(raw) && typeof raw.value === "number" && raw.value >= MIN_OPACITY && raw.value <= MAX_OPACITY
      ? { value: raw.value }
      : undefined,
  arrowheads: (raw) => (isRecord(raw) && (raw.ends === "end" || raw.ends === "both") ? { ends: raw.ends } : undefined),
  fill: (raw) => {
    const stored = readColor(raw);
    if (!stored) return;
    const { mode, opacity } = stored;
    if (mode !== "none" && mode !== "solid" && mode !== "semi") return;
    return typeof opacity === "number" && opacity >= 0 && opacity <= 1 ? { mode, color: stored.color, opacity } : undefined;
  },
  font: (raw) => {
    const stored = readColor(raw);
    if (!stored) return;
    const { size, bold, italic } = stored;
    if (typeof bold !== "boolean" || typeof italic !== "boolean" || typeof size !== "number") return;
    const whole = Math.round(size);
    if (whole < MIN_FONT_SIZE || whole > MAX_FONT_SIZE) return undefined;
    const align = (TEXT_ALIGNS as readonly unknown[]).includes(stored.align) ? (stored.align as TextAlign) : undefined;
    const valign = (VERTICAL_ALIGNS as readonly unknown[]).includes(stored.valign) ? (stored.valign as VerticalAlign) : undefined;
    const underline = typeof stored.underline === "boolean" ? stored.underline : undefined;
    const strikethrough = typeof stored.strikethrough === "boolean" ? stored.strikethrough : undefined;
    return {
      size: whole,
      bold,
      italic,
      color: stored.color,
      ...(align ? { align } : {}),
      ...(valign ? { valign } : {}),
      ...(underline !== undefined ? { underline } : {}),
      ...(strikethrough !== undefined ? { strikethrough } : {}),
    };
  },
  textOutline: (raw) => {
    const stored = readColor(raw);
    if (!stored) return;
    const { enabled, width } = stored;
    if (typeof enabled !== "boolean" || typeof width !== "number") return;
    const whole = Math.round(width);
    return whole >= MIN_OUTLINE_WIDTH && whole <= MAX_OUTLINE_WIDTH ? { enabled, color: stored.color, width: whole } : undefined;
  },
};

/** A stored tool style read back safely: valid groups are kept, anything malformed or unknown is dropped. */
export function sanitizeStyle(raw: unknown): Style {
  if (!isRecord(raw)) return {};
  const style: Record<string, unknown> = {};
  for (const [group, read] of Object.entries(GROUP_READERS)) {
    const value = (read as (r: unknown) => unknown)(raw[group]);
    if (value !== undefined) style[group] = value;
  }
  return style as Style;
}
