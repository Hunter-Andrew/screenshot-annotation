import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ColorField, type ColorFieldProps } from "./ColorField";
import { localSavedColorsAccess, SavedColorsContext, type SavedColorsAccess } from "./savedColorsAccess";

function setup(color = "#e02424", props: Partial<ColorFieldProps> = {}, colors?: string[]) {
  const onPick = vi.fn();
  const base = localSavedColorsAccess(colors);
  const access: SavedColorsAccess = { ...base, change: vi.fn(base.change), beginPicker: vi.fn(), endPicker: vi.fn(() => false) };
  const ui = (now: string) => (
    <SavedColorsContext.Provider value={access}>
      <ColorField label="Color" color={now} onPick={onPick} {...props} />
      <p>outside</p>
    </SavedColorsContext.Provider>
  );
  const view = render(ui(color));
  const saved = () => access.store.colors.map((c) => c.color);
  return { onPick, access, saved, rerender: (next: string) => view.rerender(ui(next)) };
}
const bar = () => screen.getByRole("button", { name: /^Color: / });
const hex = () => screen.getByRole("textbox", { name: "Hex" });

afterEach(() => {
  delete (window as { EyeDropper?: unknown }).EyeDropper;
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
});

describe("ColorField: the Saved colors", () => {
  it("shows every Saved color; a click picks it and the equal one is ringed", async () => {
    const { onPick } = setup("#2563eb");
    expect(screen.getAllByRole("button", { name: /^Color #/ })).toHaveLength(8);
    expect(screen.getByRole("button", { name: "Color #2563eb" })).toHaveAttribute("aria-pressed", "true");
    await userEvent.click(screen.getByRole("button", { name: "Color #16a34a" }));
    expect(onPick).toHaveBeenLastCalledWith("#16a34a");
  });

  it("offers + only for a color that is not saved, with a contrasting plus, and saves it at the end", async () => {
    const { saved, rerender } = setup("#e02424");
    expect(screen.queryByRole("button", { name: /^Save color/ })).toBeNull();
    rerender("#fde68a");
    const add = screen.getByRole("button", { name: "Save color #fde68a" });
    expect(add).toHaveStyle({ color: "#000000" });
    await userEvent.click(add);
    expect(saved().at(-1)).toBe("#fde68a");
    expect(screen.queryByRole("button", { name: /^Save color/ })).toBeNull();
    rerender("#1e3a8a");
    expect(screen.getByRole("button", { name: "Save color #1e3a8a" })).toHaveStyle({ color: "#ffffff" });
  });

  it("right-click: Replace with selected color (not when equal) and Delete, both through the editor's Undo", async () => {
    const { access, saved } = setup("#14b8a6");
    fireEvent.contextMenu(screen.getByRole("button", { name: "Color #9333ea" }), { clientX: 10, clientY: 10 });
    await userEvent.click(screen.getByRole("menuitem", { name: "Replace with selected color" }));
    expect(saved()[5]).toBe("#14b8a6");
    expect(access.change).toHaveBeenLastCalledWith(expect.objectContaining({ op: "set", color: "#14b8a6" }));

    fireEvent.contextMenu(screen.getByRole("button", { name: "Color #14b8a6" }), { clientX: 10, clientY: 10 });
    expect(screen.getByRole("menuitem", { name: "Replace with selected color" })).toBeDisabled();
    await userEvent.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(saved()).not.toContain("#14b8a6");
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("the menu closes on Escape and on a press outside", async () => {
    setup();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Color #9333ea" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.contextMenu(screen.getByRole("button", { name: "Color #9333ea" }));
    await userEvent.click(screen.getByText("outside"));
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("drags a circle to another place with the pointer (no HTML5 drag and drop: Tauri takes it on Windows), without picking it", () => {
    const { saved, onPick } = setup();
    const red = screen.getByRole("button", { name: "Color #e02424" });
    const blue = screen.getByRole("button", { name: "Color #2563eb" });
    expect(red).not.toHaveAttribute("draggable");
    document.elementFromPoint = () => blue;
    fireEvent.pointerDown(red, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 80, clientY: 10 });
    expect(screen.getByRole("button", { name: "Color #e02424" })).toHaveClass("dragging");
    fireEvent.pointerUp(window, { clientX: 80, clientY: 10 });
    fireEvent.click(screen.getByRole("button", { name: "Color #e02424" }));
    expect(saved().slice(0, 5)).toEqual(["#f97316", "#ffff00", "#16a34a", "#2563eb", "#e02424"]);
    expect(onPick).not.toHaveBeenCalled();
  });

  it("a press that hardly moves is a click, not a drag", () => {
    const { saved, onPick } = setup();
    const red = screen.getByRole("button", { name: "Color #e02424" });
    fireEvent.pointerDown(red, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 12, clientY: 11 });
    fireEvent.pointerUp(window, { clientX: 12, clientY: 11 });
    fireEvent.click(red);
    expect(saved()[0]).toBe("#e02424");
    expect(onPick).toHaveBeenCalledWith("#e02424");
  });

  it("works with no Saved colors at all", () => {
    setup("#e02424", {}, []);
    expect(screen.queryAllByRole("button", { name: /^Color #/ })).toHaveLength(0);
    expect(screen.getByRole("button", { name: "Save color #e02424" })).toBeVisible();
  });

  it("mixed: the bar says so, no +, and Replace is off", () => {
    setup("#123456", { mixed: true });
    expect(bar()).toHaveTextContent("mixed");
    expect(screen.queryByRole("button", { name: /^Save color/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Color #e02424" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.contextMenu(screen.getByRole("button", { name: "Color #e02424" }));
    expect(screen.getByRole("menuitem", { name: "Replace with selected color" })).toBeDisabled();
  });
});

describe("ColorField: the picker", () => {
  it("opens from the bar, with the hex code only inside it", async () => {
    const { access } = setup("#2563eb");
    expect(screen.queryByRole("textbox")).toBeNull();
    await userEvent.click(bar());
    expect(screen.getByRole("dialog", { name: "Color picker" })).toBeVisible();
    expect(hex()).toHaveValue("#2563eb");
    expect(access.beginPicker).toHaveBeenCalledTimes(1);
  });

  it("applies a complete #rrggbb as it is typed; #rgb on Enter; an invalid value applies nothing", async () => {
    const { onPick } = setup();
    await userEvent.click(bar());
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#14B8A6");
    expect(onPick).toHaveBeenLastCalledWith("#14b8a6");
    onPick.mockClear();
    await userEvent.clear(hex());
    await userEvent.type(hex(), "f80");
    expect(onPick).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(onPick).toHaveBeenLastCalledWith("#ff8800");
    onPick.mockClear();
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#zz");
    expect(hex()).toHaveAttribute("aria-invalid", "true");
    expect(onPick).not.toHaveBeenCalled();
  });

  it("changes the color with the brightness slider", () => {
    const { onPick } = setup("#ff0000");
    fireEvent.click(bar());
    fireEvent.change(screen.getByRole("slider", { name: "Brightness" }), { target: { value: "50" } });
    expect(onPick).toHaveBeenLastCalledWith("#800000");
  });

  it("a press outside keeps the color", async () => {
    const { onPick, access, rerender } = setup();
    await userEvent.click(bar());
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#14b8a6");
    rerender("#14b8a6");
    onPick.mockClear();
    await userEvent.click(screen.getByText("outside"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onPick).not.toHaveBeenCalled();
    expect(access.endPicker).toHaveBeenCalledWith(false);
  });

  it.each([["Escape"], ["Cancel"]])("%s puts back the color it opened with", async (how) => {
    const { onPick, access, rerender } = setup();
    await userEvent.click(bar());
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#14b8a6");
    rerender("#14b8a6");
    if (how === "Escape") await userEvent.keyboard("{Escape}");
    else await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(access.endPicker).toHaveBeenCalledWith(true);
    expect(onPick).toHaveBeenLastCalledWith("#e02424");
  });

  it("Cancel leaves putting back to the editor when it took back the Annotation's edits", async () => {
    const { onPick, access, rerender } = setup();
    vi.mocked(access.endPicker).mockReturnValue(true);
    await userEvent.click(bar());
    await userEvent.clear(hex());
    await userEvent.type(hex(), "#14b8a6");
    rerender("#14b8a6");
    onPick.mockClear();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onPick).not.toHaveBeenCalled();
  });

  it("Escape with the picker open is not seen by the rest of the window", async () => {
    setup();
    const seen = vi.fn();
    window.addEventListener("keydown", seen);
    await userEvent.click(bar());
    await userEvent.keyboard("{Escape}");
    window.removeEventListener("keydown", seen);
    expect(seen).not.toHaveBeenCalled();
  });

  it("the eyedropper asks the platform (the screen is frozen in the capture overlay), not the webview", async () => {
    const pickScreenColor = vi.fn(async () => "#ABCDEF");
    const onPick = vi.fn();
    render(
      <SavedColorsContext.Provider value={{ ...localSavedColorsAccess(), pickScreenColor }}>
        <ColorField label="Color" color="#e02424" onPick={onPick} />
      </SavedColorsContext.Provider>,
    );
    await userEvent.click(bar());
    await act(async () => void (await userEvent.click(screen.getByRole("button", { name: "Eyedropper" }))));
    expect(pickScreenColor).toHaveBeenCalledTimes(1);
    expect(onPick).toHaveBeenLastCalledWith("#abcdef");

    pickScreenColor.mockResolvedValueOnce(null as unknown as string); // Esc in the overlay
    onPick.mockClear();
    await act(async () => void (await userEvent.click(screen.getByRole("button", { name: "Eyedropper" }))));
    expect(onPick).not.toHaveBeenCalled();
  });

  it("without the platform's eyedropper: the webview's where it has one, and off where it has none", async () => {
    setup();
    await userEvent.click(bar());
    expect(screen.getByRole("button", { name: "Eyedropper" })).toBeDisabled();
    await userEvent.click(screen.getByText("outside"));

    const { onPick } = setup();
    (window as { EyeDropper?: unknown }).EyeDropper = class {
      open = async () => ({ sRGBHex: "#ABCDEF" });
    };
    await userEvent.click(screen.getAllByRole("button", { name: /^Color: / })[1]!);
    await act(async () => void (await userEvent.click(screen.getByRole("button", { name: "Eyedropper" }))));
    expect(onPick).toHaveBeenLastCalledWith("#abcdef");
  });
});
