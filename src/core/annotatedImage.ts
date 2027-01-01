// The Annotated Image core (ADR 0004, 0005): a Capture plus its Annotation model.
// Pure TypeScript; no Tauri or DOM. Public operations: create, edit (editSession.ts), encode,
// decode, Export. Drawing the Annotations into pixels needs a canvas, so it is injected as a
// `FinishedRenderer` (the browser build supplies src/canvas/renderFinished.ts). Undo/redo: ticket 13.
import {
  type AnnotationModel,
  type Background,
  emptyModel,
  FORMAT_VERSION,
  IMAGE_FORMAT_VERSION,
  type MousePointer,
  SUPPORTED_FORMAT_VERSION,
} from "./annotation";
import { tailOffToTextBox } from "./annotations/callout";
import { tidyRuns } from "./annotations/runs";
import { contentHash } from "./hash";
import { addChunk, encodeRgbaPngCompressed, findChunk, findChunks, insertChunk, insertChunkAfterHeader, isPng, removeChunks } from "./png";

/** Private, ancillary, unsafe-to-copy PNG chunk that only this app reads. */
export const EMBED_CHUNK = "snAP";
/** One per distinct pasted image (ticket 38): the id of the picture, then its PNG bytes. Same rules as `snAP`. */
export const IMAGE_CHUNK = "snIM";
/**
 * The model's `changedAt` as a u64 (big-endian ms since the epoch), right after IHDR, so the Library list (Rust) reads it
 * from the file's first bytes without parsing `snAP`. A copy for ordering only: the model stays the source of truth.
 */
export const CHANGED_CHUNK = "snCT";
/**
 * The image's Library group record (ADR 0013), JSON, near the start of the file. The Library's, not the image's: never
 * in the model, never written by `encodeLibraryPng` (the platform keeps the one in the file on an auto-save).
 */
export const GROUP_CHUNK = "snGR";

export interface AnnotatedImage {
  /** The original Capture as a PNG, never altered. */
  capture: Uint8Array;
  model: AnnotationModel;
  /**
   * The PNG bytes of every pasted image this session knows, by `imageId`, including ones no Annotation
   * references right now (a deleted image stays here so Undo can bring it back). Only the referenced
   * ones are written to a Library file.
   */
  images?: Readonly<Record<string, Uint8Array>>;
}

export interface DecodedImage extends AnnotatedImage {
  /** True when the file was written by a newer format version: show it, but do not save over it. */
  readOnly: boolean;
}

/** The id of a pasted picture: the SHA-256 of its PNG bytes, so the same picture pasted twice is one id. */
export function imageIdFor(png: Uint8Array): Promise<string> {
  return contentHash(png);
}

/** The id the mouse pointer's picture is kept under, beside the pasted images (whose ids are hashes). */
export const MOUSE_POINTER_IMAGE = "mouse-pointer";

/** The ids of the pictures the model references, each once: the mouse pointer's, then pasted images in stacking order. */
export function usedImageIds(model: AnnotationModel): string[] {
  const ids: string[] = model.mousePointer ? [MOUSE_POINTER_IMAGE] : [];
  for (const a of model.annotations) if (a.type === "image" && !ids.includes(a.imageId)) ids.push(a.imageId);
  return ids;
}

/** The version a file with this model is written as: 2 only when it holds a picture (an image Annotation, a mouse pointer). */
export function formatVersionFor(model: AnnotationModel): number {
  // A model that came from a newer version keeps its number (it is read-only and never written in practice).
  if (model.formatVersion > SUPPORTED_FORMAT_VERSION) return model.formatVersion;
  return usedImageIds(model).length > 0 ? IMAGE_FORMAT_VERSION : FORMAT_VERSION;
}

/** `png` as a plain PNG: neither the editable data (`snAP`) nor any pasted image (`snIM`) is left in it. */
export function stripEmbedded(png: Uint8Array): Uint8Array {
  return removeChunks(removeChunks(removeChunks(removeChunks(png, EMBED_CHUNK), IMAGE_CHUNK), CHANGED_CHUNK), GROUP_CHUNK);
}

/** `pointer`: the mouse pointer recorded with the Capture, kept as a layer of its own (the Capture never holds it). */
export function createFromCapture(capturePng: Uint8Array, pointer?: MousePointer & { png: Uint8Array }): AnnotatedImage {
  if (!isPng(capturePng)) throw new Error("A Capture must be a PNG");
  if (!pointer) return { capture: capturePng, model: emptyModel() };
  const { png, ...mousePointer } = pointer;
  return { capture: capturePng, model: { ...emptyModel(), mousePointer }, images: { [MOUSE_POINTER_IMAGE]: png } };
}

