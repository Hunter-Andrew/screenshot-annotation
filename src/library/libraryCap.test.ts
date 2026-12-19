import { describe, expect, it } from "vitest";
import { capLibrary, FREE_LIBRARY_CAP } from "./libraryCap";
import { arrangeLibrary, type GroupRecord } from "./libraryGroups";
import type { LibraryImage } from "./libraryModel";

const record = (id: string): GroupRecord => ({ id, name: "Trip", color: null, collapsed: false, touchedAt: 0, savedAt: 0 });
const image = (path: string, changed: number, group: GroupRecord | null = null): LibraryImage => ({
  path,
  capturedAt: new Date(changed),
  changedAt: new Date(changed),
  width: 1,
  height: 1,
  modifiedMs: 1,
  bytes: 1,
  group,
});
/** n plain images, the newest first: "i<n-1>" ... "i0". */
const plain = (n: number, from = 0) => Array.from({ length: n }, (_, k) => image(`i${from + k}`, 1000 + from + k));
const paths = (c: ReturnType<typeof capLibrary>) => c.shown.map((i) => i.path);

describe("the Free tier's Library cap", () => {
  it("is 10", () => expect(FREE_LIBRARY_CAP).toBe(10));

  it("shows the 10 most recent of 12 and counts the 2 it hides", () => {
    const capped = capLibrary(arrangeLibrary(plain(12)), 10);
    expect(paths(capped)).toEqual(["i11", "i10", "i9", "i8", "i7", "i6", "i5", "i4", "i3", "i2"]);
    expect(capped.hidden).toBe(2);
  });

  it("an edit to the 11th brings it in and drops the 10th", () => {
    const images = plain(12);
    images[1] = image("i1", 5000); // edited just now
    const capped = capLibrary(arrangeLibrary(images), 10);
    expect(paths(capped)[0]).toBe("i1");
    expect(paths(capped)).not.toContain("i2");
  });

  it("shows everything with no cap (Premium, the trial, the Owner build)", () => {
    const capped = capLibrary(arrangeLibrary(plain(12)), null);
    expect([capped.shown.length, capped.hidden]).toEqual([12, 0]);
  });

  it("counts each image of a group, and cuts a group at the boundary, keeping its newest members", () => {
    const trip = record("g");
    // The group's newest member is the newest image, so the group comes first: 4 members, then 8 plain images.
    const members = [image("g0", 9000, trip), image("g1", 8000, trip), image("g2", 500, trip), image("g3", 400, trip)];
    const capped = capLibrary(arrangeLibrary([...members, ...plain(8)]), 10);
    expect(capped.shown.length).toBe(10);
    expect(paths(capped).slice(0, 4)).toEqual(["g0", "g1", "g2", "g3"]);
    expect(capped.hidden).toBe(2);

    // Ten plain images newer than the group's newest: the group is hidden whole.
    const later = capLibrary(arrangeLibrary([...members, ...plain(10, 10000)]), 10);
    expect(later.blocks.some((b) => b.kind === "group")).toBe(false);
    expect(later.hidden).toBe(4);
  });

  it("a group cut to one visible member is still a group, with its hidden members listed", () => {
    const trip = record("g");
    const members = [image("g0", 950, trip), image("g1", 100, trip), image("g2", 50, trip)];
    // 9 plain images newer than the group, so one place is left for it.
    const capped = capLibrary(arrangeLibrary([...plain(9, 1000), ...members]), 10);
    const group = capped.blocks.find((b) => b.kind === "group");
    expect(group?.kind === "group" && group.group.members.map((m) => m.path)).toEqual(["g0"]);
    expect(group?.kind === "group" && group.group.hiddenMembers?.map((m) => m.path)).toEqual(["g1", "g2"]);
    expect(capped.hidden).toBe(2);
  });
});
