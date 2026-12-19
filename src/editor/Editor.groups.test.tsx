import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createStubKit, type StubKit } from "../canvas/stubKit";
import { createFromCapture, encodeLibraryPng, groupChunkOf } from "../core/annotatedImage";
import { encodeRgbaPng } from "../core/png";
import type { ArrowAnnotation } from "../core/annotation";
import { parseGroup, serializeGroup } from "../library/libraryGroups";
import { createFakeBridge, fakeTier, type FakeBridge } from "../platform/fakeBridge";
import { Editor } from "./Editor";

// Library groups (ADR 0013): grouping from the selection, the frame and its tab, collapsing, Group settings, the
// Library history (the grid's Ctrl+Z and the notice's Undo), and Duplicate joining its source's group.

const A = [255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255];
const B = [9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 255, 9, 9, 9, 255];
const C = [50, 60, 70, 255, 50, 60, 70, 255, 50, 60, 70, 255, 50, 60, 70, 255];
const T1 = new Date(2026, 10, 15, 13, 45, 1);
const T2 = new Date(2026, 10, 15, 13, 46, 2);
const T3 = new Date(2026, 10, 15, 13, 47, 3);
const WHEN1 = "15 Nov 2026 13:45:01";
const WHEN2 = "15 Nov 2026 13:46:02";
const WHEN3 = "15 Nov 2026 13:47:03";

beforeAll(() => {
  URL.createObjectURL = () => "blob:thumb";
  URL.revokeObjectURL = () => {};
});
beforeEach(() => vi.useFakeTimers({ shouldAdvanceTime: true }));
afterEach(() => vi.useRealTimers());

async function capture(bridge: FakeBridge, rgba: number[], capturedAt: Date) {
  const before = bridge.libraryFiles.length;
  await act(async () => bridge.simulateCapture({ width: 2, height: 2, rgba, capturedAt }));
  await waitFor(() => expect(bridge.libraryFiles).toHaveLength(before + 1));
  await waitFor(() => expect(screen.getByText(/Saved to/)).toBeVisible());
}

async function withThree(kit: StubKit = createStubKit()) {
  const bridge = createFakeBridge();
  render(<Editor bridge={bridge} kit={kit} />);
  await act(async () => {});
  await capture(bridge, A, T1);
  await capture(bridge, B, T2);
  await capture(bridge, C, T3);
  return { bridge, kit };
}

const strip = () => screen.getByRole("region", { name: "Library Strip" });
const open = (at: string, scope: HTMLElement = strip()) => within(scope).getByRole("button", { name: `Open image from ${at}` });
const ctrlClick = (el: HTMLElement) => fireEvent.click(el, { ctrlKey: true });
const bar = () => within(strip()).getByRole("toolbar", { name: "Selected images" });
const frame = (scope: HTMLElement = strip()) => within(scope).queryByRole("group", { name: /^Group / });
const groupOfFile = (bridge: FakeBridge, at: Date) => {
  const stamp = `${at.getHours()}${String(at.getMinutes()).padStart(2, "0")}${String(at.getSeconds()).padStart(2, "0")}`;
  const file = bridge.libraryFiles.find((f) => f.path.includes(stamp))!;
  return parseGroup(groupChunkOf(file.bytes));
};
const notice = () => screen.queryByRole("group", { name: "Group change" });

async function groupFirstTwo(bridge: FakeBridge) {
  ctrlClick(open(WHEN1));
  ctrlClick(open(WHEN2));
  expect(bar()).toHaveTextContent("2 images selected");
  await userEvent.click(within(bar()).getByRole("button", { name: "Group" }));
  await waitFor(() => expect(frame()).not.toBeNull());
  await waitFor(() => expect(groupOfFile(bridge, T1)).not.toBeNull());
}

