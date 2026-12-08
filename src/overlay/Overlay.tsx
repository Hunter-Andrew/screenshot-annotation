import { useEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import {
  dragRect,
  isClick,
  magnifierPlacement,
  sizeLabel,
  toPhysicalRegion,
  windowAt,
  type Point,
  type Rect,
} from "../capture/selection";
import type { OverlayFrame, OverlayOutcome, OverlayPurpose, OverlayRect, PlatformBridge } from "../platform/bridge";

import { actionForKeyEvent } from "../shared/shortcutRegistry";
import { useShortcutBindings } from "../shared/useShortcutBindings";

/** Magnifier: `SOURCE` native pixels around the pointer, shown `ZOOM` times larger. */
const SOURCE = 15;
const ZOOM = 8;
const MAGNIFIER_BOX = { width: SOURCE * ZOOM, height: SOURCE * ZOOM };

const viewportSize = () => ({ width: window.innerWidth, height: window.innerHeight });

const fill: CSSProperties = { position: "fixed", inset: 0 };

/**
 * One capture overlay window. The window is created at startup and kept hidden (ADR 0003), so this
 * page loads long before any capture: it sits idle until the platform says a capture began (an
 * attempt number) and goes back to idle when it ends. Each attempt is a fresh `ActiveOverlay`
 * (keyed by the attempt number), so nothing from the last capture survives into the next.
 */
export function Overlay({ bridge, monitor }: { bridge: PlatformBridge; monitor: number }) {
  const [attempt, setAttempt] = useState<number | null>(null);
  useEffect(() => {
    let alive = true;
    let off: (() => void) | undefined;
    let heardEvent = false;
    void (async () => {
      const unsubscribe = await bridge.onOverlayAttempt((next) => {
        heardEvent = true;
        if (alive) setAttempt(next);
      });
      if (!alive) return unsubscribe();
      off = unsubscribe;
      // A capture may have begun before this page finished loading; an event heard meanwhile is newer.
      try {
        const current = await bridge.overlayAttempt();
        if (alive && !heardEvent) setAttempt(current);
      } catch (e) {
        void bridge.logOverlay(`overlay ${monitor}: overlayAttempt failed: ${e}`);
      }
    })();
    return () => {
      alive = false;
      off?.();
    };
  }, [bridge, monitor]);
  return attempt === null ? null : <ActiveOverlay key={attempt} bridge={bridge} monitor={monitor} />;
}

/**
 * One capture on one monitor: the frozen frame of that monitor stretched over the whole window.
 *
 * The editor's eyedropper opens the same overlay for its color (purpose "color"): the frame is not dimmed,
 * the magnifier always shows with the hex code of the pixel in its middle, a click picks that pixel and
 * Esc picks nothing. No region, window or monitor is chosen then.
 * Drag to select (the region stops at this monitor's edge) and release to capture at once;
 * hover highlights the window under the pointer and a click captures its visible rectangle (over a
 * Chrome window's page, the page alone: the platform lists it above its window, see geometry.rs);
 * the monitor key (Space) takes the whole monitor under the mouse pointer, Esc cancels, the magnifier
 * key (M) toggles the magnifier; the keys come from the shortcut registry and may be remapped.
 * Mouse-pointer-free by construction: the frame was read with the pointer not drawn.
 */
function ActiveOverlay({ bridge, monitor }: { bridge: PlatformBridge; monitor: number }) {
  const [frame, setFrame] = useState<OverlayFrame | null>(null);
  const [purpose, setPurpose] = useState<OverlayPurpose | null>(null);
  const picking = purpose === "color";
  /** The eyedropper: the color of the pixel in the magnifier's middle. */
  const [sample, setSample] = useState<string | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);
  const [drag, setDrag] = useState<{ start: Point; current: Point } | null>(null);
  const [magnifier, setMagnifierState] = useState(false);
  const magnifierRef = useRef(false); // the latest value, for key presses between renders
  const magnifierKnown = useRef(false); // an event already said what it is: a later read is stale
  const showMagnifier = (enabled: boolean) => {
    magnifierRef.current = enabled;
    setMagnifierState(enabled);
  };
  const [windows, setWindows] = useState<OverlayRect[]>([]);
  const imageRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const finished = useRef(false);
  // The user's remapped keys: read when this capture begins and pushed here when Settings changes them.
  const bindings = useShortcutBindings(bridge, "overlay", (message) => void bridge.logOverlay(`overlay ${monitor}: ${message}`));

  // Anything that goes wrong here is reported to the app's log and ends the capture: the platform
  // tears every overlay down and tells the user, instead of leaving a window that never appears.
  const fail = (what: string, error: unknown) => {
    const detail = error instanceof Error ? error.message : String(error);
    void bridge.logOverlay(`overlay ${monitor}: ${what}: ${detail}`, true);
    if (finished.current) return;
    finished.current = true;
    void bridge.finishOverlay({ kind: "cancel" }).catch(() => {});
  };
  const failRef = useRef(fail);
  failRef.current = fail;

  useEffect(() => {
    const onError = (event: ErrorEvent) =>
      failRef.current("page error", `${event.message} (${event.filename}:${event.lineno})`);
    const onRejection = (event: PromiseRejectionEvent) => failRef.current("unhandled rejection", event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  useEffect(() => {
    let alive = true;
    bridge.overlayFrame(monitor).then(
      (f) => alive && setFrame(f),
      (e) => alive && failRef.current("overlayFrame failed", e),
    );
    return () => {
      alive = false;
    };
  }, [bridge, monitor]);

  useEffect(() => {
    let alive = true;
    bridge.overlayPurpose().then(
      (p) => alive && setPurpose(p),
      (e) => alive && failRef.current("overlayPurpose failed", e),
    );
    return () => {
      alive = false;
    };
  }, [bridge]);

  useEffect(() => {
    let alive = true;
    bridge.overlayWindows(monitor).then(
      (list) => alive && setWindows(list),
      (e) => alive && failRef.current("overlayWindows failed", e),
    );
    return () => {
      alive = false;
    };
  }, [bridge, monitor]);

  const imageUrl = useMemo(
    () => (frame ? URL.createObjectURL(new Blob([frame.png as BlobPart], { type: "image/png" })) : null),
    [frame],
  );
  useEffect(() => () => (imageUrl ? URL.revokeObjectURL(imageUrl) : undefined), [imageUrl]);

  const finish = (outcome: OverlayOutcome) => {
    if (finished.current) return; // e.g. Esc during a drag, then the release
    finished.current = true;
    bridge.finishOverlay(outcome).catch((e) => void bridge.logOverlay(`overlay ${monitor}: finishOverlay failed: ${e}`, true));
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Space and M never cared whether Ctrl or Alt was down, and still do not.
      const action = actionForKeyEvent(event, bindings, { ignoreCtrlAlt: true });
      if (action === "overlay.cancel") finish({ kind: "cancel" });
      else if (picking) return; // the eyedropper only picks a pixel or cancels
      else if (action === "overlay.monitor") {
        event.preventDefault();
        finish({ kind: "monitor" });
      } else if (action === "overlay.magnifier") {
        // The platform stores the value and tells every overlay (other monitors included); this
        // window switches at once rather than waiting for that round trip.
        const next = !magnifierRef.current;
        magnifierKnown.current = true;
        showMagnifier(next);
        bridge.setMagnifier(next).catch((e) => void bridge.logOverlay(`overlay ${monitor}: setMagnifier failed: ${e}`));
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  useEffect(() => {
    let off: (() => void) | undefined;
    let cancelled = false;
    void bridge
      .onOverlayMagnifier((enabled) => {
        magnifierKnown.current = true;
        showMagnifier(enabled);
      })
      .then((unsubscribe) => {
        if (cancelled) unsubscribe();
        else off = unsubscribe;
      });
    // Start in the stored state, so the magnifier shows before any key press. An unreadable
    // setting is logged and leaves it off; it never ends the capture.
    bridge.getMagnifier().then(
      (enabled) => {
        if (!cancelled && !magnifierKnown.current) showMagnifier(enabled);
      },
      (e) => void bridge.logOverlay(`overlay ${monitor}: getMagnifier failed: ${e}`),
    );
    return () => {
      cancelled = true;
      off?.();
    };
  }, [bridge, monitor]);

  // Paint the magnifier from the frozen image around the pointer, in native pixels.
  useEffect(() => {
    const image = imageRef.current;
    const canvas = canvasRef.current;
    if (!(magnifier || picking) || !pointer || !frame || !image || !canvas) return;
    let context: CanvasRenderingContext2D | null = null;
    try {
      context = canvas.getContext("2d");
    } catch {
      context = null;
    }
    if (!context) return;
    const viewport = viewportSize();
    const cx = Math.floor((pointer.x * frame.width) / viewport.width);
    const cy = Math.floor((pointer.y * frame.height) / viewport.height);
    context.imageSmoothingEnabled = false;
    context.clearRect(0, 0, canvas.width, canvas.height);
    const half = Math.floor(SOURCE / 2);
    const scaleX = image.naturalWidth / frame.width;
    const scaleY = image.naturalHeight / frame.height;
    context.drawImage(
      image,
      (cx - half) * scaleX,
      (cy - half) * scaleY,
      SOURCE * scaleX,
      SOURCE * scaleY,
      0,
      0,
      MAGNIFIER_BOX.width,
      MAGNIFIER_BOX.height,
    );
    if (picking) {
      const [r, g, b] = context.getImageData(half * ZOOM + ZOOM / 2, half * ZOOM + ZOOM / 2, 1, 1).data;
      setSample(`#${[r, g, b].map((v) => (v ?? 0).toString(16).padStart(2, "0")).join("")}`);
    }
    context.strokeStyle = "#e11";
    context.strokeRect(half * ZOOM + 0.5, half * ZOOM + 0.5, ZOOM, ZOOM);
  }, [magnifier, picking, pointer, frame]);

  // The window under the pointer (native pixels in, CSS pixels out) while no drag is under way.
  const scale = frame ? { x: frame.width / viewportSize().width, y: frame.height / viewportSize().height } : null;
  const hovered =
    !picking && !drag && pointer && frame && scale ? windowAt(windows, { x: pointer.x * scale.x, y: pointer.y * scale.y }) : null;
  const hoveredWindow = hovered !== null ? windows[hovered] : null;
  const highlight: Rect | null =
    hoveredWindow && scale
      ? {
          x: hoveredWindow.x / scale.x,
          y: hoveredWindow.y / scale.y,
          width: hoveredWindow.width / scale.x,
          height: hoveredWindow.height / scale.y,
        }
      : null;

  const selection: Rect | null = picking ? null : highlight ?? (drag ? dragRect(drag.start, drag.current, viewportSize()) : null);
  const region = hoveredWindow ?? (
    selection && frame ? toPhysicalRegion(selection, viewportSize(), { width: frame.width, height: frame.height }) : null);

  const at = (event: PointerEvent): Point => ({ x: event.clientX, y: event.clientY });

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || finished.current) return;
    event.currentTarget.setPointerCapture?.(event.pointerId); // keep tracking past the window edge
    setDrag({ start: at(event), current: at(event) });
  };
  const onPointerMove = (event: PointerEvent) => {
    setPointer(at(event));
    setDrag((d) => (d ? { ...d, current: at(event) } : d));
  };
  const onPointerUp = (event: PointerEvent) => {
    if (!drag || !frame) return;
    if (picking) {
      // The pixel under the release, in native pixels of this monitor.
      const viewport = viewportSize();
      const { x, y } = at(event);
      setDrag(null);
      finish({
        kind: "color",
        monitor,
        x: Math.min(frame.width - 1, Math.max(0, Math.floor((x * frame.width) / viewport.width))),
        y: Math.min(frame.height - 1, Math.max(0, Math.floor((y * frame.height) / viewport.height))),
      });
      return;
    }
    if (isClick(drag.start, at(event))) {
      // A click, not a drag: take the window under the pointer, if there is one.
      const viewport = viewportSize();
      const { x, y } = at(event);
      const index = windowAt(windows, { x: (x * frame.width) / viewport.width, y: (y * frame.height) / viewport.height });
      setDrag(null);
      if (index !== null) finish({ kind: "window", monitor, window: index });
      return;
    }
    const released = toPhysicalRegion(dragRect(drag.start, at(event), viewportSize()), viewportSize(), {
      width: frame.width,
      height: frame.height,
    });
    setDrag(null);
    if (released) finish({ kind: "region", monitor, region: released });
  };

  const placement = pointer ? magnifierPlacement(pointer, viewportSize(), MAGNIFIER_BOX) : null;

  return (
    <div
      data-testid="overlay"
      style={{ ...fill, cursor: "crosshair", userSelect: "none", overflow: "hidden", background: "#000" }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
    >
      {imageUrl && purpose && (
        <img
          ref={imageRef}
          src={imageUrl}
          alt="Frozen screen"
          draggable={false}
          style={{ ...fill, width: "100%", height: "100%" }}
          onLoad={() => bridge.overlayReady(monitor).catch((e) => failRef.current("overlayReady failed", e))}
          onError={() => failRef.current("the frozen frame could not be decoded", "image load error")}
        />
      )}
      {/* Dim everything, or everything but the selection (the box-shadow spills outward). */}
      {picking ? null : selection ? (
        <div
          data-testid={highlight ? "window-highlight" : undefined}
          style={{
            position: "fixed",
            left: selection.x,
            top: selection.y,
            width: selection.width,
            height: selection.height,
            boxShadow: "0 0 0 100vmax rgba(0,0,0,0.5)",
            outline: "1px solid #fff",
            pointerEvents: "none",
          }}
        />
      ) : (
        <div style={{ ...fill, background: "rgba(0,0,0,0.25)", pointerEvents: "none" }} />
      )}
      {pointer && (
        <>
          <div
            data-testid="guide-x"
            style={{ position: "fixed", top: 0, bottom: 0, left: pointer.x, width: 1, background: "rgba(255,255,255,0.6)", pointerEvents: "none" }}
          />
          <div
            data-testid="guide-y"
            style={{ position: "fixed", left: 0, right: 0, top: pointer.y, height: 1, background: "rgba(255,255,255,0.6)", pointerEvents: "none" }}
          />
        </>
      )}
      {selection && region && (
        <div
          style={{
            position: "fixed",
            left: selection.x,
            top: Math.max(selection.y - 24, 0),
            padding: "2px 6px",
            font: "12px system-ui, sans-serif",
            color: "#fff",
            background: "rgba(0,0,0,0.75)",
            pointerEvents: "none",
          }}
        >
          {sizeLabel(region)}
        </div>
      )}
      {(magnifier || picking) && placement && (
        <canvas
          data-testid="magnifier"
          ref={canvasRef}
          width={MAGNIFIER_BOX.width}
          height={MAGNIFIER_BOX.height}
          style={{ position: "fixed", left: placement.x, top: placement.y, border: "2px solid #fff", pointerEvents: "none" }}
        />
      )}
      {picking && placement && sample && (
        <div
          data-testid="eyedropper-sample"
          style={{
            position: "fixed",
            left: placement.x,
            // Below the magnifier, or above it when the magnifier sits above the pointer (near the bottom edge).
            top: pointer && placement.y < pointer.y ? placement.y - 26 : placement.y + MAGNIFIER_BOX.height + 6,
            display: "flex",
            alignItems: "center",
            gap: 6,
            padding: "2px 6px",
            font: "12px ui-monospace, monospace",
            color: "#fff",
            background: "rgba(0,0,0,0.75)",
            pointerEvents: "none",
          }}
        >
          <span style={{ width: 12, height: 12, background: sample, border: "1px solid #fff" }} />
          {sample}
        </div>
      )}
    </div>
  );
}
