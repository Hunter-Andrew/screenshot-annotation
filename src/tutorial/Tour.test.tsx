import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createFakeBridge } from "../platform/fakeBridge";
import { Tour } from "./Tour";

const fresh = () => createFakeBridge({ tutorialSeen: false });

describe("the first-run tutorial", () => {
  it("starts on a fresh install and walks through every step with Next, ending with Done", async () => {
    const bridge = fresh();
    const user = userEvent.setup();
    render(<Tour bridge={bridge} captureHotkey="Ctrl+Shift+S" />);
    const dialog = await screen.findByRole("dialog", { name: "Capture the screen" });
    expect(dialog).toHaveTextContent("Press Ctrl+Shift+S in any app");
    expect(dialog).toHaveTextContent("1 of 6");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    expect(screen.getByRole("button", { name: "Next" })).toHaveFocus();
    for (const title of ["Annotate", "Style panel", "Copy or save", "Library Strip", "Settings"]) {
      await user.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByRole("dialog", { name: title })).toBeVisible();
    }
    expect(screen.getByRole("button", { name: "Back" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(bridge.tutorialSeen).toBe(true));
  });

  it("never shows once seen", async () => {
    const bridge = createFakeBridge();
    render(<Tour bridge={bridge} captureHotkey={null} />);
    await act(async () => {});
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("Skip ends it for good", async () => {
    const bridge = fresh();
    render(<Tour bridge={bridge} captureHotkey={null} />);
    await userEvent.click(await screen.findByRole("button", { name: "Skip" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(bridge.tutorialSeen).toBe(true));
  });

  it("keys: Right and Enter go on, Left goes back, Esc skips", async () => {
    const bridge = fresh();
    render(<Tour bridge={bridge} captureHotkey={null} />);
    await screen.findByRole("dialog", { name: "Capture the screen" });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    expect(screen.getByRole("dialog", { name: "Annotate" })).toBeVisible();
    fireEvent.keyDown(document.body, { key: "Enter" });
    expect(screen.getByRole("dialog", { name: "Style panel" })).toBeVisible();
    fireEvent.keyDown(document.body, { key: "ArrowLeft" });
    expect(screen.getByRole("dialog", { name: "Annotate" })).toBeVisible();
    fireEvent.keyDown(document.body, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    await waitFor(() => expect(bridge.tutorialSeen).toBe(true));
  });

  it("does not take keys typed into a text box", async () => {
    const bridge = fresh();
    render(
      <>
        <textarea aria-label="Text" />
        <Tour bridge={bridge} captureHotkey={null} />
      </>,
    );
    await screen.findByRole("dialog", { name: "Capture the screen" });
    fireEvent.keyDown(screen.getByLabelText("Text"), { key: "Escape" });
    expect(screen.getByRole("dialog", { name: "Capture the screen" })).toBeVisible();
  });

  it("Show the tutorial again starts it from the first step", async () => {
    const bridge = createFakeBridge();
    render(<Tour bridge={bridge} captureHotkey={null} />);
    await act(() => bridge.replayTutorial());
    expect(await screen.findByRole("dialog", { name: "Capture the screen" })).toBeVisible();
  });

  it("waits while the full Library grid is open, on the same step", async () => {
    const bridge = fresh();
    const { rerender } = render(<Tour bridge={bridge} captureHotkey={null} />);
    await screen.findByRole("dialog", { name: "Capture the screen" });
    fireEvent.keyDown(document.body, { key: "ArrowRight" });
    rerender(<Tour bridge={bridge} captureHotkey={null} paused />);
    expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<Tour bridge={bridge} captureHotkey={null} />);
    expect(screen.getByRole("dialog", { name: "Annotate" })).toBeVisible();
  });

  it("waits while the window is hidden (a hotkey capture), then comes back", async () => {
    const bridge = fresh();
    render(<Tour bridge={bridge} captureHotkey={null} />);
    await screen.findByRole("dialog", { name: "Capture the screen" });
    const state = Object.getOwnPropertyDescriptor(Document.prototype, "visibilityState")!;
    try {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      act(() => void document.dispatchEvent(new Event("visibilitychange")));
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
      Object.defineProperty(Document.prototype, "visibilityState", state);
    }
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    expect(screen.getByRole("dialog", { name: "Capture the screen" })).toBeVisible();
    expect(bridge.tutorialSeen).toBe(false);
  });
});
