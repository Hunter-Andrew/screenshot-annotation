# Spec: Sell Sigil on the Microsoft Store (MSIX, subscription, Windows 10 and 11)

Status: needs-triage

Decided with Andrew on 2026-12-12. The decision record is [ADR 0013](../../docs/adr/0013-microsoft-store-msix-subscription.md).

## Problem statement

Sigil is free, MIT-licensed and shipped as an unsigned NSIS installer from public GitHub Releases, for Windows 11 only. Andrew wants to sell it on a subscription through the Microsoft Store, with a one-month free trial, on Windows 10 and 11, and to make the repository private.

## Decided

1. **Store subscription:** payment through a Store subscription add-on, with a one-month free trial.
2. **MSIX packaging:** the Store signs and updates the package.
3. **Packaged vs unpackaged behaviour:** the app behaves the same packaged or not and checks at run time (ADR 0013). Packaged, it uses a `StartupTask` for launch at sign-in and has no "Check for updates".
4. **Windows 10 and 11:** minimum Windows 10 1809 (10.0.17763.0). The known Windows 10 gaps (tickets 02, 03) are fixed.
5. **Licence and website:** the licence becomes proprietary, third-party notices ship in the app, and a public website hosts the privacy policy and support contact.
6. **CI:** the MSIX job is added beside the existing NSIS build. The NSIS build stays for good for Andrew's own use; only its public parts (public Releases, checksums, attestation) are retired after the first Store release (ticket 14).

### How CI relates to branches

GitHub Actions runs the `.github/workflows/ci.yml` **of the commit that was pushed**. A branch that does not contain the MSIX change keeps running the workflow it has, NSIS build and all, so it is unaffected. The MSIX job only exists on branches that contain ticket 04's change (and on `main` once that is merged). Because ticket 04 adds the MSIX job without removing the NSIS job, every branch, including ones that merge `main`, keeps the NSIS build.

What *is* shared by every branch: repository secrets and variables, and (once private) the Actions minutes allowance.

## Open: to settle with Andrew before ticket 08 starts

- **Trial mechanics:** a Store subscription trial (1 week or 1 month) asks for a payment method at sign-up and starts charging automatically when it ends, unless cancelled. Is that acceptable, or should the trial need no card? (verify in Partner Center)
- **Unsubscribed users:** what can someone do before subscribing, after the trial, or after cancelling? For example: nothing but a buy screen; open and Copy existing Library images but not capture; capture but not annotate. Library PNGs stay ordinary images in any case.
- **Offline:** if the licence cannot be checked (offline, Store service down), does the app keep working on the cached licence, and for how long?
- **Price and billing periods:** for example monthly only, or monthly and yearly.
- **Where the subscription is shown:** Settings > About (state, renewal date, "Manage subscription" opening the Store's subscription page).

## Answered by Andrew (2026-12-13)

- **NSIS build:** kept for Andrew's own use: no Store, no licensing, no subscription, never published (ADR 0013). This replaces the work laptop question.
- **Existing settings:** the Store build starts fresh; no import.
- **Website, old Releases, Store name:** on Andrew's to-do list ([andrew-todo.md](andrew-todo.md)). Releases of a private repository become private too, so the to-do is to check that, and delete them only if they are still reachable.
- **Launch at sign-in turned off in Task Manager:** fine for Settings to point the user to Windows to turn it back on.

## Out of scope

- Selling anywhere but the Microsoft Store.
- A free tier funded by anything other than the subscription (ads, one-off purchases).
- ARM64 packages (x64 only, like today).
