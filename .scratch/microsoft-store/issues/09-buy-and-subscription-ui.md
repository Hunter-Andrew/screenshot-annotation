# 09: The upgrade prompt, trial messages and the tier in Settings > About

**What to build:** spec: Licensing, items 4 and 14 to 16.

- **Upgrade prompt:** one small dialog, used everywhere an upgrade is offered: the daily limit, the Library card, About and the Expired message.
  - It says in one line what Premium adds: no daily limit, every image in the Library.
  - It offers both plans with the prices the Store returns (`GetAssociatedStoreProductsAsync`, so other currencies are right).
  - Each plan's button calls `RequestPurchaseAsync`, with the dialog parented to the app's window through `IInitializeWithWindow`; a desktop app's purchase fails without it. Premium applies at once (ticket 08 re-checks).
  - When the Store can't be reached: "Couldn't reach the Microsoft Store. Check your connection and try again", with Retry.
- **Settings > About:**
  - Free: "Sigil Free" and "Upgrade"
  - Premium trial: "Premium trial: N days left" and "Upgrade"
  - Premium: the plan, "Renews on" or "Ends on" with the date, and "Manage subscription" (the Microsoft account subscriptions page; add that URL to `url_guard`)
  - the NSIS build: nothing
- **Trial messages:**
  - once, 3 days before the trial ends: "3 days left in your Premium trial", with Upgrade and OK
  - when the trial or subscription has ended: the Expired message (spec item 4), with Upgrade and OK
  - nothing else nags
- **Tutorial:** the Premium step of the first-run tutorial (ticket 15) explains the trial and what happens after it.

The wording is drafted by the agent and approved by Andrew.

**Blocked by:** 08

**Status:** ready-for-agent

- **Tutorial step 7** (from ticket 15), Store build only: the Premium trial and what Premium adds. Add it to `tourSteps()` behind the tier.

## Acceptance criteria
- [ ] e2e (fake bridge) for each tier: About's content; the upgrade prompt with both plans, the offline note and Retry; the 3-days-left and Expired messages each shown once
- [ ] On the test PC: the purchase dialog appears over the app's window, and a completed purchase removes the limits without a restart

## Comments

- 2026-12-18: rewritten for Free and Premium. The subscribe-only screen of the earlier version is gone.
