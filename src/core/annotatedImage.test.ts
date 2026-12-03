// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  type AnnotatedImage,
  createBlank,
  changedAtOf,
  createFromCapture,
  decodeLibraryPng,
  duplicateOf,
  encodeLibraryPng,
  exportPng,
  type FinishedRenderer,
  originalOf,
} from "./annotatedImage";
import { type ArrowAnnotation, emptyModel } from "./annotation";
import { applyEdit } from "./editSession";
import { encodeRgbaPng, insertChunk, readChunks, readSize } from "./png";
import { decodePixels, hasChunk } from "./testing";

// 2x2: red, green / blue, translucent grey
const PIXELS = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 250, 250, 250, 128];
const capturePng = () => encodeRgbaPng(2, 2, new Uint8Array(PIXELS));

// 2x2 all white: stands in for "the finished image" a renderer produced.
const FINISHED = [255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255];
const finishedPng = () => encodeRgbaPng(2, 2, new Uint8Array(FINISHED));

const ARROW: ArrowAnnotation = {
  id: "a1",
  type: "arrow",
  x1: 0,
  y1: 0,
  x2: 2,
  y2: 2,
  stroke: { color: "#e02424", width: 4 },
  arrowheads: { ends: "both" },
};
const annotated = (): AnnotatedImage =>
  applyEdit(createFromCapture(capturePng()), { kind: "add", annotation: ARROW });

describe("Annotated Image storage (ADR 0004)", () => {
  it("round-trips a Capture and its empty Annotation model through a Library PNG", async () => {
    const image = createFromCapture(capturePng());
    const decoded = decodeLibraryPng(await encodeLibraryPng(image));

    expect(decoded.model).toEqual({ formatVersion: 1, annotations: [], crop: null });
    expect(decoded.readOnly).toBe(false);
    expect(decodePixels(decoded.capture)).toEqual({ width: 2, height: 2, rgba: PIXELS });
  });

  it("makes the Library PNG's visible pixels the finished image", async () => {
    const library = await encodeLibraryPng(createFromCapture(capturePng()));

    expect(decodePixels(library)).toEqual({ width: 2, height: 2, rgba: PIXELS });
  });

  it("exports a plain PNG: same pixels, no embedded chunk, no Capture", async () => {
    const image = createFromCapture(capturePng());
    const library = await encodeLibraryPng(image);
    expect(hasChunk(library, "snAP")).toBe(true);

    const exported = await exportPng(image);

    expect(hasChunk(exported, "snAP")).toBe(false);
    expect(exported.length).toBeLessThan(library.length);
    expect(decodePixels(exported)).toEqual({ width: 2, height: 2, rgba: PIXELS });
  });

  it("opens a plain PNG as an Annotated Image with no Annotations", () => {
    const decoded = decodeLibraryPng(capturePng());

    expect(decoded.model.annotations).toEqual([]);
    expect(decoded.model.crop).toBeNull();
    expect(decodePixels(decoded.capture).rgba).toEqual(PIXELS);
  });

  it("opens a file from a newer format version read-only", async () => {
    const image = createFromCapture(capturePng());
    const newer = await encodeLibraryPng({ ...image, model: { ...image.model, formatVersion: 99 } });

    expect(decodeLibraryPng(newer).readOnly).toBe(true);
  });

  it("rejects bytes that are not a PNG", () => {
    expect(() => decodeLibraryPng(new Uint8Array([1, 2, 3]))).toThrow(/PNG/);
  });
});

describe("Annotated Image with Annotations", () => {
  const render: FinishedRenderer = async () => finishedPng();

  it("round-trips Arrow Annotations through a Library PNG, still editable", async () => {
    const decoded = decodeLibraryPng(await encodeLibraryPng(annotated(), render));

    expect(decoded.model.annotations).toEqual([ARROW]);
    expect(decoded.readOnly).toBe(false);
    // The original Capture rides along untouched; the visible pixels are the finished image.
    expect(decodePixels(decoded.capture).rgba).toEqual(PIXELS);
  });

  it("shows the renderer's finished image as the Library PNG's visible pixels", async () => {
    const library = await encodeLibraryPng(annotated(), render);

    expect(decodePixels(library).rgba).toEqual(FINISHED);
    expect(hasChunk(library, "snAP")).toBe(true);
  });

  it("hands the renderer the whole Annotated Image", async () => {
    const seen: AnnotatedImage[] = [];

    await exportPng(annotated(), async (image) => (seen.push(image), finishedPng()));

    expect(seen).toHaveLength(1);
    expect(seen[0]!.model.annotations).toEqual([ARROW]);
    expect(decodePixels(seen[0]!.capture).rgba).toEqual(PIXELS);
  });

  it("exports the finished image as a plain PNG even if the renderer left the chunk in", async () => {
    const leaky: FinishedRenderer = async (image) =>
      insertChunk(finishedPng(), "snAP", image.capture);

    const exported = await exportPng(annotated(), leaky);

    expect(hasChunk(exported, "snAP")).toBe(false);
    expect(decodePixels(exported).rgba).toEqual(FINISHED);
  });

  it("refuses to export Annotations it cannot draw, rather than leak the bare Capture", async () => {
    await expect(exportPng(annotated())).rejects.toThrow(/renderer/);
    await expect(encodeLibraryPng(annotated())).rejects.toThrow(/renderer/);
  });

  it("does not call the renderer when there is nothing to draw", async () => {
    let calls = 0;
    const counting: FinishedRenderer = async () => (calls++, finishedPng());

    await exportPng(createFromCapture(capturePng()), counting);

    expect(calls).toBe(0);
  });
});

