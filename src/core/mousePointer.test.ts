// @vitest-environment node
// The mouse pointer recorded with a Capture (ADR 0014): a layer of its own that can be shown or hidden at any time.
import { describe, expect, it, vi } from "vitest";
import { createFromCapture, decodeLibraryPng, duplicateOf, encodeLibraryPng, exportPng, mousePointerOf, originalOf } from "./annotatedImage";
import { createEditSession } from "./editSession";
import { parseHistory, serializeHistory } from "./historyFile";
import { encodeRgbaPng } from "./png";

const capture = encodeRgbaPng(4, 4, new Uint8Array(64).fill(255));
const picture = encodeRgbaPng(1, 2, new Uint8Array([1, 2, 3, 255, 4, 5, 6, 128]));
const place = { x: 2, y: 1, width: 1, height: 2 };
const taken = (shown: boolean) => createFromCapture(capture, { ...place, shown, png: picture });
const render = async () => encodeRgbaPng(4, 4, new Uint8Array(64).fill(9));

describe("the mouse pointer of an image", () => {
  it("is kept beside the Capture, which stays as taken, and survives the Library file shown or hidden", async () => {
    for (const shown of [true, false]) {
      const image = taken(shown);
      expect(image.capture).toEqual(capture);
      const back = decodeLibraryPng(await encodeLibraryPng(image, render));
      expect(back.capture).toEqual(capture);
      expect(mousePointerOf(back)).toEqual({ ...place, shown });
      expect(Object.values(back.images!)).toEqual([picture]);
      expect(back.readOnly).toBe(false);
    }
  });

  it("is in an Export only while it is shown, and a hidden one leaves nothing behind in the file", async () => {
    const renderer = vi.fn(render);
    expect(await exportPng(taken(false), renderer)).toEqual(capture);
    expect(renderer).not.toHaveBeenCalled();
    await exportPng(taken(true), renderer);
    expect(renderer).toHaveBeenCalledOnce();
  });

  it("is shown and hidden as one undo step, which the history file keeps", () => {
    const session = createEditSession(taken(false));
    session.apply({ kind: "setMousePointer", shown: true });
    expect(mousePointerOf(session.image)?.shown).toBe(true);
    session.undo();
    expect(mousePointerOf(session.image)?.shown).toBe(false);
    session.redo();
    expect(mousePointerOf(session.image)?.shown).toBe(true);
    const file = { hash: "h", touchedAt: 1, history: session.history };
    expect(parseHistory(serializeHistory(file))).toEqual(file);
  });

  it("gives no step when nothing changes or none was recorded", () => {
    const same = createEditSession(taken(true));
    same.apply({ kind: "setMousePointer", shown: true });
    expect(same.canUndo).toBe(false);
    const none = createEditSession(createFromCapture(capture));
    none.apply({ kind: "setMousePointer", shown: true });
    expect(none.canUndo).toBe(false);
    expect(mousePointerOf(none.image)).toBeNull();
  });

  it("goes along with a Duplicate, not with a duplicate of the original image", () => {
    expect(mousePointerOf(duplicateOf(taken(true)))).toEqual({ ...place, shown: true });
    expect(mousePointerOf(originalOf(taken(true)))).toBeNull();
  });
});
