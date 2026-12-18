// The seam between the editor UI and the canvas library (Fabric.js). Nothing here imports Fabric,
// so the editor and its tests never load it: the real implementation is behind `fabricKit` (kit.ts)
// and is loaded on first use; tests pass a stub kit. The canvas only renders and edits the
// app-owned model (ADR 0005); the model is the source of truth and the canvas follows it.
import type { FinishedRenderer } from "../core/annotatedImage";
import type { Annotation, AnnotationModel, Background, Crop } from "../core/annotation";
import type { Point } from "../core/annotations";
import type { RunFont, SelectionFont } from "../core/annotations/runs";
import type { Style } from "../core/propertyGroups";

export interface Size {
  width: number;
  height: number;
}

/** What the canvas shows besides the Annotations (ticket 37), all in Capture pixels. */
export interface CanvasLayout {
  /** The visible area: the finished image. It may be smaller than the Capture, or reach past it. */
  area: Crop;
  /** The part the canvas covers: the area plus the dark margin (and as much of the Capture as the well shows). */
  workspace: Crop;
  /** What fills the area outside the Capture. */
  background: Background;
  /** The colour a Dark background is drawn in (`#rrggbb`; the "Dark image background" setting). */
  darkBackground: string;
  /** How far what is drawn outside the visible area fades into `outsideRgb`, 0 to 99.9 percent (the "Outside darkness
   *  while cropping" setting). */
  darkness: number;
  /** The colour the outside fades into: the well's own fill for the current theme, as "r, g, b". */
  outsideRgb?: string;
  /** False: nothing of the cropped-out Capture or of Annotations outside the area is drawn (the outside is only the
   *  well's flat fill). The editor shows the outside only while the Crop tool is active. */
  showOutside: boolean;
  /** Text boxes and Callouts widen when their lines are taller than this many times their width (Settings); null or absent: they do not. */
  textWidenRatio?: number | null;
  /** How wide (Capture pixels) a Text placed by a click or a narrower drag grows before it wraps (Settings); 0 or absent: off. */
  textMinWidth?: number;
}

/** The characters selected while a Text or Callout is typed in: what they look like (a property's value, or "mixed"). */
export interface TextSelection {
  font: SelectionFont;
}

/** What the canvas tells the editor. The editor applies the change to the model through the edit session. */
export interface CanvasEvents {
  /**
   * A drawing gesture finished with a new Annotation (already in the tool's current style). `bounds` is what
   * it covers in Capture pixels (stroke and all): the editor grows the visible area to include it.
   */
  onCreate(annotation: Annotation, bounds?: Crop): void;
  /** A selected Annotation was moved or resized: `patch` holds its new geometry, `bounds` what it now covers. */
  onUpdate(id: string, patch: Partial<Annotation>, bounds?: Crop): void;
  /**
   * An erase drag finished (the Pen in Eraser mode): the pointer's path (Capture pixels; one point for a click) and
   * the eraser's radius. The editor cuts the Pen strokes it touched, as one edit. While dragging the canvas only previews.
   */
  onErase(path: Point[], radius: number): void;
  /**
   * Several selected Annotations were moved together (a multi-selection dragged): each one's new geometry and what it
   * now covers. The editor applies them as ONE edit.
   */
  onUpdateMany(updates: readonly { id: string; patch: Partial<Annotation>; bounds?: Crop }[]): void;
  /** The selection changed: the ids of every selected Annotation (empty: nothing selected). */
  onSelect(ids: readonly string[]): void;
  /**
   * A Crop gesture finished (the Crop tool): the new visible area in whole pixels, which may reach past the
   * Capture. `how` is "handle" for a drag of one of the eight handles, otherwise a fresh rectangle was drawn.
   */
  onCrop(crop: Crop, how?: "handle"): void;
  /**
   * A Pen stroke drawn at a Mouse speed other than Normal ended with the ink away from the real pointer: put the pointer
   * at (x, y), CSS pixels from the window's top-left corner, so the next stroke starts under it.
   */
  onMovePointer?(x: number, y: number): void;
  /**
   * A drag was held back at the image's 8192 px limit (the pointer went further than the image may grow): sent after the
   * edit the gesture made, so the editor can say so in the status line.
   */
  onLimit?(): void;
  /**
   * The selection inside a Text or Callout being typed in changed: what the selected characters look like, or null
   * when there is no selection any more (a caret only, or the edit ended). The Style panel's Font group follows it.
   */
  onTextSelection?(selection: TextSelection | null): void;
  /**
   * A Text, Text box or Callout is being typed in: what it covers so far, in Capture pixels, each time that changes
   * (so the editor can show the area grown to include it while it is typed in); null once the edit has ended.
   */
  onTyping?(bounds: Crop | null): void;
}

export interface AnnotationCanvas {
  /**
   * Make the canvas show exactly `model.annotations` (adds, updates and removes objects), in the model's
   * stacking order. `images` holds the PNG bytes of pasted images by `imageId` (ticket 38); the canvas
   * decodes them and draws each image once its bitmap is ready.
   */
  sync(model: AnnotationModel, images?: Readonly<Record<string, Uint8Array>>): void;
  /** The active tool: "select", "crop", or an Annotation type to draw. Choosing a tool clears the selection. */
  setTool(tool: string): void;
  /** The style new Annotations are drawn in. */
  setDrawStyle(style: Style): void;
  /** Select these Annotations (one id: that Annotation; several: a multi-selection that moves together), or none with []. */
  select(ids: readonly string[]): void;
  /** Show the canvas at `scale` (1 = Capture pixels): sets its on-screen size and zoom. */
  setScale(scale: number): void;
  /** The visible area, its margin and the background changed (a Crop, an expansion, auto-grow, Undo...). */
  setLayout(layout: CanvasLayout): void;
  /**
   * Style the characters selected in the Text or Callout being typed in (Bold, Italic, Underline, Strikethrough, size, color): they
   * keep their own value over the box's. Nothing happens without a selection. The change is saved with the box when
   * the edit ends (one step together with the typing), and the selection is reported again.
   */
  styleTextSelection(patch: RunFont): void;
  /** Put the keyboard back into the text being typed in, keeping its selection (after a Style panel button was used). */
  focusText(): void;
  /**
   * End the Text box or Callout that has just been placed and is still being typed in, as if it had never been
   * placed (Undo of the placing): nothing reaches the model. True when there was one. With `from` (where a key press
   * went), only when that is the box's own text input, so a number field elsewhere keeps its own Undo.
   */
  cancelTyping(from?: EventTarget | null): boolean;
  /** False for a read-only image: nothing can be drawn or selected. */
  setInteractive(interactive: boolean): void;
  dispose(): void;
}

export interface MountOptions {
  /** The Capture's size in pixels: the canvas's native size. */
  size: Size;
  /**
   * The Capture as an image URL. The canvas draws it as its first layer (under every Annotation) so
   * that a Blur can pixelate what is beneath it; the editor also shows the same image behind the
   * canvas (it shows through until the canvas has loaded it).
   */
  imageUrl?: string;
  /** The first layout; `setLayout` follows every change. */
  layout: CanvasLayout;
  events: CanvasEvents;
}

export interface CanvasKit {
  /** Put an annotation canvas into `host` (an empty element). */
  mount(host: HTMLElement, options: MountOptions): Promise<AnnotationCanvas>;
  /** The Export renderer: the Capture with the Annotations burned in, the visible area applied and its background. */
  render: FinishedRenderer;
}