/** The image's mouse pointer, or null when none was recorded (or its picture is missing from the file). */
export function mousePointerOf(image: AnnotatedImage): MousePointer | null {
  return image.images?.[MOUSE_POINTER_IMAGE] ? (image.model.mousePointer ?? null) : null;
}

/**
 * A blank canvas: an Annotated Image with no screenshot. Its `capture` is a generated transparent bitmap of
 * `width` x `height` (never a real Capture; `model.blank` says so) and the Background colours it.
 */
export async function createBlank(options: { width: number; height: number; background: Background }): Promise<AnnotatedImage> {
  const { width, height, background } = options;
  const capture = await encodeRgbaPngCompressed(width, height, new Uint8Array(width * height * 4));
  const model = { ...emptyModel(), blank: true, background };
  return { capture, model };
}

/**
 * Draws the finished image: the Capture with the Annotations burned in and the Crop applied, as a
 * PNG. Async because it needs a canvas.
 */
export type FinishedRenderer = (image: AnnotatedImage, options?: RenderOptions) => Promise<Uint8Array>;

/** What the renderer takes from the Settings at the moment it draws (never stored with the image). */
export interface RenderOptions {
  /** The colour of a Dark background, `#rrggbb`. */
  darkBackground?: string;
}

/** The finished image as a plain PNG: the mouse pointer (when shown) and Annotations rendered, Crop applied. */
async function renderFinished(image: AnnotatedImage, render?: FinishedRenderer): Promise<Uint8Array> {
  if (image.model.annotations.length === 0 && image.model.crop === null && !image.model.blank && !mousePointerOf(image)?.shown) {
    return stripEmbedded(image.capture);
  }
  // Never fall back to the bare Capture: that would leak the unannotated (or unblurred) pixels.
  if (!render) throw new Error("This image has Annotations or a Crop and needs a renderer to be exported");
  return render(image);
}

/** The flattened image for use outside the app. Never carries the embedded data or the Capture. */
export async function exportPng(image: AnnotatedImage, render?: FinishedRenderer): Promise<Uint8Array> {
  return stripEmbedded(await renderFinished(image, render));
}

// Embedded payload: u32 BE length of the JSON model, the JSON (UTF-8), then the Capture PNG.
function packEmbedded(image: AnnotatedImage): Uint8Array {
  const model = { ...image.model, formatVersion: formatVersionFor(image.model) };
  const json = new TextEncoder().encode(JSON.stringify(model));
  const out = new Uint8Array(4 + json.length + image.capture.length);
  new DataView(out.buffer).setUint32(0, json.length);
  out.set(json, 4);
  out.set(image.capture, 4 + json.length);
  return out;
}

// One snIM chunk: u8 length of the id, the id (UTF-8), then the picture's PNG.
function packImage(id: string, png: Uint8Array): Uint8Array {
  const name = new TextEncoder().encode(id);
  const out = new Uint8Array(1 + name.length + png.length);
  out[0] = name.length;
  out.set(name, 1);
  out.set(png, 1 + name.length);
  return out;
}

function unpackImage(data: Uint8Array): [string, Uint8Array] {
  const length = data[0]!;
  return [new TextDecoder().decode(data.subarray(1, 1 + length)), data.slice(1 + length)];
}

function unpackEmbedded(data: Uint8Array): AnnotatedImage {
  const jsonLength = new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(0);
  const model = JSON.parse(
    new TextDecoder().decode(data.subarray(4, 4 + jsonLength)),
  ) as AnnotationModel;
  // A file from before Nov 2026 may carry the retired per-image "Show outside the canvas" choice: dropped, so it is
  // never written back (the editor now shows the outside only while cropping).
  delete (model as { showOutside?: unknown }).showOutside;
  // Runs in a file are untrusted (older, newer or damaged): only well-formed ones reach the editor.
  if (Array.isArray(model.annotations)) model.annotations = model.annotations.map((a) => tidyRuns(tailOffToTextBox(a)));
  return { model, capture: data.slice(4 + jsonLength) };
}

