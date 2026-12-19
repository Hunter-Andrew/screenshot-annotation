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

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Free with 12 images: the strip and grid show the 10 newest, "+2" on All captures, and the card; Open folder and Upgrade work (e2e with the fake bridge)
- [ ] An edit to the 11th image brings it in and drops the 10th; switching the tier to Premium shows all 12 at once
- [ ] Premium, trial and the NSIS build: no cap and no card
