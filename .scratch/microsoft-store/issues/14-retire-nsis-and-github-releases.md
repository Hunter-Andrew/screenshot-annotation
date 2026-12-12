# 14: Retire the NSIS build and GitHub Releases

**What to build:** once the first Store release has passed on the test PCs (ticket 12), remove the following from `ci.yml` on `main`:
- the NSIS `build` job, Azure signing, the `release` job, SHA256SUMS and attestation
- `src-tauri/windows/hooks.nsh` and its test (`src/installer/installerHooks.test.ts`)
- the Releases link (`RELEASES_URL` in `src/shared/constants.ts` and `src-tauri/src/url_guard.rs`)
- the unpackaged Run-key path, if nothing still needs it

Branches that still contain the old workflow keep building NSIS until they merge `main`.

Update the docs: README (Install and update, Releasing, Status, the ADR table including 0009 to 0013), ADR 0001's status, and the release checklist (MSIX install and upgrade replace the NSIS steps). Change the "never connects to the internet" wording to: Windows checks the subscription with the Store. Add Subscription and Trial to `GLOSSARY.md` once ticket 08 has settled the terms.

**Keep the NSIS build if the work laptop cannot use the Store** (spec question "Work laptop"). In that case keep it as an internal build artifact without a public Release, and say so in ADR 0013.

**Blocked by:** 12, and the work laptop question

**Status:** needs-info

## Acceptance criteria
- [ ] `main` builds only the MSIX package (or NSIS stays as an internal artifact, as decided)
- [ ] Docs no longer describe GitHub Releases as the way to install
