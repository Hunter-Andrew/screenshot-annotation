// Copying and pasting Annotations inside the editor: Ctrl+C with Annotations selected, then Ctrl+V into the same
// Annotated Image or another one. Pure TypeScript. The copies are plain model values (ADR 0005), so a paste is an
// ordinary `add` per Annotation, with fresh ids, applied as one batch: one Undo step takes the whole paste back.
import type { Annotation } from "./annotation";
import type { AnnotatedImage } from "./annotatedImage";
import type { Edit } from "./editSession";
import { MAX_IMAGES } from "./pasteImage";

/** How far each paste into the image the Annotations came from lands from the one before, in Capture pixels. */
export const PASTE_STEP = 20;

export interface CopiedAnnotations {
  /** The copied Annotations, back to front as they were stacked. */
  readonly annotations: readonly Annotation[];
  /** The PNG bytes of the pasted pictures they show, by `imageId` (another image does not hold them yet). */
  readonly images: Readonly<Record<string, Uint8Array>>;
  /** The id of the Annotated Image they were copied from. */
  readonly sourceId: string;
}

/** The Annotations `ids` of `image` as a copy (in stacking order), or null when none of them is there. */
export function copyAnnotations(image: AnnotatedImage, ids: readonly string[], sourceId: string): CopiedAnnotations | null {
  const wanted = new Set(ids);
  const annotations = image.model.annotations.filter((a) => wanted.has(a.id)).map((a) => structuredClone(a));
  if (annotations.length === 0) return null;
  const images: Record<string, Uint8Array> = {};
  for (const a of annotations) {
    if (a.type !== "image") continue;
    const bytes = image.images?.[a.imageId];
    if (bytes) images[a.imageId] = bytes;
  }
  return { annotations, images, sourceId };
}

/** `annotation` moved by (dx, dy), Capture pixels. A Callout's tail tip is relative to its box, so it moves along. */
export function offsetAnnotation<A extends Annotation>(annotation: A, dx: number, dy: number): A {
  const a = annotation as Annotation;
  switch (a.type) {
    case "arrow":
    case "line":
      return { ...a, x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy } as A;
    case "pen":
    case "highlight":
      return { ...a, points: a.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) } as A;
    default:
      return { ...a, x: a.x + dx, y: a.y + dy } as A;
  }
}

/** Where the `n`th paste (counted from 0) of `copied` into the image `targetId` lands, relative to the copied place. */
export function pasteOffset(copied: CopiedAnnotations, targetId: string, n: number): number {
  // Into the image they came from, even the first paste is set off, so it does not hide exactly over what was copied.
  return (copied.sourceId === targetId ? n + 1 : n) * PASTE_STEP;
}

export type PastePlan =
  | {
      ok: true;
      /** One `add` per Annotation, on top, in the copied stacking order: apply as one edit (one Undo step). */
      edit: Edit;
      /** The new Annotations' ids, to select them. */
      ids: string[];
      /** Picture bytes the target must be handed (`registerImage`) before the edit. */
      images: Record<string, Uint8Array>;
    }
  | { ok: false; message: string };

/**
 * The paste of `copied` into `target`, moved by `offset` in both directions, each copy with a new id from `newId`.
 * Refused when it would take the image past the limit of pasted pictures.
 */
export function planPaste(copied: CopiedAnnotations, target: AnnotatedImage, offset: number, newId: () => string): PastePlan {
  const pictures = copied.annotations.filter((a) => a.type === "image").length;
  const existing = target.model.annotations.filter((a) => a.type === "image").length;
  if (pictures > 0 && existing + pictures > MAX_IMAGES) {
    return { ok: false, message: `An image can hold at most ${MAX_IMAGES} pasted images` };
  }
  const annotations = copied.annotations.map((a) => ({ ...offsetAnnotation(structuredClone(a), offset, offset), id: newId() }) as Annotation);
  const images: Record<string, Uint8Array> = {};
  for (const a of annotations) {
    if (a.type === "image" && !target.images?.[a.imageId] && copied.images[a.imageId]) images[a.imageId] = copied.images[a.imageId]!;
  }
  return {
    ok: true,
    edit: { kind: "batch", edits: annotations.map((annotation) => ({ kind: "add", annotation })) },
    ids: annotations.map((a) => a.id),
    images,
  };
}
