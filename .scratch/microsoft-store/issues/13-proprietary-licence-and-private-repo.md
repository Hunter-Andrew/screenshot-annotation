# 13: Proprietary licence, then make the repository private

**What to do:**
- **Licence (agent):** replace `LICENSE` (MIT) with an "All rights reserved" notice. Use Microsoft's Standard Application License Terms for the Store, or Andrew's own end-user licence agreement if he wants one. Update the README's License section.
- **Releases (Andrew):** after the repository is private, open a Release download link in a signed-out browser window. Releases of a private repository should no longer be reachable; delete them only if they still are.
- **Repository (Andrew):** make the repository private in GitHub settings.
- **Afterwards (agent):** check that CI still runs. The provenance attestation step needs a paid plan on a private repository, so drop or guard it, and note the Actions minutes cost. The NSIS build is from then on downloaded only while signed in to GitHub.

Do this after ticket 11's site is live, so no public link depends on the repository.

**Blocked by:** 11

**Status:** ready-for-human

## Acceptance criteria
- [ ] `LICENSE` is proprietary before the repository goes private
- [ ] Repository private; CI green on `main`
- [ ] No Store listing, website or in-app link points into the repository
