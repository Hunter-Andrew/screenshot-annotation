import { defaultBindings, keyLabel } from "../shared/shortcutRegistry";
import { formatCombo } from "../settings/hotkey";
import { useEffect, useRef } from "react";
import { type BlockHandlers, LibraryBlocks } from "./GroupViews";
import type { LibraryBlock } from "./libraryGroups";
import { blocksByDate, type LibraryImage } from "./libraryModel";
import type { ThumbnailLoader } from "./thumbnails";
import { DEFAULT_LIBRARY_GRID_ZOOM, gridThumbSize, LARGE_THUMBNAILS_ABOVE, LIBRARY_GRID_ZOOMS, zoomIn, zoomOut } from "./gridZoom";

/** How far the wheel must turn (in pixels; one mouse notch is about 100) before Ctrl + wheel takes one zoom step. */
const WHEEL_STEP = 50;
/** A pause this long (ms) forgets a part-turn, so a touchpad's small deltas add up only within one gesture. */
const WHEEL_IDLE_MS = 250;

interface Props extends BlockHandlers {
  images: readonly LibraryImage[];
  /** The same images arranged: groups kept together (ADR 0013). */
  blocks: readonly LibraryBlock[];
  /** The selection's buttons (Group, Remove from group, Ungroup, Delete, Clear Selection), while thumbnails are selected. */
  selectionBar?: React.ReactNode;
  loaded: boolean;
  loader: ThumbnailLoader;
  /** Large thumbnails, for a zoom above `LARGE_THUMBNAILS_ABOVE`. */
  largeLoader: ThumbnailLoader;
  currentPath: string | null;
  selected: ReadonlySet<string>;
  /** The capture hotkey for the empty state; null until known. */
  hotkey: string | null;
  /** What day it is, for the headings (a prop so tests can fix it). */
  now: Date;
  /** The editor's status line ("Copied", "Restored 2 images"...), which the grid hides along with the rest. */
  status: string | null;
  onBack: () => void;
  /** How big the previews are, in percent (one of `LIBRARY_GRID_ZOOMS`). */
  zoom: number;
  onZoom: (zoom: number) => void;
}

/** Ctrl + the wheel over the grid zooms it: down (towards you) makes the previews smaller, up bigger. */
function useCtrlWheelZoom(body: React.RefObject<HTMLDivElement | null>, zoom: number, onZoom: (zoom: number) => void) {
  const latest = useRef({ zoom, onZoom });
  latest.current = { zoom, onZoom };
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    let turned = 0;
    let lastAt = 0;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      // Without this the webview zooms the whole page.
      event.preventDefault();
      const pixels = event.deltaY * (event.deltaMode === 1 ? 40 : event.deltaMode === 2 ? 800 : 1);
      if (event.timeStamp - lastAt > WHEEL_IDLE_MS || Math.sign(pixels) !== Math.sign(turned)) turned = 0;
      lastAt = event.timeStamp;
      turned += pixels;
      if (Math.abs(turned) < WHEEL_STEP) return;
      const { zoom: now, onZoom: set } = latest.current;
      const next = turned > 0 ? zoomOut(now) : zoomIn(now);
      turned = 0;
      if (next !== now) set(next);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [body]);
}

/** The grid's zoom: -, the percentage (a click goes back to 100%) and +. */
function ZoomControls({ zoom, onZoom }: { zoom: number; onZoom: (zoom: number) => void }) {
  return (
    <span className="grid-zoom" role="group" aria-label="Preview size">
      <button type="button" aria-label="Zoom out" title="Smaller previews (Ctrl + scroll down)" disabled={zoom <= LIBRARY_GRID_ZOOMS[0]} onClick={() => onZoom(zoomOut(zoom))}>
        −
      </button>
      <button
        type="button"
        className="grid-zoom-level"
        aria-label={`Zoom ${zoom}%, reset to ${DEFAULT_LIBRARY_GRID_ZOOM}%`}
        title={`Reset to ${DEFAULT_LIBRARY_GRID_ZOOM}%`}
        disabled={zoom === DEFAULT_LIBRARY_GRID_ZOOM}
        onClick={() => onZoom(DEFAULT_LIBRARY_GRID_ZOOM)}
      >
        {zoom}%
      </button>
      <button type="button" aria-label="Zoom in" title="Bigger previews (Ctrl + scroll up)" disabled={zoom >= LIBRARY_GRID_ZOOMS[LIBRARY_GRID_ZOOMS.length - 1]} onClick={() => onZoom(zoomIn(zoom))}>
        +
      </button>
    </span>
  );
}

/** The full-window grid of every capture, grouped under date headings. It replaces the editor window's contents. */
export function LibraryGrid(props: Props) {
  const { images, blocks, loaded, currentPath, selected, hotkey, now, status, selectionBar } = props;
  const sections = blocksByDate(blocks, now);
  // A preview keeps showing the small thumbnail while its large one loads (and the other way round).
  const loader = props.zoom > LARGE_THUMBNAILS_ABOVE ? props.largeLoader : props.loader;
  const body = useRef<HTMLDivElement>(null);
  useCtrlWheelZoom(body, props.zoom, props.onZoom);
  const thumb = gridThumbSize(props.zoom);
  const sizes = { "--grid-thumb-w": `${thumb.width}px`, "--grid-thumb-h": `${thumb.height}px` } as React.CSSProperties;
  return (
    <div className="library-grid" role="region" aria-label="All Captures" style={sizes}>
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
        <ZoomControls zoom={props.zoom} onZoom={props.onZoom} />
        <button type="button" onClick={props.onBack}>
          Back to Editor ({keyLabel("editor.deselect", defaultBindings("editor"))})
        </button>
      </header>
      <div className="grid-body" ref={body}>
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
      </div>
    </div>
  );
}
