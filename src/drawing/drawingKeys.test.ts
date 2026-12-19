import { describe, expect, it } from "vitest";
import { shortcutsIn } from "../shared/shortcutRegistry";
import { resolveBindings } from "../shared/shortcutBindings";
import { drawingKeyAction } from "./drawingKeys";

const key = (k: string, mods: Partial<{ ctrlKey: boolean; altKey: boolean; metaKey: boolean; shiftKey: boolean }> = {}) => ({
  key: k,
  ctrlKey: false,
  altKey: false,
  metaKey: false,
  shiftKey: false,
  ...mods,
});

describe("the keys of Drawing mode (defaults)", () => {
  it("A, R, P, H and E choose the tools, in either case", () => {
    expect(drawingKeyAction(key("e"))).toEqual({ kind: "tool", tool: "eraser" });
    expect(drawingKeyAction(key("a"))).toEqual({ kind: "tool", tool: "arrow" });
    expect(drawingKeyAction(key("R"))).toEqual({ kind: "tool", tool: "rect" });
    expect(drawingKeyAction(key("p"))).toEqual({ kind: "tool", tool: "pen" });
    expect(drawingKeyAction(key("H", { shiftKey: true }))).toEqual({ kind: "tool", tool: "highlight" });
  });

  it("Ctrl+Z undoes, Ctrl+Y redoes, Esc exits", () => {
    expect(drawingKeyAction(key("z", { ctrlKey: true }))).toEqual({ kind: "undo" });
    expect(drawingKeyAction(key("Z", { ctrlKey: true }))).toEqual({ kind: "undo" });
    expect(drawingKeyAction(key("y", { ctrlKey: true }))).toEqual({ kind: "redo" });
    expect(drawingKeyAction(key("Escape"))).toEqual({ kind: "exit" });
  });

  it("a tool letter with Ctrl, Alt or Windows held is not a tool key", () => {
    for (const mods of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
      expect(drawingKeyAction(key("a", mods))).toBeNull();
    }
  });

  it("Z and Y need Ctrl, and Ctrl+Shift+Z or Alt combinations are not undo", () => {
    expect(drawingKeyAction(key("z"))).toBeNull();
    expect(drawingKeyAction(key("y"))).toBeNull();
    expect(drawingKeyAction(key("z", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(drawingKeyAction(key("z", { ctrlKey: true, altKey: true }))).toBeNull();
  });

  it("every other key does nothing", () => {
    for (const k of ["b", "Enter", "Delete", " ", "1", "F5", "Tab"]) expect(drawingKeyAction(key(k))).toBeNull();
    expect(drawingKeyAction(key("Escape", { ctrlKey: true }))).toBeNull();
  });
});

describe("remapped keys in Drawing mode (Microsoft Store ticket 16)", () => {
  it("follow the editor's tool keys and the Eraser's own key", () => {
    const bindings = resolveBindings("drawing", { "tool.arrow": "K", "tool.ellipse": "Ctrl+E", "drawing.eraser": "Ctrl+Shift+X" });
    expect(drawingKeyAction(key("k"), bindings)).toEqual({ kind: "tool", tool: "arrow" });
    expect(drawingKeyAction(key("a"), bindings)).toBeNull();
    expect(drawingKeyAction(key("X", { ctrlKey: true, shiftKey: true }), bindings)).toEqual({ kind: "tool", tool: "eraser" });
    expect(drawingKeyAction(key("e"), bindings)).toBeNull();
    expect(drawingKeyAction(key("z", { ctrlKey: true }), bindings)).toEqual({ kind: "undo" });
  });
});

describe("the keys Settings lists for Drawing mode (shortcut registry)", () => {
  it("are exactly the keys the overlay acts on", () => {
    const parse = (spec: string) => {
      const parts = spec.split("+");
      return key(parts[parts.length - 1]!, { ctrlKey: parts.includes("Ctrl") });
    };
    const action = (id: string) => drawingKeyAction(parse(shortcutsIn("drawing").find((a) => a.id === id)!.defaultKey));
    expect(action("drawing.arrow")).toEqual({ kind: "tool", tool: "arrow" });
    expect(action("drawing.rect")).toEqual({ kind: "tool", tool: "rect" });
    expect(action("drawing.pen")).toEqual({ kind: "tool", tool: "pen" });
    expect(action("drawing.highlight")).toEqual({ kind: "tool", tool: "highlight" });
    expect(action("drawing.undo")).toEqual({ kind: "undo" });
    expect(action("drawing.redo")).toEqual({ kind: "redo" });
    expect(action("drawing.exit")).toEqual({ kind: "exit" });
  });
});
