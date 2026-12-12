# 09: Trial, buy and manage-subscription screens

**What to build:** the UI for ticket 08's states:

- **Trial:** a start-trial or subscribe screen when needed. `RequestPurchaseAsync` on the add-on, with the dialog parented to the calling window through `IInitializeWithWindow`; without that it fails in a desktop app.
- **Trial status:** how many days are left in the trial, shown somewhere unobtrusive.
- **Settings > About:** the subscription state, the renewal or expiry date, and "Manage subscription" opening the Store's subscription management page. Allow that link in `url_guard`.

Wording and layout are decided with Andrew. A prototype is advised.

**Blocked by:** 08

**Status:** needs-info

## Acceptance criteria
- [ ] Each licence state shows the agreed screen (e2e through the fake bridge)
- [ ] On the test PC the purchase dialog appears over the app's window and a completed trial sign-up unlocks the app without a restart
