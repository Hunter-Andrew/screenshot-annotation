// Copy and paste of Annotations inside the editor: Ctrl+C with Annotations selected, Ctrl+V into the same image or
// another one. Stub canvas; the real-Fabric run is e2e/copyPaste.spec.ts.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createStubKit, type StubKit } from "../canvas/stubKit";
import type { RectAnnotation } from "../core/annotation";
import { createFakeBridge, type FakeBridge } from "../platform/fakeBridge";
import { Editor } from "./Editor";

const PIXELS = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
const rect = (id: string, x: number): RectAnnotation => ({
  id,
  type: "rect",
  x,
  y: 0,
  width: 2,
  height: 1,
  stroke: { color: "#e02424", width: 4 },
  fill: { mode: "none", color: "#facc15", opacity: 0.4 },
});
const MARKER = "Sigil annotations";

beforeAll(() => {
  URL.createObjectURL = () => "blob:capture";
  URL.revokeObjectURL = () => {};
});
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

async function capture(bridge: FakeBridge, kit: StubKit, second = 0) {
  const before = kit.canvases.length;
  await act(async () => bridge.simulateCapture({ width: 2, height: 2, rgba: PIXELS, capturedAt: new Date(2026, 10, 15, 10, 0, second) }));
  await waitFor(() => expect(kit.canvases.length).toBeGreaterThan(before));
}

async function openWithRects(bridge: FakeBridge, kit: StubKit = createStubKit()) {
  render(<Editor bridge={bridge} kit={kit} />);
  await act(async () => {});
  await capture(bridge, kit);
  await userEvent.keyboard("r");
  for (const [id, x] of [["a", 0], ["b", 10], ["c", 20]] as const) await act(async () => kit.latest.draw(rect(id, x)));
  await userEvent.keyboard("v");
  return kit;
}

/** A paste event with `text` on the clipboard (Ctrl+V outside any text field). */
async function paste(text: string) {
  let event!: Event;
  await act(async () => {
    event = new Event("paste", { bubbles: true, cancelable: true });
    const clipboardData = { files: [], items: [], types: text ? ["text/plain"] : [], getData: (t: string) => (t === "text/plain" ? text : "") };
    Object.defineProperty(event, "clipboardData", { value: clipboardData });
    document.body.dispatchEvent(event);
  });
  return event;
}

const rects = (kit: StubKit) => kit.latest.model!.annotations as RectAnnotation[];

describe("Ctrl+C with Annotations selected, then Ctrl+V", () => {
  it("pastes moved copies with new ids on top, selected, as one Undo step; the image is not copied", async () => {
    const bridge = createFakeBridge();
    const kit = await openWithRects(bridge);
    await act(async () => kit.latest.clickMany(["c", "a"]));

    await userEvent.keyboard("{Control>}c{/Control}");
    expect(bridge.copiedImages).toHaveLength(0);
    expect(screen.getByRole("status")).toHaveTextContent("Copied 2 Annotations");

    const event = await paste(MARKER);
    expect(event.defaultPrevented).toBe(true);
    const all = rects(kit);
    expect(all).toHaveLength(5);
    const [first, second] = all.slice(3);
    // In stacking order (a below c), set 20 px off, with ids of their own.
    expect(first).toMatchObject({ x: 20, y: 20, width: 2, height: 1 });
    expect(second).toMatchObject({ x: 40, y: 20 });
    expect(new Set(all.map((r) => r.id)).size).toBe(5);
    expect(kit.latest.selectedIds).toEqual([first!.id, second!.id]);

    await userEvent.keyboard("{Control>}z{/Control}");
    expect(rects(kit).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("sets each further paste into the same image one more step off", async () => {
    const kit = await openWithRects(createFakeBridge());
    await act(async () => kit.latest.click("b"));
    await userEvent.keyboard("{Control>}c{/Control}");
    await paste(MARKER);
    await paste(MARKER);
    expect(rects(kit).slice(3).map((r) => [r.x, r.y])).toEqual([
      [30, 20],
      [50, 40],
    ]);
  });

  it("pastes into another image where they were in the first", async () => {
    const bridge = createFakeBridge();
    const kit = await openWithRects(bridge);
    await act(async () => kit.latest.click("b"));
    await userEvent.keyboard("{Control>}c{/Control}");

    await capture(bridge, kit, 1);
    expect(kit.latest.model!.annotations).toHaveLength(0);
    await paste(MARKER);
    expect(rects(kit)).toHaveLength(1);
    expect(rects(kit)[0]).toMatchObject({ x: 10, y: 0 });
  });

  it("does nothing when the clipboard now holds other text (something was copied since)", async () => {
    const kit = await openWithRects(createFakeBridge());
    await act(async () => kit.latest.click("a"));
    await userEvent.keyboard("{Control>}c{/Control}");

    const event = await paste("some other words");
    expect(event.defaultPrevented).toBe(false);
    expect(rects(kit)).toHaveLength(3);
  });

  it("does nothing before anything was copied", async () => {
    const kit = await openWithRects(createFakeBridge());
    await paste("");
    await paste(MARKER);
    expect(rects(kit)).toHaveLength(3);
  });

  it("is offered in the right-click menu while Annotations are selected", async () => {
    const kit = await openWithRects(createFakeBridge());
    await act(async () => kit.latest.click("a"));
    fireEvent.contextMenu(document.querySelector(".well")!, { clientX: 40, clientY: 50 });
    await userEvent.click(screen.getByRole("menuitem", { name: /^Copy Annotation/ }));
    expect(screen.getByRole("status")).toHaveTextContent("Copied 1 Annotation");
    await paste(MARKER);
    expect(rects(kit)).toHaveLength(4);
  });
});
