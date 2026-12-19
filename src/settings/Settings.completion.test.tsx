import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { createFakeBridge } from "../platform/fakeBridge";
import { Settings } from "./Settings";

/** Fake settings storage holding what the platform would have saved. */
const stored = (entries: Record<string, string>) => {
  const memory = new Map(Object.entries(entries));
  return { getItem: (k: string) => memory.get(k) ?? null, setItem: (k: string, v: string) => void memory.set(k, v) };
};

describe("Settings > Launch at sign-in", () => {
  it("is on for a fresh install", async () => {
    render(<Settings bridge={createFakeBridge()} />);
    expect(await screen.findByRole("checkbox", { name: "Launch at sign-in" })).toBeChecked();
  });

  it("shows the stored choice", async () => {
    render(<Settings bridge={createFakeBridge({ storage: stored({ "fake.launchAtSignIn": "0" }) })} />);
    const box = await screen.findByRole("checkbox", { name: "Launch at sign-in" });
    expect(box).not.toBeChecked();
    expect(box).toBeEnabled();
  });

  it("turning it off and on again is stored each time", async () => {
    const bridge = createFakeBridge();
    render(<Settings bridge={bridge} />);
    const box = await screen.findByRole("checkbox", { name: "Launch at sign-in" });
    await userEvent.click(box);
    expect(box).not.toBeChecked();
    expect(bridge.launchAtSignIn).toBe(false);
    await userEvent.click(box);
    expect(box).toBeChecked();
    expect(bridge.launchAtSignIn).toBe(true);
  });

  it("goes back and says so when Windows refuses the change", async () => {
    const bridge = createFakeBridge();
    bridge.failNextLaunchAtSignIn("access denied");
    render(<Settings bridge={bridge} />);
    const box = await screen.findByRole("checkbox", { name: "Launch at sign-in" });
    await userEvent.click(box);
    expect(await screen.findByRole("alert")).toHaveTextContent(/Could not change launch at sign-in.*access denied/);
    expect(box).toBeChecked();
    expect(bridge.launchAtSignIn).toBe(true);
  });

  it("Store build, turned off in Windows' Startup apps: shows off, can't be ticked, and says where to turn it on", async () => {
    const bridge = createFakeBridge();
    bridge.setLaunchAtSignInBlock("user");
    render(<Settings bridge={bridge} />);
    const box = await screen.findByRole("checkbox", { name: "Launch at sign-in" });
    await screen.findByText(/Windows Settings > Apps > Startup/);
    expect(box).not.toBeChecked();
    expect(box).toBeDisabled();
  });

  it("Store build, set by policy: can't be changed here", async () => {
    const bridge = createFakeBridge();
    bridge.setLaunchAtSignInBlock("policy");
    render(<Settings bridge={bridge} />);
    const box = await screen.findByRole("checkbox", { name: "Launch at sign-in" });
    await screen.findByText(/organization's policy/);
    expect(box).toBeDisabled();
  });

  it("re-reads Windows when the window regains focus", async () => {
    const bridge = createFakeBridge();
    bridge.setLaunchAtSignInBlock("user");
    render(<Settings bridge={bridge} />);
    const box = await screen.findByRole("checkbox", { name: "Launch at sign-in" });
    await screen.findByText(/Windows Settings > Apps > Startup/);
    bridge.setLaunchAtSignInBlock(null);
    window.dispatchEvent(new Event("focus"));
    await waitFor(() => expect(box).toBeEnabled());
    expect(box).toBeChecked();
    expect(screen.queryByText(/Windows Settings > Apps > Startup/)).toBeNull();
  });
});

describe("Settings > Library folder", () => {
  it("shows where captures are saved, read-only", async () => {
    const bridge = createFakeBridge();
    render(<Settings bridge={bridge} />);
    const field = await screen.findByLabelText("Library folder");
    expect(field).toHaveValue(bridge.libraryFolder);
    expect(field).toHaveAttribute("readonly");
  });

  it("[Open in Explorer] opens the folder", async () => {
    const bridge = createFakeBridge();
    render(<Settings bridge={bridge} />);
    await userEvent.click(await screen.findByRole("button", { name: "Open in Explorer" }));
    expect(bridge.libraryFolderOpened).toBe(1);
  });

  it("Change folder… switches the Library to the picked folder; Reset to default goes back", async () => {
    const bridge = createFakeBridge();
    const pictures = bridge.libraryFolder;
    render(<Settings bridge={bridge} />);
    const field = await screen.findByLabelText("Library folder");
    expect(screen.queryByRole("button", { name: "Reset to default" })).toBeNull();

    bridge.answerLibraryFolderPicker({ folder: "D:\\Shots", refusal: null, pngCount: 12, many: false });
    await userEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    await waitFor(() => expect(field).toHaveValue("D:\\Shots"));
    expect(bridge.libraryFolder).toBe("D:\\Shots");
    expect(screen.getByRole("status")).toHaveTextContent("Images in the old folder stay where they are");

    await userEvent.click(screen.getByRole("button", { name: "Reset to default" }));
    await waitFor(() => expect(field).toHaveValue(pictures));
    expect(screen.queryByRole("button", { name: "Reset to default" })).toBeNull();
  });

  it("cancelling the picker changes nothing", async () => {
    const bridge = createFakeBridge();
    render(<Settings bridge={bridge} />);
    const field = await screen.findByLabelText("Library folder");
    await waitFor(() => expect(field).toHaveValue(bridge.libraryFolder));
    await userEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    expect(field).toHaveValue(bridge.libraryFolder);
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a folder Sigil cannot write to is refused with the reason", async () => {
    const bridge = createFakeBridge();
    const pictures = bridge.libraryFolder;
    render(<Settings bridge={bridge} />);
    await screen.findByLabelText("Library folder");
    bridge.answerLibraryFolderPicker({ folder: "C:\\Windows", refusal: "Sigil cannot save into C:\\Windows: access denied", pngCount: 0, many: false });
    await userEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sigil cannot save into C:\\Windows");
    expect(bridge.libraryFolder).toBe(pictures);
  });

  it("a folder with very many PNGs asks first; Cancel keeps the old folder", async () => {
    const bridge = createFakeBridge();
    const pictures = bridge.libraryFolder;
    render(<Settings bridge={bridge} />);
    await screen.findByLabelText("Library folder");
    const picked = { folder: "C:\\Users\\fake\\Pictures", refusal: null, pngCount: 4321, many: true };

    bridge.answerLibraryFolderPicker(picked);
    await userEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    const ask = await screen.findByRole("alertdialog", { name: "Use this folder?" });
    expect(ask).toHaveTextContent("holds 4,321 PNG images");
    await userEvent.click(within(ask).getByRole("button", { name: "Cancel" }));
    expect(bridge.libraryFolder).toBe(pictures);

    bridge.answerLibraryFolderPicker(picked);
    await userEvent.click(screen.getByRole("button", { name: "Change folder…" }));
    await userEvent.click(await screen.findByRole("button", { name: "Use this folder" }));
    await waitFor(() => expect(bridge.libraryFolder).toBe(picked.folder));
  });

  it("a chosen folder that has gone missing is reported, with Reset to default", async () => {
    const bridge = createFakeBridge();
    await bridge.setLibraryFolder("E:\\USB\\Shots");
    bridge.setLibraryFolderMissing(true);
    render(<Settings bridge={bridge} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Sigil can't find your Library folder, E:\\USB\\Shots");
    expect(screen.getByLabelText("Library folder")).toHaveValue(bridge.libraryFolder);
    // The drive comes back: the next look (the window regaining focus) shows the chosen folder again.
    bridge.setLibraryFolderMissing(false);
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByLabelText("Library folder")).toHaveValue("E:\\USB\\Shots"));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("Settings > Reset tool styles", () => {
  it("clears every sticky style and says it did", async () => {
    const bridge = createFakeBridge();
    await bridge.setToolStyles({ rect: { stroke: { width: 8 } }, toolBehavior: { pen: true } });
    render(<Settings bridge={bridge} />);
    await userEvent.click(await screen.findByRole("button", { name: "Reset tool styles" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Tool styles reset");
    expect(bridge.toolStyles).toEqual({});
    expect(bridge.toolStylesResets).toBe(1);
  });
});
