// @vitest-environment node
import { describe, expect, it } from "vitest";
import { FIT, effectiveScale, fitScale, marginPx, scrollAfterZoom, visibleCaptureArea, zoomStep } from "./view";

// The well is the area around the canvas; with no margin setting given it keeps 16 px on every side.
describe("fitScale: whole image visible, as large as the well allows", () => {
  it("fits a tall Capture by height, so there is nothing to scroll", () => {
    // 100 x 1000 in an 800 x 600 well: (600 - 2 * 16) / 1000
    expect(fitScale({ width: 100, height: 1000 }, { width: 800, height: 600 })).toBeCloseTo(0.568);
  });

  it("fits a wide Capture by width", () => {
    // 2000 x 500: (800 - 32) / 2000
    expect(fitScale({ width: 2000, height: 500 }, { width: 800, height: 600 })).toBeCloseTo(0.384);
  });

  it("enlarges a small Capture to fill the well", () => {
    // 640 x 480 in an 800 x 600 well: (800 - 32) / 640 wide, (600 - 32) / 480 high
    expect(fitScale({ width: 640, height: 480 }, { width: 800, height: 600 })).toBeCloseTo(568 / 480);
  });

  it("keeps a small Capture at 100% when enlarging is turned off, and still shrinks a big one", () => {
    expect(fitScale({ width: 640, height: 480 }, { width: 800, height: 600 }, 16, false)).toBe(1);
    expect(fitScale({ width: 2000, height: 500 }, { width: 800, height: 600 }, 16, false)).toBeCloseTo(0.384);
    expect(effectiveScale(FIT, { width: 64, height: 48 }, { width: 800, height: 600 }, 16, false)).toBe(1);
  });

  it("never enlarges past the largest zoom (800%)", () => {
    expect(fitScale({ width: 16, height: 16 }, { width: 800, height: 600 })).toBe(8);
  });

  it("in a large (maximized-window) well a smaller Capture is enlarged, a bigger one is shrunk", () => {
    const well = { width: 2200, height: 1300 };
    // 1920 x 1080: (2200 - 32) / 1920
    expect(fitScale({ width: 1920, height: 1080 }, well)).toBeCloseTo(2168 / 1920);
    // 3840 x 2160 in 2200 x 1300: (2200 - 32) / 3840
    expect(fitScale({ width: 3840, height: 2160 }, well)).toBeCloseTo(0.5646);
  });

  it("refits when the window is resized", () => {
    const image = { width: 100, height: 1000 };
    expect(fitScale(image, { width: 800, height: 900 })).toBeCloseTo(0.868);
    expect(fitScale(image, { width: 800, height: 300 })).toBeCloseTo(0.268);
  });

  it("falls back to 100% before the well has been laid out", () => {
    expect(fitScale({ width: 100, height: 1000 }, { width: 0, height: 0 })).toBe(1);
  });

  it("never collapses to nothing in a tiny window", () => {
    expect(fitScale({ width: 5000, height: 5000 }, { width: 40, height: 40 })).toBeGreaterThanOrEqual(0.05);
  });
});

describe("effectiveScale", () => {
  const image = { width: 100, height: 1000 };
  const well = { width: 800, height: 600 };

  it("follows the well in Fit mode", () => {
    expect(effectiveScale(FIT, image, well)).toBeCloseTo(0.568);
  });

  it("holds the chosen zoom whatever the well does", () => {
    expect(effectiveScale({ kind: "zoom", scale: 2 }, image, well)).toBe(2);
    expect(effectiveScale({ kind: "zoom", scale: 2 }, image, { width: 10, height: 10 })).toBe(2);
  });
});

describe("zoomStep", () => {
  it("steps 5% at a time from wherever the view is, e.g. a fitted 56.8%", () => {
    expect(zoomStep(0.568, 1)).toBe(0.6);
    expect(zoomStep(0.568, -1)).toBe(0.55);
    expect(zoomStep(1, 1)).toBe(1.05);
    expect(zoomStep(1, -1)).toBe(0.95);
    expect(zoomStep(0.82, 1)).toBe(0.85);
    expect(zoomStep(1.15, -1)).toBe(1.1);
  });

  it("takes bigger steps at high zoom", () => {
    expect(zoomStep(2, 1)).toBe(2.1);
    expect(zoomStep(4, 1)).toBe(4.25);
    expect(zoomStep(4.25, -1)).toBe(4);
  });

  it("stops at the ends of the ladder", () => {
    expect(zoomStep(8, 1)).toBe(8);
    expect(zoomStep(0.05, -1)).toBe(0.05);
  });
});

