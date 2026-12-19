// @vitest-environment node
import { describe, expect, it } from "vitest";
import { placePopover, tourSteps } from "./tourSteps";

const keys = { capture: "Ctrl+Shift+S", wholeMonitor: "Space", select: "V" };

describe("the tutorial's steps", () => {
  it("go capture, tools, Style panel, Copy, Library Strip, Settings", () => {
    expect(tourSteps(keys).map((s) => s.id)).toEqual(["capture", "tools", "style", "copy", "library", "settings"]);
  });
  it("name the user's keys as they are now", () => {
    const steps = tourSteps({ capture: "Alt+K", wholeMonitor: "G", select: "Q" });
    expect(steps[0]!.body).toContain("Press Alt+K in any app");
    expect(steps[0]!.body).toContain("press G for the whole monitor");
    expect(steps[1]!.body).toContain("Select (Q)");
  });
  it("say only Capture when there is no capture hotkey", () => {
    expect(tourSteps({ ...keys, capture: null })[0]!.body).toMatch(/^Click Capture\./);
  });
});

describe("placing a pop-up", () => {
  const view = { width: 1000, height: 700 };
  const pop = { width: 300, height: 120 };
  it("sits on the preferred side, centred on the target", () => {
    expect(placePopover({ left: 400, top: 10, width: 100, height: 30 }, pop, view, "below")).toEqual({ left: 300, top: 50, side: "below" });
    expect(placePopover({ left: 0, top: 100, width: 60, height: 400 }, pop, view, "right")).toEqual({ left: 70, top: 240, side: "right" });
  });
  it("flips to the other side when there is no room", () => {
    // The Library Strip at the very top has no room above it.
    expect(placePopover({ left: 0, top: 20, width: 1000, height: 100 }, pop, view, "above").side).toBe("below");
    expect(placePopover({ left: 900, top: 100, width: 100, height: 400 }, pop, view, "right").side).toBe("left");
  });
  it("stays inside a small window", () => {
    const small = { width: 320, height: 240 };
    const p = placePopover({ left: 290, top: 0, width: 30, height: 30 }, pop, small, "below");
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.left + pop.width).toBeLessThanOrEqual(small.width - 8);
    expect(p.top + pop.height).toBeLessThanOrEqual(small.height - 8);
  });
  it("is centred when its target is missing", () => {
    expect(placePopover(null, pop, view, "below")).toEqual({ left: 350, top: 290, side: null });
  });
});
