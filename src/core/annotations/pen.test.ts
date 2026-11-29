// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createFromCapture, decodeLibraryPng, encodeLibraryPng } from "../annotatedImage";
import { applyEdit } from "../editSession";
import { encodeRgbaPng } from "../png";
import { decimate, penBounds, penKind, resample, scaleFromStart, simplify, smoothPath, smoothStroke, type PenAnnotation } from "./pen";

const line = (n: number, step = 1) => Array.from({ length: n }, (_, i) => ({ x: i * step, y: 0 }));

describe("decimate", () => {
  it("drops points closer than the minimum distance to the last kept one, keeping first and last", () => {
    const out = decimate(
      [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, { x: 4, y: 0 }, { x: 4.5, y: 0 }],
      2.5,
    );

    // 0 kept; 1 and 2 too close; 3 kept; 4 too close; the last point always survives.
    expect(out).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 4.5, y: 0 }]);
  });

  it("leaves a sparse stroke alone", () => {
    expect(decimate(line(4, 10), 2)).toEqual(line(4, 10));
  });
});

describe("smoothPath", () => {
  it("draws a straight line for two points", () => {
    expect(smoothPath([{ x: 0, y: 0 }, { x: 10, y: 5 }])).toEqual([
      { op: "M", x: 0, y: 0 },
      { op: "L", x: 10, y: 5 },
    ]);
  });

  it("curves through the midpoints, using each inner point as a control point", () => {
    const path = smoothPath([{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 20, y: 10 }]);

    expect(path).toEqual([
      { op: "M", x: 0, y: 0 },
      { op: "Q", cx: 10, cy: 0, x: 10, y: 5 },
      { op: "Q", cx: 10, cy: 10, x: 15, y: 10 },
      { op: "L", x: 20, y: 10 },
    ]);
  });

  it("is empty for no points", () => {
    expect(smoothPath([])).toEqual([]);
  });
});

describe("Pen kind", () => {
  const style = penKind.defaultStyle;

  it("opts into the Stroke group only, with the P shortcut action", () => {
    expect(penKind.type).toBe("pen");
    expect(penKind.label).toBe("Pen");
    expect(penKind.shortcutAction).toBe("tool.pen");
    expect(penKind.groups).toEqual(["stroke"]);
  });

  it("has the Mode group for the active tool only (never for a stroke), starting in Pen mode with a 20 px eraser", () => {
    expect(penKind.toolGroups).toEqual(["eraser", "smoothing", "mouseSpeed"]);
    expect(penKind.defaultStyle.eraser).toEqual({ mode: "pen", size: 20 });
    // A drawn stroke carries no eraser setting.
    expect(Object.keys(penKind.fromPath!("p", line(10, 5), style)!).sort()).toEqual(["id", "points", "stroke", "type"]);
  });

  it("stores the decimated captured points and the style", () => {
    const raw = line(20, 1);
    const pen = penKind.fromPath!("p1", raw, style)!;

    expect(pen.type).toBe("pen");
    expect(pen.id).toBe("p1");
    expect(pen.stroke).toEqual(style.stroke);
    expect(pen.points.length).toBeLessThan(raw.length);
    expect(pen.points[0]).toEqual({ x: 0, y: 0 });
    expect(pen.points.at(-1)).toEqual({ x: 19, y: 0 });
  });

  it("makes a dot, at where it began, from a click or a tiny scribble (under 4 px of travel)", () => {
    const dot = [{ x: 5, y: 5 }, { x: 5, y: 5 }];
    expect(penKind.fromPath!("p", [{ x: 5, y: 5 }], style)?.points).toEqual(dot);
    expect(penKind.fromPath!("p", [{ x: 5, y: 5 }, { x: 6, y: 6 }], style)?.points).toEqual(dot);
    expect(penKind.fromPath!("p", [{ x: 5, y: 5 }, { x: 5, y: 5 }], style)).toMatchObject({ type: "pen", id: "p", stroke: style.stroke, points: dot });
  });

  it("a dot is as big as the stroke is thick, plus the usual padding", () => {
    const dot = penKind.fromPath!("p", [{ x: 50, y: 40 }], { stroke: { color: "#e02424", width: 10 } })!;
    const b = penBounds(dot);
    expect(b.width).toBe(12);
    expect(b.height).toBe(12);
    expect(b.left).toBe(44);
    expect(b.top).toBe(34);
  });

  it("has nothing to draw from no points at all", () => {
    expect(penKind.fromPath!("p", [], style)).toBeNull();
  });

  it("makes a straight stroke from a plain drag too", () => {
    const pen = penKind.fromDrag("p", { x: 0, y: 0 }, { x: 30, y: 0 }, style);
    expect(pen?.points).toEqual([{ x: 0, y: 0 }, { x: 30, y: 0 }]);
  });
});

