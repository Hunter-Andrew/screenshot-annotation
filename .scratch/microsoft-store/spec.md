# Spec: Sell Sigil on the Microsoft Store (MSIX, subscription, Windows 10 and 11)

Status: needs-triage

Decided with Andrew on 2026-12-12. The decision record is [ADR 0014](../../docs/adr/0014-microsoft-store-msix-subscription.md).

## Problem statement

Sigil is free, MIT-licensed and shipped as an unsigned NSIS installer from public GitHub Releases, for Windows 11 only. Andrew wants to sell it on a subscription through the Microsoft Store, with a one-month free trial, on Windows 10 and 11, and to make the repository private.

## Decided

1. **Store subscription:** payment through a Store subscription add-on, with a one-month free trial.
2. **MSIX packaging:** the Store signs and updates the package.
3. **Packaged vs unpackaged behaviour:** the app behaves the same packaged or not and checks at run time (ADR 0014). Packaged, it uses a `StartupTask` for launch at sign-in and has no "Check for updates".
4. **Windows 10 and 11:** minimum Windows 10 1809 (10.0.17763.0). The known Windows 10 gaps (tickets 02, 03) are fixed.
5. **Licence and website:** the licence becomes proprietary, third-party notices ship in the app, and a public website hosts the privacy policy and support contact.
6. **CI:** the MSIX job is added beside the existing NSIS build. The NSIS build stays for good for Andrew's own use; only its public parts (public Releases, checksums, attestation) are retired after the first Store release (ticket 14).

### How CI relates to branches

GitHub Actions runs the `.github/workflows/ci.yml` **of the commit that was pushed**. A branch that does not contain the MSIX change keeps running the workflow it has, NSIS build and all, so it is unaffected. The MSIX job only exists on branches that contain ticket 04's change (and on `main` once that is merged). Because ticket 04 adds the MSIX job without removing the NSIS job, every branch, including ones that merge `main`, keeps the NSIS build.

What *is* shared by every branch: repository secrets and variables, and (once private) the Actions minutes allowance.

## Licensing (decided with Andrew, 2026-12-18)

This replaces the subscription-only plan of 2026-12-13: a card-required Store trial, then the app locked behind a subscribe screen. That plan is in git history.

### Tiers
1. **Free:** a permanent free version, with no card needed to install or use it. Every tool, the laser pointer, drawing mode and grouping are included, within two limits:
   - **the Library cap:** only the **10** most recent images are in the Library (ticket 18)
   - **the daily limit:** 10 annotated images a day (ticket 20)
2. **Premium:** no limits. Bought as a Store subscription: Monthly $2.99 or Yearly $24.99 (USD; Partner Center converts to other markets). The add-ons have **no Store trial**, so a card is asked for only when someone buys Premium. Once an add-on is published, its billing period cannot change and **its price can never be raised**, only lowered ([Microsoft Learn](https://learn.microsoft.com/en-us/windows/uwp/monetize/enable-subscription-add-ons-for-your-app)). A higher price later means a new add-on for new customers. Customers cannot switch between Monthly and Yearly in their Microsoft account: they cancel one and buy the other in the app.
3. **Premium trial:** **3 weeks of Premium run by the app**, from the first run of the Store build, with no card. Afterwards the app is Free; nothing is deleted or locked. Accepted weaknesses:
   - uninstalling and reinstalling restarts it, because MSIX removes the app's data on uninstall
   - moving the PC's clock back extends it
4. **Expired:** a Premium trial or subscription that has ended. The app is then Free and says so once: "Your Premium trial has ended. Sigil is now Free: 10 annotated images a day and 10 images in the Library. Your images are all still in the Library folder." The message has Upgrade and OK.
5. **The NSIS build** has no tiers: always unlimited (ADR 0014). This is decided **when the exe is compiled**, never at run time: only the NSIS build is compiled with the `unlimited` Cargo feature (ticket 21). The Store's exe, copied out of its install folder and run on its own, has no package identity, so it cannot check a subscription and is simply **Free, with no trial**.
6. **Kept free for now** (Andrew may revisit): the laser pointer, drawing mode and grouping (ticket 17).

### Daily limit (ticket 20)
7. **10 annotated images per day** in Free. Captures, Copy, Save and viewing are never limited.
8. **Unlimited tools:** the Pen, the Pen Eraser, the Highlighter and Crop never count. They roughly match Windows' Snipping Tool, so Free is never worse than it.
9. **Counted tools:** placing an object with any other tool (Arrow, Line, Rectangle, Ellipse, Text, Text box, Callout, Blur, a pasted image) counts that image, once per day. After that the image is unlimited for the rest of the day, so the limit never stops someone partway through an image. An image reopened on a later day counts again on that day.
10. **The counter:**
    - hidden on a fresh day (10 of 10 left)
    - shown from the first counted image onward ("9 of 10 annotated images left today")
    - visible until the reset at local midnight
11. **At the limit:** a counted tool on an 11th image places nothing and shows the upgrade prompt. The unlimited tools still work on it.

### Library cap (ticket 18)
12. **Free shows the 10 most recent images** (by last change, ADR 0012) in the Library Strip and grid. Older images stay as PNGs in the Library folder, untouched, and come back, still editable, with Premium.
13. **Upgrade card:** the grid ends with a card saying so, with "Open folder" and "Upgrade".

### Buying, and the app's own messages (ticket 09)
14. **The upgrade prompt:** shown at the daily limit, on the upgrade card, from Settings > About and at the end of the trial. It offers both plans and opens the Store's purchase dialog, parented to the app's window. Premium starts at once, with no restart.
15. **Settings > About shows the tier:**
    - Free: "Upgrade"
    - Premium trial: the days left and "Upgrade"
    - Premium: the plan, the renewal or end date and "Manage subscription", which opens the Microsoft account subscriptions page
16. **Trial reminders:** besides About, the trial shows its days left once, 3 days before it ends, then the Expired message (item 4). Nothing else nags.
17. **The saved licence record** (2026-12-18; ticket 08). The app saves the last confirmed Premium state:
    - the end date Microsoft gave, when it was confirmed, and the latest time the app has seen
    - **signed** with a key built into the app, so an edited record is ignored
    - it counts until the earlier of the end date and **30 days after the last real confirmation**
    - the app keeps it when the Store can't be reached, and also when the Store briefly answers "no licence" for a paying user (a reported Store glitch)
    - a clock moved backwards never extends it
    - so a forged "forever" is impossible without taking the program apart, and even a valid record needs a real "yes" from Microsoft at least every 30 days

## Answered by Andrew (2026-12-13)

- **NSIS build:** kept for Andrew's own use: no Store, no licensing, no subscription, never published (ADR 0014). This replaces the work laptop question.
- **Existing settings:** the Store build starts fresh; no import.
- **Website, old Releases, Store name:** on Andrew's to-do list ([andrew-todo.md](andrew-todo.md)). Releases of a private repository become private too, so the to-do is to check that, and delete them only if they are still reachable.
- **Launch at sign-in turned off in Task Manager:** fine for Settings to point the user to Windows to turn it back on.

## Out of scope

- Selling anywhere but the Microsoft Store.
- A free tier funded by anything other than the subscription (ads, one-off purchases).
- ARM64 packages (x64 only, like today).
