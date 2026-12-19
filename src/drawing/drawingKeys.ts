// The keys of Drawing mode (ticket 41 decision 4): the tool keys (by default A arrow, R rectangle, P pen,
// H highlighter, E eraser), Ctrl+Z, Ctrl+Y and Esc. The tool keys follow the editor's remapped keys and the Eraser
// has its own (Microsoft Store ticket 16); Undo, Redo and Esc are fixed. They are plain in-window key events of the
// drawing overlay, never global hotkeys, so they cannot reach another app. Pure.
import { actionForKeyEvent, defaultBindings, parseKeySpec, type Bindings } from "../shared/shortcutRegistry";
import type { DrawingTool } from "./drawingState";

export type DrawingKeyAction =
  | { kind: "tool"; tool: DrawingTool }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "exit" };

export interface KeyLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}

const ACTIONS: Readonly<Record<string, DrawingKeyAction>> = {
  "drawing.arrow": { kind: "tool", tool: "arrow" },
  "drawing.rect": { kind: "tool", tool: "rect" },
  "drawing.pen": { kind: "tool", tool: "pen" },
  "drawing.highlight": { kind: "tool", tool: "highlight" },
  "drawing.eraser": { kind: "tool", tool: "eraser" },
  "drawing.undo": { kind: "undo" },
  "drawing.redo": { kind: "redo" },
  "drawing.exit": { kind: "exit" },
};

/** What a key press does in Drawing mode under `bindings` (the "drawing" context; the defaults when not given). */
export function drawingKeyAction(event: KeyLike, bindings: Bindings = defaultBindings("drawing")): DrawingKeyAction | null {
  const id = actionForKeyEvent(event, bindings);
  if (!id) return null;
  // Shift is loose for typing capitals, but Ctrl+Shift+Z is not Undo here (the editor's Ctrl+Shift+Z is Redo).
  if (event.ctrlKey && event.shiftKey && !parseKeySpec(bindings[id] ?? "").mods.has("shift")) return null;
  return ACTIONS[id] ?? null;
}
