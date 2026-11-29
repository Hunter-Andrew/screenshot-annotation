// The "New Blank Canvas" button and Ctrl+N: an Annotated Image with no screenshot, of the Settings' size, coloured by
// the Background Setting. The canvas is the stub kit's; the real one is in e2e/.
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createStubKit, type StubKit } from "../canvas/stubKit";
import { decodeLibraryPng } from "../core/annotatedImage";
import { readSize } from "../core/png";
import { createFakeBridge, type FakeBridge } from "../platform/fakeBridge";
import { Editor } from "./Editor";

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

const newButton = () => screen.getByRole("button", { name: "New Blank Canvas" });
const saved = (bridge: FakeBridge) => decodeLibraryPng(bridge.libraryFiles.at(-1)!.bytes);

describe("New Blank Canvas", () => {
  it("sits first in the top bar, then New From Clipboard and Capture, with a tooltip naming Ctrl+N", async () => {
    await openEditor(createFakeBridge());
    const buttons = [...document.querySelectorAll(".topbar button")];
    expect(buttons.indexOf(newButton())).toBe(0);
    expect(buttons.indexOf(newButton())).toBe(buttons.indexOf(screen.getByRole("button", { name: "Capture" })) - 2);
    expect(newButton()).toHaveAttribute("title", "New Blank Canvas (Ctrl+N)");
  });

  it("opens a blank image of the Settings' size, saved to the Library with the Background Setting", async () => {
    const bridge = createFakeBridge();
    await bridge.setBlankWidth(64);
    await bridge.setBlankHeight(48);
    await bridge.setImageBackground("white");
    const kit = await openEditor(bridge);

    await userEvent.click(newButton());
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(1));

    // The canvas follows the new image in an effect, which can land a moment after the file is written (slow CI runners).
    await waitFor(() => expect(kit.latest.model).toMatchObject({ blank: true, background: "white", annotations: [] }));
    const image = saved(bridge);
    expect(image.model.blank).toBe(true);
    expect(readSize(image.capture)).toEqual({ width: 64, height: 48 });
  });

  it("is made by Ctrl+N too, and each press makes another image", async () => {
    const bridge = createFakeBridge();
    await openEditor(bridge);

    await act(async () => void fireEvent.keyDown(document.body, { key: "n", ctrlKey: true }));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(1));
    await act(async () => void fireEvent.keyDown(document.body, { key: "n", ctrlKey: true }));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(2));
  });

  it("disables Copy Original Image on a blank canvas (there is no original)", async () => {
    const bridge = createFakeBridge();
    await openEditor(bridge);
    await userEvent.click(newButton());
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(1));

    fireEvent.contextMenu(document.querySelector(".well")!, { clientX: 40, clientY: 50 });
    expect(screen.getByRole("menuitem", { name: /Copy Original Image/ })).toBeDisabled();
    expect(screen.getByRole("menuitem", { name: /^Paste/ })).toBeEnabled();
  });
});
