# 08: Tier: Free, Premium trial or Premium

**What to build:** a Rust `licensing` module that decides the app's **tier** and reports it through the Platform bridge (spec: Licensing, items 1 to 6 and 17). Rust is the authority: the editor asks, and does not decide for itself.

- **Compiled with the `unlimited` feature (the NSIS build):** always unlimited, with no tier shown (ADR 0014, ticket 21). **Unpackaged without that feature** (a Store exe copied out of its folder): Free, with no trial and no Store check.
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

**Status:** ready-for-human (code done; the real purchase test needs a hidden Store listing, ticket 12, and the add-on Store IDs from ticket 01)

## Acceptance criteria
- [x] Unit tests on the tier logic: new install (trial), day 20 (trial), day 22 (Free, expired notice once), subscribed during the trial, subscription ended, offline within 30 days, offline after 30 days, offline past the end date
- [x] The `unlimited` build reports `unlimited`; an unpackaged build without it reports Free with no trial (tests)
- [x] Licence record: an edited record is ignored; a "no licence" answer within the record's validity keeps Premium; after 30 days without confirmation it is Free; moving the clock back doesn't extend it (unit tests)
- [ ] On the test PC with a hidden listing: buying Premium makes the app Premium at once; a cancelled, ended subscription makes it Free

## Comments

- 2026-12-18: rewritten for Free and Premium (spec: Licensing, 2026-12-18). The earlier version (subscribe-only, locked when Expired) is in git history.

- **2026-12-19 (Claude):** Built.

  **`src-tauri/src/licensing.rs`** (pure, 14 tests)
  - `decide(kind, now, &mut saved, store_answer)` returns the tier, plan, end date, trial days left, the Expired notice and the offline flag.
  - `licence.json` in the app's local data folder holds `{trialStartedAt, latestSeen, record {plan, endsAt, confirmedAt}, lastTier, expired}`, HMAC-SHA256-signed as a whole.
  - A file that doesn't verify ends the trial and trusts no record. A missing file is a new install.
  - The Expired notice stays until the UI calls `acknowledge_expired_notice`, so it can't be lost if no window was open.

  **`src-tauri/src/store.rs`**
  - Asks `StoreContext::GetAppLicenseAsync` for the add-on licences, on an MTA thread.
  - Matches them to the two add-ons by Store ID. **These are placeholders until ticket 01**, and the log warns about it.
  - Watches `OfflineLicensesChanged`.

  **Wiring in `lib.rs`**
  - The `Licensing` state, plus the `get_tier` and `acknowledge_expired_notice` commands and the `tier-changed` event.
  - At start-up the Store build goes by the saved record and the trial, then asks the Store on a thread of its own.
  - It asks again when the licences change, when the trial or the record runs out, and at least every 6 hours.

  **Signing key**
  - Comes from `SIGIL_LICENCE_KEY` at compile time: a CI secret, set on the msix job.
  - CI warns, and the log says so, when it's missing. Andrew's to-do list has the step.

  **Webview**
  - `bridge.getTier()`, `onTierChanged`, `acknowledgeExpiredNotice()`, and the `useTier` and `isLimited` helpers.
  - The fake defaults to `unlimited`. `fakeTier(name)` and `?tier=free|trial|premium|expired|offline` simulate the others.

  **Left for later**
  - No UI yet: ticket 09 shows the tier, and tickets 18 and 20 apply the limits.
  - The purchase itself is ticket 09.
