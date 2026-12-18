// Group actions on the Library (ADR 0013): writes each member's group record through the platform, shows the result
// at once (before the next listing confirms it), keeps the Library history (Undo/Redo of group actions only, for as
// long as the app runs) and the short "Grouped 4 images · Undo" notice.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { PlatformBridge } from "../platform/bridge";
import { type GroupPlan, type GroupRecord, replay, serializeGroup } from "./libraryGroups";
import type { LibraryImage } from "./libraryModel";

/** How long the notice after a group action stays. */
export const GROUP_NOTICE_MS = 8000;

export interface LibraryGroupPorts {
  bridge: Pick<PlatformBridge, "setLibraryGroups">;
  getImages: () => LibraryImage[];
  refresh: () => Promise<LibraryImage[]>;
  /** The status line. */
  report: (message: string) => void;
}

export interface LibraryGroupActions {
  /** `images` with the group records of writes still under way: what to show. */
  show: (images: readonly LibraryImage[]) => LibraryImage[];
  /** Write `plan`. A group action goes into the Library history and shows the notice; a collapse or expand does neither. */
  run: (plan: GroupPlan | null, options?: { history?: boolean }) => Promise<void>;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
  canUndo: boolean;
  canRedo: boolean;
  notice: { text: string } | null;
  /** The notice's Undo: undoes its action if nothing was done after it. */
  noticeUndo: () => void;
  dismissNotice: () => void;
}

export function useLibraryGroups(ports: LibraryGroupPorts, noticeMs: number = GROUP_NOTICE_MS): LibraryGroupActions {
  const portsRef = useRef(ports);
  portsRef.current = ports;
  const [overrides, setOverrides] = useState<ReadonlyMap<string, GroupRecord | null>>(new Map());
  const history = useRef<{ entries: GroupPlan[]; done: number }>({ entries: [], done: 0 });
  const [, bump] = useState(0);
  const [notice, setNotice] = useState<{ text: string; plan: GroupPlan } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Write `writes`, showing them at once; false (and the old records shown again) if the platform refused them. */
  const write = useCallback(async (writes: { path: string; group: GroupRecord | null }[]): Promise<boolean> => {
    const mine = new Map(writes.map((w) => [w.path, w.group]));
    setOverrides((now) => new Map([...now, ...mine]));
    let ok = true;
    try {
      const written = await portsRef.current.bridge.setLibraryGroups(writes.map((w) => ({ path: w.path, group: w.group ? serializeGroup(w.group) : null })));
      ok = written.length === writes.length;
      if (!ok) portsRef.current.report("Some images could not be changed (moved or deleted?)");
    } catch (e) {
      ok = false;
      portsRef.current.report(`Could not change the group: ${String(e)}`);
    }
    await portsRef.current.refresh();
    // The listing now says what the files hold: stop showing these writes over it (unless a newer write replaced one).
    setOverrides((now) => {
      const next = new Map(now);
      for (const [path, group] of mine) if (next.get(path) === group) next.delete(path);
      return next;
    });
    return ok;
  }, []);

  const showNotice = useCallback(
    (plan: GroupPlan) => {
      clearTimeout(timer.current);
      setNotice({ text: plan.text, plan });
      timer.current = setTimeout(() => setNotice(null), noticeMs);
    },
    [noticeMs],
  );

  const run = useCallback(
    async (plan: GroupPlan | null, options: { history?: boolean } = {}) => {
      if (!plan) return;
      const existing = new Set(portsRef.current.getImages().map((i) => i.path));
      const ok = await write(replay(plan, "redo", existing));
      if (!ok || options.history === false) return;
      const h = history.current;
      h.entries = [...h.entries.slice(0, h.done), plan];
      h.done = h.entries.length;
      bump((n) => n + 1);
      showNotice(plan);
    },
    [write, showNotice],
  );

  const step = useCallback(
    async (direction: "undo" | "redo") => {
      const h = history.current;
      const plan = direction === "undo" ? h.entries[h.done - 1] : h.entries[h.done];
      if (!plan) return;
      h.done += direction === "undo" ? -1 : 1;
      bump((n) => n + 1);
      clearTimeout(timer.current);
      setNotice(null);
      const existing = new Set(portsRef.current.getImages().map((i) => i.path));
      if (await write(replay(plan, direction, existing))) portsRef.current.report(`${direction === "undo" ? "Undid" : "Redid"}: ${plan.text}`);
    },
    [write],
  );
  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);

  const noticeUndo = useCallback(() => {
    const h = history.current;
    if (notice && h.entries[h.done - 1] === notice.plan) void undo();
    setNotice(null);
  }, [notice, undo]);
  const dismissNotice = useCallback(() => {
    clearTimeout(timer.current);
    setNotice(null);
  }, []);

  const show = useCallback(
    (images: readonly LibraryImage[]) => (overrides.size === 0 ? [...images] : images.map((i) => (overrides.has(i.path) ? { ...i, group: overrides.get(i.path)! } : i))),
    [overrides],
  );

  const h = history.current;
  return useMemo(
    () => ({
      show,
      run,
      undo,
      redo,
      canUndo: h.done > 0,
      canRedo: h.done < h.entries.length,
      notice: notice ? { text: notice.text } : null,
      noticeUndo,
      dismissNotice,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [show, run, undo, redo, h.done, h.entries.length, notice, noticeUndo, dismissNotice],
  );
}
