# 21: Compile the Store exe and the NSIS exe separately

**Why:** the CI `msix` job packs the very exe the NSIS installer holds. If that exe decided "unlimited" by "not installed from the Store", a Store user could copy it out of its install folder and run it unlimited (ADR 0013, 2026-12-18).

**What to build:**
- **The feature:** a Cargo feature `unlimited` (off by default) in `src-tauri/Cargo.toml`. With it, the tier is always unlimited (ticket 08). Without it, the tiers apply, and an unpackaged run is Free.
- **NSIS build:** the `build` job compiles the NSIS installer with `--features unlimited`, in both the signed and unsigned steps. Its exe is no longer uploaded for the `msix` job.
- **MSIX build:** the `msix` job compiles its own exe **without** the feature (`npx tauri build --no-bundle`, with the Rust toolchain and cache like `build`), then packs it with `scripts/msix.mjs`. It still does not hold up `build` or `release`.
- **Local development:**
  - `npm run tauri dev` stays unlimited (pass the feature in the dev script) so development isn't limited
  - `cargo test` runs the tier tests both with and without the feature
- **Owner's build:** About shows "Owner build" when the feature is on, so you can tell which build is installed.

**Blocked by:** None (can land before ticket 08; until then the feature changes nothing visible but the About line)

**Status:** ready-for-agent

## Acceptance criteria
- [ ] The NSIS exe is compiled with `unlimited`, the MSIX exe without (CI log; About shows "Owner build" only in the NSIS one)
- [ ] The `release` job still needs only `test-js` and `build`
- [ ] A test proves the tier code ignores "unpackaged" unless the feature is on
