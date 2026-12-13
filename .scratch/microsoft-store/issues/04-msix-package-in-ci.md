# 04: Build an MSIX package in CI, beside the NSIS installer

**What to build:** a new `msix` job in `.github/workflows/ci.yml`, **added beside** the existing `build` job. The NSIS build, the signing step and the `release` job stay exactly as they are (spec: How CI relates to branches).

- **Exe:** `npx tauri build --no-bundle` (x64 release exe).
- **Manifest:** `src-tauri/windows/msix/AppxManifest.xml`. It declares:
  - identity from ticket 01 (placeholders until then), with the version taken from `tauri.conf.json` as `X.Y.Z.0`
  - `TargetDeviceFamily Windows.Desktop`, MinVersion `10.0.17763.0`
  - the `runFullTrust` capability and `EntryPoint="Windows.FullTrustApplication"`
  - the `windows.startupTask` extension (ticket 05)
  - the tile and Store logos, generated from `assets/icon-source.png` by `scripts/icons.mjs`
- **Pack:** `makeappx pack`, then wrap it as an `.msixupload` for Partner Center. Upload both as artifacts (`Sigil-MSIX`).
- **Test signing:** sign a copy for sideloading on the test PC **only if** the secrets `MSIX_TEST_CERT_PFX` (base64) and `MSIX_TEST_CERT_PASSWORD` exist, using the same all-or-none pattern as the Azure Trusted Signing check. Without them the job still passes and uploads the unsigned package. Document in the release checklist how to make the test certificate and trust it on the test PC (needs admin there). Partner Center package flights are an alternative way to install Store-signed test builds without sideloading.
- **Version check:** a unit test or CI step fails if the manifest version and `tauri.conf.json` disagree.

**Blocked by:** None (identity values can be filled in from ticket 01 later)

**Status:** ready-for-human

## Acceptance criteria
- [ ] Every push builds the NSIS installer exactly as before **and** an `.msixupload`
- [ ] Partner Center accepts the `.msixupload` upload without package validation errors (needs ticket 01)
- [ ] With the test certificate secrets set, the signed `.msix` installs on the test PC by double-click, starts, captures and annotates
- [ ] `docs/release-checklist.md` describes installing the MSIX build

## Comments

- 2026-12-13 (agent): built on `ms-store`.
  - **CI:** the `build` job is unchanged apart from also uploading the plain exe (`Sigil-exe`). A new `msix` job (`needs: build`) packs that exe with `scripts/msix.mjs`. The script fills `src-tauri/windows/msix/AppxManifest.template.xml` from `identity.json`, which holds **placeholders** until ticket 01, and from the `tauri.conf.json` version. It then runs makepri (for the scale and target-size images) and makeappx, zips the result into the `.msixupload`, and test-signs a copy when the `MSIX_TEST_CERT_*` secrets exist. `release` does not depend on `msix`.
  - **Images:** `npm run icons` now also writes the 16 package images to `src-tauri/windows/msix/Assets`.
  - **Version:** the manifest version always comes from `tauri.conf.json`, so the two cannot disagree. `scripts/msix.test.ts` covers the manifest.
  - **Not done here:** I couldn't run makepri, makeappx or signtool in this Linux container; the first CI run on `ms-store` is their test. The status is ready-for-human for the remaining checks: install on the test PC (needs the test certificate, see the release checklist > MSIX) and the Partner Center upload (needs ticket 01).

