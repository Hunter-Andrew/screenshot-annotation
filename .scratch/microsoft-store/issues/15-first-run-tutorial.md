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

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Shown on a fresh install's first editor open, and never again after Done or Skip
- [ ] Back, Next, Skip and the keyboard work; each pop-up points at its area at different window sizes (e2e)
- [ ] "Show the tutorial again" in Settings replays it
