import { describe, expect, it } from "vitest";
import {
  arrangeLibrary,
  type GroupPlan,
  type GroupRecord,
  groupsIn,
  parseGroup,
  pickItems,
  planAddTo,
  planGroup,
  planRemove,
  planSettings,
  planUngroup,
  replay,
  selectionSummary,
  serializeGroup,
} from "./libraryGroups";
import { blocksByDate, type LibraryImage } from "./libraryModel";

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 18, 15, 0).getTime();

const record = (id: string, over: Partial<GroupRecord> = {}): GroupRecord => ({
  id,
  name: "",
  color: null,
  collapsed: false,
  touchedAt: 0,
  savedAt: 0,
  ...over,
});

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

/** The Library after `plan` was written (what the next listing shows). */
function applied(images: LibraryImage[], plan: GroupPlan | null, direction: "undo" | "redo" = "redo"): LibraryImage[] {
  if (!plan) throw new Error("expected a plan");
  const writes = new Map(replay(plan, direction, new Set(images.map((i) => i.path))).map((w) => [w.path, w.group]));
  return images.map((i) => (writes.has(i.path) ? { ...i, group: writes.get(i.path)! } : i));
}

const order = (images: LibraryImage[]) =>
  arrangeLibrary(images).map((b) => (b.kind === "image" ? b.image.path : `[${b.group.members.map((m) => m.path).join(" ")}]`));

describe("group records", () => {
  it("round-trip through the file's JSON, and anything unreadable is no group", () => {
    const r = record("g1", { name: "Bug", color: "#25E8B7", collapsed: true, touchedAt: 5, savedAt: 6 });
    expect(parseGroup(serializeGroup(r))).toEqual({ ...r, color: "#25e8b7" });
    expect(parseGroup(null)).toBeNull();
    expect(parseGroup("not json")).toBeNull();
    expect(parseGroup('{"name":"no id"}')).toBeNull();
    expect(parseGroup('{"id":"g","color":"red"}')?.color).toBeNull();
  });
});

describe("arranging the Library", () => {
  it("keeps a group together where its newest member puts it, members most recently changed first", () => {
    const g = record("g");
    const images = [image("new", NOW), image("a", NOW - 5 * DAY, g), image("mid", NOW - 2 * DAY), image("b", NOW - DAY, g)];
    expect(order(images)).toEqual(["new", "[b a]", "mid"]);
  });

  it("puts a group no earlier than its last membership change", () => {
    const g = record("g", { touchedAt: NOW });
    expect(order([image("x", NOW - DAY), image("a", NOW - 9 * DAY, g), image("b", NOW - 8 * DAY, g)])).toEqual(["[b a]", "x"]);
  });

  it("shows a group with one member left as an ordinary image", () => {
    const g = record("g", { touchedAt: NOW });
    expect(order([image("x", NOW - DAY), image("a", NOW - 9 * DAY, g)])).toEqual(["x", "a"]);
  });

  it("follows the most recently written record when members disagree", () => {
    const old = record("g", { name: "Old", savedAt: 1 });
    const newer = record("g", { name: "New", savedAt: 2 });
    expect(groupsIn([image("a", 1, old), image("b", 2, newer)]).get("g")?.record.name).toBe("New");
  });

  it("files a group under one date heading, never split", () => {
    const g = record("g");
    const sections = blocksByDate(arrangeLibrary([image("a", NOW, g), image("b", NOW - 10 * DAY, g)]), new Date(NOW));
    expect(sections.map((s) => s.heading)).toEqual(["Today"]);
  });

  it("makes a collapsed group one pick item holding all its members", () => {
    const g = record("g", { collapsed: true });
    const items = pickItems(arrangeLibrary([image("a", 3, g), image("b", 2, g), image("c", 1)]));
    expect(items).toEqual([
      { key: "group:g", paths: ["a", "b"] },
      { key: "c", paths: ["c"] },
    ]);
  });
});

