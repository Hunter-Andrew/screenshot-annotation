# 15: First-run tutorial

**What to build:** the first time the editor opens, a short guided tour of pop-ups. Each pop-up points at one area and says in a sentence or two what it is and how to use it. Each has **Back**, **Next** and **Skip**; the last one says **Done**.

**Areas, in order (draft, for Andrew to approve):**
1. capture: Print Screen and the capture button
2. the tool column
3. the Style panel
4. Copy and Save
5. the Library Strip and "All captures"
6. Settings, including shortcuts
7. Store build only: the Premium trial and what is Premium

**Behaviour:**
- **Once only:** finishing it, or Skip, never shows it again (a `tutorialSeen` flag in `settings.json`).
- **Replay:** Settings has "Show the tutorial again".
- **Keyboard:** Esc is Skip; the arrow keys and Enter move between pop-ups.
- **Window size:** each pop-up stays inside the window when it is small.
- **Accessibility:** screen readers read each step.
- **Captures:** the tour does not block a capture started by the hotkey. It waits, or resumes on the next editor open.

The wording is drafted by the agent and approved by Andrew. Glossary terms are used for the areas (Library Strip, Style panel and so on).

**Blocked by:** None. The Premium step waits for the licensing rework (tickets 08 and 09).

**Status:** resolved (wording awaits Andrew's approval; the Premium step comes with ticket 09)

## Acceptance criteria
- [x] Shown on a fresh install's first editor open, and never again after Done or Skip
- [x] Back, Next, Skip and the keyboard work; each pop-up points at its area at different window sizes (e2e)
- [x] "Show the tutorial again" in Settings replays it

## Comments

**2026-12-19 (Claude):** Built.

**Steps and placement** (`src/tutorial/tourSteps.ts`)
- The six steps, using the user's current keys.
- `placePopover` picks the preferred side, then the opposite, then the others, and keeps the pop-up inside the window. With no target it centres the pop-up.

**The tour** (`src/tutorial/Tour.tsx`)
- Rendered by the Editor. A non-modal `role="dialog"` with a ring around its area; nothing covers the page.
- Focus moves to Next or Done on each step, so screen readers read the new step.
- Keys: Esc, Left, Right and Enter, taken before the editor's own handlers, and never from a text box.
- It waits while the window is hidden (a hotkey capture, closed to the tray) or the full grid is open, and comes back on the same step.

**Areas it points at:** `data-tour` on Capture, Copy and Settings, plus `nav.tools`, `aside.style-panel` and `section.library-strip`.

**Stored state**
- `settings.json` has `tutorialSeen`, with commands `get_tutorial_seen` and `set_tutorial_seen`.
- `replay_tutorial` clears it, emits `tutorial-replay` and opens the editor. It's started from Settings > About > Show the tutorial again.
- The fake bridge treats the tutorial as seen unless given `tutorialSeen: false` or `?tutorial=1`.
- An existing install (your NSIS copy) sees it once after updating, because the flag is new.

**Step 7** (Premium trial, Store build only) is left for ticket 09, together with the trial wording.

**Tests:** placement and wording, Tour (8 cases), Settings, and e2e at 1280x800 and 760x520 (inside the window, not covering its area, once only, Esc, replay). A release checklist item was added.
