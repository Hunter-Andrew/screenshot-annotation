// @vitest-environment node
import { describe, expect, it } from "vitest";
import { type ArrowAnnotation } from "./annotation";
import { createFromCapture } from "./annotatedImage";
import { applyEdit, createEditSession } from "./editSession";
import { encodeRgbaPng } from "./png";
import { withoutSavedColorSteps } from "./history";

const blank = () => createFromCapture(capture());

const capture = () => encodeRgbaPng(1, 1, new Uint8Array([1, 2, 3, 255]));
const arrow = (id: string, x2 = 50): ArrowAnnotation => ({
  id,
  type: "arrow",
  x1: 0,
  y1: 0,
  x2,
  y2: 10,
  stroke: { color: "#e02424", width: 4 },
  arrowheads: { ends: "end" },
});

describe("applyEdit", () => {
  it("adds an Annotation on top, leaving the original image untouched", () => {
    const image = createFromCapture(capture());

    const edited = applyEdit(image, { kind: "add", annotation: arrow("a") });
    const again = applyEdit(edited, { kind: "add", annotation: arrow("b") });

    expect(image.model.annotations).toEqual([]);
    expect(again.model.annotations.map((a) => a.id)).toEqual(["a", "b"]);
    expect(again.capture).toBe(image.capture);
  });

  it("updates only the named Annotation, sharing the others", () => {
    const image = applyEdit(
      applyEdit(createFromCapture(capture()), { kind: "add", annotation: arrow("a") }),
      { kind: "add", annotation: arrow("b") },
    );

    const edited = applyEdit(image, {
      kind: "update",
      id: "a",
      patch: { x2: 99, arrowheads: { ends: "both" } },
    });

    expect(edited.model.annotations[0]).toMatchObject({ id: "a", x2: 99, arrowheads: { ends: "both" } });
    expect(edited.model.annotations[1]).toBe(image.model.annotations[1]);
  });

  it("never lets an update change the id or the type", () => {
    const image = applyEdit(createFromCapture(capture()), { kind: "add", annotation: arrow("a") });

    const edited = applyEdit(image, { kind: "update", id: "a", patch: { id: "z", type: "arrow", x2: 1 } });

    expect(edited.model.annotations[0]).toMatchObject({ id: "a", type: "arrow", x2: 1 });
  });

  it("ignores an update for an Annotation that is not there", () => {
    const image = createFromCapture(capture());

    expect(applyEdit(image, { kind: "update", id: "missing", patch: { x2: 1 } })).toBe(image);
  });
});

describe("EditSession", () => {
  it("applies edits in order and tells every subscriber the new image and the edit", () => {
    const session = createEditSession(createFromCapture(capture()));
    const seen: string[][] = [];
    session.subscribe(({ image, edit }) => seen.push([edit.kind, ...image.model.annotations.map((a) => a.id)]));

    session.apply({ kind: "add", annotation: arrow("a") });
    session.apply({ kind: "update", id: "a", patch: { x2: 7 } });

    expect(seen).toEqual([
      ["add", "a"],
      ["update", "a"],
    ]);
    expect(session.image.model.annotations[0]).toMatchObject({ x2: 7 });
  });

  it("stays quiet when an edit changes nothing, and stops after unsubscribe", () => {
    const session = createEditSession(createFromCapture(capture()));
    let calls = 0;
    const off = session.subscribe(() => calls++);

    session.apply({ kind: "update", id: "nope", patch: { x2: 1 } });
    off();
    session.apply({ kind: "add", annotation: arrow("a") });

    expect(calls).toBe(0);
  });
});

