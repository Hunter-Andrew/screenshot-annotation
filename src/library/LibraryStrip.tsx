import { PanelHeader } from "../editor/PanelIcon";
import { ImageCard } from "./ImageCard";
import type { LibraryImage } from "./libraryModel";
import type { ThumbnailLoader } from "./thumbnails";

interface Props {
  images: readonly LibraryImage[];
  /** The first listing has come back. */
  loaded: boolean;
  loader: ThumbnailLoader;
  currentPath: string | null;
  selected: ReadonlySet<string>;
  onClick: (event: React.MouseEvent, image: LibraryImage) => void;
  onCopy: (image: LibraryImage) => void;
  onDelete: (image: LibraryImage) => void;
  /** A right-click on a thumbnail. */
  onMenu?: (event: React.MouseEvent, image: LibraryImage) => void;
  onShowAll: () => void;
  /** Collapsed to one slim row (only the header shows), and the header's toggle. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

/**
 * The Library Strip: thumbnails along the bottom of the editor, newest on the left. On the right, its header (name and
 * collapse toggle) sits above "All Captures (N)"; collapsed, the strip is just that header, at the same right edge.
 */
export function LibraryStrip({ images, loaded, loader, currentPath, selected, onClick, onCopy, onDelete, onMenu, onShowAll, collapsed = false, onToggleCollapsed }: Props) {
  return (
    <section className={collapsed ? "library-strip collapsed" : "library-strip"} aria-label="Library Strip" data-collapsed={collapsed}>
      <div className="strip-scroll" hidden={collapsed} role="list" aria-label="Recent captures">
        {loaded && images.length === 0 && <span className="strip-empty">No captures yet</span>}
        {images.map((image) => (
          <ImageCard
            key={image.path}
            image={image}
            loader={loader}
            current={image.path === currentPath}
            selected={selected.has(image.path)}
            onClick={onClick}
            onCopy={onCopy}
            onDelete={onDelete}
            onMenu={onMenu}
          />
        ))}
      </div>
      <div className="strip-side">
        {onToggleCollapsed && (
          <PanelHeader panel="library" name="Library" extra={collapsed ? String(images.length) : undefined} collapsed={collapsed} onToggle={onToggleCollapsed} />
        )}
        <button type="button" className="all-captures" hidden={collapsed} onClick={onShowAll}>
          All Captures ({images.length})
        </button>
      </div>
    </section>
  );
}