describe("Pen strokes in the model", () => {
  const stroke = (): PenAnnotation => {
    const raw = Array.from({ length: 40 }, (_, i) => ({ x: i * 1.5, y: Math.sin(i / 4) * 10 + 20 }));
    return penKind.fromPath!("p1", raw, { stroke: { color: "#2563eb", width: 8 } })!;
  };
  const render = async () => encodeRgbaPng(1, 1, new Uint8Array([9, 9, 9, 255]));
  const withStroke = (pen: PenAnnotation) =>
    applyEdit(createFromCapture(encodeRgbaPng(1, 1, new Uint8Array([1, 2, 3, 255]))), {
      kind: "add",
      annotation: pen,
    });

  it("round-trips through a Library PNG with its points and style, and reopens editable", async () => {
    const pen = stroke();

    const decoded = decodeLibraryPng(await encodeLibraryPng(withStroke(pen), render));

    expect(decoded.model.annotations).toEqual([pen]);
    expect(decoded.readOnly).toBe(false);
  });

  it("restyles by replacing the Stroke group, leaving the points alone", () => {
    const pen = stroke();

    const edited = applyEdit(withStroke(pen), {
      kind: "update",
      id: "p1",
      patch: { stroke: { color: "#000000", width: 2 } },
    });

    expect(edited.model.annotations[0]).toEqual({ ...pen, stroke: { color: "#000000", width: 2 } });
  });
});

describe("penBounds", () => {
  it("covers every point and the stroke thickness", () => {
    const pen: PenAnnotation = {
      id: "p",
      type: "pen",
      points: [{ x: 10, y: 20 }, { x: 50, y: 60 }],
      stroke: { color: "#000", width: 8 },
    };
    const b = penBounds(pen);

    expect(b.left).toBeLessThanOrEqual(6);
    expect(b.top).toBeLessThanOrEqual(16);
    expect(b.left + b.width).toBeGreaterThanOrEqual(54);
    expect(b.top + b.height).toBeGreaterThanOrEqual(64);
  });
});

describe("smoothStroke (the Pen's Smoothing)", () => {
  // A horizontal stroke with a hand's wobble: up and down 3 px every other point.
  const wobbly = Array.from({ length: 60 }, (_, i) => ({ x: i * 3, y: i % 2 === 0 ? 0 : 3 }));
  const wobble = (pts: readonly { x: number; y: number }[]) => {
    let total = 0;
    for (let i = 1; i < pts.length - 1; i++) total += Math.abs(pts[i]!.y - (pts[i - 1]!.y + pts[i + 1]!.y) / 2);
    return total;
  };

  it("leaves the stroke as captured at 0", () => {
    expect(smoothStroke(wobbly, 0)).toEqual(wobbly);
  });

  it("keeps the first and last point exactly where the pointer was", () => {
    const out = smoothStroke(wobbly, 60);

    expect(out[0]).toEqual(wobbly[0]);
    expect(out[out.length - 1]).toEqual(wobbly[wobbly.length - 1]);
  });

  it("evens out the wobble, more as the amount grows, and stores fewer points", () => {
    const light = smoothStroke(wobbly, 20);
    const strong = smoothStroke(wobbly, 100);

    expect(wobble(light)).toBeLessThan(wobble(wobbly));
    expect(wobble(strong)).toBeLessThan(wobble(light));
    expect(strong.length).toBeLessThan(wobbly.length);
  });

  it("applies the Pen tool's Smoothing when a stroke is drawn", () => {
    const plain = penKind.fromPath!("a", wobbly, { stroke: { color: "#000000", width: 4 } }) as PenAnnotation;
    const smooth = penKind.fromPath!("b", wobbly, { stroke: { color: "#000000", width: 4 }, smoothing: { amount: 80 } }) as PenAnnotation;

    expect(wobble(smooth.points)).toBeLessThan(wobble(plain.points) / 4);
    expect(smooth).not.toHaveProperty("smoothing");
  });
});

describe("resample and simplify", () => {
  it("resamples at an even spacing, ending exactly on the last point", () => {
    const out = resample([{ x: 0, y: 0 }, { x: 10, y: 0 }], 2);

    expect(out.map((p) => p.x)).toEqual([0, 2, 4, 6, 8, 10]);
  });

  it("drops points that lie on a straight line", () => {
    expect(simplify(line(10), 0.1)).toEqual([{ x: 0, y: 0 }, { x: 9, y: 0 }]);
  });
});

describe("Mouse speed (the Pen's experimental scaling of the pointer's movement)", () => {
  const style = (amount: number) => ({ stroke: { color: "#000000", width: 4 }, smoothing: { amount: 0 }, mouseSpeed: { amount } });
  const drag = [{ x: 100, y: 100 }, { x: 110, y: 100 }, { x: 120, y: 110 }, { x: 140, y: 120 }];

  it("scales every point's offset from where the stroke began", () => {
    expect(scaleFromStart(drag, 2)).toEqual([{ x: 100, y: 100 }, { x: 120, y: 100 }, { x: 140, y: 120 }, { x: 180, y: 140 }]);
  });

  it("draws the pointer's path at 0, half as far at -100 and twice as far at +100, from the same start", () => {
    const at = (amount: number) => (penKind.fromPath!("a", drag, style(amount)) as PenAnnotation).points;

    expect(at(0)).toEqual(drag);
    expect(at(-100).at(-1)).toEqual({ x: 120, y: 110 });
    expect(at(100).at(-1)).toEqual({ x: 180, y: 140 });
    expect(at(-100)[0]).toEqual(drag[0]);
    expect(penKind.fromPath!("a", drag, style(100))).not.toHaveProperty("mouseSpeed");
  });

  it("starts at Normal and Smoothing at 20% for a fresh install", () => {
    expect(penKind.defaultStyle.mouseSpeed).toEqual({ amount: 0 });
    expect(penKind.defaultStyle.smoothing).toEqual({ amount: 20 });
  });
});