describe("grouping from the selection", () => {
  it("shows a selection bar on the Strip only while thumbnails are selected", async () => {
    await withThree();
    expect(within(strip()).queryByRole("toolbar")).toBeNull();
    ctrlClick(open(WHEN1));
    expect(within(bar()).getByRole("button", { name: "Group" })).toBeDisabled(); // one image is no group
    ctrlClick(open(WHEN2));
    expect(within(bar()).getByRole("button", { name: "Group" })).toBeEnabled();
    await userEvent.click(within(bar()).getByRole("button", { name: "Clear Selection" }));
    expect(within(strip()).queryByRole("toolbar")).toBeNull();
  });

  it("Group writes one record into each member's file and frames them, newest first, at the front", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    expect(groupOfFile(bridge, T1)?.id).toBe(groupOfFile(bridge, T2)?.id);
    expect(groupOfFile(bridge, T3)).toBeNull();
    const g = frame()!;
    expect(within(g).getByText("Unnamed")).toBeVisible();
    expect(within(g).getAllByRole("button", { name: /^Open image/ }).map((b) => b.getAttribute("aria-label"))).toEqual([
      `Open image from ${WHEN2}`,
      `Open image from ${WHEN1}`,
    ]);
    // The group was just touched: it sorts before the newer capture.
    const order = within(strip()).getAllByRole("button", { name: /^Open image/ }).map((b) => b.getAttribute("aria-label"));
    expect(order).toEqual([`Open image from ${WHEN2}`, `Open image from ${WHEN1}`, `Open image from ${WHEN3}`]);
    expect(notice()).toHaveTextContent("Grouped 2 images");
  });

  it("the notice's Undo takes the group back out of the files", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(screen.getByRole("button", { name: "Undo group change" }));
    await waitFor(() => expect(frame()).toBeNull());
    expect(groupOfFile(bridge, T1)).toBeNull();
    expect(groupOfFile(bridge, T2)).toBeNull();
  });

  it("a plain click opens the image and clears the selection", async () => {
    await withThree();
    ctrlClick(open(WHEN1));
    ctrlClick(open(WHEN2));
    await userEvent.click(open(WHEN3));
    expect(within(strip()).queryByRole("toolbar")).toBeNull();
    expect(open(WHEN3)).toHaveAttribute("aria-current", "true");
  });
});

describe("the Library history", () => {
  it("Ctrl+Z and Ctrl+Y in the grid undo and redo group actions", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(within(strip()).getByRole("button", { name: "All Captures (3)" }));
    await userEvent.keyboard("{Control>}z{/Control}");
    await waitFor(() => expect(groupOfFile(bridge, T1)).toBeNull());
    await userEvent.keyboard("{Control>}y{/Control}");
    await waitFor(() => expect(groupOfFile(bridge, T1)).not.toBeNull());
  });

  it("Ctrl+Z in the editor stays the open image's own, even with thumbnails selected", async () => {
    const { bridge, kit } = await withThree();
    await groupFirstTwo(bridge);
    await waitFor(() => expect(kit.canvases.length).toBeGreaterThan(0));
    const arrow: ArrowAnnotation = { id: "a1", type: "arrow", x1: 0, y1: 0, x2: 2, y2: 1, stroke: { color: "#e02424", width: 4 }, arrowheads: { ends: "end" } };
    await act(async () => kit.latest.draw(arrow));
    ctrlClick(open(WHEN1));
    await userEvent.keyboard("{Control>}z{/Control}");
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    expect(groupOfFile(bridge, T1)).not.toBeNull();
    await waitFor(() => expect(kit.latest.model?.annotations.map((a) => a.id)).toEqual([]));
  });
});

