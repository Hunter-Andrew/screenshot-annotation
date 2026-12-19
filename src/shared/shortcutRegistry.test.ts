// @vitest-environment node
import { describe, expect, it } from "vitest";
import { actionForKeyEvent, defaultBindings, keyLabel, SHORTCUT_REGISTRY, shortcutsIn, type ShortcutContext } from "./shortcutRegistry";

const key = (k: string, mods: { ctrl?: boolean; shift?: boolean; alt?: boolean } = {}) => ({
  key: k,
  ctrlKey: !!mods.ctrl,
  shiftKey: !!mods.shift,
  altKey: !!mods.alt,
  metaKey: false,
});

const CONTEXTS: ShortcutContext[] = ["overlay", "editor", "drawing"];

// Ticket 28 decision 8, written out independently of the registry.
const FIXED_KEYS = ["escape", "ctrl+z", "ctrl+y", "ctrl+c", "ctrl+v", "ctrl+x", "ctrl+a", "delete", "backspace", "enter", "tab", "arrowup", "arrowdown", "arrowleft", "arrowright"];

// Also fixed (Microsoft Store ticket 16): Bring forward, Send back and the zoom keys.
const OTHER_FIXED_IDS = ["editor.bringForward", "editor.sendBack", "view.fit", "view.actualSize", "view.zoomIn", "view.zoomOut"];

// Drawing mode's tool keys follow the editor's, so they are not remappable on their own.
const FOLLOWERS = ["drawing.arrow", "drawing.rect", "drawing.pen", "drawing.highlight"];

describe("the shortcut registry", () => {
  it("gives every action a unique id, a label and a context", () => {
    const ids = SHORTCUT_REGISTRY.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const a of SHORTCUT_REGISTRY) {
      expect(a.label).not.toBe("");
      expect(CONTEXTS).toContain(a.context);
    }
  });

  it("never gives two actions the same default binding within one context", () => {
    for (const context of CONTEXTS) {
      const keys = shortcutsIn(context).map((a) => a.defaultKey.toLowerCase());
      expect(new Set(keys).size).toBe(keys.length);
    }
  });

  it("lists the capture overlay keys: Space, M and the fixed Esc", () => {
    const overlay = Object.fromEntries(shortcutsIn("overlay").map((a) => [a.id, a]));
    expect(overlay["overlay.monitor"]).toMatchObject({ defaultKey: "Space", remappable: true });
    expect(overlay["overlay.magnifier"]).toMatchObject({ defaultKey: "M", remappable: true });
    expect(overlay["overlay.cancel"]).toMatchObject({ defaultKey: "Escape", remappable: false });
  });

  it("marks the decision-8 keys, Bring forward, Send back, the zoom keys and Drawing mode's followers as not remappable, and nothing else", () => {
    for (const a of SHORTCUT_REGISTRY) {
      expect(a.remappable, a.id).toBe(!FIXED_KEYS.includes(a.defaultKey.toLowerCase()) && !OTHER_FIXED_IDS.includes(a.id) && !FOLLOWERS.includes(a.id));
    }
    const fixedIds = SHORTCUT_REGISTRY.filter((a) => !a.remappable).map((a) => a.id).sort();
    expect(fixedIds).toEqual(["drawing.exit", "drawing.redo", "drawing.undo", "editor.copy", "editor.delete", "editor.deleteBackspace", "editor.deselect", "editor.redo", "editor.undo", "overlay.cancel", ...OTHER_FIXED_IDS, ...FOLLOWERS].sort());
  });

  it("every editor tool key is remappable (Microsoft Store ticket 16)", () => {
    for (const a of shortcutsIn("editor").filter((x) => x.id.startsWith("tool."))) expect(a.remappable, a.id).toBe(true);
  });
});

describe("the Drawing mode rows (ticket 53)", () => {
  it("are A, R, P, H (following the editor's tools), a remappable E, and fixed Ctrl+Z, Ctrl+Y and Esc", () => {
    expect(shortcutsIn("drawing").map((a) => [a.defaultKey, a.remappable, a.follows])).toEqual([
      ["A", false, "tool.arrow"], ["R", false, "tool.rect"], ["P", false, "tool.pen"], ["H", false, "tool.highlight"],
      ["E", true, undefined], ["Ctrl+Z", false, undefined], ["Ctrl+Y", false, undefined], ["Escape", false, undefined],
    ]);
  });

  it("a follower's default is the followed tool's default", () => {
    for (const a of shortcutsIn("drawing").filter((x) => x.follows)) {
      expect(a.defaultKey, a.id).toBe(SHORTCUT_REGISTRY.find((t) => t.id === a.follows)!.defaultKey);
    }
  });
});

describe("reading keys from the registry", () => {
  it("resolves overlay keys in the overlay context only", () => {
    const overlay = defaultBindings("overlay");
    expect(actionForKeyEvent(key(" "), overlay)).toBe("overlay.monitor");
    expect(actionForKeyEvent(key("m"), overlay)).toBe("overlay.magnifier");
    expect(actionForKeyEvent(key("M", { shift: true }), overlay)).toBe("overlay.magnifier");
    expect(actionForKeyEvent(key("Escape"), overlay)).toBe("overlay.cancel");
    expect(actionForKeyEvent(key("v"), overlay)).toBeNull();
    expect(actionForKeyEvent(key("Escape"), defaultBindings("editor"))).toBe("editor.deselect");
  });

  it("can ignore Ctrl and Alt for bare-key bindings, but keeps exact matching otherwise", () => {
    const overlay = defaultBindings("overlay");
    const loose = { ignoreCtrlAlt: true };
    expect(actionForKeyEvent(key(" ", { ctrl: true }), overlay)).toBeNull();
    expect(actionForKeyEvent(key(" ", { ctrl: true }), overlay, loose)).toBe("overlay.monitor");
    expect(actionForKeyEvent(key("m", { alt: true }), overlay, loose)).toBe("overlay.magnifier");
    // A binding that spells Ctrl out still means exactly that, and wins over a looser bare key.
    const remapped = { ...overlay, "overlay.magnifier": "Ctrl+M", "overlay.monitor": "M" };
    expect(actionForKeyEvent(key("m", { ctrl: true }), remapped, loose)).toBe("overlay.magnifier");
    expect(actionForKeyEvent(key("m"), remapped, loose)).toBe("overlay.monitor");
    expect(actionForKeyEvent(key("m", { alt: true }), remapped, loose)).toBe("overlay.monitor");
  });

  it("prints keys for display", () => {
    const overlay = defaultBindings("overlay");
    expect(keyLabel("overlay.monitor", overlay)).toBe("Space");
    expect(keyLabel("overlay.cancel", overlay)).toBe("Esc");
  });
});
