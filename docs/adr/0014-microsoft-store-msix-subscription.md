---
status: accepted
---

# Sell through the Microsoft Store as an MSIX package, paid by a Store subscription

## Context

Andrew decided (2026-12-12) to sell Sigil on a subscription through the Microsoft Store, for Windows 10 and Windows 11, and to make the GitHub repository private later. (The 2026-12-18 revision added a free tier; see Decision.) Until now the app was free, MIT-licensed, shipped as an unsigned per-user NSIS installer from public GitHub Releases (ADR 0001, ADR 0006) and made no network calls.

The Store's own commerce (subscription add-ons, trials, billing, tax, refunds, cancelling) is only available to a **packaged** app: one with package identity, which means MSIX. An `.exe`/`.msi` listing must bring its own commerce and a certificate-authority-signed installer, which ADR 0006 already rejected as a cost.

## Decision

- **Distribution: the Microsoft Store, as an MSIX package.** The Store signs the package it publishes, so no code-signing certificate is needed for Store builds. The Store delivers updates. Tauri builds the exe (`tauri build --no-bundle`); CI packs it with an `AppxManifest.xml` and `makeappx` into an `.msixupload`.
- **Payment: Free, with a Premium Store subscription** (revised 2026-12-18; spec, Licensing). The Store build has a permanent **Free** tier (10 annotated images a day, 10 images in the Library) and **Premium** (no limits). Premium is a Store subscription, Monthly ($2.99) or Yearly ($24.99), with **no Store trial**, so a card is only asked for at purchase. New installs get **3 weeks of Premium run by the app**. The subscription is checked from Rust through `Windows.Services.Store.StoreContext` (the `windows` crate), and the purchase dialog is parented to the app's window (`IInitializeWithWindow`), as a desktop app must. Offline, the app trusts the last confirmed Premium state for up to 30 days. The first plan (2026-12-13: the Store's card-required 1-month trial, then the app locked behind a subscribe screen) was replaced, so Store search sees a free app and people try it with no card.
- **Windows 10 and 11, both device-family `Windows.Desktop`, minimum version 10.0.17763.0 (Windows 10 1809).** Windows 10 gets a test pass of its own in the release checklist.
- **The app behaves the same packaged or not, and finds out at run time** (`GetCurrentPackageFullName`). Packaged: launch at sign-in is a manifest `StartupTask`, there is no "Check for updates" (the Store updates it), and the subscription is checked. Unpackaged (the NSIS build): as today, with no licence check and nothing locked.
- **The NSIS build is kept for good, for Andrew's own use only** (decided 2026-12-13). It never goes through the Store, and has no licensing or subscription. It is never published: once the repository is private, it is a CI artifact or a private Release only. The MSIX job is added beside it in CI, not in its place. The public parts of the NSIS route are retired after the first Store release (ticket 14): SHA256SUMS, the attestation and the public Releases notes. A guard stops the release job from ever publishing while the repository is public.
- **Two exes, decided at compile time** (2026-12-18). Only the NSIS build is compiled with the `unlimited` Cargo feature, which turns off the tiers. The Store's exe is compiled without it. A Store user who copies the exe out of its install folder therefore gets a Free app (no package identity, so no subscription check and no trial), not an unlimited one. "Packaged or not" still picks launch at sign-in and "Check for updates" at run time, but never the tier. CI compiles the app twice (ticket 21).
- **A signed licence record protects paying users and resists editing** (2026-12-18). The last confirmed Premium state (end date, when it was confirmed, the latest time seen) is signed with a key in the exe. It counts until the earlier of its end date and 30 days after the last real confirmation, both when the Store can't be reached and when it briefly answers "no licence" for a paying user, a reported Store glitch. An edited record is ignored, and a clock moved backwards never extends it. Forging one needs the key out of the exe: the same class as patching the exe, which no desktop app can stop. The key comes from the `SIGIL_LICENCE_KEY` CI secret when the Store exe is compiled, so it is never in the repository (ticket 08).
- **Existing settings are not migrated** (decided 2026-12-13): the Store build starts with fresh settings, tool styles, saved colors and shortcuts. The Library in Pictures is shared.
- **Licence: proprietary.** The repository's MIT `LICENSE` is replaced before it goes private; the Store listing uses Microsoft's Standard Application License Terms unless Andrew supplies his own. Third-party notices ship in the app.

## Considered options

- **Keep the NSIS installer in the Store (an `.exe` listing) with our own billing** (Stripe, Paddle, licence keys): no Microsoft fee, but it needs a CA-signed installer (paid, ADR 0006), a licence server, our own trial, tax and refund handling. Rejected.
- **A paid-up-front app with the Store's app trial** instead of a subscription: rejected; Andrew wants a subscription.
- **Bundle a fixed-version WebView2 runtime** in the package so Windows 10 machines without it still work: rejected for now (well over 100 MB per package and per update, and we must ship its security updates ourselves). The app detects a missing runtime and says how to get it (ticket 03).

## Consequences

- Supersedes ADR 0006 for Store builds (no GitHub Releases, no SHA256SUMS or attestation, no "Check for updates", updates from the Store). Amends ADR 0001: the installer anyone else gets is MSIX; per-user NSIS remains only as Andrew's own build.
- **"The app never connects to the internet" no longer holds as written:** Windows contacts the Store to check the subscription. The app itself still opens no connection (the webview's CSP is unchanged).
- **MSIX redirects the app's writes** to `HKCU\Software` and to `%APPDATA%`/`%LOCALAPPDATA%` into a private per-package location. The HKCU Run key from `autostart.rs` is therefore invisible to Windows when packaged (hence `StartupTask`), and settings, tool styles, history and thumbnails of an NSIS install are not carried over automatically. The Library under `Pictures` is not redirected and is shared by both.
- **The NSIS and MSIX builds must not run side by side**: both claim Print Screen, the tray and the global hotkeys. The user uninstalls the NSIS build first.
- **A machine whose Store is blocked (common on managed work laptops) cannot install the Store build.** Sideloading an MSIX needs its signing certificate trusted machine-wide, which needs admin. Andrew uses the NSIS build on his own machines, so this does not affect him.
- **The NSIS build is a fully unlocked copy of the paid app.** It must never be attached to a public Release or shared, and it stays unlocked only because it is unpackaged. Anyone holding the exe has the app for free.
- **Downloading the NSIS build needs a GitHub sign-in once the repository is private.** ADR 0006 rejected a private repo for exactly this reason on the work laptop. Andrew accepts it now: he signs in to GitHub on any machine he installs from.
- The repository going private costs GitHub Actions minutes (Windows runners are billed at a higher rate) and ends the free build provenance attestations.
- Releases of a private repository are private too, so the existing public Releases stop being downloadable when the repository goes private. Copies already downloaded stay MIT-licensed.