describe("collapsing, renaming and Group settings", () => {
  it("▾ collapses the group to one stack; a plain click on the stack expands it again", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(within(frame()!).getByRole("button", { name: /^Collapse group/ }));
    const stack = await within(strip()).findByRole("button", { name: /^Group Unnamed, 2 images, collapsed/ });
    expect(frame()).toBeNull();
    expect(groupOfFile(bridge, T1)?.collapsed).toBe(true);
    await userEvent.click(stack);
    await waitFor(() => expect(frame()).not.toBeNull());
    expect(notice()).toHaveTextContent("Grouped 2 images"); // collapsing is not a history step
  });

  it("Ctrl+click on a collapsed stack selects every image in it", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(within(strip()).getByRole("button", { name: "Clear Selection" }));
    await userEvent.click(within(frame()!).getByRole("button", { name: /^Collapse group/ }));
    const stack = await within(strip()).findByRole("button", { name: /collapsed/ });
    ctrlClick(stack);
    expect(bar()).toHaveTextContent("2 images selected (incl. 1 collapsed group)");
  });

  it("double-clicking the name renames the group in every member's file", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    fireEvent.doubleClick(within(frame()!).getByText("Unnamed"));
    const input = within(frame()!).getByRole("textbox", { name: "Group name" });
    await userEvent.type(input, "Checkout bug{Enter}");
    await waitFor(() => expect(groupOfFile(bridge, T2)?.name).toBe("Checkout bug"));
    expect(groupOfFile(bridge, T1)?.name).toBe("Checkout bug");
    expect(within(frame()!).getByText("Checkout bug")).toBeVisible();
  });

  it("Group settings from the right-click menu sets the name and colour", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    fireEvent.contextMenu(within(frame()!).getAllByRole("listitem")[0]!, { clientX: 50, clientY: 50 });
    await userEvent.click(screen.getByRole("menuitem", { name: "Group settings…" }));
    const dialog = screen.getByRole("dialog", { name: "Group settings" });
    await userEvent.click(within(dialog).getAllByRole("radio")[1]!);
    await waitFor(() => expect(groupOfFile(bridge, T1)?.color).toMatch(/^#[0-9a-f]{6}$/));
    await userEvent.type(within(dialog).getByRole("textbox"), "Q4");
    await userEvent.click(within(screen.getByRole("dialog", { name: "Group settings" })).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(groupOfFile(bridge, T1)?.name).toBe("Q4"));
  });

  it("Remove from group on one of two images ends the group", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(within(strip()).getByRole("button", { name: "Clear Selection" }));
    fireEvent.contextMenu(within(frame()!).getAllByRole("listitem")[0]!, { clientX: 50, clientY: 50 });
    await userEvent.click(screen.getByRole("menuitem", { name: "Remove from group" }));
    await waitFor(() => expect(frame()).toBeNull());
    expect(groupOfFile(bridge, T1)).toBeNull();
    expect(groupOfFile(bridge, T2)).toBeNull();
  });
});

describe("files and groups", () => {
  it("an auto-save of a grouped open image keeps its group", async () => {
    const { bridge, kit } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(within(strip()).getByRole("button", { name: "Clear Selection" }));
    await userEvent.click(open(WHEN2));
    await waitFor(() => expect(kit.canvases.length).toBeGreaterThan(0));
    const before = bridge.libraryUpdates.length;
    await act(async () => kit.latest.draw({ id: "a1", type: "arrow", x1: 0, y1: 0, x2: 2, y2: 1, stroke: { color: "#e02424", width: 4 }, arrowheads: { ends: "end" } }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(1000)));
    await waitFor(() => expect(bridge.libraryUpdates.length).toBeGreaterThan(before));
    expect(groupOfFile(bridge, T2)).not.toBeNull();
  });

  it("a Duplicate from the Library joins its source's group", async () => {
    const { bridge } = await withThree();
    await groupFirstTwo(bridge);
    await userEvent.click(within(strip()).getByRole("button", { name: "Clear Selection" }));
    fireEvent.contextMenu(within(frame()!).getAllByRole("listitem")[0]!, { clientX: 50, clientY: 50 });
    await userEvent.click(screen.getByRole("menuitem", { name: /^Duplicate$/ }));
    await waitFor(() => expect(bridge.libraryFiles).toHaveLength(4));
    await waitFor(() => expect(within(frame()!).getAllByRole("listitem")).toHaveLength(3));
  });
});

