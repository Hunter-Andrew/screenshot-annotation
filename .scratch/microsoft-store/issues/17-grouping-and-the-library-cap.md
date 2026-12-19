# 17: Grouping in the free tier, limited by the Library cap

**Decision (Andrew, 2026-12-18; revised the same day from "Premium only"):** grouping is available in the **Free tier** too, to show the feature off. The Free tier's Library cap (ticket 18) is what limits how useful it is, and is the reason to upgrade. Grouping has merged from main (ADR 0013: each member's PNG holds the group record in its `snGR` chunk).

**Rules (decided with Andrew, 2026-12-19):**
- **Which 10 are visible:** the first 10 images in the Library as it is shown (ADR 0012 and ADR 0013 ordering). A group is one block there, but each of its images counts toward the 10. A group at the boundary is cut off partway: its newest members (the order within the group) are visible, the rest hidden.
  - Grouping or adding to a group moves the group to the front, so it can bring an older image back into view. That's accepted: another image drops out, and the cap stays at 10.
- **Hidden members stay grouped.** Their files are not touched, and they reappear in their group with Premium or the trial.
- **The tab shows a hint:** a group with hidden members says so on its tab, e.g. "Trip ▾ 3 · +2 with Premium". Clicking the hint opens the upgrade card (ticket 18).
- **One visible member is still a group:** it keeps its frame, name and the hint. This is unlike the ADR 0013 rule for a group left with one member that exists: here the others exist, they are just hidden.
- **Group actions apply to the whole group,** hidden members included: Ungroup, Remove from group (when it leaves one member, see ADR 0013), rename and colour. Undo restores them all. Add to and Delete only act on images the user can see and select.
- **Nothing is lost:** an image or group never disappears for good because of the cap. The PNGs stay in the Library folder.

**Notes for the implementer:**
- Ticket 18 trims the list in Rust. The trim must happen after grouping and ordering, so ordering moves to Rust (or is shared), or Rust returns the full order and marks which are hidden.
- Hidden members are needed for two things:
  - the "+N" count per group
  - group actions on the whole group
  
  So the list should carry, per group, the count and paths of hidden members (not their thumbnails or details). A Rust-side group write by group id also works.
- Collapsed groups: the stack shows the visible members only. Its count says, for example, "3 · +2 with Premium".

**Blocked by:** 08 (tier), 18 (the cap and card); 09 for the card's wording

**Status:** resolved

## Acceptance criteria
- [ ] Free with a 4-image group and 8 other images: the first 10 in Library order are visible, the group at the boundary is cut, and its tab shows "+N with Premium"
- [ ] A group with one visible member still shows as a group with the hint
- [ ] Ungroup or rename in Free rewrites the hidden members too; Undo restores them all
- [ ] Premium, trial and the NSIS build: no hints, nothing hidden

## Comments

**2026-12-19 (agent):** Built on ticket 18's `capLibrary`, which already cuts a group at the boundary to its newest members and records `hiddenMembers`.
- `GroupViews.tsx`: the tab shows a button "· +N with Premium" (`hiddenHint`), and a collapsed stack's label and accessible name include the hint. Clicking the hint opens All Captures and scrolls to the upgrade card.
- A group with one visible member keeps its frame (it is still a group in `arrangeLibrary`; only the display is cut).
- Group actions (Ungroup, Remove from group, rename, colour) already plan over the full image list (ADR 0013), so hidden members follow. A test checks that Ungroup in Free clears every member's `snGR` record.
- Tests: four in `Editor.groups.test.tsx` (the hint and the card, one visible member, Ungroup, Premium shows all). Release checklist item added.
