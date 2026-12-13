import { describe, expect, it } from "vitest";
import { printScreenSetting } from "./printScreenSetting";

describe("printScreenSetting", () => {
  it("Windows 11: Bluetooth & devices > Keyboard, with the Accessibility fallback", () => {
    const s = printScreenSetting(false);
    expect(s.toggle).toBe("Use the Print screen button to open screen capturing");
    expect(s.path).toBe("Bluetooth & devices > Keyboard > Use the Print screen button to open screen capturing");
    expect(s.openHint).toMatch(/click Keyboard/);
    expect(s.openHint).toMatch(/Accessibility > Keyboard/);
  });

  it("Windows 10: Ease of Access > Keyboard, opened directly", () => {
    const s = printScreenSetting(true);
    expect(s.toggle).toBe("Use the PrtScn button to open screen snipping");
    expect(s.path).toBe("Ease of Access > Keyboard > Use the PrtScn button to open screen snipping");
    expect(s.openHint).not.toMatch(/click Keyboard|Bluetooth/);
  });
});
