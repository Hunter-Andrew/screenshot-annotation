// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { Annotation, ArrowAnnotation, CalloutAnnotation, ImageAnnotation, PenAnnotation, RectAnnotation } from "./annotation";
import { createFromCapture, type AnnotatedImage } from "./annotatedImage";
import { copyAnnotations, offsetAnnotation, PASTE_STEP, pasteOffset, planPaste } from "./annotationClipboard";
import { applyEdit, createEditSession } from "./editSession";
import { DEFAULT_IMAGE_STYLE } from "./annotations/image";
import { MAX_IMAGES } from "./pasteImage";
import { encodeRgbaPng } from "./png";

const capture = () => encodeRgbaPng(1, 1, new Uint8Array([1, 2, 3, 255]));
const stroke = { color: "#e02424", width: 4 };
const arrow: ArrowAnnotation = { id: "a", type: "arrow", x1: 0, y1: 0, x2: 50, y2: 10, stroke, arrowheads: { ends: "end" } };
const rect: RectAnnotation = { id: "r", type: "rect", x: 10, y: 20, width: 30, height: 40, stroke, fill: { mode: "none", color: "#ffff00", opacity: 0.4 } };
const pen: PenAnnotation = { id: "p", type: "pen", points: [{ x: 1, y: 2 }, { x: 3, y: 4 }], stroke };
const picture: ImageAnnotation = { id: "i", type: "image", x: 5, y: 5, width: 10, height: 10, imageId: "pic", ...DEFAULT_IMAGE_STYLE };
const callout = {
  id: "c",
  type: "callout",
  x: 100,
  y: 100,
  width: 80,
  text: "hi",
  tip: { x: -40, y: 60 },
  font: { size: 24, bold: false, italic: false, color: "#e02424" },
  textOutline: { enabled: false, color: "#ffffff", width: 2 },
  stroke,
  fill: { mode: "none", color: "#ffffff", opacity: 1 },
} as CalloutAnnotation;

const PIC_BYTES = new Uint8Array([9, 9, 9]);

function imageWith(...annotations: Annotation[]): AnnotatedImage {
  let image = createFromCapture(capture());
  for (const annotation of annotations) image = applyEdit(image, { kind: "add", annotation });
  return { ...image, images: { pic: PIC_BYTES } };
}

const counter = () => {
  let n = 0;
  return () => `new${++n}`;
};

describe("copyAnnotations", () => {
  it("copies the selected Annotations in their stacking order, whatever order they were selected in", () => {
    const copied = copyAnnotations(imageWith(arrow, rect, pen), ["p", "a"], "img1");
    expect(copied?.annotations.map((a) => a.id)).toEqual(["a", "p"]);
    expect(copied?.sourceId).toBe("img1");
  });

  it("is a copy: later edits of the image do not change it", () => {
    const own = { ...rect };
    const copied = copyAnnotations(imageWith(own), ["r"], "img1")!;
    own.x = 999;
    expect((copied.annotations[0] as RectAnnotation).x).toBe(10);
  });

  it("keeps the bytes of a pasted picture it copies", () => {
    const copied = copyAnnotations(imageWith(picture, rect), ["i"], "img1");
    expect(copied?.images).toEqual({ pic: PIC_BYTES });
  });

  it("is null when nothing selected is there", () => {
    expect(copyAnnotations(imageWith(rect), [], "img1")).toBeNull();
    expect(copyAnnotations(imageWith(rect), ["gone"], "img1")).toBeNull();
  });
});

describe("offsetAnnotation", () => {
  it("moves every kind of geometry", () => {
    expect(offsetAnnotation(arrow, 5, 7)).toMatchObject({ x1: 5, y1: 7, x2: 55, y2: 17 });
    expect(offsetAnnotation(rect, 5, 7)).toMatchObject({ x: 15, y: 27, width: 30, height: 40 });
    expect(offsetAnnotation(pen, 5, 7).points).toEqual([{ x: 6, y: 9 }, { x: 8, y: 11 }]);
  });

  it("leaves a Callout's tail tip relative to its box, so the tail moves along", () => {
    expect(offsetAnnotation(callout, 5, 7)).toMatchObject({ x: 105, y: 107, tip: { x: -40, y: 60 } });
  });
});

describe("pasteOffset", () => {
  const copied = copyAnnotations(imageWith(rect), ["r"], "img1")!;
  it("sets each paste into the same image one step further off", () => {
    expect([0, 1, 2].map((n) => pasteOffset(copied, "img1", n))).toEqual([PASTE_STEP, 2 * PASTE_STEP, 3 * PASTE_STEP]);
  });
  it("puts the first paste into another image where they were", () => {
    expect([0, 1].map((n) => pasteOffset(copied, "img2", n))).toEqual([0, PASTE_STEP]);
  });
});

describe("planPaste", () => {
  it("adds moved copies with new ids on top, as one edit that one Undo takes back", () => {
    const image = imageWith(arrow, rect);
    const copied = copyAnnotations(image, ["a", "r"], "img1")!;
    const plan = planPaste(copied, image, 20, counter());
    if (!plan.ok) throw new Error(plan.message);
    expect(plan.ids).toEqual(["new1", "new2"]);

    const session = createEditSession(image);
    session.apply(plan.edit);
    const ids = session.image.model.annotations.map((a) => a.id);
    expect(ids).toEqual(["a", "r", "new1", "new2"]);
    expect(session.image.model.annotations[2]).toMatchObject({ type: "arrow", x1: 20, y1: 20, x2: 70, y2: 30, stroke });
    expect(session.image.model.annotations[3]).toMatchObject({ type: "rect", x: 30, y: 40 });

    session.undo();
    expect(session.image.model.annotations.map((a) => a.id)).toEqual(["a", "r"]);
  });

  it("hands over a picture's bytes only when the target image does not have them", () => {
    const source = imageWith(picture);
    const copied = copyAnnotations(source, ["i"], "img1")!;
    const other = createFromCapture(capture());
    const into = planPaste(copied, other, 0, counter());
    expect(into.ok && into.images).toEqual({ pic: PIC_BYTES });
    const same = planPaste(copied, source, 20, counter());
    expect(same.ok && same.images).toEqual({});
  });

  it("is refused when it would take the image past the limit of pasted pictures", () => {
    const many = Array.from({ length: MAX_IMAGES }, (_, i) => ({ ...picture, id: `i${i}` }));
    const full = imageWith(...many);
    const copied = copyAnnotations(full, ["i0"], "img1")!;
    const plan = planPaste(copied, full, 20, counter());
    expect(plan).toEqual({ ok: false, message: `An image can hold at most ${MAX_IMAGES} pasted images` });
    // Annotations other than pictures can always be pasted.
    const shapes = copyAnnotations(imageWith(rect), ["r"], "img1")!;
    expect(planPaste(shapes, full, 20, counter()).ok).toBe(true);
  });
});
