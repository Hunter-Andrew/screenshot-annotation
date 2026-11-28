---
status: accepted
---

# The eyedropper freezes the screen in the capture overlay; circles reorder with pointer events

## Context

The color picker's eyedropper first used the webview's `EyeDropper` API. In the Windows app, WebView2 has the `EyeDropper` object, so the button was enabled, but clicking it did nothing. The API needs browser UI that an embedded WebView2 does not provide.

Reordering the Saved colors used HTML5 drag and drop, which also did nothing in the Windows app. On Windows, Tauri's webview drag-and-drop handler (for file drops) takes the drag before the page sees it. Both worked in Chromium, which runs the Linux tests.

## Decision

- **The eyedropper is the capture overlay in a color mode** (`pick_screen_color`). The app freezes every monitor as for a capture, without hiding the editor, so its own image can be sampled too. It shows the overlay windows with the frame undimmed, plus the magnifier and the hex code of the pixel under the pointer. A click answers that pixel's `#rrggbb`, read from the frozen frame in Rust, and Esc answers nothing. It goes through the same claim, watchdog and teardown as a capture, so a capture and the eyedropper never overlap.
- **A circle is dragged with pointer events.** A press that moves 4 CSS px is a drag. The circle shows where it would land, and the release moves it. The click that follows does not pick the color.

## Considered options

- **Turning off Tauri's drag-and-drop handler** (`dragDropEnabled: false`): rejected. It changes the whole window for one control, and file drops may be wanted later.
- **An eyedropper that only samples the open image:** rejected. The spec asks for the whole screen, and the overlay already freezes and shows every monitor at native resolution.

## Consequences

- The eyedropper and the capture code are the same code path. A change to the overlay must keep the color mode working (unit tests: `Overlay.test.tsx` color mode, `overlay::tests`).
- The browser build (fake bridge) still uses the webview's `EyeDropper` when the platform gives no eyedropper.
