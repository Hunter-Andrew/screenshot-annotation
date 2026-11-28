import { useEffect, useMemo } from "react";
import type { PlatformBridge } from "../platform/bridge";
import { createSavedColorsStore, useSavedColors } from "../shared/savedColors";

/**
 * A color chosen from the editor's Saved colors only (custom-colors spec items 21-22): the circles, the equal
 * one ringed, a click picks. No Selected color bar, picker, +, menu or dragging: the list is changed in the
 * editor. A color that is not saved is kept, and no circle is ringed.
 */
export function SavedColorChoice({ bridge, label, color, onPick }: { bridge: PlatformBridge; label: string; color: string; onPick(color: string): void }) {
  const store = useMemo(() => createSavedColorsStore(bridge), [bridge]);
  useEffect(() => store.connect(), [store]);
  const colors = useSavedColors(store);
  const current = color.toLowerCase();
  return (
    <div>
      <div className="swatches" role="group" aria-label={label}>
        {colors.map((saved) => (
          <button
            key={saved.id}
            type="button"
            className="swatch"
            style={{ background: saved.color }}
            aria-label={`${label} ${saved.color}`}
            aria-pressed={current === saved.color}
            title={saved.color}
            onClick={() => onPick(saved.color)}
          />
        ))}
      </div>
      <p className="muted">
        {colors.length > 0 ? "Uses the editor's saved colors." : "Uses the editor's saved colors: add some in the editor's Style panel."}
      </p>
    </div>
  );
}
