// Duplicate and Duplicate Original Image (the canvas's and a Library thumbnail's right-click menus), the rest of the
// Library menu, and the New From Clipboard button. The canvas is the stub kit's; the real one is in e2e/.
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createStubKit, type StubKit } from "../canvas/stubKit";
import { decodeLibraryPng } from "../core/annotatedImage";
import { encodeRgbaPng } from "../core/png";
import { createFakeBridge, type FakeBridge } from "../platform/fakeBridge";
import { Editor } from "./Editor";

const PIXELS = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
const RECT = { id: "r1", type: "rect", x: 0, y: 0, width: 1, height: 1, stroke: { color: "#ff0000", width: 2 }, fill: { mode: "none", color: "#ffffff", opacity: 1 } };

beforeAll(() => {
  URL.createObjectURL = () => "blob:capture";
  URL.revokeObjectURL = () => {};
});
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openWithCapture(bridge: FakeBridge, kit: StubKit = createStubKit(), day = 15) {
  render(<Editor bridge={bridge} kit={kit} />);
  await act(async () => {});
  await act(async () => bridge.simulateCapture({ width: 2, height: 2, rgba: PIXELS, capturedAt: new Date(2026, 10, day) }));
  await waitFor(() => expect(screen.getByText(/Saved to/)).toBeVisible());
  await waitFor(() => expect(kit.canvases.length).toBeGreaterThan(0));
  return kit;
}
async function annotateAndSave(kit: StubKit) {
  kit.latest.draw(RECT as never);
  await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
}
const rightClickCanvas = () => fireEvent.contextMenu(document.querySelector(".well")!, { clientX: 40, clientY: 50 });
const fileModels = (bridge: FakeBridge) => bridge.libraryFiles.map((f) => decodeLibraryPng(f.bytes));
const strip = () => screen.getByRole("list", { name: "Recent captures" });
const thumbs = () => within(strip()).getAllByRole("listitem");
const rightClickThumb = (index: number) => fireEvent.contextMenu(thumbs()[index]!, { clientX: 100, clientY: 600 });
const item = (name: string) => screen.getByRole("menuitem", { name: new RegExp(`^${name}`) });

describe("the canvas menu's Duplicate", () => {
  it("is below Copy Original Image; makes a full copy that opens as the newest image, leaving the source as it was", async () => {
    const bridge = createFakeBridge();
    const kit = await openWithCapture(bridge);
    await annotateAndSave(kit);
    rightClickCanvas();
    const labels = within(screen.getByRole("menu", { name: "Canvas" })).getAllByRole("menuitem").map((b) => b.textContent);
    // The Annotation just drawn is selected: Ctrl+C means it, and the menu offers to copy it too.
    expect(labels).toEqual(["PasteCtrl+V", "Copy AnnotationCtrl+C", "Copy", "Copy Original Image", "Duplicate", "Duplicate Original Image"]);
    expect(screen.getByRole("separator")).toBeInTheDocument();

    await userEvent.click(item("Duplicate$"));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(2));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^Duplicated\. Saved to/));
    const [source, copy] = fileModels(bridge);
    expect(copy!.model.annotations.map((a) => a.id)).toEqual(["r1"]);
    expect(Array.from(copy!.capture)).toEqual(Array.from(source!.capture));
    // It is the open image and the newest in the strip; editing it leaves the source alone.
    expect(within(thumbs()[0]!).getByRole("button", { name: /Open image/ })).toHaveAttribute("aria-current", "true");
    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(kit.latest.model!.annotations).toHaveLength(1); // a fresh history: nothing to undo
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });

  it("Duplicate Original Image opens a new image of the Capture alone, with the source's Background", async () => {
    const bridge = createFakeBridge();
    const kit = await openWithCapture(bridge);
    await annotateAndSave(kit);
    await userEvent.keyboard("{Escape}");
    await userEvent.click(await screen.findByRole("radio", { name: "Dark" }));
    rightClickCanvas();
    await userEvent.click(item("Duplicate Original Image"));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(2));
    const copy = fileModels(bridge)[1]!;
    expect(copy.model.annotations).toEqual([]);
    expect(copy.model.crop).toBeNull();
    expect(copy.model.background).toBe("dark");
    expect(kit.latest.model!.annotations).toEqual([]);
  });

  it("Duplicate Original Image is greyed out on a blank canvas", async () => {
    render(<Editor bridge={createFakeBridge()} kit={createStubKit()} />);
    await act(async () => {});
    await userEvent.click(screen.getByRole("button", { name: /New Blank Canvas/ }));
    await waitFor(() => expect(screen.getByText(/Saved to/)).toBeVisible());
    rightClickCanvas();
    expect(item("Duplicate Original Image")).toBeDisabled();
    expect(item("Duplicate$")).toBeEnabled();
  });
});

