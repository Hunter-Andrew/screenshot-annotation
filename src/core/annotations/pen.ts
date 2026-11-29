// The Pen Annotation: a freehand stroke. The model keeps the captured points (thinned out), never a
// Fabric path (ADR 0005). Smoothing happens when drawing, by `smoothPath`, which the canvas view and
// the Export renderer both use, so what you see is what you copy.
import { DEFAULT_ERASER_SIZE, MAX_SMOOTHING, mouseSpeedFactor, type PropertyGroups, type Style } from "../propertyGroups";
import { type Bounds, strokeBounds } from "./bounds";
import type { AnnotationKind, Point } from "./kind";

export interface PenAnnotation extends Pick<PropertyGroups, "stroke"> {
  id: string;
  type: "pen";
  /** The stroke's points in order, in Capture pixels (at least 2). */
  points: Point[];
}

/** A stroke that travels less than this (a click, a twitch) is a dot at where it began. */
const MIN_TRAVEL = 4;
/** Captured points closer than this to the last kept one are dropped. */
const MIN_POINT_DISTANCE = 2;

/** Drop points closer than `minDistance` to the last kept point; the first and last always stay. */
export function decimate(points: readonly Point[], minDistance: number): Point[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  const kept = [points[0]!];
  for (let i = 1; i < points.length - 1; i++) {
    const last = kept[kept.length - 1]!;
    const p = points[i]!;
    if (Math.hypot(p.x - last.x, p.y - last.y) >= minDistance) kept.push(p);
  }
  kept.push(points[points.length - 1]!);
  return kept;
}

export type PathSegment =
  | { op: "M"; x: number; y: number }
  | { op: "L"; x: number; y: number }
  | { op: "Q"; cx: number; cy: number; x: number; y: number };

/**
 * The light smoothing: a quadratic curve through the midpoints of consecutive points, with each inner
 * point as the control point. It starts and ends exactly on the first and last point.
 */
export function smoothPath(points: readonly Point[]): PathSegment[] {
  if (points.length === 0) return [];
  const first = points[0]!;
  const path: PathSegment[] = [{ op: "M", x: first.x, y: first.y }];
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const next = points[i + 1]!;
    path.push({ op: "Q", cx: p.x, cy: p.y, x: (p.x + next.x) / 2, y: (p.y + next.y) / 2 });
  }
  if (points.length > 1) {
    const last = points[points.length - 1]!;
    path.push({ op: "L", x: last.x, y: last.y });
  }
  return path;
}

// --- Smoothing --------------------------------------------------------------------------------
// The Pen tool's Smoothing setting reshapes the captured points before they become the stroke: the stroke is
// resampled at an even spacing along its length, then each point is replaced by a Gaussian-weighted average of its
// neighbours along the stroke. The window shrinks towards the two ends, so the stroke still starts and ends exactly
// where the pointer did. The result is thinned back out, so a smoothed stroke stores few points. The model is still
// plain points (ADR 0005): the Eraser, the bounds, the Export and older readers need nothing new.

/** The spacing (Capture pixels) the stroke is resampled at before it is smoothed. */
const SMOOTH_SPACING = 1.5;
/** The Gaussian's width (its sigma, in Capture pixels along the stroke) at full Smoothing. */
const MAX_SMOOTH_SIGMA = 18;
/** How far (Capture pixels) the thinned-out smoothed stroke may stray from the smoothed curve. */
const SIMPLIFY_TOLERANCE = 0.35;

/** Points at an even `spacing` along the polyline; the first and last point are kept exactly. */
export function resample(points: readonly Point[], spacing: number): Point[] {
  if (points.length < 2) return points.map((p) => ({ ...p }));
  const out: Point[] = [{ ...points[0]! }];
  let carried = 0; // distance travelled since the last emitted point
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) continue;
    let along = spacing - carried;
    while (along <= length) {
      const t = along / length;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      along += spacing;
    }
    carried = length - (along - spacing);
  }
  const last = points[points.length - 1]!;
  const tail = out[out.length - 1]!;
  if (tail.x !== last.x || tail.y !== last.y) {
    // A last sample very close to the end would make a tiny kink: the end replaces it.
    if (out.length > 1 && Math.hypot(last.x - tail.x, last.y - tail.y) < spacing / 2) out.pop();
    out.push({ ...last });
  }
  return out;
}

