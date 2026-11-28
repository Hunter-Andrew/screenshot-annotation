// @vitest-environment node
import { describe, expect, it } from "vitest";
import { contrastInk, hexToHsv, hsvToHex } from "./colorMath";

describe("color math", () => {
  it("round-trips hex through HSV", () => {
    for (const hex of ["#e02424", "#14b8a6", "#000000", "#ffffff", "#808080", "#2563eb"]) expect(hsvToHex(hexToHsv(hex))).toBe(hex);
  });

  it("reads hue, saturation and brightness", () => {
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 1, v: 1 });
    expect(hexToHsv("#000000")).toEqual({ h: 0, s: 0, v: 0 });
    expect(hsvToHex({ h: 120, s: 1, v: 0.5 })).toBe("#008000");
  });

  it("puts a black + on light colors and a white + on dark ones", () => {
    expect(contrastInk("#ffffff")).toBe("#000000");
    expect(contrastInk("#fde68a")).toBe("#000000");
    expect(contrastInk("#111827")).toBe("#ffffff");
    expect(contrastInk("#2563eb")).toBe("#ffffff");
  });
});