describe("EditSession undo and redo", () => {
  /** A clock the test moves by hand, so each edit is a step of its own unless a test says otherwise. */
  const clock = () => {
    let t = 0;
    return { now: () => (t += 10_000) };
  };
  const make = () => createEditSession(createFromCapture(capture()), clock());
  const ids = (s: { image: { model: { annotations: { id: string }[] } } }) => s.image.model.annotations.map((a) => a.id);

  it("undoes and redoes every kind of edit, and tells subscribers so the canvas redraws", () => {
    const session = make();
    const seen: string[] = [];
    session.apply({ kind: "add", annotation: arrow("a") });
    session.apply({ kind: "add", annotation: arrow("b") });
    session.apply({ kind: "update", id: "a", patch: { x2: 7 } });
    session.apply({ kind: "reorder", id: "a", to: 1 });
    session.apply({ kind: "delete", id: "b" });
    const final = session.image.model;
    session.subscribe(({ edit }) => seen.push(edit.kind));

    while (session.undo());
    expect(session.image.model.annotations).toEqual([]);
    expect(session.canUndo).toBe(false);
    while (session.redo());
    expect(session.image.model).toEqual(final);
    expect(session.canRedo).toBe(false);
    expect(seen).toHaveLength(10);
  });

  it("undoing a delete puts the Annotation back in its old place in the stack", () => {
    const session = make();
    for (const id of ["a", "b", "c"]) session.apply({ kind: "add", annotation: arrow(id) });
    session.apply({ kind: "delete", id: "b" });
    expect(ids(session)).toEqual(["a", "c"]);

    session.undo();

    expect(ids(session)).toEqual(["a", "b", "c"]);
  });

  it("a new edit after an undo ends the redo branch", () => {
    const session = make();
    session.apply({ kind: "add", annotation: arrow("a") });
    session.undo();
    expect(session.canRedo).toBe(true);

    session.apply({ kind: "add", annotation: arrow("b") });

    expect(session.canRedo).toBe(false);
    expect(session.redo()).toBe(false);
  });

  it("an edit that changes nothing is not a step", () => {
    const session = make();
    session.apply({ kind: "delete", id: "nope" });
    expect(session.canUndo).toBe(false);
  });

  it("a restored history carries on: its steps undo as if made in this run", () => {
    const first = make();
    first.apply({ kind: "add", annotation: arrow("a") });
    first.apply({ kind: "add", annotation: arrow("b") });
    const saved = JSON.parse(JSON.stringify(first.history));

    const second = createEditSession(first.image, { history: saved });
    second.undo();

    expect(ids(second)).toEqual(["a"]);
    expect(second.canRedo).toBe(true);
  });

  it("skips a stale step instead of getting stuck on it", () => {
    const session = createEditSession(createFromCapture(capture()), {
      history: {
        undo: [{ undo: { kind: "delete", id: "ghost" }, redo: { kind: "update", id: "ghost", patch: {} }, at: 0 }],
        redo: [],
      },
    });
    expect(session.undo()).toBe(false);
    expect(session.canUndo).toBe(false);
    expect(session.canRedo).toBe(false);
  });

  it("keeps at most 200 steps through the session", () => {
    const session = make();
    for (let n = 0; n < 230; n++) session.apply({ kind: "add", annotation: arrow(`a${n}`) });
    let undone = 0;
    while (session.undo()) undone++;
    expect(undone).toBe(200);
    expect(session.image.model.annotations).toHaveLength(30);
  });
});

describe("a group (one color picker session)", () => {
  const rect = (color: string) =>
    ({ id: "r", type: "rect", x: 0, y: 0, width: 10, height: 10, rotation: 0, stroke: { color, width: 4 }, fill: { mode: "none", color: "#ffffff", opacity: 1 } }) as never;
  const start = () => {
    const session = createEditSession(blank(), { now: (() => { let t = 0; return () => (t += 10_000); })() });
    session.apply({ kind: "add", annotation: rect("#e02424") });
    return session;
  };
  const color = (session: ReturnType<typeof start>) => (session.image.model.annotations[0] as unknown as { stroke: { color: string } }).stroke.color;

  it("is one undo step however many edits it holds, even far apart in time", () => {
    const session = start();
    session.beginGroup();
    for (const c of ["#000001", "#000002", "#000003"]) session.apply({ kind: "update", id: "r", patch: { stroke: { color: c, width: 4 } } as never });
    session.endGroup();
    expect(session.history.undo).toHaveLength(2);
    session.undo();
    expect(color(session)).toBe("#e02424");
    session.redo();
    expect(color(session)).toBe("#000003");
  });

  it("starts a step of its own: reverting it never takes back the quick edit just before it", () => {
    const session = createEditSession(blank(), { now: () => 0 }); // every edit at once: updates would merge
    session.apply({ kind: "add", annotation: rect("#e02424") });
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#00ff00", width: 4 } } as never });
    session.beginGroup();
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#000001", width: 4 } } as never });
    session.endGroup(true);
    expect(color(session)).toBe("#00ff00");
  });

  it("that ends where it began leaves no step and keeps Redo", () => {
    const session = start();
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#00ff00", width: 4 } } as never });
    session.undo();
    session.beginGroup();
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#000001", width: 4 } } as never });
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#e02424", width: 4 } } as never });
    session.endGroup();
    expect(session.history.undo).toHaveLength(1);
    expect(session.canRedo).toBe(true);
  });
});