/** Ramer-Douglas-Peucker: the fewest points that stay within `tolerance` of the polyline; the ends are kept. */
export function simplify(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return points.map((p) => ({ ...p }));
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [from, to] = stack.pop()!;
    const a = points[from]!;
    const b = points[to]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const length = Math.hypot(dx, dy);
    let worst = -1;
    let worstAt = -1;
    for (let i = from + 1; i < to; i++) {
      const p = points[i]!;
      const d = length === 0 ? Math.hypot(p.x - a.x, p.y - a.y) : Math.abs(dy * (p.x - a.x) - dx * (p.y - a.y)) / length;
      if (d > worst) {
        worst = d;
        worstAt = i;
      }
    }
    if (worst > tolerance) {
      keep[worstAt] = 1;
      stack.push([from, worstAt], [worstAt, to]);
    }
  }
  return points.filter((_, i) => keep[i] === 1).map((p) => ({ ...p }));
}

/**
 * The stroke with the Pen's Smoothing applied: `amount` from 0 (unchanged) to MAX_SMOOTHING. The first and last
 * points never move. The constants above are the knobs to tune by feel.
 */
export function smoothStroke(points: readonly Point[], amount: number): Point[] {
  if (amount <= 0 || points.length < 3) return points.map((p) => ({ ...p }));
  const sigma = (Math.min(amount, MAX_SMOOTHING) / MAX_SMOOTHING) * MAX_SMOOTH_SIGMA;
  const even = resample(points, SMOOTH_SPACING);
  const n = even.length;
  const sigmaSamples = sigma / SMOOTH_SPACING;
  const radius = Math.ceil(sigmaSamples * 3);
  const weights = Array.from({ length: radius + 1 }, (_, k) => Math.exp(-(k * k) / (2 * sigmaSamples * sigmaSamples)));
  const smoothed: Point[] = even.map((_, i) => {
    // Symmetric around i, so it narrows to nothing at the ends: the ends stay put and the curve leaves them smoothly.
    const r = Math.min(radius, i, n - 1 - i);
    let x = 0;
    let y = 0;
    let total = 0;
    for (let k = -r; k <= r; k++) {
      const w = weights[Math.abs(k)]!;
      const p = even[i + k]!;
      x += p.x * w;
      y += p.y * w;
      total += w;
    }
    return { x: x / total, y: y / total };
  });
  return simplify(smoothed, SIMPLIFY_TOLERANCE);
}

// --- Mouse speed (experimental) -------------------------------------------------------------------
// The Pen tool's Mouse speed scales the pointer's movement from where the stroke began: at a factor of 0.5 the ink
// travels half as far as the pointer (fine control), at 2 twice as far. Only the ink is scaled, not the OS pointer, so
// the stroke's tip leaves the pointer behind (or runs behind it) as the stroke grows; the next press starts at the pointer.

/** The pointer's path as the ink travels it: every point's offset from the first scaled by `factor`. */
export function scaleFromStart(points: readonly Point[], factor: number): Point[] {
  const first = points[0];
  if (!first || factor === 1) return points.map((p) => ({ ...p }));
  return points.map((p) => ({ x: first.x + (p.x - first.x) * factor, y: first.y + (p.y - first.y) * factor }));
}

function travel(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return total;
}

export const penKind: AnnotationKind<PenAnnotation> = {
  type: "pen",
  label: "Pen",
  shortcutAction: "tool.pen",
  groups: ["stroke"],
  // Pen or Eraser mode and the eraser's size, the Smoothing and the Mouse speed: remembered with the tool's style, but not
  // part of a stroke (ADR 0005 is unchanged). Drawing mode reads only `groups`, so its Pen uses neither.
  toolGroups: ["eraser", "smoothing", "mouseSpeed"],
  defaultStyle: {
    stroke: { color: "#e02424", width: 4 },
    eraser: { mode: "pen", size: DEFAULT_ERASER_SIZE },
    smoothing: { amount: 20 },
    mouseSpeed: { amount: 0 },
  },
  fromPath(id, points, style: Style) {
    const first = points[0];
    if (!first) return null;
    const stroke = style.stroke ?? penKind.defaultStyle.stroke!;
    const kept = decimate(scaleFromStart(points, mouseSpeedFactor(style.mouseSpeed?.amount ?? 0)), MIN_POINT_DISTANCE);
    // A quick click (or a twitch) makes a dot: two identical points, which the round line caps draw as a disc.
    if (kept.length < 2 || travel(kept) < MIN_TRAVEL) return { id, type: "pen", points: [{ ...first }, { ...first }], stroke };
    const amount = style.smoothing?.amount ?? 0;
    return { id, type: "pen", points: amount > 0 ? smoothStroke(kept, amount) : kept, stroke };
  },
  fromDrag(id, from, to, style: Style) {
    return penKind.fromPath!(id, [from, to], style);
  },
};

/** The box around the stroke, thickness included. */
export function penBounds(pen: Pick<PenAnnotation, "points" | "stroke">): Bounds {
  return strokeBounds(pen.points, pen.stroke.width);
}
