import { describe, expect, it } from "vitest";
import { createFakeBridge } from "../platform/fakeBridge";
import { cleanSavedColors, createSavedColorsStore, DEFAULT_SAVED_COLORS } from "./savedColors";

const memory = () => {
  const items = new Map<string, string>();
  return { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => void items.set(k, v) };
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const connected = (bridge: Parameters<typeof createSavedColorsStore>[0]) => {
  const store = createSavedColorsStore(bridge);
  store.connect();
  return store;
};
const hexes = (store: { colors: readonly { color: string }[] }) => store.colors.map((c) => c.color);

describe("cleanSavedColors", () => {
  it("keeps valid #rrggbb entries lower-cased, in order, duplicates too", () => {
    expect(cleanSavedColors(["#ABCDEF", "red", 3, "#abc", "#000000", "#000000"])).toEqual(["#abcdef", "#000000", "#000000"]);
    expect(cleanSavedColors("nope")).toEqual([]);
  });
});

describe("the Saved colors store", () => {
  it("starts with the defaults on a fresh install", async () => {
    const store = connected(createFakeBridge({ storage: memory() }));
    await settle();
    expect(hexes(store)).toEqual(DEFAULT_SAVED_COLORS);
  });

  it("writes changes through the bridge, and another window follows", async () => {
    const bridge = createFakeBridge({ storage: memory() });
    const editor = connected(bridge);
    const settings = connected(bridge);
    await settle();
    editor.add("#14B8A6");
    await settle();
    expect(bridge.savedColors.at(-1)).toBe("#14b8a6");
    expect(hexes(settings)).toEqual(hexes(editor));
  });

  it("keeps a circle's id when it is moved, so a change can find it", async () => {
    const store = connected(createFakeBridge({ storage: memory() }));
    await settle();
    const red = store.colors[0]!;
    store.move(red.id, 4);
    expect(store.colors[4]!.id).toBe(red.id);
    expect(store.apply({ op: "set", id: red.id, color: "#ff00ff" })).toBe(true);
    expect(store.colors[4]).toEqual({ id: red.id, color: "#ff00ff" });
  });

  it("inverts set and remove, and refuses stale changes", async () => {
    const store = connected(createFakeBridge({ storage: memory() }));
    await settle();
    const blue = store.colors[4]!;
    const undoSet = store.invert({ op: "set", id: blue.id, color: "#000001" });
    expect(undoSet).toEqual({ op: "set", id: blue.id, color: "#2563eb" });
    const undoRemove = store.invert({ op: "remove", id: blue.id })!;
    store.apply({ op: "remove", id: blue.id });
    expect(store.apply({ op: "remove", id: blue.id })).toBe(false);
    store.apply(undoRemove);
    expect(store.colors[4]!.id).toBe(blue.id);
    expect(store.apply({ op: "set", id: blue.id, color: "#2563eb" })).toBe(false);
  });

  it("puts a removed circle back at the end when the list got shorter", async () => {
    const store = connected(createFakeBridge({ storage: memory() }));
    await settle();
    const white = store.colors[7]!;
    const undo = store.invert({ op: "remove", id: white.id })!;
    store.apply({ op: "remove", id: white.id });
    store.apply({ op: "remove", id: store.colors[0]!.id });
    store.apply(undo);
    expect(store.colors.at(-1)!.id).toBe(white.id);
  });

  it("follows nothing once disconnected, and again after connecting again (React StrictMode)", async () => {
    const bridge = createFakeBridge({ storage: memory() });
    const store = createSavedColorsStore(bridge);
    store.connect()();
    store.connect();
    await settle();
    expect(hexes(store)).toEqual(DEFAULT_SAVED_COLORS);
    await bridge.setSavedColors(["#010203"]);
    expect(hexes(store)).toEqual(["#010203"]);
  });

  it("Reset colors (from any window) puts back the defaults", async () => {
    const bridge = createFakeBridge({ storage: memory() });
    const store = connected(bridge);
    await settle();
    store.apply({ op: "remove", id: store.colors[0]!.id });
    await bridge.resetSavedColors();
    expect(hexes(store)).toEqual(DEFAULT_SAVED_COLORS);
  });
});
