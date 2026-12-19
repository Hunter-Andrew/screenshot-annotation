import { defaultBindings, keyLabel } from "../shared/shortcutRegistry";
import { formatCombo } from "../settings/hotkey";
import { type BlockHandlers, LibraryBlocks } from "./GroupViews";
import type { LibraryBlock } from "./libraryGroups";
import { blocksByDate, type LibraryImage } from "./libraryModel";
import type { ThumbnailLoader } from "./thumbnails";

interface Props extends BlockHandlers {
  images: readonly LibraryImage[];
  /** The same images arranged: groups kept together (ADR 0013). */
  blocks: readonly LibraryBlock[];
  /** The selection's buttons (Group, Remove from group, Ungroup, Delete, Clear Selection), while thumbnails are selected. */
  selectionBar?: React.ReactNode;
  loaded: boolean;
  loader: ThumbnailLoader;
  currentPath: string | null;
  selected: ReadonlySet<string>;
  /** The capture hotkey for the empty state; null until known. */
  hotkey: string | null;
  /** What day it is, for the headings (a prop so tests can fix it). */
  now: Date;
  /** The editor's status line ("Copied", "Restored 2 images"...), which the grid hides along with the rest. */
  status: string | null;
  onBack: () => void;
  /** Images the Free tier's Library cap hides (Microsoft Store ticket 18); the grid then ends with the upgrade card. */
  hiddenCount?: number;
  onOpenFolder?: () => void;
  onUpgrade?: () => void;
}

/** The full-window grid of every capture, grouped under date headings. It replaces the editor window's contents. */
export function LibraryGrid(props: Props) {
  const { images, blocks, loaded, loader, currentPath, selected, hotkey, now, status, selectionBar } = props;
  const sections = blocksByDate(blocks, now);
  return (
    <div className="library-grid" role="region" aria-label="All Captures">
      <header className="grid-header">
        <strong>{images.length === 1 ? "1 capture" : `${images.length} captures`}</strong>
        {selectionBar && (
          <span className="grid-selection" role="toolbar" aria-label="Selected images">
            {selectionBar}
          </span>
        )}
        <span className="spacer" />
        <span role="status" className="grid-status">
          {status}
        </span>
        <button type="button" onClick={props.onBack}>
          Back to Editor ({keyLabel("editor.deselect", defaultBindings("editor"))})
        </button>
      </header>
      <div className="grid-body">
        {images.length === 0 ? (
          loaded && (
          <p className="empty">{hotkey ? `No captures yet. Press ${formatCombo(hotkey)} to take your first capture.` : "No captures yet."}</p>
          )
        ) : (
          sections.map((section) => (
            <section key={section.key} className="grid-group" aria-label={section.heading}>
              <h2>{section.heading}</h2>
              <div className="grid-cards" role="list">
                <LibraryBlocks {...props} blocks={section.blocks} loader={loader} currentPath={currentPath} selected={selected} showDetails />
              </div>
            </section>
          ))
        )}
        {props.hiddenCount ? <UpgradeCard hidden={props.hiddenCount} onOpenFolder={props.onOpenFolder} onUpgrade={props.onUpgrade} /> : null}
      </div>
    </div>
  );
}

/**
 * The end of the grid in the Free tier when the Library cap hides images (Microsoft Store ticket 18). Draft wording,
 * for Andrew to approve.
 */
function UpgradeCard({ hidden, onOpenFolder, onUpgrade }: { hidden: number; onOpenFolder?: () => void; onUpgrade?: () => void }) {
  return (
    <aside className="upgrade-card" aria-labelledby="upgrade-card-title">
      <h2 id="upgrade-card-title">Your older images are safe</h2>
      <p>
        Sigil Free keeps your 10 most recent images in the Library. The other {hidden === 1 ? "image is" : `${hidden} images are`} still in your
        Library folder as ordinary PNGs, and open in any image viewer; they just can't be edited in Sigil.
      </p>
      <p>Upgrade to Premium to bring them all back, still editable.</p>
      <div className="upgrade-card-actions">
        <button type="button" onClick={onOpenFolder}>
          Open folder
        </button>
        <button type="button" className="primary" onClick={onUpgrade}>
          Upgrade
        </button>
      </div>
    </aside>
  );
}
