# 08: Tier: Free, Premium trial or Premium

**What to build:** a Rust `licensing` module that decides the app's **tier** and reports it through the Platform bridge (spec: Licensing, items 1 to 6 and 17). Rust is the authority: the editor asks, and does not decide for itself.

- **Compiled with the `unlimited` feature (the NSIS build):** always unlimited, with no tier shown (ADR 0013, ticket 21). **Unpackaged without that feature** (a Store exe copied out of its folder): Free, with no trial and no Store check.
- **Premium (subscribed):** a valid licence on either subscription add-on (Monthly or Yearly, by their Store IDs, kept in one constant). Read through `Windows.Services.Store.StoreContext` (`windows` crate, `Services_Store` feature):
  - checked at start-up, on `OfflineLicensesChanged`, after a purchase, and when a known end date passes while the app runs
  - the licence gives `IsActive`, the end date and the plan
- **Premium trial:**
  - the first run of the packaged app stores `trialStartedAt` in the app's data folder
  - the trial lasts 21 days from then; a missing or unreadable value starts it now
  - a subscription during the trial wins
- **Free:** otherwise. When the trial or a subscription ends, the next check reports `expired: true` once, so the UI shows the Expired message (spec item 4) a single time.
- **The saved licence record** (spec item 17):
  - **Contents:** `{ plan, endsAt, confirmedAt, latestSeen }`, HMAC-SHA256-signed with a key compiled into the exe, saved in the app's data folder.
  - **Ignored when:** the signature is wrong.
  - **Valid until:** the earlier of `endsAt` and `confirmedAt` + 30 days, measured against `max(now, latestSeen)`, so a clock moved backwards never extends it.
  - **Used when:** `StoreContext` fails, **and also when** it answers "no add-on licence" while a valid record exists (the reported glitch).
  - **Updated:** on every successful confirmation.
- **What the bridge reports:** `{ tier: free | trial | premium | unlimited, plan?: monthly | yearly, endsAt?, trialDaysLeft?, expiredNotice: bool, offline: bool }`, with an event when it changes. The fake bridge can simulate every tier, offline included (`?tier=free` and so on in the browser build).

The daily limit (ticket 20) and the Library cap (ticket 18) read the tier from here.

Andrew creates the two add-ons in Partner Center: Subscription type, Monthly $2.99 and Yearly $24.99, **no Store trial** (his to-do list).

**Blocked by:** 04 (packaged build), 21 (the `unlimited` feature); the Store IDs come from 01

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Unit tests on the tier logic: new install (trial), day 20 (trial), day 22 (Free, expired notice once), subscribed during the trial, subscription ended, offline within 30 days, offline after 30 days, offline past the end date
- [ ] The `unlimited` build reports `unlimited`; an unpackaged build without it reports Free with no trial (tests)
- [ ] Licence record: an edited record is ignored; a "no licence" answer within the record's validity keeps Premium; after 30 days without confirmation it is Free; moving the clock back doesn't extend it (unit tests)
- [ ] On the test PC with a hidden listing: buying Premium makes the app Premium at once; a cancelled, ended subscription makes it Free

## Comments

- 2026-12-18: rewritten for Free and Premium (spec: Licensing, 2026-12-18). The earlier version (subscribe-only, locked when Expired) is in git history.