describe("scrollAfterZoom: the point in the middle of the view stays in the middle", () => {
  const view = { width: 800, height: 600 };

  it("zooming in on a scrolled view keeps the centre point", () => {
    // Centre of the view is image point ((100 + 400 - 16) / 1, (50 + 300 - 16) / 1) = (484, 334).
    const next = scrollAfterZoom({
      image: { width: 4000, height: 3000 },
      view,
      scroll: { left: 100, top: 50 },
      from: 1,
      to: 2,
    });

    expect(next.left).toBeCloseTo(16 + 484 * 2 - 400);
    expect(next.top).toBeCloseTo(16 + 334 * 2 - 300);
  });

  it("zooming in from a centred (smaller than the view) image anchors on the image centre", () => {
    // 100 x 1000 at 0.568 is 56.8 x 568 plus padding: smaller than the view on the x axis only.
    const next = scrollAfterZoom({
      image: { width: 100, height: 1000 },
      view,
      scroll: { left: 0, top: 0 },
      from: 0.568,
      to: 2,
    });

    expect(next.left).toBe(0); // 200 px + padding still fits across: nothing to scroll sideways
    expect(next.top).toBeCloseTo(16 + 500 * 2 - 300);
  });

  it("never asks for a negative scroll", () => {
    const next = scrollAfterZoom({
      image: { width: 4000, height: 3000 },
      view,
      scroll: { left: 0, top: 0 },
      from: 2,
      to: 0.25,
    });

    expect(next).toEqual({ left: 0, top: 0 });
  });
});

describe("scrollAfterZoom: with a pointer, the point under it stays under it", () => {
  const view = { width: 800, height: 600 };

  it("keeps the image point under the mouse fixed", () => {
    // Mouse at (200, 100) in the view: image point ((100 + 200 - 16) / 1, (50 + 100 - 16) / 1) = (284, 134).
    const next = scrollAfterZoom({
      image: { width: 4000, height: 3000 },
      view,
      scroll: { left: 100, top: 50 },
      from: 1,
      to: 2,
      pointer: { x: 200, y: 100 },
    });

    expect(next.left).toBeCloseTo(16 + 284 * 2 - 200);
    expect(next.top).toBeCloseTo(16 + 134 * 2 - 100);
  });

  it("zooming out keeps it fixed too, and never scrolls negative", () => {
    const next = scrollAfterZoom({
      image: { width: 4000, height: 3000 },
      view,
      scroll: { left: 0, top: 0 },
      from: 2,
      to: 0.25,
      pointer: { x: 700, y: 500 },
    });

    expect(next).toEqual({ left: 0, top: 0 });
  });

  it("a centred image anchors on its own middle whatever the pointer", () => {
    const a = scrollAfterZoom({ image: { width: 100, height: 1000 }, view, scroll: { left: 0, top: 0 }, from: 0.568, to: 2 });
    const b = scrollAfterZoom({ image: { width: 100, height: 1000 }, view, scroll: { left: 0, top: 0 }, from: 0.568, to: 2, pointer: { x: 10, y: 300 } });

    expect(b).toEqual(a);
  });
});

describe("visibleCaptureArea: the part of the Capture the well shows, in Capture pixels", () => {
  const rect = (left: number, top: number, width: number, height: number) => ({ left, top, right: left + width, bottom: top + height });

  it("is the whole Capture when it fits in the well", () => {
    expect(visibleCaptureArea(rect(0, 0, 800, 600), rect(100, 50, 300, 200), 1)).toEqual({ x: 0, y: 0, width: 300, height: 200 });
  });

  it("is the scrolled-to part when the Capture is bigger than the well, at the zoom shown", () => {
    // A 2000 x 1000 Capture at 200%: 4000 x 2000 on screen, scrolled 600 px right and 100 down, in an 800 x 600 well.
    expect(visibleCaptureArea(rect(0, 0, 800, 600), rect(-600, -100, 4000, 2000), 2)).toEqual({ x: 300, y: 50, width: 400, height: 300 });
  });

  it("is null when none of the Capture is in view (or nothing is laid out)", () => {
    expect(visibleCaptureArea(rect(0, 0, 800, 600), rect(900, 0, 100, 100), 1)).toBeNull();
    expect(visibleCaptureArea(rect(0, 0, 0, 0), rect(0, 0, 0, 0), 1)).toBeNull();
  });
});

// Ticket 37: the visible area is what Fit fits; the dark margin around it is shown as far as there is room.
describe("the visible area is what Fit fits", () => {
  it("an expanded area is fitted like any image: it fills the same space", () => {
    const well = { width: 800, height: 600 };
    expect(fitScale({ width: 1600, height: 400 }, well)).toBeCloseTo(0.48);
    expect(fitScale({ width: 700, height: 200 }, well)).toBeCloseTo(768 / 700);
  });
});

