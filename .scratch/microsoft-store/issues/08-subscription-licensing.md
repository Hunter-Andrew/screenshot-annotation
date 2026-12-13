# 08: Subscription licence check and what an unsubscribed user can do

**What to build:** a Rust `licensing` module (only for packaged builds; unpackaged builds always count as licensed, because the NSIS build is Andrew's own unlocked copy for good, ADR 0013). It uses `Windows.Services.Store.StoreContext` (`windows` crate, `Services_Store` feature):

- Read the subscription add-on's licence (`GetAppLicenseAsync().AddOnLicenses`, keyed by the add-on's Store ID) at start-up and on `OfflineLicensesChanged`.
- Report one state through the Platform bridge: trial, subscribed (with expiry), not subscribed, or unknown/offline. The fake bridge can simulate each.
- Enforce the gating rules agreed with Andrew (spec: "Open: to settle with Andrew before ticket 08 starts").

The add-on itself is created in Partner Center by Andrew: a subscription with a one-month free trial and the agreed price and periods. Test with a hidden listing or a package flight before release.

**Blocked by:** 01, 04, and the licensing conversation

**Status:** needs-info

## Acceptance criteria
- [ ] Spec's licensing questions answered and copied here
- [ ] Each licence state behaves as agreed, with unit tests on the state logic and e2e tests through the fake bridge
- [ ] Offline with a cached licence behaves as agreed
- [ ] A real trial and purchase work end to end with a test account on the hidden listing
