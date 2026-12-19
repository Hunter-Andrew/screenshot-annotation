// The first-run tutorial's steps and where each pop-up goes (Microsoft Store ticket 15). Pure: the Tour
// component measures the page and draws; this decides the words and the position.

export type Side = "below" | "above" | "right" | "left";

export interface TourStep {
  id: string;
  /** The element it points at, inside the editor. Missing (a collapsed panel, no image yet): the pop-up is centred. */
  selector: string;
  /** Where the pop-up prefers to sit next to the element. */
  side: Side;
  title: string;
  body: string;
}

/** The keys the words name, as the user has them now. */
export interface TourKeys {
  /** The capture hotkey ("Ctrl+Shift+S"), or null when there is none. */
  capture: string | null;
  /** The capture overlay's whole-monitor key ("Space"). */
  wholeMonitor: string;
  /** The Select tool's key ("V"). */
  select: string;
}

/** The steps, in order (the draft Andrew approves; glossary terms for the areas). */
export function tourSteps(keys: TourKeys): TourStep[] {
  const press = keys.capture ? `Press ${keys.capture} in any app, or click Capture.` : "Click Capture.";
  return [
    {
      id: "capture",
      selector: '[data-tour="capture"]',
      side: "below",
      title: "Capture the screen",
      body: `${press} Drag over the part of the screen you want, or press ${keys.wholeMonitor} for the whole monitor. The Capture opens here and is copied to the clipboard.`,
    },
    {
      id: "tools",
      selector: "nav.tools",
      side: "right",
      title: "Annotate",
      body: `Pick a tool, or press its key (shown beside it), then drag on the image. Select (${keys.select}) moves, resizes and restyles what you drew.`,
    },
    {
      id: "style",
      selector: "aside.style-panel",
      side: "left",
      title: "Style panel",
      body: "Colour, width and font for the tool you are about to use or the Annotation you selected. Your choices are kept for next time.",
    },
    {
      id: "copy",
      selector: '[data-tour="copy"]',
      side: "below",
      title: "Copy or save",
      body: "Copy puts the finished picture on the clipboard, ready to paste into a chat or an email. Save as PNG… writes a copy where you choose. Blurred areas stay blurred in both.",
    },
    {
      id: "library",
      selector: "section.library-strip",
      side: "above",
      title: "Library Strip",
      body: "Every Capture is saved here as you work and stays editable. Click one to open it again; All Captures shows them all, where you can group and delete them.",
    },
    {
      id: "settings",
      selector: '[data-tour="settings"]',
      side: "below",
      title: "Settings",
      body: "Change the capture hotkey, remap shortcuts, choose the Library folder and more. You can show this tutorial again from there.",
    },
  ];
}

export interface Rect {
  left: number;
  top: number;
  width: number;
  height: number;
}

const GAP = 10;
const MARGIN = 8;
const OPPOSITE: Record<Side, Side> = { below: "above", above: "below", right: "left", left: "right" };

/**
 * Where the pop-up of size `pop` goes next to `target` inside a `view` (the window): the preferred side if it fits,
 * else the opposite one, else the other two, else the preferred side anyway; then kept inside the window. With no
 * target, centred.
 */
export function placePopover(target: Rect | null, pop: { width: number; height: number }, view: { width: number; height: number }, side: Side): { left: number; top: number; side: Side | null } {
  const clamp = (value: number, size: number, room: number) => Math.max(MARGIN, Math.min(value, room - size - MARGIN));
  if (!target) {
    return { left: clamp((view.width - pop.width) / 2, pop.width, view.width), top: clamp((view.height - pop.height) / 2, pop.height, view.height), side: null };
  }
  const at = (s: Side) => {
    const centreX = target.left + target.width / 2 - pop.width / 2;
    const centreY = target.top + target.height / 2 - pop.height / 2;
    if (s === "below") return { left: centreX, top: target.top + target.height + GAP };
    if (s === "above") return { left: centreX, top: target.top - GAP - pop.height };
    if (s === "right") return { left: target.left + target.width + GAP, top: centreY };
    return { left: target.left - GAP - pop.width, top: centreY };
  };
  const fits = (s: Side) => {
    const p = at(s);
    if (s === "below" || s === "above") return p.top >= MARGIN && p.top + pop.height <= view.height - MARGIN;
    return p.left >= MARGIN && p.left + pop.width <= view.width - MARGIN;
  };
  const order: Side[] = [side, OPPOSITE[side], ...(["below", "above", "right", "left"] as Side[]).filter((s) => s !== side && s !== OPPOSITE[side])];
  const chosen = order.find(fits) ?? side;
  const p = at(chosen);
  return { left: clamp(p.left, pop.width, view.width), top: clamp(p.top, pop.height, view.height), side: chosen };
}
