import { describe, expect, it } from "vitest";
import { gridThumbSize, isGridZoom, LIBRARY_GRID_ZOOMS, zoomIn, zoomOut } from "./gridZoom";

describe("Library grid zoom", () => {
  it("steps through the usual increments and stops at either end", () => {
    expect(zoomIn(100)).toBe(110);
    expect(zoomOut(100)).toBe(90);
    expect(zoomOut(75)).toBe(67);
    expect(zoomIn(200)).toBe(250);
    expect(zoomIn(400)).toBe(500);
    expect(zoomIn(600)).toBe(600);
    expect(zoomOut(50)).toBe(50);
    let z = 50;
    const seen = [z];
    while (zoomIn(z) !== z) seen.push((z = zoomIn(z)));
    expect(seen).toEqual([...LIBRARY_GRID_ZOOMS]);
  });

  it("knows the steps only", () => {
    expect(isGridZoom(125)).toBe(true);
    expect(isGridZoom(120)).toBe(false);
    expect(isGridZoom("100")).toBe(false);
  });

  it("scales the 230 x 144 preview", () => {
    expect(gridThumbSize(100)).toEqual({ width: 230, height: 144 });
    expect(gridThumbSize(50)).toEqual({ width: 115, height: 72 });
    expect(gridThumbSize(200)).toEqual({ width: 460, height: 288 });
    expect(gridThumbSize(600)).toEqual({ width: 1380, height: 864 });
  });
});
