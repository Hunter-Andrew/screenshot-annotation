import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createFakeBridge } from "../platform/fakeBridge";
import { SHORTCUT_REGISTRY } from "../shared/shortcutRegistry";
import { renderShortcuts } from "./renderShortcuts";

function group(name: string) {
  return screen.getByRole("group", { name });
}

describe("Settings > Shortcuts", () => {
  it("groups shortcuts Capture / Demo tools / Editor window / Capture overlay / Editor / Drawing mode in that order", () => {
    renderShortcuts(createFakeBridge());
    const names = within(screen.getByRole("region", { name: "Shortcuts" })).getAllByRole("group").map((g) => g.getAttribute("aria-label"));
    expect(names).toEqual(["Capture", "Demo tools", "Editor window", "Capture overlay", "Editor", "Drawing mode"]);
  });

  it("lists Space and M under Capture overlay with their bindings", () => {
    renderShortcuts(createFakeBridge());
    const overlay = within(group("Capture overlay"));
    expect(overlay.getByRole("listitem", { name: "Capture the whole monitor under the cursor" })).toHaveTextContent("Space");
    expect(overlay.getByRole("listitem", { name: "Toggle the magnifier" })).toHaveTextContent("M");
    expect(overlay.queryByRole("listitem", { name: "Arrow" })).toBeNull();
  });

  it("lists a tool key under Editor", () => {
    renderShortcuts(createFakeBridge());
    expect(within(group("Editor")).getByRole("listitem", { name: "Arrow" })).toHaveTextContent("A");
  });

  it("lets every editor tool key be changed, and keeps Bring forward, Send back and the zoom keys fixed (Microsoft Store ticket 16)", () => {
    renderShortcuts(createFakeBridge());
    const editor = within(group("Editor"));
    for (const name of ["Arrow", "Line", "Pen", "Rectangle", "Ellipse", "Text", "Text box", "Callout", "Highlighter", "Blur", "Crop"]) {
      expect(editor.getByRole("button", { name: `Change shortcut for ${name}` })).toBeVisible();
    }
    for (const name of ["Bring forward", "Send back", "Fit to window", "Actual size (100%)", "Zoom in", "Zoom out"]) {
      expect(editor.getByRole("listitem", { name })).toHaveTextContent("Fixed");
      expect(editor.queryByRole("button", { name: `Change shortcut for ${name}` })).toBeNull();
    }
  });

  it("lists the Drawing mode keys: the tool keys follow the editor, the Eraser can be changed, the rest are fixed", () => {
    renderShortcuts(createFakeBridge());
    const drawing = within(group("Drawing mode"));
    const rows = drawing.getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      "ArrowASame as the editor",
      "RectangleRSame as the editor",
      "PenPSame as the editor",
      "HighlighterHSame as the editor",
      "EraserE",
      "Undo the last drawingCtrl+ZFixed",
      "RedoCtrl+YFixed",
      "Leave Drawing mode and clear the drawingsEscFixed",
    ]);
    expect(drawing.getByRole("button", { name: "Change shortcut for Eraser" })).toBeVisible();
    expect(drawing.queryByRole("button", { name: "Change shortcut for Arrow" })).toBeNull();
  });

  it("lists every registry entry once, and marks fixed ones read-only", () => {
    renderShortcuts(createFakeBridge());
    const items = within(screen.getByRole("region", { name: "Shortcuts" })).getAllByRole("listitem");
    // The registry rows, plus the nine fixed keys that have no action of their own.
    expect(items).toHaveLength(SHORTCUT_REGISTRY.length + 9);
    const undo = within(group("Editor")).getByRole("listitem", { name: "Undo" });
    expect(undo).toHaveTextContent("Ctrl+Z");
    expect(undo).toHaveTextContent("Fixed");
    expect(within(group("Editor")).getByRole("listitem", { name: "Select" })).not.toHaveTextContent("Fixed");
  });

  it("also lists the fixed editing keys that have no action of their own, read-only", () => {
    renderShortcuts(createFakeBridge());
    const editor = within(group("Editor"));
    const fixedKeys = editor.getByLabelText("Other fixed keys");
    const shown = Array.from(fixedKeys.querySelectorAll("li")).map((li) => [li.querySelector("span")?.textContent, li.querySelector("kbd")?.textContent, li.textContent?.includes("Fixed")]);
    expect(shown).toEqual([
      ["Paste", "Ctrl+V", true],
      ["Cut", "Ctrl+X", true],
      ["Select all", "Ctrl+A", true],
      ["New line in text", "Enter", true],
      ["Move between controls", "Tab", true],
      ["Move the cursor up", "ArrowUp", true],
      ["Move the cursor down", "ArrowDown", true],
      ["Move the cursor left", "ArrowLeft", true],
      ["Move the cursor right", "ArrowRight", true],
    ]);
    expect(within(fixedKeys as HTMLElement).queryByRole("button")).toBeNull();
  });

  it("keeps the capture hotkey recorder under Capture", async () => {
    renderShortcuts(createFakeBridge());
    expect(await within(group("Capture")).findByRole("button", { name: "Ctrl+Shift+S" })).toBeVisible();
  });
});

