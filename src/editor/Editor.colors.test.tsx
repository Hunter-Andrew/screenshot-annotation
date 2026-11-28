// Saved colors and the Selected color in the real Editor with the stub canvas (custom-colors spec): one list
// for every color control of every tool, the picker restyles through the same path as a circle (undo,
// auto-save, sticky styles), Cancel takes it all back, and Replace and Delete of a Saved color are undo steps.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createStubKit, type StubKit } from "../canvas/stubKit";
import { decodeLibraryPng } from "../core/annotatedImage";
import type { RectAnnotation } from "../core/annotation";
import { createFakeBridge, type FakeBridge } from "../platform/fakeBridge";
import { Editor } from "./Editor";

const PIXELS = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
const RECT: RectAnnotation = {
  id: "r1",
  type: "rect",
  x: 0,
  y: 0,
  width: 2,
  height: 1,
  stroke: { color: "#e02424", width: 4 },
  fill: { mode: "solid", color: "#facc15", opacity: 0.4 },
};
const OTHER: RectAnnotation = { ...RECT, id: "r2", stroke: { color: "#2563eb", width: 4 }, fill: { ...RECT.fill, color: "#16a34a" } };

beforeAll(() => {
  URL.createObjectURL = () => "blob:capture";
  URL.revokeObjectURL = () => {};
});
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

