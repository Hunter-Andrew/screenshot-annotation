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

## Licensing rework (Andrew, 2026-12-18): free tier plus Premium

This replaces parts of "Licensing (2026-12-13)" below. Items 3, 4 and 5 there (the app locked behind a subscribe screen) and item 2 (the Store's card-required trial) are **superseded**. The prices, the offline rule (item 6), the About section (item 7) and the NSIS build (item 8) still stand.

**Decided:**
- **Free tier:** a permanent free version, usable every day, and no card needed to install or use it.
- **Premium:** the Store subscription (Monthly $2.99, Yearly $24.99) with **no Store trial**, so a card is asked for only when someone buys Premium.
- **Premium trial:** a **3-week Premium trial run by the app**, starting at first install, with no card. Afterwards the app drops to the free tier; nothing is locked or lost. Accepted weakness: uninstalling and reinstalling restarts it, because MSIX removes the app's data on uninstall.
- **Library cap:** the free tier keeps only the **10** most recent images in the Library (Andrew's working number); older ones stay as ordinary PNGs in Pictures.
- **Grouping is in the free tier too** (2026-12-18, revised the same day). With only 10 images in the Library it can't do much, so it shows off the feature, and the Library cap is what pushes people to upgrade. It is being built on another branch; see ticket 17.

**Daily limit (decided with Andrew, 2026-12-18):**
- **10 annotated images per day** in the free tier. Captures, Copy, Save and viewing are never limited.
- **Unlimited tools:** the Pen, the Pen Eraser, the Highlighter and Crop never count. They roughly match Windows' Snipping Tool, so Sigil's free tier is never worse than it.
- **Counted tools:** placing an object with any other tool (Arrow, Line, Rectangle, Ellipse, Text, Text box, Callout, Blur, a pasted image) counts that image, once per day. After that the image is unlimited for the rest of the day, so the limit never stops someone partway through an image. An image reopened on a later day counts again on that day.
- **The counter:**
  - hidden on a fresh day (10 of 10 left)
  - shown from the first counted image onward ("9 of 10 annotated images left today")
  - always visible after that until the reset at local midnight
- **At the limit:** a counted tool on an 11th image places nothing and shows the upgrade prompt. The unlimited tools still work on it.
- **Premium, the 3-week trial and the NSIS build** have no limit and no counter.
- **Library upgrade card** in the free tier: ticket 18.
- **Changing the Library folder** (all tiers): ticket 19.

**Open:**
- **Other Premium features:** for example the laser pointer and drawing mode.
- **Glossary:** what "Expired" means once Premium ends and the app falls back to Free.

## Licensing (decided with Andrew, 2026-12-13)

1. **Two Store subscription add-ons:** Monthly at $2.99 and Yearly at $24.99 (USD; Partner Center converts to other markets). **Both have a 1-month free trial.** Billing periods and trials cannot be changed once published; prices can.
2. **The trial is the Store's own:** the user enters a payment method, isn't charged for the month, and is billed automatically when it ends unless they cancel. The app builds no trial of its own. Per [Microsoft's docs](https://learn.microsoft.com/en-us/windows/uwp/monetize/enable-subscription-add-ons-for-your-app); confirm in Partner Center when the add-ons are created. A user could take one trial per add-on (two free months); accepted.
3. **Active vs Expired:** with an active subscription (trial or paid, either add-on) the app works fully. With none (never subscribed, trial over, or cancelled and the paid period ended) it is **Expired**: the app shows only the **subscribe screen**. No capture, editor, Library window, Settings, laser pointer or drawing mode.
4. **The subscribe screen:**
   - offers both plans, each saying "1 month free"
   - says the user's pictures are still theirs: every image is an ordinary PNG in `Pictures\Sigil (Screenshot Annotation)` that opens in any image viewer
   - has an **"Open my pictures folder"** button that opens that folder in File Explorer
   - shows nothing of the pictures in the app itself
5. **Expired, the app stays in the tray** and still launches at sign-in. Print Screen, the other global hotkeys and the tray icon open the subscribe screen. The tray menu offers only "Subscribe…" and "Quit". As soon as a purchase completes the app works, with no restart.
6. **Offline: trust the last known state.** Use Windows' cached licence. If the Store cannot be asked at all, keep the last state the app confirmed for up to **30 days** from that confirmation, then count as Expired. A paid period's own end date still counts while offline: past it, the app is Expired until it can check again.
7. **Settings > About shows the subscription:** plan, Trial or Paid, the renewal or end date, and a **"Manage subscription"** link to the Microsoft account subscriptions page where users cancel or switch plans. No trial countdown elsewhere in the app; the Store emails users before a trial converts.
8. **The NSIS build is always Active** (unpackaged; ADR 0013).

## Answered by Andrew (2026-12-13)

- **NSIS build:** kept for Andrew's own use: no Store, no licensing, no subscription, never published (ADR 0013). This replaces the work laptop question.
- **Existing settings:** the Store build starts fresh; no import.
- **Website, old Releases, Store name:** on Andrew's to-do list ([andrew-todo.md](andrew-todo.md)). Releases of a private repository become private too, so the to-do is to check that, and delete them only if they are still reachable.
- **Launch at sign-in turned off in Task Manager:** fine for Settings to point the user to Windows to turn it back on.

## Out of scope

- Selling anywhere but the Microsoft Store.
- A free tier funded by anything other than the subscription (ads, one-off purchases).
- ARM64 packages (x64 only, like today).
