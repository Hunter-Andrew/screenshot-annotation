# 18: The Free tier's Library cap and upgrade card

**What to build:** spec: Licensing, items 12 and 13.

- **The cap:** in the Free tier (ticket 08), the Library Strip and the full grid list only the **10 most recent images** by last change (ADR 0012). Rust trims the list, so every view agrees. Nothing on disk changes. The trimmed images return, still editable, the moment the tier becomes Premium or trial.
- **Rules:**
  - a capture or an edit makes an image the newest, so the oldest of the 10 drops off
  - deleting one brings the 11th back in
  - grouping follows the cap: the first 10 in Library order, a group's images each counting (ticket 17)
- **The upgrade card:** the grid ends with a card after the last image. It shows only when images are hidden (the folder holds more than 10). Draft text, for Andrew to approve:
  - "Your older images are safe. Sigil Free keeps your 10 most recent images in the Library. The rest are still in your Library folder as ordinary PNGs, and open in any image viewer; they just can't be edited in Sigil."
  - "Upgrade to Premium to bring them all back, still editable."
  - buttons **Open folder** and **Upgrade** (ticket 09's prompt)
- **The Library Strip:** no card, but its "All captures" button shows "+N" when N images are hidden, which leads to the card.
- **Not shown** in Premium, the trial or the NSIS build.

**Blocked by:** 08

**Status:** resolved (card wording awaits Andrew; Upgrade opens Settings until ticket 09)

## Acceptance criteria
- [x] Free with 12 images: the strip and grid show the 10 newest, "+2" on All captures, and the card; Open folder and Upgrade work (e2e with the fake bridge)
- [x] An edit to the 11th image brings it in and drops the 10th; switching the tier to Premium shows all 12 at once
- [x] Premium, trial and the NSIS build: no cap and no card

## Comments

**2026-12-19 (Claude):** Built.

**Where the cap is applied (a change from "Rust trims the list")**
- The Library order (ADR 0012 plus the group blocks of ADR 0013) is worked out in the webview, and the Strip and grid are both in the editor window.
- So the cap is applied there, to the one arranged list both views read: `capLibrary` in `src/library/libraryCap.ts`. They can't disagree.
- Rust doesn't refuse to open a hidden file, but nothing in the UI can reach one.

**The cap**
- The first 10 in Library order, with each image of a group counting.
- A group at the boundary keeps its newest members and lists the rest as `hiddenMembers` (for ticket 17's hint).
- Group actions still plan on the full list, so they cover hidden members.

**The UI**
- The Strip's All Captures shows "+N" (labelled "N more with Premium").
- The grid counts only the shown images and ends with the card. Open folder opens the Library folder.
- Upgrade opens Settings for now. Ticket 09 replaces it with the upgrade prompt.
- The tier comes from `useTier`. Before the tier is known, nothing is hidden.

**Tests:** `libraryCap.test.ts` (6), Editor (Free with 12 then Premium; not applied in the trial, Premium or the Owner build), and e2e `library-cap.spec.ts`. A release checklist item was added, with a way to make the Store build Free (edit `licence.json`).
