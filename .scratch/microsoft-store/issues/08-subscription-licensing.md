# 08: Tier: Free, Premium trial or Premium

**What to build:** a Rust `licensing` module that decides the app's **tier** and reports it through the Platform bridge (spec: Licensing, items 1 to 6 and 17). Rust is the authority: the editor asks, and does not decide for itself.

- **Unpackaged (the NSIS build):** always unlimited, with no tier shown (ADR 0013).
- **Premium (subscribed):** a valid licence on either subscription add-on (Monthly or Yearly, by their Store IDs, kept in one constant). Read through `Windows.Services.Store.StoreContext` (`windows` crate, `Services_Store` feature):
  - checked at start-up, on `OfflineLicensesChanged`, after a purchase, and when a known end date passes while the app runs
  - the licence gives `IsActive`, the end date and the plan
- **Premium trial:**
  - the first run of the packaged app stores `trialStartedAt` in the app's data folder
  - the trial lasts 21 days from then; a missing or unreadable value starts it now
  - a subscription during the trial wins
- **Free:** otherwise. When the trial or a subscription ends, the next check reports `expired: true` once, so the UI shows the Expired message (spec item 4) a single time.
- **Offline:** if `StoreContext` fails, keep the last confirmed Premium state for up to 30 days after it was confirmed, never past its end date, then Free (spec item 17).
- **What the bridge reports:** `{ tier: free | trial | premium | unlimited, plan?: monthly | yearly, endsAt?, trialDaysLeft?, expiredNotice: bool, offline: bool }`, with an event when it changes. The fake bridge can simulate every tier, offline included (`?tier=free` and so on in the browser build).

The daily limit (ticket 20) and the Library cap (ticket 18) read the tier from here.

Andrew creates the two add-ons in Partner Center: Subscription type, Monthly $2.99 and Yearly $24.99, **no Store trial** (his to-do list).

**Blocked by:** 04 (packaged build); the Store IDs come from 01

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Unit tests on the tier logic: new install (trial), day 20 (trial), day 22 (Free, expired notice once), subscribed during the trial, subscription ended, offline within 30 days, offline after 30 days, offline past the end date
- [ ] Unpackaged builds report `unlimited` (test)
- [ ] On the test PC with a hidden listing: buying Premium makes the app Premium at once; a cancelled, ended subscription makes it Free

## Comments

- 2026-12-18: rewritten for Free and Premium (spec: Licensing, 2026-12-18). The earlier version (subscribe-only, locked when Expired) is in git history.