/** A Library PNG: visible pixels are the finished image; the editable data rides in a chunk. */
export async function encodeLibraryPng(image: AnnotatedImage, render?: FinishedRenderer): Promise<Uint8Array> {
  let png = insertChunk(await renderFinished(image, render), EMBED_CHUNK, packEmbedded(image));
  const { changedAt } = image.model;
  if (changedAt !== undefined) png = insertChunkAfterHeader(png, CHANGED_CHUNK, packChangedAt(changedAt));
  // Only the pictures an Annotation still uses; the rest are dropped on this save.
  for (const id of usedImageIds(image.model)) {
    const bytes = image.images?.[id];
    if (bytes) png = addChunk(png, IMAGE_CHUNK, packImage(id, bytes));
  }
  return png;
}

function packChangedAt(ms: number): Uint8Array {
  const out = new Uint8Array(8);
  new DataView(out.buffer).setBigUint64(0, BigInt(Math.max(0, Math.round(ms))));
  return out;
}

/** When a Library PNG's Annotations last changed (its `snCT` chunk), or null when it does not say. */
export function changedAtOf(png: Uint8Array): number | null {
  const data = isPng(png) ? findChunk(png, CHANGED_CHUNK) : undefined;
  if (!data || data.length !== 8) return null;
  return Number(new DataView(data.buffer, data.byteOffset, 8).getBigUint64(0));
}

/** A Library PNG's group record (its `snGR` chunk's JSON), or null. */
export function groupChunkOf(png: Uint8Array): string | null {
  const data = isPng(png) ? findChunk(png, GROUP_CHUNK) : undefined;
  return data ? new TextDecoder().decode(data) : null;
}

/** `png` with its group record set to `json` (null removes it); everything else kept. */
export function withGroupChunk(png: Uint8Array, json: string | null): Uint8Array {
  // Nothing to take out: the bytes as they are (rebuilding the chunks would recompute every CRC).
  if (json === null && groupChunkOf(png) === null) return png;
  const plain = removeChunks(png, GROUP_CHUNK);
  return json === null ? plain : insertChunkAfterHeader(plain, GROUP_CHUNK, new TextEncoder().encode(json));
}

/** Read a Library PNG, or any plain PNG (which becomes an Annotated Image with no Annotations). */
export function decodeLibraryPng(bytes: Uint8Array, supportedVersion = SUPPORTED_FORMAT_VERSION): DecodedImage {
  if (!isPng(bytes)) throw new Error("Not a PNG file");
  const embedded = findChunk(bytes, EMBED_CHUNK);
  if (!embedded) return { ...createFromCapture(stripEmbedded(bytes)), readOnly: false };
  const image = unpackEmbedded(embedded);
  const images = Object.fromEntries(findChunks(bytes, IMAGE_CHUNK).map(unpackImage));
  return { ...image, images, readOnly: image.model.formatVersion > supportedVersion };
}

/**
 * "Duplicate": a copy of `image` as it stands (Annotations, Crop, the grown area, Background, pasted pictures), for a
 * new Library entry with a history of its own. Nothing is shared with `image`, so editing one never touches the other.
 */
export function duplicateOf(image: AnnotatedImage): AnnotatedImage {
  // A new entry is new: without the source's change time it sorts by its own (the time it was made).
  const { changedAt: _old, ...model } = image.model;
  return {
    capture: image.capture.slice(),
    model: structuredClone(model),
    ...(image.images ? { images: Object.fromEntries(usedImageIds(image.model).flatMap((id) => (image.images![id] ? [[id, image.images![id]!.slice()]] : []))) } : {}),
  };
}

/**
 * A new entry (Duplicate, Duplicate Original Image) stamped as changed at `at`, the moment it was made: its file name
 * holds that time only to the second, which could sort it behind an image edited in the same second.
 */
export function madeAt(image: AnnotatedImage, at: number): AnnotatedImage {
  return { ...image, model: { ...image.model, changedAt: at } };
}

/**
 * "Duplicate Original Image": a new image of the original Capture alone (no Annotation, Crop, pasted picture or mouse pointer), with
 * `image`'s Background. A blank canvas has no original (callers offer it greyed out); this throws for one.
 */
export function originalOf(image: AnnotatedImage): AnnotatedImage {
  if (image.model.blank) throw new Error("A blank canvas has no original image");
  const model = emptyModel();
  return { capture: image.capture.slice(), model: image.model.background === undefined ? model : { ...model, background: image.model.background } };
}
