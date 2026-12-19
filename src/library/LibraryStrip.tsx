import { PanelHeader } from "../editor/PanelIcon";
import { type BlockHandlers, LibraryBlocks } from "./GroupViews";
import type { LibraryBlock } from "./libraryGroups";
import type { LibraryImage } from "./libraryModel";
import type { ThumbnailLoader } from "./thumbnails";

interface Props extends BlockHandlers {
  images: readonly LibraryImage[];
  /** The same images arranged: groups kept together (ADR 0013). */
  blocks: readonly LibraryBlock[];
  /** Shown above the strip while thumbnails are selected (the selection bar). */
  selectionBar?: React.ReactNode;
  /** The first listing has come back. */
  loaded: boolean;
  loader: ThumbnailLoader;
  currentPath: string | null;
  selected: ReadonlySet<string>;
  onShowAll: () => void;
  /** Images the Free tier's Library cap hides (Microsoft Store ticket 18): "+N" on All Captures, which leads to the card. */
  hiddenCount?: number;
  /** Collapsed to one slim row (only the header shows), and the header's toggle. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
}

/**
 * The Library Strip: thumbnails along the bottom of the editor, newest on the left. On the right, its header (name and
 * collapse toggle) sits above "All Captures (N)"; collapsed, the strip is just that header, at the same right edge.
 */
export function LibraryStrip(props: Props) {
  const { images, blocks, loaded, loader, currentPath, selected, selectionBar, onShowAll, collapsed = false, onToggleCollapsed } = props;
  return (
    <section className={collapsed ? "library-strip collapsed" : "library-strip"} aria-label="Library Strip" data-collapsed={collapsed}>
      {selectionBar && !collapsed && (
        <div className="strip-selection-bar" role="toolbar" aria-label="Selected images">
          {selectionBar}
        </div>
      )}
      <div className="strip-scroll" hidden={collapsed} role="list" aria-label="Recent captures">
        {loaded && images.length === 0 && <span className="strip-empty">No captures yet</span>}
        <LibraryBlocks {...props} blocks={blocks} loader={loader} currentPath={currentPath} selected={selected} />
      </div>
      <div className="strip-side">
        {onToggleCollapsed && (
          <PanelHeader panel="library" name="Library" extra={collapsed ? String(images.length) : undefined} collapsed={collapsed} onToggle={onToggleCollapsed} />
        )}
        <button type="button" className="all-captures" hidden={collapsed} onClick={onShowAll}>
          All Captures ({images.length})
          {props.hiddenCount ? <span className="all-captures-more" aria-label={`${props.hiddenCount} more with Premium`}> +{props.hiddenCount}</span> : null}
        </button>
      </div>
    </section>
  );
}
