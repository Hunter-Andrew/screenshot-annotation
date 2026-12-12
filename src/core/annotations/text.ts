// The Text Annotation: a plain label typed straight onto the image. Red with a white outline by default.
// `x`, `y` and `width` are the box in Capture pixels; `width` is where lines wrap (changing it never
// changes the font size). The box's height follows from the text, but never below `minHeight`: the
// height of the area the user dragged out (ticket 35). Absent in images saved before that (and after
// a plain click), which means no minimum.
// A Text placed by a click, or by a drag narrower than the Settings' "Text minimum width", FITS its text (`fit`): the
// box is as wide as its longest line, from `fit.min` (the dragged width) up to `fit.wrap` (the minimum width), where
// lines start to wrap. Its left edge stays put. Resizing its width by hand ends that: the box keeps the width given.
import type { PropertyGroups, Style } from "../propertyGroups";
import type { AnnotationKind, DrawOptions, Point, Size } from "./kind";
import type { Run } from "./runs";

export interface TextAnnotation extends Pick<PropertyGroups, "font" | "textOutline"> {
  id: string;
  type: "text";
  x: number;
  y: number;
  /** Wrap width, in Capture pixels. */
  width: number;
  /** Lowest height of the box, in Capture pixels; it still grows downward as the text wraps. Optional (older images have none). */
  minHeight?: number;
  /** The words, with "\n" between lines. */
  text: string;
  /**
   * Per-selection styling (see ./runs.ts): ranges of characters that override some of `font`. Absent when no
   * part of the text is styled on its own (every older image, and every box styled as a whole).
   */
  runs?: Run[];
  /**
   * The box fits its text: `width` follows the longest line, never below `min` nor above `wrap`, the width at which
   * lines wrap. Absent for a box of a fixed width (a wide drag, the Text minimum width off, images from before this);
   * null once the box had a fit and its width was set by hand (a saved patch or an undo can then put the fit back).
   */
  fit?: TextFit | null;
}

/** See `TextAnnotation.fit`. Capture pixels. */
export interface TextFit {
  min: number;
  wrap: number;
}

/** The width of a fitting box: its longest line (rounded up), kept from `fit.min` to `fit.wrap`, and at least 1 px. */
export function fitWidth(longestLine: number, fit: TextFit): number {
  return Math.max(1, Math.min(fit.wrap, Math.max(fit.min, Math.ceil(longestLine))));
}

export const FONT_SIZE_PRESETS = [10, 12, 14, 18, 24, 32, 48, 72] as const;
export const MIN_FONT_SIZE = 8;
export const MAX_FONT_SIZE = 200;
export const MIN_OUTLINE_WIDTH = 1;
export const MAX_OUTLINE_WIDTH = 10;
/** Segoe UI only in v1 (spec); the fallback only matters where it is missing (tests, Linux). */
export const FONT_FAMILY = "'Segoe UI', sans-serif";

/** A typed font size made valid: a whole number from 8 to 200. */
export function clampFontSize(size: number): number {
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, Math.round(size)));
}

/** Where lines wrap in a text box made by a click (a drag sets its own). */
export const DEFAULT_WIDTH = 240;
/** A drag narrower than this is too thin to be an area: the default width is used instead. */
export const MIN_AREA_WIDTH = 20;
/** Pointer movement (Capture pixels) under which a press is a click, not a drag. */
export const CLICK_SLOP = 4;

export interface TextArea {
  x: number;
  y: number;
  width: number;
  /** 0 when there is no minimum (a click, or a sliver of a drag). */
  minHeight: number;
}

/** A press and release far enough apart, and a drag at least 20 px wide inside the visible area: an area, not a click. */
function isDraggedArea(from: Point, to: Point, draggedWidth: number): boolean {
  const moved = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y));
  return moved >= CLICK_SLOP && draggedWidth >= MIN_AREA_WIDTH;
}

