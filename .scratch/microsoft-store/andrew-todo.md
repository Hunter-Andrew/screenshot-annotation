# Andrew's to-do list: Microsoft Store launch

Things only Andrew can do. Tick them off here; details are in the linked tickets.

## Now
- [ ] **Partner Center:** register a developer account and complete the tax and payout profiles. Record the package identity in the ticket. ([01](issues/01-partner-center-account-and-name.md))
- [ ] **Store name:** check whether "Sigil" is free in the Store (reserve it in Partner Center) and not an existing software trademark. If it has to change, decide the new name before the first Store release. The product name is also the Library folder name, so a rename moves where new captures go. ([01](issues/01-partner-center-account-and-name.md))
- [ ] **Website:** choose where the privacy policy and support page live. It must stay public after this repo goes private. Suggestion: a small separate public repo on GitHub Pages. ([11](issues/11-privacy-policy-and-support-site.md))
- [ ] **Subscription add-ons:** in Partner Center create two Subscription add-ons: Monthly $2.99 and Yearly $24.99, **with no free trial**. After publishing, the billing period and trial can't be changed and the price can only go down, never up, so choose the launch price with care. The 3-week trial is run by the app, and billing periods and trials can't be changed after publishing. Record both Store IDs in ticket 08. ([08](issues/08-subscription-licensing.md))

- [ ] **Licence signing key** (5 min): add a repository secret `SIGIL_LICENCE_KEY` (Settings > Secrets and variables > Actions) holding a long random string, for example the output of `[guid]::NewGuid().ToString() + [guid]::NewGuid().ToString()` in PowerShell. Never change it after launch: a new key makes every saved licence record invalid until the Store confirms it again. CI warns while it is missing. ([08](issues/08-subscription-licensing.md))
- [ ] **Optional, to install CI's MSIX builds before the Store does:** make the test certificate, add the two GitHub secrets, and trust the certificate on the test PCs. Steps are in `docs/release-checklist.md` > MSIX. ([04](issues/04-msix-package-in-ci.md))
- [ ] **When ticket 01 is done:** paste the real identity into `src-tauri/windows/msix/identity.json`, or ask Claude to (and make a new test certificate with the real publisher). ([04](issues/04-msix-package-in-ci.md))

## Later
- [ ] **Tutorial wording:** run the app with `?tutorial=1` in the browser (`npm run dev`), or Settings > Show the tutorial again, and approve or change the six pop-ups' text (`src/tutorial/tourSteps.ts`). ([15](issues/15-first-run-tutorial.md))
- [ ] **Upgrade card wording:** approve the card at the end of the grid in the Free tier (`npm run dev`, then open the browser at `/?tier=free` and take 11 captures with the Capture button). ([18](issues/18-library-cap-and-upgrade-card.md))
- [ ] **Subscribe screen wording:** approve the draft text and the prototype. ([09](issues/09-buy-and-subscription-ui.md))
- [ ] **Windows 10:** set up a Windows 10 22H2 machine or VM and run the Windows 10 checklist section. ([07](issues/07-windows-10-test-pass.md))
- [ ] **Store listing:** write and submit, hidden first. ([12](issues/12-store-listing-and-first-submission.md))
- [ ] **Make the repo private,** once the website is live and `LICENSE` is replaced. ([13](issues/13-proprietary-licence-and-private-repo.md))
- [ ] **Old GitHub Releases:** after the repo is private, open a Release download link in a signed-out (private) browser window. If it still downloads, delete the Releases; if not, nothing to do. ([13](issues/13-proprietary-licence-and-private-repo.md))
