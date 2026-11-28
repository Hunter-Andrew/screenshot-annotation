// How a ColorField reaches the Saved colors and the editor's Undo. The editor provides it; without a
// provider (a component test) a ColorField works on its own in-memory copy of the defaults.
import { createContext, useContext } from "react";
import { createSavedColorsStore, DEFAULT_SAVED_COLORS, type SavedColorChange, type SavedColorsStore } from "../../shared/savedColors";

export interface SavedColorsAccess {
  store: SavedColorsStore;
  /** Replace or Delete a Saved color: an undo step of the image open in the editor (spec items 17-19). */
  change(change: SavedColorChange): void;
  /** The color picker opened: until `endPicker`, the edits it makes to the selected Annotation are one undo step. */
  beginPicker(): void;
  /** The picker closed. `cancel`: take back what it did to the image; true when it did something there (then nothing else needs putting back). */
  endPicker(cancel: boolean): boolean;
  /**
   * The picker's eyedropper: the platform freezes the screen and answers the clicked pixel's `#rrggbb`, or null
   * (Esc). Absent: the picker falls back to the webview's own EyeDropper where there is one (a browser).
   */
  pickScreenColor?(): Promise<string | null>;
}

/** A store of its own, in memory only, starting with the defaults. */
export function localSavedColorsAccess(colors: readonly string[] = DEFAULT_SAVED_COLORS): SavedColorsAccess {
  let list = [...colors];
  const store = createSavedColorsStore({
    getSavedColors: async () => list,
    setSavedColors: async (next) => void (list = next),
    onSavedColors: async () => () => {},
  }, list);
  return { store, change: (change) => void store.apply(change), beginPicker() {}, endPicker: () => false };
}

const fallback = localSavedColorsAccess();

export const SavedColorsContext = createContext<SavedColorsAccess>(fallback);

export const useSavedColorsAccess = () => useContext(SavedColorsContext);
