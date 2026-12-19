// The Library as the strip and grid show it: the platform's list of files, most recently changed first, and
// grouped under date headings. Pure functions (no DOM, no bridge) so the rules are unit tested.
import type { LibraryItem } from "../platform/bridge";
import { capturedAtFromPath } from "../shared/stamp";
import { blockTime, type GroupRecord, type LibraryBlock, parseGroup } from "./libraryGroups";

/** One Annotated Image in the Library list. */
export interface LibraryImage {
  path: string;
  /** When it was captured: the time in its file name, else when the file was created (or last written). */
  capturedAt: Date;
  /**
   * When its Annotations, Crop or Background last changed: what the list is ordered and grouped by. The capture time
   * when the file does not say (never changed, or saved before Dec 2026).
   */
  changedAt: Date;
  /** Pixel size of the finished image. */
  width: number;
  height: number;
  /** With `bytes`, changes whenever the file does: a thumbnail made for another value is stale. */
  modifiedMs: number;
  bytes: number;
  /** The group record in its file (ADR 0013), or null. Whether it is shown in a group is `groupsIn`'s call. */
  group: GroupRecord | null;
}

/** The name of the file without its folder (the `/` or `\` it was written with does not matter). */
export function fileName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

/**
 * The Library list, most recently changed on the left (first): by when the Annotations, Crop or Background last
 * changed (stored in the file), never by when the file was last written, so only a real change (or its Undo)
 * moves an image. A file that does not say uses its capture time: the time in its file name, else when the file
 * was created. Ties go to the later capture, then the later write, then the path, so the order is stable.
 */
export function toLibraryImages(items: readonly LibraryItem[]): LibraryImage[] {
  return items
    .map((item) => {
      const capturedAt = capturedAtFromPath(item.path) ?? new Date(item.createdMs ?? item.modifiedMs);
      return { item, capturedAt, changedAt: item.changedMs !== null ? new Date(item.changedMs) : capturedAt };
    })
    .map(({ item, capturedAt, changedAt }) => ({
      path: item.path,
      capturedAt,
      changedAt,
      width: item.width,
      height: item.height,
      modifiedMs: item.modifiedMs,
      bytes: item.bytes,
      group: parseGroup(item.group),
    }))
    .sort(
      (a, b) =>
        b.changedAt.getTime() - a.changedAt.getTime() ||
        b.capturedAt.getTime() - a.capturedAt.getTime() ||
        b.modifiedMs - a.modifiedMs ||
        (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    );
}

/** Whether two lists show the same thing (same files, same versions of them, same order). */
export function sameLibrary(a: readonly LibraryImage[], b: readonly LibraryImage[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (x, i) =>
        x.path === b[i]!.path &&
        x.modifiedMs === b[i]!.modifiedMs &&
        x.bytes === b[i]!.bytes &&
        x.changedAt.getTime() === b[i]!.changedAt.getTime() &&
        JSON.stringify(x.group) === JSON.stringify(b[i]!.group),
    )
  );
}

export interface DateGroup {
  /** Stable across renders: `today`, `yesterday`, `day:2026-11-11`, `month:2026-10`. */
  key: string;
  heading: string;
  images: LibraryImage[];
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

/** Whole calendar days from `from` to `to` in local time (not 24 h blocks, so a daylight-saving change cannot shift a day). */
function calendarDaysBetween(from: Date, to: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((day(to) - day(from)) / 86_400_000);
}

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Group a most-recently-changed-first list under date headings (of when each image last changed) relative to `now`: Today, Yesterday, then each day of
 * the rest of the past week as "Wednesday 11 November", and anything older by month ("October 2026").
 * The order of the images, and of the groups, is the order given. A time after `now` (a clock that
 * moved) counts as Today.
 */
export function groupByDate(images: readonly LibraryImage[], now: Date): DateGroup[] {
  return underHeadings(images, (image) => image.changedAt, now).map(({ key, heading, items }) => ({ key, heading, images: items }));
}

/** A day's or month's heading in the grid and the blocks (images and groups) under it. */
export interface DateSection {
  key: string;
  heading: string;
  blocks: LibraryBlock[];
}

/** Like `groupByDate`, for the arranged Library: a group goes under the heading of when it sorts, never split. */
export function blocksByDate(blocks: readonly LibraryBlock[], now: Date): DateSection[] {
  return underHeadings(blocks, blockTime, now).map(({ key, heading, items }) => ({ key, heading, blocks: items }));
}

function underHeadings<T>(list: readonly T[], timeOf: (item: T) => Date, now: Date): { key: string; heading: string; items: T[] }[] {
  const groups: { key: string; heading: string; items: T[] }[] = [];
  for (const item of list) {
    const at = timeOf(item);
    const age = calendarDaysBetween(at, now);
    let key: string;
    let heading: string;
    if (age <= 0) {
      key = "today";
      heading = "Today";
    } else if (age === 1) {
      key = "yesterday";
      heading = "Yesterday";
    } else if (age < 7) {
      key = `day:${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
      heading = `${WEEKDAYS[at.getDay()]} ${at.getDate()} ${MONTHS[at.getMonth()]}`;
    } else {
      key = `month:${at.getFullYear()}-${pad(at.getMonth() + 1)}`;
      heading = `${MONTHS[at.getMonth()]} ${at.getFullYear()}`;
    }
    const last = groups.at(-1);
    if (last && last.key === key) last.items.push(item);
    else groups.push({ key, heading, items: [item] });
  }
  return groups;
}

/** "13:45:01" (24 hour, like the file name). */
export function formatTime(at: Date): string {
  return `${pad(at.getHours())}:${pad(at.getMinutes())}:${pad(at.getSeconds())}`;
}

/** "15 Nov 2026 13:45:01", for a thumbnail's tooltip and accessible name. */
export function formatWhen(at: Date): string {
  return `${at.getDate()} ${MONTHS[at.getMonth()]!.slice(0, 3)} ${at.getFullYear()} ${formatTime(at)}`;
}

/** Which image to show after `removed` (paths) leave the list that was `before`: the next older one, else the next newer, else none. */
export function neighbourAfterRemoval(before: readonly LibraryImage[], removed: ReadonlySet<string>, anchor: string): string | null {
  const index = before.findIndex((i) => i.path === anchor);
  const remaining = (from: number, step: 1 | -1) => {
    for (let i = from; i >= 0 && i < before.length; i += step) if (!removed.has(before[i]!.path)) return before[i]!.path;
    return null;
  };
  // Less recently changed images come later in the list.
  return remaining(index + 1, 1) ?? remaining(index - 1, -1);
}
