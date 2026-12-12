import { describe, expect, it } from "vitest";
import { fitWidth, placeText, textKind } from "./text";

const capture = { width: 800, height: 600 };
const draw = (from: { x: number; y: number }, to: { x: number; y: number }, textMinWidth?: number) =>
  textKind.fromDrag("t", from, to, {}, capture, textMinWidth === undefined ? undefined : { textMinWidth })!;

describe("Text minimum width: where a placed Text starts to wrap", () => {
  it("a click makes a box that fits its text, at the click, wrapping at the minimum width", () => {
    expect(draw({ x: 50, y: 60 }, { x: 50, y: 60 }, 240)).toMatchObject({ x: 50, y: 60, width: 1, fit: { min: 0, wrap: 240 } });
  });

  it("a narrow drag keeps its width as the least the box gets, its left edge and its dragged height", () => {
    expect(draw({ x: 100, y: 100 }, { x: 160, y: 180 }, 240)).toMatchObject({ x: 100, y: 100, width: 60, minHeight: 80, fit: { min: 60, wrap: 240 } });
  });

  it("a narrow drag to the left also keeps its left edge (the box always grows rightwards)", () => {
    expect(draw({ x: 400, y: 100 }, { x: 340, y: 180 }, 240)).toMatchObject({ x: 340, width: 60, fit: { min: 60, wrap: 240 } });
  });

  it("a drag that is already wide enough is a fixed box of the dragged width", () => {
    const text = draw({ x: 100, y: 100 }, { x: 500, y: 180 }, 240);
    expect(text.width).toBe(400);
    expect(text).not.toHaveProperty("fit");
  });

  it("with 0, or no option, the setting is off: a narrow drag stays narrow and fixed, and a click is the default width", () => {
    expect(draw({ x: 100, y: 100 }, { x: 130, y: 180 }, 0)).not.toHaveProperty("fit");
    expect(draw({ x: 100, y: 100 }, { x: 130, y: 180 }).width).toBe(30);
    expect(draw({ x: 50, y: 60 }, { x: 50, y: 60 }, 0)).toMatchObject({ width: 240 });
    expect(draw({ x: 50, y: 60 }, { x: 50, y: 60 }, 0)).not.toHaveProperty("fit");
  });

  it("wraps no wider than the visible area, and a click outside it lands on its edge", () => {
    expect(placeText({ x: 10, y: 10 }, { x: 10, y: 10 }, { width: 150, height: 100 }, 240).fit).toEqual({ min: 0, wrap: 150 });
    expect(placeText({ x: 900, y: 10 }, { x: 900, y: 10 }, capture, 240)).toMatchObject({ x: 800 });
  });
});

describe("fitWidth: how wide a box that fits its text is", () => {
  const fit = { min: 60, wrap: 240 };
  it("follows the longest line, rounded up", () => expect(fitWidth(100.2, fit)).toBe(101));
  it("never below the dragged width", () => expect(fitWidth(10, fit)).toBe(60));
  it("never above the wrap width", () => expect(fitWidth(500, fit)).toBe(240));
  it("at least 1 px with no text and no minimum", () => expect(fitWidth(0, { min: 0, wrap: 240 })).toBe(1));
});