describe("a Library thumbnail's right-click menu", () => {
  async function twoImages() {
    const bridge = createFakeBridge();
    const kit = await openWithCapture(bridge);
    await annotateAndSave(kit);
    await act(async () => bridge.simulateCapture({ width: 2, height: 2, rgba: PIXELS, capturedAt: new Date(2026, 10, 16) }));
    await waitFor(() => expect(thumbs()).toHaveLength(2));
    // The annotated image changed after the second Capture's time, so it comes first; the open second Capture is next.
    return { bridge, kit };
  }

  it("offers Open, Copy, Copy Original Image, Duplicate, Duplicate Original Image and, after a divider, Delete", async () => {
    await twoImages();
    rightClickThumb(1);
    const menu = await screen.findByRole("menu", { name: "Library image" });
    expect(within(menu).getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Open", "Copy", "Copy Original Image", "Duplicate", "Duplicate Original Image", "Delete"]);
    await waitFor(() => expect(item("Copy Original Image")).toBeEnabled());
    expect(within(menu).getAllByRole("menuitem").every((b) => !(b as HTMLButtonElement).disabled)).toBe(true);
  });

  it("Duplicate adds the copy as the newest entry without switching away from the open image", async () => {
    const { bridge } = await twoImages();
    rightClickThumb(0); // the older, annotated image (most recently changed)
    await userEvent.click(item("Duplicate$"));
    await waitFor(() => expect(thumbs()).toHaveLength(3));
    const copy = fileModels(bridge)[2]!;
    expect(copy.model.annotations.map((a) => a.id)).toEqual(["r1"]);
    // The copy is first in the strip, then its source; the open image (the second capture) stays open.
    expect(within(thumbs()[0]!).getByRole("button", { name: /Open image/ })).not.toHaveAttribute("aria-current", "true");
    expect(within(thumbs()[2]!).getByRole("button", { name: /Open image/ })).toHaveAttribute("aria-current", "true");
    expect(screen.getByRole("status")).toHaveTextContent(/^Duplicated\. Saved to/);
  });

  it("Duplicate Original Image adds the bare Capture; Copy Original Image copies it; Open opens the image", async () => {
    const { bridge } = await twoImages();
    rightClickThumb(0);
    await userEvent.click(item("Duplicate Original Image"));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(3));
    expect(fileModels(bridge)[2]!.model.annotations).toEqual([]);
    await waitFor(() => expect(thumbs()).toHaveLength(3));

    rightClickThumb(1); // the annotated source, behind the new copy
    await waitFor(() => expect(item("Copy Original Image")).toBeEnabled());
    await userEvent.click(item("Copy Original Image"));
    await waitFor(() => expect(bridge.copiedImages).toHaveLength(1));
    expect(Array.from(bridge.copiedImages[0]!)).toEqual(Array.from(fileModels(bridge)[0]!.capture));

    rightClickThumb(1);
    await userEvent.click(item("Open"));
    await waitFor(() => expect(within(thumbs()[1]!).getByRole("button", { name: /Open image/ })).toHaveAttribute("aria-current", "true"));
  });

  it("Delete deletes the image, with Undo", async () => {
    await twoImages();
    rightClickThumb(1);
    await userEvent.click(item("Delete"));
    await waitFor(() => expect(thumbs()).toHaveLength(1));
    expect(screen.getByRole("button", { name: "Undo delete" })).toBeVisible();
  });

  it("on an image of a multi-selection only Group and Delete are offered, and Delete deletes them all", async () => {
    await twoImages();
    const open = (i: number) => within(thumbs()[i]!).getByRole("button", { name: /Open image/ });
    fireEvent.click(open(0), { ctrlKey: true });
    fireEvent.click(open(1), { ctrlKey: true });
    rightClickThumb(0);
    const menu = screen.getByRole("menu", { name: "Library image" });
    const enabled = within(menu).getAllByRole("menuitem").filter((b) => !(b as HTMLButtonElement).disabled).map((b) => b.textContent);
    expect(enabled).toEqual(["Group (2)", "Delete (2)"]);
    await userEvent.click(item("Delete"));
    await waitFor(() => expect(within(strip()).queryAllByRole("listitem")).toHaveLength(0));
  });

  it("also opens on a thumbnail in All Captures", async () => {
    await twoImages();
    await userEvent.click(screen.getByRole("button", { name: /All Captures/ }));
    const grid = screen.getByRole("region", { name: "All Captures" });
    fireEvent.contextMenu(within(grid).getAllByRole("listitem")[0]!, { clientX: 100, clientY: 100 });
    expect(screen.getByRole("menu", { name: "Library image" })).toBeVisible();
  });
});

describe("New From Clipboard", () => {
  const clipboardWith = (types: string[], blob: Blob) => vi.stubGlobal("navigator", { ...navigator, clipboard: { read: async () => [{ types, getType: async () => blob }] } });

  it("sits between New Blank Canvas and Capture and makes the clipboard's picture a new capture, opened and saved", async () => {
    const bridge = createFakeBridge();
    const kit = createStubKit();
    render(<Editor bridge={bridge} kit={kit} />);
    await act(async () => {});
    const names = screen.getAllByRole("button").map((b) => b.textContent?.trim());
    expect(names.indexOf("New From Clipboard")).toBe(names.indexOf("New Blank Canvas") + 1);
    expect(names.indexOf("Capture")).toBe(names.indexOf("New From Clipboard") + 1);

    const png = encodeRgbaPng(1, 1, new Uint8Array([10, 20, 30, 255]));
    clipboardWith(["image/png"], new Blob([png as BlobPart], { type: "image/png" }));
    await userEvent.click(screen.getByRole("button", { name: "New From Clipboard" }));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(1));
    const made = decodeLibraryPng(bridge.libraryFiles[0]!.bytes);
    expect(Array.from(made.capture)).toEqual(Array.from(png));
    expect(made.model.blank).toBeUndefined();
    expect(bridge.copiedImages).toHaveLength(0); // already on the clipboard: never copied again
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(/^From the clipboard\. Saved to/));
    await waitFor(() => expect(kit.canvases.length).toBeGreaterThan(0));
  });

  it("says so, and makes nothing, when the clipboard has no picture", async () => {
    const bridge = createFakeBridge();
    render(<Editor bridge={bridge} kit={createStubKit()} />);
    await act(async () => {});
    clipboardWith(["text/plain"], new Blob(["x"]));
    await userEvent.click(screen.getByRole("button", { name: "New From Clipboard" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("The clipboard has no picture to use"));
    expect(bridge.libraryFiles).toHaveLength(0);
  });
});