describe("a blank canvas (no screenshot)", () => {
  it("is an Annotated Image flagged blank, of the asked size, with the Background stored", async () => {
    const image = await createBlank({ width: 40, height: 30, background: "white" });

    expect(image.model).toMatchObject({ blank: true, background: "white", annotations: [], crop: null });
    expect(readSize(image.capture)).toEqual({ width: 40, height: 30 });
    expect(decodePixels(image.capture).rgba.every((v) => v === 0)).toBe(true);
  });

  it("keeps the blank flag through a Library PNG", async () => {
    const image = await createBlank({ width: 4, height: 4, background: "dark" });
    const decoded = decodeLibraryPng(await encodeLibraryPng(image, async () => finishedPng()));

    expect(decoded.model.blank).toBe(true);
    expect(decoded.model.background).toBe("dark");
  });

  it("is never exported as its bare transparent bitmap: the Background needs the renderer", async () => {
    const image = await createBlank({ width: 4, height: 4, background: "white" });

    await expect(exportPng(image)).rejects.toThrow(/renderer/);
    expect(decodePixels(await exportPng(image, async () => finishedPng())).width).toBe(2);
  });
});

describe("duplicateOf and originalOf", () => {
  const source = () => {
    const image = createFromCapture(encodeRgbaPng(1, 1, new Uint8Array([1, 2, 3, 255])));
    image.model.annotations.push({ id: "a", type: "rect", x: 0, y: 0, width: 1, height: 1, stroke: { color: "#ff0000", width: 2 }, fill: { mode: "none", color: "#ffffff", opacity: 1 } } as never);
    image.model.crop = { x: 0, y: 0, width: 1, height: 1 };
    image.model.background = "dark";
    return image;
  };

  it("a duplicate is the whole image, sharing nothing with the source", () => {
    const from = source();
    const copy = duplicateOf(from);
    expect(copy.model).toEqual(from.model);
    expect(Array.from(copy.capture)).toEqual(Array.from(from.capture));
    copy.model.annotations.length = 0;
    copy.capture[0] = 0;
    expect(from.model.annotations).toHaveLength(1);
    expect(from.capture[0]).not.toBe(0);
  });

  it("the original is the Capture alone with the source's Background, and a blank canvas has none", async () => {
    const original = originalOf(source());
    expect(original.model).toEqual({ ...emptyModel(), background: "dark" });
    const blank = await createBlank({ width: 2, height: 2, background: "white" });
    expect(() => originalOf(blank)).toThrow();
  });
});

describe("the change time (snCT)", () => {
  const render: FinishedRenderer = async () => finishedPng();
  const changed = (at: number): AnnotatedImage => {
    const image = annotated();
    return { ...image, model: { ...image.model, changedAt: at } };
  };

  it("is written right after IHDR, read back, and kept in the model", async () => {
    const at = Date.UTC(2026, 11, 3, 9, 30, 0);
    const png = await encodeLibraryPng(changed(at), render);
    expect(readChunks(png).map((c) => c.type).slice(0, 2)).toEqual(["IHDR", "snCT"]);
    expect(changedAtOf(png)).toBe(at);
    expect(decodeLibraryPng(png).model.changedAt).toBe(at);
  });

  it("is absent from an image that never changed, and from a plain PNG", async () => {
    const png = await encodeLibraryPng(annotated(), render);
    expect(hasChunk(png, "snCT")).toBe(false);
    expect(changedAtOf(png)).toBeNull();
    expect(changedAtOf(capturePng())).toBeNull();
  });

  it("never reaches an Export", async () => {
    const out = await exportPng(changed(5), render);
    expect(hasChunk(out, "snCT")).toBe(false);
  });

  it("is not copied by Duplicate: the copy is a new entry", () => {
    expect(duplicateOf(changed(5)).model.changedAt).toBeUndefined();
  });
});