async function openEditor(bridge: FakeBridge, kit: StubKit = createStubKit()) {
  render(<Editor bridge={bridge} kit={kit} />);
  await act(async () => {});
  return kit;
}
async function capture(bridge: FakeBridge, capturedAt = new Date(2026, 10, 15, 13, 45, 1)) {
  const before = bridge.libraryFiles.length;
  await act(async () => bridge.simulateCapture({ width: 2, height: 2, rgba: PIXELS, capturedAt }));
  await waitFor(() => expect(bridge.libraryFiles).toHaveLength(before + 1));
  await waitFor(() => expect(screen.getByText(/Saved to/)).toBeVisible());
}
const savedModel = (bridge: FakeBridge, index = 0) => decodeLibraryPng(bridge.libraryFiles[index]!.bytes).model;
const autosave = () => act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
const draw = async (kit: StubKit, annotation: RectAnnotation) => {
  await waitFor(() => expect(kit.canvases.length).toBeGreaterThan(0));
  await act(async () => kit.latest.draw(annotation));
};
const bar = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}: `) });
const outside = () => userEvent.click(screen.getByRole("heading", { name: "Style" }));
/** Open the picker of `label`, type `hex` into it, and close it with a press outside (keeps it). */
async function pick(label: string, hex: string) {
  await userEvent.click(bar(label));
  const field = screen.getByRole("textbox", { name: "Hex" });
  await userEvent.clear(field);
  await userEvent.type(field, hex);
  await outside();
}
const undo = () => userEvent.click(screen.getByRole("button", { name: "Undo" }));
const redo = () => userEvent.click(screen.getByRole("button", { name: "Redo" }));
const rightClick = (name: string) => fireEvent.contextMenu(screen.getByRole("button", { name }), { clientX: 20, clientY: 20 });
const circles = (label = "Color") => within(screen.getByRole("group", { name: label })).getAllByRole("button").map((b) => b.getAttribute("aria-label"));

describe("Saved colors in the editor", () => {
  it("every color control shows a Selected color bar and the same circles", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, RECT);
    expect(bar("Color")).toHaveAccessibleName("Color: #e02424");
    expect(bar("Fill color")).toHaveAccessibleName("Fill color: #facc15");
    expect(screen.getByRole("button", { name: "Save fill color #facc15" })).toBeVisible(); // not a Saved color

    await userEvent.keyboard("{Escape}t");
    expect(bar("Text color")).toHaveAccessibleName("Text color: #e02424");
    expect(bar("Outline color")).toHaveAccessibleName("Outline color: #ffffff");
  });

  it("a color saved from one tool is offered by every other tool and color control", async () => {
    const bridge = createFakeBridge();
    await openEditor(bridge);
    await capture(bridge);
    await userEvent.keyboard("p");
    await pick("Color", "#14b8a6");
    await userEvent.click(screen.getByRole("button", { name: "Save color #14b8a6" }));
    expect(bridge.savedColors.at(-1)).toBe("#14b8a6");

    await userEvent.keyboard("a");
    expect(screen.getByRole("button", { name: "Color #14b8a6" })).toBeVisible();
    await userEvent.keyboard("x"); // Text box: Stroke, Fill, Font
    expect(screen.getAllByRole("button", { name: /#14b8a6$/ }).length).toBeGreaterThanOrEqual(3);
  });

  it("the picker restyles the selected Annotation, saved, as ONE undo step however long it is open", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, RECT);
    await autosave();

    await userEvent.click(bar("Color"));
    const field = screen.getByRole("textbox", { name: "Hex" });
    for (const hex of ["#111111", "#222222", "#2563eb"]) {
      await userEvent.clear(field);
      await userEvent.type(field, hex);
      await act(async () => void (await vi.advanceTimersByTimeAsync(2000))); // far apart: would be separate steps
    }
    await outside();
    await autosave();
    expect(savedModel(bridge).annotations[0]).toMatchObject({ stroke: { color: "#2563eb", width: 4 } });

    await undo();
    await waitFor(() => expect(bar("Color")).toHaveAccessibleName("Color: #e02424"));
    await redo();
    await waitFor(() => expect(bar("Color")).toHaveAccessibleName("Color: #2563eb"));
  });

  it("Cancel and Escape take the picker's changes back and leave no undo step", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, RECT);
    await autosave();

    for (const close of ["cancel", "escape"]) {
      await userEvent.click(bar("Color"));
      const field = screen.getByRole("textbox", { name: "Hex" });
      await userEvent.clear(field);
      await userEvent.type(field, "#2563eb");
      expect(bar("Color")).toHaveAccessibleName("Color: #2563eb"); // live
      if (close === "cancel") await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
      else await userEvent.keyboard("{Escape}");
      expect(bar("Color")).toHaveAccessibleName("Color: #e02424");
    }
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(kit.latest.selected).toContain("r1"); // Escape closed the picker only: still selected
    await undo(); // takes back the drawing itself: the picker left nothing
    await waitFor(() => expect(kit.latest.model?.annotations).toHaveLength(0));
  });

  it("with nothing selected, the picker sets the active tool's color (sticky) and Cancel puts it back", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await userEvent.keyboard("r");
    await pick("Color", "#9333ea");
    expect(kit.latest.drawStyle).toMatchObject({ stroke: { color: "#9333ea", width: 4 } });

    await userEvent.click(bar("Color"));
    const field = screen.getByRole("textbox", { name: "Hex" });
    await userEvent.clear(field);
    await userEvent.type(field, "#000000");
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(kit.latest.drawStyle).toMatchObject({ stroke: { color: "#9333ea" } });
  });

  it("typing in the hex field never triggers a tool shortcut, delete or undo of the picture", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, RECT);
    const before = kit.latest.tool;

    await userEvent.click(bar("Color"));
    const field = screen.getByRole("textbox", { name: "Hex" });
    await userEvent.click(field);
    await userEvent.keyboard("{Control>}a{/Control}");
    await userEvent.keyboard("realtv{Backspace}{Delete}{Control>}z{/Control}");
    await userEvent.keyboard("{Escape}");
    await autosave();

    expect(kit.latest.tool).toBe(before);
    expect(savedModel(bridge).annotations).toHaveLength(1);
    expect(savedModel(bridge).annotations[0]).toMatchObject({ stroke: { color: "#e02424" } });
  });

  it("the bar follows another selection and undo", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, RECT);
    await userEvent.click(screen.getByRole("button", { name: "Color #16a34a" }));
    expect(bar("Color")).toHaveAccessibleName("Color: #16a34a");
    await undo();
    await waitFor(() => expect(bar("Color")).toHaveAccessibleName("Color: #e02424"));
    await draw(kit, OTHER);
    await waitFor(() => expect(bar("Color")).toHaveAccessibleName("Color: #2563eb"));
  });
});

describe("Replace and Delete of a Saved color", () => {
  it("are undo and redo steps; Undo of Replace finds the circle where it was moved to", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, OTHER); // selected, blue
    await pick("Color", "#ff69b4");
    await autosave();

    rightClick("Color #e02424");
    await userEvent.click(screen.getByRole("menuitem", { name: "Replace with selected color" }));
    expect(bridge.savedColors[0]).toBe("#ff69b4");
    // Reorder the pink circle to the 5th place (not undoable).
    const blue = screen.getByRole("button", { name: "Color #2563eb" });
    document.elementFromPoint = () => blue;
    fireEvent.pointerDown(screen.getAllByRole("button", { name: "Color #ff69b4" })[0]!, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 100, clientY: 0 });
    fireEvent.pointerUp(window, { clientX: 100, clientY: 0 });
    delete (document as { elementFromPoint?: unknown }).elementFromPoint;
    expect(bridge.savedColors[4]).toBe("#ff69b4");

    rightClick("Color #9333ea");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(bridge.savedColors).not.toContain("#9333ea");

    await undo(); // the Delete
    expect(bridge.savedColors[5]).toBe("#9333ea");
    await undo(); // the Replace: the circle in 5th place is red again
    expect(bridge.savedColors[4]).toBe("#e02424");
    expect(circles()[4]).toBe("Color #e02424");
    await redo();
    expect(bridge.savedColors[4]).toBe("#ff69b4");
    expect(savedModel(bridge).annotations[0]).toMatchObject({ stroke: { color: "#ff69b4" } }); // the Annotation is untouched
  });

  it("are never written to the history file, and still undo after switching images in the same run", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await capture(bridge);
    await draw(kit, RECT);
    await autosave();
    rightClick("Color #2563eb");
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    await autosave();
    for (const file of bridge.historyFiles.values()) expect(file.text).not.toContain("savedColors");

    await capture(bridge, new Date(2026, 10, 15, 13, 46, 2)); // another image
    const strip = screen.getByRole("region", { name: "Library Strip" });
    await userEvent.click(within(strip).getByRole("button", { name: "Open image from 15 Nov 2026 13:45:01" }));
    await waitFor(() => expect(kit.latest.model?.annotations).toHaveLength(1));
    await undo();
    await waitFor(() => expect(bridge.savedColors).toContain("#2563eb"));
  });
});