/**
 * The starting area of a text box from a press at `from` and a release at `to` (Capture pixels), kept
 * inside `capture` (the visible area: it starts at the origin unless `x` and `y` say otherwise). Any direction works. A click, or a drag under 20 px wide, gets the
 * default width and no minimum height; otherwise the width is the wrap width and the height the box's
 * minimum height (it grows downward past it as text wraps).
 */
export function textAreaFromDrag(from: Point, to: Point, capture: Size & { x?: number; y?: number }): TextArea {
  return dragArea(from, to, capture).area;
}

/** `textAreaFromDrag`, and whether the drag was an area (false: a click, or too thin a drag, with the default width). */
function dragArea(from: Point, to: Point, capture: Size & { x?: number; y?: number }): { area: TextArea; isArea: boolean } {
  const left = capture.x ?? 0;
  const top = capture.y ?? 0;
  const right = left + capture.width;
  const bottom = top + capture.height;
  const a = { x: Math.min(right, Math.max(left, from.x)), y: Math.min(bottom, Math.max(top, from.y)) };
  const b = { x: Math.min(right, Math.max(left, to.x)), y: Math.min(bottom, Math.max(top, to.y)) };
  const dragged = Math.abs(b.x - a.x);
  const isArea = isDraggedArea(from, to, dragged);
  const width = Math.min(isArea ? dragged : DEFAULT_WIDTH, capture.width);
  const area = {
    // A default-width box made near the right edge slides left so it stays inside.
    x: Math.max(left, Math.min(Math.min(a.x, b.x), right - width)),
    y: Math.min(a.y, b.y),
    width,
    minHeight: isArea ? Math.abs(b.y - a.y) : 0,
  };
  return { area, isArea };
}

export interface TextPlacement extends TextArea {
  /** Present when the box fits its text (see `TextAnnotation.fit`). */
  fit?: TextFit;
}

/**
 * Where a press at `from` and a release at `to` place a Text, given the Text minimum width `minWidth` (0: off). A drag
 * at least that wide is a box of the dragged width, fixed, as with no minimum. A click, or a narrower drag, makes a box that
 * fits its text: it starts as wide as the drag (a click: 1 px, at the click) and grows rightwards as it is typed in, up
 * to `minWidth` (no wider than `capture`, the visible area), where its lines wrap. Its left edge never moves.
 */
export function placeText(from: Point, to: Point, capture: Size & { x?: number; y?: number }, minWidth = 0): TextPlacement {
  const { area, isArea } = dragArea(from, to, capture);
  if (minWidth <= 0 || (isArea && area.width >= minWidth)) return area;
  const wrap = Math.min(minWidth, capture.width);
  if (isArea) return { ...area, fit: { min: area.width, wrap } };
  const left = capture.x ?? 0;
  const x = Math.min(left + capture.width, Math.max(left, from.x));
  return { ...area, x, width: 1, fit: { min: 0, wrap } };
}

export const textKind: AnnotationKind<TextAnnotation> = {
  type: "text",
  label: "Text",
  shortcutAction: "tool.text",
  groups: ["font", "textOutline"],
  defaultStyle: {
    font: { size: 32, bold: false, italic: false, color: "#e02424", align: "center", valign: "middle", underline: false },
    textOutline: { enabled: true, color: "#ffffff", width: 2 },
  },
  typedInPlace: true,
  fromDrag(id, from, to, style: Style, area, options?: DrawOptions) {
    const base = textKind.defaultStyle;
    // Without the Capture's size (a bare call) nothing is clamped.
    const { x, y, width, minHeight, fit } = placeText(from, to, area ?? { width: Infinity, height: Infinity }, options?.textMinWidth ?? 0);
    return {
      id,
      type: "text",
      x,
      y,
      width,
      ...(minHeight > 0 ? { minHeight } : {}),
      ...(fit ? { fit } : {}),
      text: "",
      font: style.font ?? base.font!,
      textOutline: style.textOutline ?? base.textOutline!,
    };
  },
};
