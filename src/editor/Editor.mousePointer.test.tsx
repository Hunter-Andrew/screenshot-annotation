// The top bar's Show Mouse switch: shows or hides the mouse pointer recorded with the open image, and the choice sticks for
// new Captures (ADR 0014). The canvas is the stub kit's; the real one is in e2e/mouse-pointer.spec.ts.
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeAll, describe, expect, it } from "vitest";
import { createStubKit } from "../canvas/stubKit";
import { decodeLibraryPng, mousePointerOf } from "../core/annotatedImage";
import { createFakeBridge, type FakeBridge } from "../platform/fakeBridge";
import { Editor } from "./Editor";

beforeAll(() => {
  URL.createObjectURL = () => "blob:capture";
  URL.revokeObjectURL = () => {};
});

async function openEditor(bridge: FakeBridge) {
  const kit = createStubKit();
  render(<Editor bridge={bridge} kit={kit} />);
  await act(async () => {});
  return kit;
}

const shoot = (bridge: FakeBridge, withPointer = true) =>
  act(async () =>
    bridge.simulateCapture({
      width: 8,
      height: 8,
      rgba: new Uint8Array(256).fill(255),
      ...(withPointer ? { pointer: { x: 3, y: 2, width: 1, height: 1, rgba: [0, 0, 0, 255] } } : {}),
    }),
  );
const mouse = () => screen.getByRole("switch", { name: "Show Mouse" });

describe("the Show Mouse switch", () => {
  it("sits after the delay timer and is off on a fresh install, so a new capture hides the pointer", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    expect(document.querySelector(".delay-capture")!.nextElementSibling).toBe(mouse());
    await shoot(bridge);
    expect(mouse()).toHaveAttribute("aria-checked", "false");
    await waitFor(() => expect(kit.latest.model?.mousePointer).toEqual({ x: 3, y: 2, width: 1, height: 1, shown: false }));
  });

  it("shows the pointer in the open image, saves it, sticks for the next capture, and Undo hides it again", async () => {
    const bridge = createFakeBridge();
    const kit = await openEditor(bridge);
    await shoot(bridge);

    await userEvent.click(mouse());
    expect(mouse()).toHaveAttribute("aria-checked", "true");
    expect(kit.latest.model?.mousePointer?.shown).toBe(true);
    expect(bridge.imageSettings.showMousePointer).toBe(true);
    await waitFor(() => expect(mousePointerOf(decodeLibraryPng(bridge.libraryFiles.at(-1)!.bytes))?.shown).toBe(true), { timeout: 3000 });

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(mouse()).toHaveAttribute("aria-checked", "false");

    await shoot(bridge);
    expect(mouse()).toHaveAttribute("aria-checked", "true");
    await waitFor(() => expect(kit.latest.model?.mousePointer?.shown).toBe(true));
  });

  it("with no pointer recorded only sets what new captures do, and says so", async () => {
    const bridge = createFakeBridge();
    await openEditor(bridge);
    await shoot(bridge, false);
    await userEvent.click(mouse());
    expect(bridge.imageSettings.showMousePointer).toBe(true);
    expect(mouse()).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("New captures will show the mouse pointer (this image has none recorded)")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo" })).toBeDisabled();
  });
});
