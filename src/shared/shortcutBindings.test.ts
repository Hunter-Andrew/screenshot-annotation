import { describe, expect, it } from "vitest";
import { actionForKeyEvent } from "./shortcutRegistry";
import { resolveBindings, specFromKeyEvent, validateBinding, validateReset, validOverrides } from "./shortcutBindings";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  metaKey: false,
  ...mods,
});

describe("specFromKeyEvent", () => {
  it("names a bare letter in capitals and Space as Space", () => {
    expect(specFromKeyEvent(key("n"))).toEqual({ kind: "spec", spec: "N" });
    expect(specFromKeyEvent(key(" "))).toEqual({ kind: "spec", spec: "Space" });
  });
  it("lists modifiers in the order Ctrl, Alt, Shift", () => {
    expect(specFromKeyEvent(key("k", { shiftKey: true, ctrlKey: true }))).toEqual({ kind: "spec", spec: "Ctrl+Shift+K" });
    expect(specFromKeyEvent(key("F5", { altKey: true, shiftKey: true }))).toEqual({ kind: "spec", spec: "Alt+Shift+F5" });
  });
  it("waits while only a modifier is down", () => {
    expect(specFromKeyEvent(key("Control", { ctrlKey: true }))).toEqual({ kind: "pending" });
    expect(specFromKeyEvent(key("Shift", { shiftKey: true }))).toEqual({ kind: "pending" });
  });
  it("refuses a lone Windows key with the Windows-key message, not the modifier one", () => {
    for (const k of ["Meta", "OS"]) {
      const r = specFromKeyEvent(key(k, { metaKey: true }));
      expect(r).toMatchObject({ kind: "refused" });
      expect((r as { message: string }).message).toMatch(/Windows key/);
    }
  });
  it("treats Escape as cancel", () => {
    expect(specFromKeyEvent(key("Escape"))).toEqual({ kind: "cancel" });
  });
  it("refuses the Windows key, naming the reason", () => {
    const r = specFromKeyEvent(key("k", { metaKey: true }));
    expect(r).toMatchObject({ kind: "refused" });
    expect((r as { message: string }).message).toMatch(/Windows key/);
  });
  it("refuses Print Screen outside the capture hotkey, saying where it works", () => {
    const r = specFromKeyEvent(key("PrintScreen"));
    expect(r).toMatchObject({ kind: "refused" });
    expect((r as { message: string }).message).toMatch(/Print Screen.*capture hotkey/);
  });
  it("records a typed plus as the = key so it matches like the zoom keys do", () => {
    expect(specFromKeyEvent(key("+", { ctrlKey: true, shiftKey: true }))).toEqual({ kind: "spec", spec: "Ctrl+Shift+=" });
  });
});