describe("Saved color steps", () => {
  const target = () => {
    let colors = [{ id: 1, color: "#e02424" }, { id: 2, color: "#2563eb" }];
    return {
      get colors() {
        return colors;
      },
      apply(change: { op: string; id: number; color?: string; index?: number }) {
        const at = colors.findIndex((c) => c.id === change.id);
        if (change.op === "set") {
          if (at < 0 || colors[at]!.color === change.color) return false;
          colors = colors.map((c) => (c.id === change.id ? { id: c.id, color: change.color! } : c));
        } else if (change.op === "remove") {
          if (at < 0) return false;
          colors = colors.filter((c) => c.id !== change.id);
        } else {
          if (at >= 0) return false;
          colors = [...colors.slice(0, change.index), { id: change.id, color: change.color! }, ...colors.slice(change.index)];
        }
        return true;
      },
      invert(change: { op: string; id: number; color?: string }) {
        const at = colors.findIndex((c) => c.id === change.id);
        if (change.op === "set") return at < 0 || colors[at]!.color === change.color ? null : { op: "set", id: change.id, color: colors[at]!.color };
        if (change.op === "remove") return at < 0 ? null : { op: "insert", id: change.id, color: colors[at]!.color, index: at };
        return at >= 0 ? null : { op: "remove", id: change.id };
      },
    };
  };

  it("undo and redo through the session's target, without changing the image", () => {
    const colors = target();
    const session = createEditSession(blank(), { savedColors: colors as never });
    const before = session.image;
    session.apply({ kind: "savedColors", change: { op: "set", id: 1, color: "#ff00ff" } });
    session.apply({ kind: "savedColors", change: { op: "remove", id: 2 } });
    expect(colors.colors).toEqual([{ id: 1, color: "#ff00ff" }]);
    session.undo();
    session.undo();
    expect(colors.colors).toEqual([{ id: 1, color: "#e02424" }, { id: 2, color: "#2563eb" }]);
    session.redo();
    expect(colors.colors[0]!.color).toBe("#ff00ff");
    expect(session.image).toBe(before);
  });

  it("a step whose circle is gone is skipped like any stale step", () => {
    const colors = target();
    const session = createEditSession(blank(), { savedColors: colors as never });
    session.apply({ kind: "add", annotation: { id: "a", type: "line", x1: 0, y1: 0, x2: 1, y2: 1, stroke: { color: "#000000", width: 2 } } as never });
    session.apply({ kind: "savedColors", change: { op: "set", id: 1, color: "#ff00ff" } });
    colors.apply({ op: "remove", id: 1 }); // gone some other way
    expect(session.undo()).toBe(true); // skips the color step, takes back the add
    expect(session.image.model.annotations).toHaveLength(0);
  });

  it("are left out of what is written to the history file", () => {
    const session = createEditSession(blank(), { savedColors: target() as never });
    session.apply({ kind: "savedColors", change: { op: "remove", id: 2 } });
    expect(withoutSavedColorSteps(session.history).undo).toHaveLength(0);
  });
});

