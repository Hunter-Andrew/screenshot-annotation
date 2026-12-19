// Library groups (ADR 0013): related images kept together in the Library Strip and grid. Pure functions over the
// Library list, so the rules are unit tested. An image is in at most one group; the group it is in is written in its
// own file (the `snGR` chunk) as a group record, the same record in every member.
import type { LibraryImage } from "./libraryModel";
/** The longest group name, in characters. */
export const GROUP_NAME_MAX = 60;

/** What every member's file says about its group. */
export interface GroupRecord {
  id: string;
  /** Optional: "" shows as "Unnamed". */
  name: string;
  /** `#rrggbb`, or null for the plain frame. */
  color: string | null;
  /** Shown as one stack. A view choice, kept in the files so it survives restarts; never undone. */
  collapsed: boolean;
  /** When the membership last changed (made, added to, removed from): a group sorts no earlier than this. */
  touchedAt: number;
  /** When this record was written: of two members that disagree (a write that failed half way), the newer wins. */
  savedAt: number;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** A group record from a file's `snGR` JSON, or null when there is none or it is not one we can read. */
export function parseGroup(json: string | null | undefined): GroupRecord | null {
  if (!json) return null;
  try {
    const r = JSON.parse(json) as Partial<GroupRecord>;
    if (typeof r.id !== "string" || r.id === "") return null;
    return {
      id: r.id,
      name: typeof r.name === "string" ? r.name.slice(0, GROUP_NAME_MAX) : "",
      color: typeof r.color === "string" && HEX.test(r.color) ? r.color.toLowerCase() : null,
      collapsed: r.collapsed === true,
      touchedAt: typeof r.touchedAt === "number" && Number.isFinite(r.touchedAt) ? r.touchedAt : 0,
      savedAt: typeof r.savedAt === "number" && Number.isFinite(r.savedAt) ? r.savedAt : 0,
    };
  } catch {
    return null;
  }
}

export function serializeGroup(record: GroupRecord): string {
  const { id, name, color, collapsed, touchedAt, savedAt } = record;
  return JSON.stringify({ v: 1, id, name: name.slice(0, GROUP_NAME_MAX), color, collapsed, touchedAt, savedAt });
}

export function newGroupId(): string {
  return `g${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// --- How the Library is shown ------------------------------------------------------------------------

/** A group as shown: its record and its members, the most recently changed first. */
export interface LibraryGroup {
  record: GroupRecord;
  members: LibraryImage[];
  /** Where the group sorts: its newest member's last change, or when its membership last changed if that is later. */
  sortAt: Date;
  /**
   * Members the Free tier's Library cap hides (Microsoft Store tickets 17 and 18): still in the group, shown again
   * with Premium. Absent or empty when nothing is hidden.
   */
  hiddenMembers?: LibraryImage[];
}

export type LibraryBlock = { kind: "image"; image: LibraryImage } | { kind: "group"; group: LibraryGroup };

const byChange = (a: LibraryImage, b: LibraryImage) =>
  b.changedAt.getTime() - a.changedAt.getTime() ||
  b.capturedAt.getTime() - a.capturedAt.getTime() ||
  b.modifiedMs - a.modifiedMs ||
  (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

/**
 * The groups in a Library list, by id. A group needs two members that still exist: one left alone (its partner deleted,
 * or a file copied in on its own) is shown as an ordinary image, and comes back as a group if the other returns (Undo
 * of a delete). Members that disagree about the record follow the most recently written one.
 */
export function groupsIn(images: readonly LibraryImage[]): Map<string, LibraryGroup> {
  const byId = new Map<string, LibraryImage[]>();
  for (const image of images) {
    if (!image.group) continue;
    const list = byId.get(image.group.id);
    if (list) list.push(image);
    else byId.set(image.group.id, [image]);
  }
  const groups = new Map<string, LibraryGroup>();
  for (const [id, members] of byId) {
    if (members.length < 2) continue;
    const record = members.reduce((a, b) => (b.group!.savedAt > a.group!.savedAt ? b : a)).group!;
    const sorted = [...members].sort(byChange);
    const sortAt = new Date(Math.max(record.touchedAt, sorted[0]!.changedAt.getTime()));
    groups.set(id, { record, members: sorted, sortAt });
  }
  return groups;
}

/** The group `image` is shown in, or null. */
export function groupOf(groups: ReadonlyMap<string, LibraryGroup>, image: LibraryImage | undefined): LibraryGroup | null {
  return image?.group ? (groups.get(image.group.id) ?? null) : null;
}

/** When a block sorts and which date heading it goes under. */
export function blockTime(block: LibraryBlock): Date {
  return block.kind === "image" ? block.image.changedAt : block.group.sortAt;
}

/**
 * The Library as the Strip and grid show it: each group as one block where its newest member (or its last membership
 * change) puts it, and every other image on its own, most recent first.
 */
export function arrangeLibrary(images: readonly LibraryImage[]): LibraryBlock[] {
  const groups = groupsIn(images);
  const blocks: LibraryBlock[] = [...groups.values()].map((group) => ({ kind: "group", group }));
  for (const image of images) if (!groupOf(groups, image)) blocks.push({ kind: "image", image });
  const first = (b: LibraryBlock) => (b.kind === "image" ? b.image : b.group.members[0]!);
  return blocks.sort((a, b) => blockTime(b).getTime() - blockTime(a).getTime() || byChange(first(a), first(b)));
}

/** One thing a click picks: an image, or a collapsed group (all its members at once). In the order shown. */
export interface PickItem {
  key: string;
  paths: string[];
}

export function pickItems(blocks: readonly LibraryBlock[]): PickItem[] {
  const items: PickItem[] = [];
  for (const block of blocks) {
    if (block.kind === "image") items.push({ key: block.image.path, paths: [block.image.path] });
    else if (block.group.record.collapsed) items.push({ key: `group:${block.group.record.id}`, paths: block.group.members.map((m) => m.path) });
    else for (const m of block.group.members) items.push({ key: m.path, paths: [m.path] });
  }
  return items;
}

/** "Unnamed" for a group with no name. */
export function groupLabel(record: GroupRecord): string {
  return record.name || "Unnamed";
}

// --- Group actions -------------------------------------------------------------------------------------

/** One file's group record before and after an action (null: in no group). */
export interface GroupChange {
  path: string;
  before: GroupRecord | null;
  after: GroupRecord | null;
}

/** What an action writes, and the line its notice and the Library history show. */
export interface GroupPlan {
  changes: GroupChange[];
  text: string;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
const quoted = (r: GroupRecord) => (r.name ? `“${r.name}”` : "the group");

function planFrom(images: readonly LibraryImage[], after: Map<string, GroupRecord | null>, text: string): GroupPlan | null {
  const changes: GroupChange[] = [];
  for (const image of images) {
    if (!after.has(image.path)) continue;
    const next = after.get(image.path)!;
    if (next === null && image.group === null) continue;
    changes.push({ path: image.path, before: image.group, after: next });
  }
  return changes.length > 0 ? { changes, text } : null;
}

/** Rewrites every member of `group` with `record`. */
function rewrite(after: Map<string, GroupRecord | null>, group: LibraryGroup, record: GroupRecord) {
  for (const m of group.members) after.set(m.path, record);
}

/**
 * Group: the picked images become one group. None in a group yet: a new group. Some already in one group: the rest
 * join it. In several groups: they merge into the one whose newest member changed most recently, which keeps its
 * name, colour and collapse state. Null when that changes nothing (one image, or all already together).
 */
export function planGroup(images: readonly LibraryImage[], paths: readonly string[], now: number, newId: () => string = newGroupId): GroupPlan | null {
  const groups = groupsIn(images);
  const picked = images.filter((i) => paths.includes(i.path));
  const involved = [...new Set(picked.map((i) => groupOf(groups, i)).filter((g): g is LibraryGroup => g !== null))];
  involved.sort((a, b) => b.members[0]!.changedAt.getTime() - a.members[0]!.changedAt.getTime());
  const target = involved[0];
  const loose = picked.filter((i) => groupOf(groups, i) !== target || !target);
  if (!target && picked.length < 2) return null;
  if (target && loose.length === 0) return null;
  const record: GroupRecord = target
    ? { ...target.record, touchedAt: now, savedAt: now }
    : { id: newId(), name: "", color: null, collapsed: false, touchedAt: now, savedAt: now };
  const after = new Map<string, GroupRecord | null>();
  for (const g of involved) rewrite(after, g, record);
  for (const i of picked) after.set(i.path, record);
  const text = !target
    ? `Grouped ${picked.length} images`
    : involved.length > 1
      ? `Merged ${involved.length} groups into ${quoted(record)}`
      : `Added ${plural(loose.length, "image")} to ${quoted(record)}`;
  return planFrom(images, after, text);
}

/** "Add to [group]": the picked images join `groupId` (leaving any other group). */
export function planAddTo(images: readonly LibraryImage[], paths: readonly string[], groupId: string, now: number): GroupPlan | null {
  const groups = groupsIn(images);
  const target = groups.get(groupId);
  if (!target) return null;
  const joining = images.filter((i) => paths.includes(i.path) && groupOf(groups, i) !== target);
  if (joining.length === 0) return null;
  const record = { ...target.record, touchedAt: now, savedAt: now };
  const after = new Map<string, GroupRecord | null>();
  for (const left of new Set(joining.map((i) => groupOf(groups, i)).filter((g): g is LibraryGroup => g !== null))) {
    leave(after, left, joining, now);
  }
  rewrite(after, target, record);
  for (const i of joining) after.set(i.path, record);
  return planFrom(images, after, `Added ${plural(joining.length, "image")} to ${quoted(record)}`);
}

/** The rest of `group` once `leaving` are out of it: touched now, or out of any group if one image would be left. */
function leave(after: Map<string, GroupRecord | null>, group: LibraryGroup, leaving: readonly LibraryImage[], now: number) {
  const staying = group.members.filter((m) => !leaving.includes(m));
  const record = staying.length >= 2 ? { ...group.record, touchedAt: now, savedAt: now } : null;
  for (const m of staying) after.set(m.path, record);
  for (const m of group.members) if (leaving.includes(m)) after.set(m.path, null);
}

/** Remove from group: only the picked images leave their groups. A group left with one image is no group. */
export function planRemove(images: readonly LibraryImage[], paths: readonly string[], now: number): GroupPlan | null {
  const groups = groupsIn(images);
  const leaving = images.filter((i) => paths.includes(i.path) && groupOf(groups, i));
  if (leaving.length === 0) return null;
  const after = new Map<string, GroupRecord | null>();
  for (const g of new Set(leaving.map((i) => groupOf(groups, i)!))) leave(after, g, leaving, now);
  return planFrom(images, after, `Removed ${plural(leaving.length, "image")} from ${leaving.length === 1 ? "its group" : "their groups"}`);
}

/** Ungroup: every group a picked image is in comes apart. */
export function planUngroup(images: readonly LibraryImage[], paths: readonly string[]): GroupPlan | null {
  const groups = groupsIn(images);
  const dissolved = [...new Set(images.filter((i) => paths.includes(i.path)).map((i) => groupOf(groups, i)).filter((g): g is LibraryGroup => g !== null))];
  if (dissolved.length === 0) return null;
  const after = new Map<string, GroupRecord | null>();
  for (const g of dissolved) for (const m of g.members) after.set(m.path, null);
  const n = dissolved.reduce((sum, g) => sum + g.members.length, 0);
  const text = dissolved.length === 1 ? `Ungrouped ${quoted(dissolved[0]!.record)} (${n} images)` : `Ungrouped ${dissolved.length} groups (${n} images)`;
  return planFrom(images, after, text);
}

/** A change to a group's own settings (name, colour, collapsed): every member rewritten, the group does not move. */
export function planSettings(
  images: readonly LibraryImage[],
  groupId: string,
  change: Partial<Pick<GroupRecord, "name" | "color" | "collapsed">>,
  now: number,
): GroupPlan | null {
  const group = groupsIn(images).get(groupId);
  if (!group) return null;
  const name = change.name !== undefined ? change.name.trim().slice(0, GROUP_NAME_MAX) : group.record.name;
  const record = { ...group.record, ...change, name, savedAt: now };
  const { record: was } = group;
  if (record.name === was.name && record.color === was.color && record.collapsed === was.collapsed) return null;
  const after = new Map<string, GroupRecord | null>();
  rewrite(after, group, record);
  const text =
    record.name !== was.name
      ? record.name
        ? `Renamed the group to “${record.name}”`
        : "Cleared the group's name"
      : record.color !== was.color
        ? `Changed the colour of ${quoted(record)}`
        : `${record.collapsed ? "Collapsed" : "Expanded"} ${quoted(record)}`;
  return planFrom(images, after, text);
}

/** The files to write for an Undo (`before`) or a Redo (`after`) of `plan`, for the files that still exist. */
export function replay(plan: GroupPlan, direction: "undo" | "redo", existing: ReadonlySet<string>): { path: string; group: GroupRecord | null }[] {
  return plan.changes
    .filter((c) => existing.has(c.path))
    .map((c) => ({ path: c.path, group: direction === "undo" ? c.before : c.after }));
}

/** "4 images selected (incl. 1 collapsed group)". */
export function selectionSummary(paths: ReadonlySet<string>, images: readonly LibraryImage[]): string {
  const groups = groupsIn(images);
  const collapsed = new Set<string>();
  for (const image of images) {
    if (!paths.has(image.path)) continue;
    const g = groupOf(groups, image);
    if (g?.record.collapsed) collapsed.add(g.record.id);
  }
  const n = paths.size;
  return `${n} ${n === 1 ? "image" : "images"} selected` + (collapsed.size > 0 ? ` (incl. ${plural(collapsed.size, "collapsed group")})` : "");
}