describe("groups and the Free tier's Library cap (Microsoft Store ticket 17)", () => {
  const minute = (m: number) => new Date(2026, 10, 15, 13, m, 0);
  const label = (at: Date) => `Open image from 15 Nov 2026 13:${String(at.getMinutes()).padStart(2, "0")}:00`;

  /** Free; 8 plain images (13:20 to 13:27), then a group of 4 older ones (13:07 to 13:10): 2 of it fit the cap. */
  async function cutGroup(groupSize = 4, plainCount = 8) {
    const bridge = createFakeBridge({ tier: fakeTier("free") });
    const png = await encodeLibraryPng(createFromCapture(encodeRgbaPng(2, 2, Uint8Array.from(A))));
    const members = Array.from({ length: groupSize }, (_, k) => bridge.addLibraryFile(png, { capturedAt: minute(10 - k) }));
    for (let k = 0; k < plainCount; k++) bridge.addLibraryFile(png, { capturedAt: minute(20 + k) });
    const record = { id: "trip", name: "Trip", color: null, collapsed: false, touchedAt: 0, savedAt: 1 };
    await bridge.setLibraryGroups(members.map((path) => ({ path, group: serializeGroup(record) })));
    render(<Editor bridge={bridge} kit={createStubKit()} />);
    await act(async () => {});
    return { bridge, members };
  }

  it("a group at the boundary shows its newest members and +N with Premium on its tab, which leads to the card", async () => {
    await cutGroup();
    const group = await waitFor(() => within(strip()).getByRole("group", { name: "Group Trip" }));
    expect(within(group).getAllByRole("listitem")).toHaveLength(2);
    expect(within(group).getByRole("button", { name: "· +2 with Premium" })).toBeVisible();
    expect(within(group).getByRole("button", { name: label(minute(10)) })).toBeVisible();
    expect(within(group).queryByRole("button", { name: label(minute(8)) })).toBeNull();

    await userEvent.click(within(group).getByRole("button", { name: "· +2 with Premium" }));
    const grid = screen.getByRole("region", { name: "All Captures" });
    expect(within(grid).getByRole("complementary", { name: "Your older images are safe" })).toBeVisible();
  });

  it("one visible member is still shown as a group with the hint", async () => {
    await cutGroup(3, 9);
    const group = await waitFor(() => within(strip()).getByRole("group", { name: "Group Trip" }));
    expect(within(group).getAllByRole("listitem")).toHaveLength(1);
    expect(within(group).getByRole("button", { name: "· +2 with Premium" })).toBeVisible();
  });

  it("Ungroup in Free takes the hidden members out too", async () => {
    const { bridge, members } = await cutGroup();
    const group = await waitFor(() => within(strip()).getByRole("group", { name: "Group Trip" }));
    fireEvent.click(within(group).getByRole("button", { name: label(minute(10)) }), { ctrlKey: true });
    await userEvent.click(within(bar()).getByRole("button", { name: "Ungroup" }));
    await waitFor(() => {
      for (const path of members) expect(parseGroup(groupChunkOf(bridge.libraryFiles.find((f) => f.path === path)!.bytes)), path).toBeNull();
    });
  });

  it("Premium shows the whole group, with no hint", async () => {
    const { bridge } = await cutGroup();
    await waitFor(() => within(strip()).getByRole("group", { name: "Group Trip" }));
    act(() => bridge.setTier(fakeTier("premium")));
    const group = within(strip()).getByRole("group", { name: "Group Trip" });
    expect(within(group).getAllByRole("listitem")).toHaveLength(4);
    expect(within(group).queryByRole("button", { name: /with Premium/ })).toBeNull();
  });
});