describe("fitScale with the canvas margin setting", () => {
  it("leaves the margin free on every side of the area", () => {
    // 2000 x 1000 in a 1000 x 700 well with 48 px: (1000 - 96) / 2000 wide, (700 - 96) / 1000 high
    expect(fitScale({ width: 2000, height: 1000 }, { width: 1000, height: 700 }, 48)).toBeCloseTo(0.452);
    expect(fitScale({ width: 400, height: 300 }, { width: 1000, height: 700 }, 48)).toBeCloseTo(604 / 300);
    // exactly fits at 100%: 400 + 96 wide
    expect(fitScale({ width: 400, height: 300 }, { width: 496, height: 396 }, 48)).toBe(1);
    expect(fitScale({ width: 400, height: 300 }, { width: 480, height: 396 }, 48)).toBeCloseTo(384 / 400);
  });

  it("a bigger margin leaves less for the image, and effectiveScale passes it on", () => {
    expect(fitScale({ width: 1000, height: 500 }, { width: 1000, height: 700 }, 200)).toBeCloseTo(0.6);
    expect(effectiveScale(FIT, { width: 1000, height: 500 }, { width: 1000, height: 700 }, 200)).toBeCloseTo(0.6);
    expect(effectiveScale({ kind: "zoom", scale: 2 }, { width: 1000, height: 500 }, { width: 1000, height: 700 }, 200)).toBe(2);
  });
});

describe("marginPx: the dark margin around the visible area, in screen pixels per side", () => {
  const well = { width: 1000, height: 700 };

  it("in Fit it is exactly the canvas margin on all four sides, whatever the shape of the area", () => {
    expect(marginPx({ width: 400, height: 300 }, 1, well, FIT, 48)).toEqual({ x: 48, y: 48 });
    const scale = fitScale({ width: 2000, height: 1000 }, well, 48);
    expect(marginPx({ width: 2000, height: 1000 }, scale, well, FIT, 48)).toEqual({ x: 48, y: 48 });
    expect(marginPx({ width: 2000, height: 1000 }, scale, well, FIT, 120)).toEqual({ x: 120, y: 120 });
  });

  it("a fitted area plus its margins never needs more than the well", () => {
    for (const margin of [16, 48, 200]) {
      for (const area of [{ width: 2000, height: 1000 }, { width: 333, height: 777 }, { width: 5000, height: 90 }]) {
        const scale = fitScale(area, well, margin);
        const m = marginPx(area, scale, well, FIT, margin);
        expect(area.width * scale + 2 * m.x).toBeLessThanOrEqual(well.width + 1e-9);
        expect(area.height * scale + 2 * m.y).toBeLessThanOrEqual(well.height + 1e-9);
      }
    }
  });

  it("after a manual zoom the full quarter is there to scroll to, and never less than the margin", () => {
    expect(marginPx({ width: 2000, height: 1000 }, 1, well, { kind: "zoom", scale: 1 }, 48)).toEqual({ x: 500, y: 250 });
    expect(marginPx({ width: 100, height: 100 }, 1, well, { kind: "zoom", scale: 1 }, 48)).toEqual({ x: 48, y: 48 });
    // A huge image keeps the whole quarter (gestures can reach it), not a capped part of it.
    expect(marginPx({ width: 4000, height: 4000 }, 1, well, { kind: "zoom", scale: 1 }, 48)).toEqual({ x: 1000, y: 1000 });
  });

  it("is whole pixels, so it never makes Fit scroll", () => {
    const m = marginPx({ width: 333, height: 333 }, 0.37, { width: 600, height: 600 }, { kind: "zoom", scale: 0.37 }, 48);
    expect(Number.isInteger(m.x) && Number.isInteger(m.y)).toBe(true);
  });
});

describe("scrollAfterZoom with a margin", () => {
  it("anchors with the margin that the content has at each zoom", () => {
    const next = scrollAfterZoom({
      image: { width: 4000, height: 3000 },
      view: { width: 800, height: 600 },
      scroll: { left: 100, top: 50 },
      from: 1,
      to: 2,
      padding: { from: { x: 1000, y: 750 }, to: { x: 2000, y: 1500 } },
    });
    // The view's middle is image point (100 + 400 - 1000) / 1 = -500: in the margin.
    expect(next.left).toBeCloseTo(Math.max(0, 2000 + -500 * 2 - 400));
    expect(next.top).toBeCloseTo(Math.max(0, 1500 + (50 + 300 - 750) * 2 - 300));
  });
});