describe("Group", () => {
  const loose = [image("a", NOW - DAY), image("b", NOW - 30 * DAY), image("c", NOW - 2 * DAY)];

  it("makes a new group that moves to the front, and needs two images", () => {
    const plan = planGroup(loose, ["b", "c"], NOW, () => "new");
    expect(plan?.text).toBe("Grouped 2 images");
    expect(order(applied(loose, plan))).toEqual(["[c b]", "a"]);
    expect(planGroup(loose, ["a"], NOW)).toBeNull();
  });

  it("adds loose images to the one group involved", () => {
    const g = record("g", { name: "Bug" });
    const images = [image("a", NOW - DAY, g), image("b", NOW - 2 * DAY, g), image("c", NOW - 9 * DAY)];
    const plan = planGroup(images, ["a", "c"], NOW);
    expect(plan?.text).toBe("Added 1 image to “Bug”");
    expect(order(applied(images, plan))).toEqual(["[a b c]"]);
    expect(planGroup(images, ["a", "b"], NOW)).toBeNull();
  });

  it("merges groups into the one whose newest member changed last, keeping its settings", () => {
    const recent = record("r", { name: "Recent", color: "#ff0000" });
    const old = record("o", { name: "Old", collapsed: true });
    const images = [image("r1", NOW - DAY, recent), image("r2", NOW - DAY - 1, recent), image("o1", NOW - 5 * DAY, old), image("o2", NOW - 6 * DAY, old)];
    const plan = planGroup(images, ["r1", "o1"], NOW);
    expect(plan?.text).toBe("Merged 2 groups into “Recent”");
    const after = groupsIn(applied(images, plan));
    expect([...after.keys()]).toEqual(["r"]);
    expect(after.get("r")?.members.map((m) => m.path)).toEqual(["r1", "r2", "o1", "o2"]);
    expect(after.get("r")?.record).toMatchObject({ name: "Recent", color: "#ff0000", collapsed: false });
  });

  it("is undone exactly", () => {
    const g = record("g", { touchedAt: NOW - DAY });
    const images = [image("a", NOW - DAY, g), image("b", NOW - 2 * DAY, g), image("c", NOW - 9 * DAY)];
    const plan = planGroup(images, ["a", "c"], NOW);
    expect(applied(applied(images, plan), plan, "undo")).toEqual(images);
  });
});

describe("Add to, Remove from group, Ungroup", () => {
  const g = record("g", { name: "G" });
  const h = record("h", { name: "H" });
  const images = [image("g1", NOW - DAY, g), image("g2", NOW - DAY, g), image("g3", NOW - DAY, g), image("h1", NOW, h), image("h2", NOW, h), image("x", NOW - 40 * DAY)];

  it("Add to moves images out of their old group into the target", () => {
    const plan = planAddTo(images, ["x", "h1"], "g", NOW);
    expect(plan?.text).toBe("Added 2 images to “G”");
    const after = groupsIn(applied(images, plan));
    expect(after.get("g")?.members.map((m) => m.path).sort()).toEqual(["g1", "g2", "g3", "h1", "x"]);
    expect(after.has("h")).toBe(false); // h2 was left alone
  });

  it("Remove takes only the picked images out and touches the group", () => {
    const plan = planRemove(images, ["g1"], NOW);
    const after = applied(images, plan);
    expect(groupsIn(after).get("g")?.members.map((m) => m.path)).toEqual(["g2", "g3"]);
    expect(groupsIn(after).get("g")?.record.touchedAt).toBe(NOW);
    expect(after.find((i) => i.path === "g1")?.group).toBeNull();
  });

  it("Remove that leaves one image clears that image's record too", () => {
    const after = applied(images, planRemove(images, ["h1"], NOW));
    expect(after.find((i) => i.path === "h2")?.group).toBeNull();
  });

  it("Ungroup takes the whole group apart", () => {
    const plan = planUngroup(images, ["g2"]);
    expect(plan?.text).toBe("Ungrouped “G” (3 images)");
    expect(groupsIn(applied(images, plan)).has("g")).toBe(false);
    expect(planUngroup(images, ["x"])).toBeNull();
  });
});

describe("group settings", () => {
  const g = record("g", { touchedAt: 5 });
  const images = [image("a", 10, g), image("b", 9, g)];

  it("rename every member without moving the group", () => {
    const plan = planSettings(images, "g", { name: "  Q4 report " }, NOW);
    expect(plan?.text).toBe("Renamed the group to “Q4 report”");
    const after = groupsIn(applied(images, plan)).get("g")!;
    expect(after.record).toMatchObject({ name: "Q4 report", touchedAt: 5 });
    expect(planSettings(images, "g", { name: "" }, NOW)).toBeNull();
  });

  it("collapse and colour change the record", () => {
    expect(groupsIn(applied(images, planSettings(images, "g", { collapsed: true }, NOW))).get("g")?.record.collapsed).toBe(true);
    expect(planSettings(images, "g", { color: "#123456" }, NOW)?.text).toBe("Changed the colour of the group");
  });
});

describe("selection summary", () => {
  it("names the collapsed groups a selection includes", () => {
    const g = record("g", { collapsed: true });
    const images = [image("a", 2, g), image("b", 1, g), image("c", 0)];
    expect(selectionSummary(new Set(["a", "b", "c"]), images)).toBe("3 images selected (incl. 1 collapsed group)");
    expect(selectionSummary(new Set(["c"]), images)).toBe("1 image selected");
  });
});
