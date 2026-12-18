# 18: Upgrade card in the free tier's Library grid

**What to build:** in the free tier, the full Library grid ("All captures") ends with a card after the last image. There is room for it, since the free Library holds only 10 images.

**What the card says** (draft, for Andrew to approve):
- **The offer:** upgrade to Premium to keep every capture in the Library.
- **Nothing is deleted:** older images aren't removed. They are still PNGs in the Library folder (the folder is named, with an "Open folder" button), and open in any image viewer.
- **What changes:** they just aren't in Sigil's Library, so they can't be edited there.
- **Upgrading brings them back:** they return to the Library, annotations still editable, because each PNG keeps its editable data (ADR 0004).
- **Button:** an **Upgrade** button opens the purchase (tickets 08 and 09).

**When it shows:**
- **Only when something is hidden:** the card appears only when the folder holds more images than the cap, or always in the free tier. To decide with the wording.
- **Never in Premium**, during the trial, or in the NSIS build.
- **The Library Strip** gets no card; at most a small "Premium" link at its end. To decide with the wording.

**Blocked by:** 08 and 09 (licensing rework)

**Status:** needs-info (wording, and when it shows)

## Acceptance criteria
- [ ] Free tier with more than 10 images: the grid shows the 10 newest and the card; Open folder and Upgrade work (e2e with the fake bridge)
- [ ] Premium, trial and the NSIS build: no card
