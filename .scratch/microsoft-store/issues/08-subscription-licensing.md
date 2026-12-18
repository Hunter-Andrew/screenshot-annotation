# 08: Subscription licence check: Active, Expired and offline

**What to build:** a Rust `licensing` module. It runs only for packaged builds; unpackaged builds are always Active (ADR 0013). It uses `Windows.Services.Store.StoreContext` (`windows` crate, `Services_Store` feature) and follows spec "Licensing" items 1, 3, 5, 6 and 8:

- **What counts as Active:** a valid licence on either subscription add-on (Monthly or Yearly, identified by their Store IDs from Partner Center, kept in one constant) makes the app Active. The licence carries `IsActive`, the expiry date and whether it is a trial.
- **When to check:** at start-up, on `OfflineLicensesChanged`, after a purchase (ticket 09), and when a known expiry time passes while the app runs.
- **Offline:** if `StoreContext` fails, use the last confirmed state, saved with its confirmation time and expiry in the app data folder. It stays valid for 30 days after confirmation and never past its own expiry. After that the app is Expired.
- **What the bridge reports:** `{ state: active | expired, plan?: monthly | yearly, trial: bool, endsAt?, lastConfirmedAt, offline: bool }`, with an event when it changes. The fake bridge can simulate each state, offline included.
- **Expired gating, in Rust and not only in the UI:**
  - the capture overlay, editor, Library window, Settings, laser pointer and drawing mode do not open
  - every global hotkey and the tray icon open the subscribe screen (ticket 09) instead
  - the tray menu shows only "Subscribe…" and "Quit"
  - launch at sign-in keeps running
  - becoming Active restores everything at once, with no restart

Andrew creates the two add-ons in Partner Center (ticket 01's account): Subscription type; Monthly $2.99 and Yearly $24.99, each with a 1-month free trial. Test with a hidden listing or a package flight before release.

**Blocked by:** 04 (packaged build); the Store IDs come from 01

**Status:** needs-info

## Acceptance criteria
- [ ] Unit tests on the state logic: active trial, active paid, expired, offline within 30 days, offline after 30 days, offline past expiry
- [ ] e2e through the fake bridge: Expired opens only the subscribe screen from every hotkey and the tray; becoming Active restores the app without a restart
- [ ] Unpackaged builds are always Active (test)
- [ ] On the test PC with the hidden listing: a test account's trial sign-up makes the app Active; a cancelled and expired subscription makes it Expired

## Comments

- 2026-12-18: on hold. The model is changing to a free tier plus Premium with an app-run 3-week trial (spec: Licensing rework). Rewrite this ticket once the free/Premium split is settled.