describe("validateBinding", () => {
  it("accepts a free bare key and a free Ctrl combination", () => {
    expect(validateBinding("overlay.magnifier", "N", {})).toEqual({ ok: true });
    expect(validateBinding("tool.select", "Ctrl+K", {})).toEqual({ ok: true });
  });
  it("refuses a modifier-only spec", () => {
    const r = validateBinding("tool.select", "Ctrl+Shift", {});
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toMatch(/modifier/i);
  });
  it("refuses Windows-key and Print Screen specs", () => {
    expect(validateBinding("tool.select", "Win+K", {}).ok).toBe(false);
    expect(validateBinding("tool.select", "Meta+K", {}).ok).toBe(false);
    const ps = validateBinding("tool.select", "PrintScreen", {});
    expect(ps.ok === false && ps.message).toMatch(/Print Screen/);
  });
  it("refuses every fixed key, and says it is fixed", () => {
    for (const fixed of ["Escape", "Ctrl+Z", "Ctrl+Y", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+A", "Delete", "Backspace", "Enter", "Tab", "ArrowLeft", "ArrowUp"]) {
      const r = validateBinding("tool.select", fixed, {});
      expect(r.ok, fixed).toBe(false);
      expect(r.ok === false && r.message, fixed).toMatch(/fixed|reserved/i);
    }
  });
  it("refuses a key another action in the same context uses, naming that action", () => {
    const r = validateBinding("tool.select", "L", {});
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toContain("Line");
  });
  it("sees a clash with another action's override, not only its default", () => {
    const r = validateBinding("tool.select", "K", { "editor.newBlank": "K" });
    expect(r.ok === false && r.message).toContain("New blank canvas");
    // New blank canvas gave up Ctrl+N, so Select may take it.
    expect(validateBinding("tool.select", "Ctrl+N", { "editor.newBlank": "K" })).toEqual({ ok: true });
  });
  it("allows the same key in the other context (M in the editor is fine)", () => {
    expect(validateBinding("tool.select", "M", {})).toEqual({ ok: true });
    expect(validateBinding("overlay.magnifier", "A", {})).toEqual({ ok: true });
  });
  it("refuses an action that may not be remapped, and an unknown id", () => {
    expect(validateBinding("editor.undo", "K", {}).ok).toBe(false);
    expect(validateBinding("nope.nothing", "K", {}).ok).toBe(false);
  });
  it("lets an action keep its own current key", () => {
    expect(validateBinding("tool.select", "V", {})).toEqual({ ok: true });
  });
});

describe("resolveBindings", () => {
  it("returns the defaults with no overrides", () => {
    expect(resolveBindings("overlay", {})).toEqual({ "overlay.cancel": "Escape", "overlay.monitor": "Space", "overlay.magnifier": "M" });
  });
  it("applies a valid override, and the key event then matches the new key only", () => {
    const b = resolveBindings("overlay", { "overlay.magnifier": "N" });
    expect(actionForKeyEvent(key("n"), b)).toBe("overlay.magnifier");
    expect(actionForKeyEvent(key("m"), b)).toBeNull();
  });
  it("ignores unknown ids, non-strings, fixed actions, other-context-irrelevant entries", () => {
    const b = resolveBindings("editor", { "nope.x": "K", "tool.select": 5, "editor.undo": "K", "overlay.magnifier": "K" });
    expect(b["tool.select"]).toBe("V");
    expect(b["editor.undo"]).toBe("Ctrl+Z");
    expect(Object.values(b)).not.toContain("K");
  });
  it("falls back to the default for an invalid key (modifier-only, Print Screen, Windows key, reserved)", () => {
    const b = resolveBindings("editor", { "tool.select": "Ctrl", "view.fit": "PrintScreen", "view.zoomIn": "Win+T", "editor.discard": "Enter" });
    expect([b["tool.select"], b["view.fit"], b["view.zoomIn"], b["editor.discard"]]).toEqual(["V", "Ctrl+0", "Ctrl+=", "Ctrl+Delete"]);
  });
  it("never lets a hand-edited clash through: the later action keeps its default", () => {
    const b = resolveBindings("editor", { "tool.select": "K", "editor.newBlank": "K" });
    expect(b["tool.select"]).toBe("K");
    expect(b["editor.newBlank"]).toBe("Ctrl+N");
  });
  it("rejects an override that lands on another action's untouched default", () => {
    const b = resolveBindings("editor", { "tool.select": "L" });
    expect(b["tool.select"]).toBe("V");
  });
  it("takes a non-object as no overrides", () => {
    expect(resolveBindings("overlay", 5 as unknown as Record<string, unknown>)["overlay.magnifier"]).toBe("M");
    expect(resolveBindings("overlay", null as unknown as Record<string, unknown>)["overlay.magnifier"]).toBe("M");
  });
});

describe("the editor's tool keys (Microsoft Store ticket 16)", () => {
  const TOOLS = ["tool.arrow", "tool.line", "tool.pen", "tool.rect", "tool.ellipse", "tool.text", "tool.textbox", "tool.callout", "tool.highlight", "tool.blur", "tool.crop"];
  it("can each be remapped, and the remap is kept", () => {
    for (const id of TOOLS) {
      expect(validateBinding(id, "Ctrl+K", {}), id).toEqual({ ok: true });
      expect(resolveBindings("editor", { [id]: "Ctrl+K" })[id], id).toBe("Ctrl+K");
    }
  });
  it("are conflict-checked against each other: two tools cannot share a key", () => {
    const r = validateBinding("tool.arrow", "L", {});
    expect(r.ok === false && r.message).toContain('"Line"');
    expect(validateBinding("tool.arrow", "L", { "tool.line": "Ctrl+L" })).toEqual({ ok: true });
  });
  it("Drawing mode follows the editor's Arrow, Rectangle, Pen and Highlighter keys", () => {
    const drawing = resolveBindings("drawing", { "tool.arrow": "K", "tool.rect": "Ctrl+J", "tool.pen": "Q", "tool.highlight": "G" });
    expect([drawing["drawing.arrow"], drawing["drawing.rect"], drawing["drawing.pen"], drawing["drawing.highlight"]]).toEqual(["K", "Ctrl+J", "Q", "G"]);
    // The followers are never stored themselves.
    expect(validOverrides({ "drawing.arrow": "K" })).toEqual({});
    expect(validateBinding("drawing.arrow", "K", {}).ok).toBe(false);
  });
  it("refuses a tool key that would clash inside Drawing mode, saying so", () => {
    // Ellipse gives up E in the editor, but E is still Drawing mode's Eraser.
    const r = validateBinding("tool.arrow", "E", { "tool.ellipse": "Ctrl+E" });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toContain('"Eraser" in Drawing mode');
    // Line does not appear in Drawing mode, so E is fine for it.
    expect(validateBinding("tool.line", "E", { "tool.ellipse": "Ctrl+E" })).toEqual({ ok: true });
  });
  it("Drawing mode's Eraser can be remapped, but not onto a key a followed tool holds", () => {
    expect(validateBinding("drawing.eraser", "Z", {})).toEqual({ ok: true });
    expect(resolveBindings("drawing", { "drawing.eraser": "Z" })["drawing.eraser"]).toBe("Z");
    const r = validateBinding("drawing.eraser", "K", { "tool.pen": "K" });
    expect(r.ok === false && r.message).toContain('"Pen"');
    // Editor keys that Drawing mode does not use are no clash for the Eraser.
    expect(validateBinding("drawing.eraser", "L", {})).toEqual({ ok: true });
  });
  it("a hand-edited clash between a tool and the Eraser keeps the Eraser's default", () => {
    const stored = { "tool.ellipse": "Ctrl+E", "tool.arrow": "Z", "drawing.eraser": "Z" };
    expect(resolveBindings("drawing", stored)["drawing.arrow"]).toBe("Z");
    expect(resolveBindings("drawing", stored)["drawing.eraser"]).toBe("E");
  });
  it("resetting a tool whose default the Eraser now holds in Drawing mode is refused", () => {
    const r = validateReset("tool.pen", { "tool.pen": "K", "drawing.eraser": "P" });
    expect(r.ok === false && r.message).toContain('"Eraser"');
  });
});

describe("the fixed editor keys: Bring forward, Send back and the zoom keys (Microsoft Store ticket 16)", () => {
  const FIXED: Record<string, string> = {
    "editor.bringForward": "Ctrl+]",
    "editor.sendBack": "Ctrl+[",
    "view.fit": "Ctrl+0",
    "view.actualSize": "Ctrl+1",
    "view.zoomIn": "Ctrl+=",
    "view.zoomOut": "Ctrl+-",
  };
  it("keep their defaults whatever a saved override says (an earlier version's zoom override included), and refuse a remap", () => {
    const b = resolveBindings("editor", Object.fromEntries(Object.keys(FIXED).map((id) => [id, "Ctrl+K"])));
    for (const [id, key] of Object.entries(FIXED)) {
      expect(b[id], id).toBe(key);
      expect(validateBinding(id, "Ctrl+K", {}).ok, id).toBe(false);
    }
    expect(validOverrides({ "view.fit": "Ctrl+K", "view.zoomIn": "Ctrl+J" })).toEqual({});
  });
  it("cannot be taken by another action", () => {
    const r = validateBinding("tool.select", "Ctrl+0", {});
    expect(r.ok === false && r.message).toContain("Fit to window");
  });
});

describe("validateReset", () => {
  it("allows resetting when the default key is free", () => {
    expect(validateReset("tool.select", { "tool.select": "K" })).toEqual({ ok: true });
  });
  it("is refused when another action took the default key, naming it", () => {
    const r = validateReset("tool.select", { "tool.select": "K", "editor.newBlank": "V" });
    expect(r.ok).toBe(false);
    expect(r.ok === false && r.message).toContain("New blank canvas");
  });
});

describe("validOverrides", () => {
  it("keeps only valid entries that differ from the default", () => {
    expect(validOverrides({ "overlay.magnifier": "N", "overlay.monitor": "Space", "tool.select": "Ctrl", "x.y": "K" })).toEqual({ "overlay.magnifier": "N" });
  });
});

describe("a binding that spells out Shift", () => {
  it("wins over a plain binding of the same key when Shift is held", () => {
    // Ctrl+Shift+K must not be shadowed by Ctrl+K just because of registry order.
    const bindings = { "tool.arrow": "Ctrl+K", "tool.line": "Ctrl+Shift+K" };
    expect(actionForKeyEvent(key("k", { ctrlKey: true, shiftKey: true }), bindings)).toBe("tool.line");
    expect(actionForKeyEvent(key("k", { ctrlKey: true }), bindings)).toBe("tool.arrow");
  });
});