describe("Settings > Shortcuts remapping", () => {
  async function setup(stored: Record<string, string> = {}) {
    const bridge = createFakeBridge();
    if (Object.keys(stored).length > 0) await bridge.setShortcutOverrides(stored);
    const user = userEvent.setup();
    renderShortcuts(bridge);
    return { bridge, user };
  }
  const row = (name: string) => screen.getByRole("listitem", { name });
  const changer = (name: string) => within(row(name)).getByRole("button", { name: `Change shortcut for ${name}` });

  it("has a recorder button on every remappable row and none on fixed rows", () => {
    renderShortcuts(createFakeBridge());
    const remappable = SHORTCUT_REGISTRY.filter((a) => a.remappable);
    expect(screen.getAllByRole("button", { name: /^Change shortcut for / })).toHaveLength(remappable.length);
    expect(within(row("Undo")).queryByRole("button")).toBeNull();
  });

  it("records a new key for M, saves it as an override and shows it", async () => {
    const { bridge, user } = await setup();
    await user.click(changer("Toggle the magnifier"));
    expect(changer("Toggle the magnifier")).toHaveTextContent("Press a key");
    await user.keyboard("n");
    await waitFor(() => expect(bridge.shortcutOverrides).toEqual({ "overlay.magnifier": "N" }));
    expect(row("Toggle the magnifier")).toHaveTextContent("N");
  });

  it("records Space and a Ctrl combination", async () => {
    const { bridge, user } = await setup();
    await user.click(changer("Capture the whole monitor under the cursor"));
    await user.keyboard("{Control>}{Shift>}k{/Shift}{/Control}");
    await waitFor(() => expect(bridge.shortcutOverrides).toEqual({ "overlay.monitor": "Ctrl+Shift+K" }));
  });

  it("Esc cancels recording and changes nothing", async () => {
    const { bridge, user } = await setup();
    await user.click(changer("Select"));
    await user.keyboard("{Escape}");
    expect(changer("Select")).toHaveTextContent("V");
    expect(bridge.shortcutOverrides).toEqual({});
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("refuses a clash with a message naming the other action, and keeps the old key", async () => {
    const { bridge, user } = await setup();
    await user.click(changer("Select"));
    await user.keyboard("l");
    expect(await within(row("Select")).findByRole("alert")).toHaveTextContent(/"Line"/);
    expect(changer("Select")).toHaveTextContent("V");
    expect(row("Line")).toHaveTextContent("L");
    expect(bridge.shortcutOverrides).toEqual({});
  });

  it("refuses a fixed key, the Windows key and Print Screen with a reason", async () => {
    const { user } = await setup();
    await user.click(changer("Select"));
    await user.keyboard("{Enter}");
    expect(await within(row("Select")).findByRole("alert")).toHaveTextContent(/fixed/i);
    await user.click(changer("Select"));
    await user.keyboard("{Meta>}k{/Meta}");
    expect(await within(row("Select")).findByRole("alert")).toHaveTextContent(/Windows key/);
    await user.click(changer("Select"));
    await user.keyboard("{PrintScreen}");
    expect(await within(row("Select")).findByRole("alert")).toHaveTextContent(/capture hotkey/);
  });

  it("refuses a modifier pressed and released on its own", async () => {
    const { user } = await setup();
    await user.click(changer("Select"));
    await user.keyboard("{Control}");
    expect(await within(row("Select")).findByRole("alert")).toHaveTextContent(/modifier/i);
  });

  it("shows saved overrides, falling back to the default for an invalid one", async () => {
    await setup({ "tool.select": "K", "editor.newBlank": "Win+0", "nope": "Z" });
    expect(await screen.findByRole("button", { name: "Change shortcut for Select" })).toHaveTextContent("K");
    expect(changer("New blank canvas")).toHaveTextContent("Ctrl+N");
  });

  it("resets one entry, and refuses when the default is taken", async () => {
    const { bridge, user } = await setup({ "tool.select": "K" });
    await within(row("Select")).findByRole("button", { name: "Reset Select" });
    await user.click(within(row("Select")).getByRole("button", { name: "Reset Select" }));
    await waitFor(() => expect(bridge.shortcutOverrides).toEqual({}));
    expect(changer("Select")).toHaveTextContent("V");
  });

  it("refuses to reset onto a key another action now holds", async () => {
    const { bridge, user } = await setup({ "tool.select": "K", "editor.newBlank": "V" });
    await user.click(await within(row("Select")).findByRole("button", { name: "Reset Select" }));
    expect(await within(row("Select")).findByRole("alert")).toHaveTextContent(/"New blank canvas"/);
    expect(bridge.shortcutOverrides).toEqual({ "tool.select": "K", "editor.newBlank": "V" });
  });

  it("Reset all clears every override, even a swapped pair", async () => {
    const { bridge, user } = await setup({ "tool.select": "K", "view.fit": "V", "overlay.magnifier": "N" });
    await user.click(await screen.findByRole("button", { name: "Reset all shortcuts" }));
    await waitFor(() => expect(bridge.shortcutOverrides).toEqual({}));
    expect(changer("Select")).toHaveTextContent("V");
    expect(changer("Toggle the magnifier")).toHaveTextContent("M");
  });

  it("remapping Arrow changes Drawing mode's Arrow too, and a Drawing mode clash is refused", async () => {
    const { bridge, user } = await setup({ "tool.ellipse": "Ctrl+E" });
    await user.click(await screen.findByRole("button", { name: "Change shortcut for Arrow" }));
    await user.keyboard("k");
    await waitFor(() => expect(bridge.shortcutOverrides).toEqual({ "tool.ellipse": "Ctrl+E", "tool.arrow": "K" }));
    expect(within(within(group("Drawing mode")).getByRole("listitem", { name: "Arrow" })).getByText("K")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Change shortcut for Pen" }));
    await user.keyboard("e");
    expect(await within(within(group("Editor")).getByRole("listitem", { name: "Pen" })).findByRole("alert")).toHaveTextContent('"Eraser" in Drawing mode');
    expect(bridge.shortcutOverrides).toEqual({ "tool.ellipse": "Ctrl+E", "tool.arrow": "K" });
  });

  it("follows a change made in another open Settings window", async () => {
    const { bridge } = await setup();
    await act(() => bridge.setShortcutOverrides({ "tool.select": "K" }));
    expect(changer("Select")).toHaveTextContent("K");
  });
});
