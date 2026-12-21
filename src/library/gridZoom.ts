// The Library grid's zoom: how big its previews are, in percent of the default card. The steps are the usual
// browser ones; `src-tauri/src/settings.rs` keeps the same list (checked by rustParity.test.ts).

export const LIBRARY_GRID_ZOOMS = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200, 250, 300, 400, 500, 600] as const;
export const DEFAULT_LIBRARY_GRID_ZOOM = 100;
/** Above this zoom the grid shows large thumbnails (the usual ones are only sharp up to here). */
export const LARGE_THUMBNAILS_ABOVE = 200;
/** The width and height of a grid preview at 100%. */
export const GRID_THUMB_SIZE = { width: 230, height: 144 } as const;

export const isGridZoom = (value: unknown): value is number => LIBRARY_GRID_ZOOMS.includes(value as (typeof LIBRARY_GRID_ZOOMS)[number]);

/** The next step up, or `zoom` itself at the largest. A zoom between steps goes to the next step above it. */
export const zoomIn = (zoom: number): number => LIBRARY_GRID_ZOOMS.find((z) => z > zoom) ?? LIBRARY_GRID_ZOOMS[LIBRARY_GRID_ZOOMS.length - 1];

/** The next step down, or `zoom` itself at the smallest. */
export const zoomOut = (zoom: number): number => [...LIBRARY_GRID_ZOOMS].reverse().find((z) => z < zoom) ?? LIBRARY_GRID_ZOOMS[0];

/** The preview size at `zoom`, in whole pixels. */
export const gridThumbSize = (zoom: number) => ({
  width: Math.round((GRID_THUMB_SIZE.width * zoom) / 100),
  height: Math.round((GRID_THUMB_SIZE.height * zoom) / 100),
});
