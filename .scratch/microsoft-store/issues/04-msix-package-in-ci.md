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

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Every push builds the NSIS installer exactly as before **and** an `.msixupload`
- [ ] Partner Center accepts the `.msixupload` upload without package validation errors (needs ticket 01)
- [ ] With the test certificate secrets set, the signed `.msix` installs on the test PC by double-click, starts, captures and annotates
- [ ] `docs/release-checklist.md` describes installing the MSIX build
