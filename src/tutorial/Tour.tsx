import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import "./tutorial.css";
import type { PlatformBridge } from "../platform/bridge";
import { isTypingTarget } from "../editor/shortcuts";
import { keyLabel } from "../shared/shortcutRegistry";
import { useShortcutBindings } from "../shared/useShortcutBindings";
import { placePopover, tourSteps, type Rect } from "./tourSteps";

type TourBridge = Pick<PlatformBridge, "getTutorialSeen" | "setTutorialSeen" | "onTutorialReplay" | "getShortcutOverrides" | "onShortcutOverrides" | "logSettings">;

/** The ring 4 px outside its area, but never past the window's edge (the Library Strip spans the whole width). */
function ringStyle(r: Rect) {
  const left = Math.max(2, r.left - 4);
  const top = Math.max(2, r.top - 4);
  const right = Math.min(window.innerWidth - 2, r.left + r.width + 4);
  const bottom = Math.min(window.innerHeight - 2, r.top + r.height + 4);
  return { left, top, width: right - left, height: bottom - top, boxSizing: "border-box" as const };
}

const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

const rectOf = (element: Element | null): Rect | null => {
  if (!element) return null;
  const r = element.getBoundingClientRect();
  return r.width > 0 && r.height > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null;
};

/**
 * The first-run tutorial (Microsoft Store ticket 15): the first time the editor is shown, a pop-up points at each
 * area in turn with Back, Next and Skip (Done on the last). Finishing or skipping stores `tutorialSeen`, so it never
 * shows again unless Settings > Show the tutorial again asks (`onTutorialReplay`).
 *
 * It never blocks the editor: nothing covers the page, and while the editor window is hidden (a capture started by
 * the hotkey, the editor closed to the tray) it waits on the same step and comes back with the window.
 * It also waits while the full Library grid is open. Keys while it is up: Esc skips, Right and Enter go on, Left goes back (not while typing in a text box).
 */
export function Tour({ bridge, captureHotkey, paused = false }: { bridge: TourBridge; captureHotkey: string | null; paused?: boolean }) {
  const [step, setStep] = useState<number | null>(null);
  const [shown, setShown] = useState(visible);
  const log = useCallback((message: string) => void bridge.logSettings(`tutorial: ${message}`), [bridge]);
  const overlay = useShortcutBindings(bridge, "overlay", log);
  const editor = useShortcutBindings(bridge, "editor", log);
  const steps = tourSteps({ capture: captureHotkey, wholeMonitor: keyLabel("overlay.monitor", overlay), select: keyLabel("tool.select", editor) });

  // A fresh install starts it; Settings can start it again.
  useEffect(() => {
    let alive = true;
    let off: (() => void) | undefined;
    bridge.getTutorialSeen().then(
      (seen) => alive && !seen && setStep(0),
      (e) => log(`getTutorialSeen failed: ${e}`),
    );
    void bridge.onTutorialReplay(() => alive && setStep(0)).then((unsubscribe) => (alive ? (off = unsubscribe) : unsubscribe()));
    return () => {
      alive = false;
      off?.();
    };
  }, [bridge, log]);

  useEffect(() => {
    const onVisibility = () => setShown(visible());
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const finish = useCallback(() => {
    setStep(null);
    bridge.setTutorialSeen(true).catch((e) => log(`setTutorialSeen failed: ${e}`));
  }, [bridge, log]);
  const last = steps.length - 1;
  const next = useCallback(() => {
    if (step === null) return;
    if (step >= last) finish();
    else setStep(step + 1);
  }, [step, last, finish]);
  const back = useCallback(() => setStep((s) => (s === null || s === 0 ? s : s - 1)), []);

  // The full Library grid covers the areas it points at: it waits until the editor is back.
  const active = step !== null && shown && !paused;

  useEffect(() => {
    if (!active) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inTour = !!target?.closest?.(".tour-pop");
      if (!inTour && isTypingTarget(target)) return;
      if (event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.key === "Escape") finish();
      else if (event.key === "ArrowRight" || (event.key === "Enter" && !(inTour && target?.tagName === "BUTTON"))) next();
      else if (event.key === "ArrowLeft") back();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [active, finish, next, back]);

  // Where the ring and the pop-up go: measured after each render, and again when the window changes size.
  const popRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [layout, setLayout] = useState<{ ring: Rect | null; left: number; top: number } | null>(null);
  const current = active ? steps[step!] : undefined;
  const measure = useCallback(() => {
    if (!current || !popRef.current) return;
    const ring = rectOf(document.querySelector(`.editor ${current.selector}`) ?? document.querySelector(current.selector));
    const pop = popRef.current.getBoundingClientRect();
    const place = placePopover(ring, { width: pop.width, height: pop.height }, { width: window.innerWidth, height: window.innerHeight }, current.side);
    setLayout((now) => (now && now.left === place.left && now.top === place.top && JSON.stringify(now.ring) === JSON.stringify(ring) ? now : { ring, left: place.left, top: place.top }));
  }, [current]);
  useLayoutEffect(measure);
  useEffect(() => {
    if (!current) return;
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [current, measure]);
  // Each step takes the keyboard focus to its main button, so a screen reader reads the new step.
  useEffect(() => {
    if (active) primaryRef.current?.focus();
  }, [active, step]);

  if (!current || step === null) return null;
  const isLast = step === last;
  return (
    <>
      {layout?.ring && <div className="tour-ring" aria-hidden="true" style={ringStyle(layout.ring)} />}
      <div
        ref={popRef}
        className="tour-pop"
        role="dialog"
        aria-modal="false"
        aria-labelledby="tour-title"
        aria-describedby="tour-body"
        data-step={current.id}
        style={{ left: layout?.left ?? 8, top: layout?.top ?? 8, visibility: layout ? "visible" : "hidden" }}
      >
        <h2 id="tour-title">{current.title}</h2>
        <p id="tour-body">{current.body}</p>
        <div className="tour-actions">
          <span className="tour-count">
            {step + 1} of {steps.length}
          </span>
          <button type="button" onClick={finish}>
            Skip
          </button>
          {step > 0 && (
            <button type="button" onClick={back}>
              Back
            </button>
          )}
          <button type="button" ref={primaryRef} className="primary" onClick={next}>
            {isLast ? "Done" : "Next"}
          </button>
        </div>
      </div>
    </>
  );
}
