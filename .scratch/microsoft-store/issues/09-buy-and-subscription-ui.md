# 09: The subscribe screen and the subscription in Settings > About

**What to build:** spec "Licensing" items 4 and 7.

- **Subscribe screen:** one small window, the only one a Expired app opens. It contains:
  - **Two plans:** Monthly $2.99 and Yearly $24.99. Show the prices the Store returns (`GetAssociatedStoreProductsAsync`), so other currencies are right, and say "1 month free" on each.
  - **Buying:** each plan's button calls `RequestPurchaseAsync` with the dialog parented to this window through `IInitializeWithWindow`. A desktop app's purchase fails without it. On success, ticket 08 re-checks and the app becomes Active.
  - **Message:** the user's pictures are still theirs. Every image is an ordinary PNG in `Pictures\Sigil (Screenshot Annotation)` that opens in any image viewer.
  - **"Open my pictures folder":** opens that folder in File Explorer. If it doesn't exist yet, open Pictures instead.
  - **Offline note:** when the Store cannot be reached, say "Couldn't reach the Microsoft Store. Check your connection and try again", with a Retry button.
- **Settings > About:** the plan, Trial or Paid, and "Renews on" or "Ends on" with the date. Add "Manage subscription", which opens the Microsoft account subscriptions page (add that URL to `url_guard`). Nothing is shown in the NSIS build.

The wording is drafted by the agent and approved by Andrew. A quick prototype of the subscribe screen first is advised.

**Blocked by:** 08

**Status:** needs-info

## Acceptance criteria
- [ ] e2e (fake bridge): subscribe screen content, both plans, the folder button, the offline note and Retry; the About section in each state
- [ ] On the test PC: the purchase dialog appears over the subscribe screen, and a completed trial sign-up closes it and the app works without a restart
- [ ] "Open my pictures folder" opens the Library folder in Explorer

## Comments

- 2026-12-18: on hold. The model is changing to a free tier plus Premium with an app-run 3-week trial (spec: Licensing rework). Rewrite this ticket once the free/Premium split is settled.