describe("when the image last changed (changedAt: what the Library is ordered by)", () => {
  /** A clock the test sets by hand. */
  const clock = (start = 1_000_000) => {
    let t = start;
    return { now: () => t, set: (at: number) => void (t = at) };
  };
  const rect = (id: string) =>
    ({ id, type: "rect", x: 0, y: 0, width: 10, height: 10, rotation: 0, stroke: { color: "#e02424", width: 4 }, fill: { mode: "none", color: "#ffffff", opacity: 1 } }) as never;

  it("is unset on a new image, and set by every kind of change", () => {
    const time = clock();
    const session = createEditSession(blank(), time);
    expect(session.image.model.changedAt).toBeUndefined();
    const edits = [
      { kind: "add", annotation: arrow("a") },
      { kind: "update", id: "a", patch: { x2: 7 } },
      { kind: "add", annotation: arrow("b") },
      { kind: "reorder", id: "a", to: 1 },
      { kind: "setCrop", crop: { x: 0, y: 0, width: 1, height: 1 } },
      { kind: "setBackground", background: "dark" },
      { kind: "delete", id: "b" },
    ] as const;
    edits.forEach((edit, n) => {
      time.set(2_000_000 + n * 10_000);
      session.apply(edit);
      expect(session.image.model.changedAt, edit.kind).toBe(2_000_000 + n * 10_000);
    });
  });

  it("an edit that changes nothing leaves it alone", () => {
    const session = createEditSession(blank(), clock());
    session.apply({ kind: "delete", id: "nope" });
    expect(session.image.model.changedAt).toBeUndefined();
  });

  it("Undo of a change made since opening puts the earlier time back; Redo puts the change's time back", () => {
    const time = clock();
    const opened = { ...blank(), model: { ...blank().model, changedAt: 500 } };
    const session = createEditSession(opened, time);
    time.set(2_000_000);
    session.apply({ kind: "add", annotation: arrow("a") });
    time.set(3_000_000);
    session.apply({ kind: "update", id: "a", patch: { x2: 7 } });

    time.set(9_000_000);
    session.undo();
    expect(session.image.model.changedAt).toBe(2_000_000);
    session.undo();
    expect(session.image.model.changedAt).toBe(500);
    session.redo();
    expect(session.image.model.changedAt).toBe(2_000_000);
    session.redo();
    expect(session.image.model.changedAt).toBe(3_000_000);
  });

  it("Undo back to an image that never changed removes it again, so the capture time stands in", () => {
    const session = createEditSession(blank(), clock());
    session.apply({ kind: "add", annotation: arrow("a") });
    session.undo();
    expect("changedAt" in session.image.model).toBe(false);
  });

  it("a burst of updates merged into one step undoes to the time before the burst", () => {
    const time = clock();
    const session = createEditSession(blank(), time);
    time.set(2_000_000);
    session.apply({ kind: "add", annotation: arrow("a") });
    time.set(3_000_000);
    session.apply({ kind: "update", id: "a", patch: { x2: 1 } });
    time.set(3_000_100);
    session.apply({ kind: "update", id: "a", patch: { x2: 2 } });
    expect(session.history.undo).toHaveLength(2);
    session.undo();
    expect(session.image.model.changedAt).toBe(2_000_000);
  });

  it("Undo of a step from an earlier run counts as a change now; its Redo puts back the step's own time", () => {
    const time = clock();
    const first = createEditSession(blank(), time);
    time.set(2_000_000);
    first.apply({ kind: "add", annotation: arrow("a") });
    const saved = JSON.parse(JSON.stringify(first.history));

    const second = createEditSession(first.image, { history: saved, now: time.now });
    time.set(50_000_000);
    second.undo();
    expect(second.image.model.annotations).toEqual([]);
    expect(second.image.model.changedAt).toBe(50_000_000);
    second.redo();
    expect(second.image.model.changedAt).toBe(2_000_000);
  });

  it("a color picker session that ends where it began keeps the earlier time, and tells listeners", () => {
    const time = clock();
    const session = createEditSession(blank(), time);
    time.set(2_000_000);
    session.apply({ kind: "add", annotation: rect("r") });
    const seen: number[] = [];
    session.subscribe(({ image }) => seen.push(image.model.changedAt ?? 0));
    session.beginGroup();
    time.set(3_000_000);
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#000001", width: 4 } } as never });
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#e02424", width: 4 } } as never });
    session.endGroup();
    expect(session.image.model.changedAt).toBe(2_000_000);
    expect(seen.at(-1)).toBe(2_000_000);
  });

  it("a cancelled color picker session puts the earlier time back", () => {
    const time = clock();
    const session = createEditSession(blank(), time);
    time.set(2_000_000);
    session.apply({ kind: "add", annotation: rect("r") });
    session.beginGroup();
    time.set(3_000_000);
    session.apply({ kind: "update", id: "r", patch: { stroke: { color: "#000001", width: 4 } } as never });
    session.endGroup(true);
    expect(session.image.model.changedAt).toBe(2_000_000);
  });
});
