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

**Status:** resolved

## Acceptance criteria
- [x] The NSIS exe is compiled with `unlimited`, the MSIX exe without (CI log; About shows "Owner build" only in the NSIS one)
- [x] The `release` job still needs only `test-js` and `build`
- [x] A test proves the tier code ignores "unpackaged" unless the feature is on

## Comments

**2026-12-19 (Claude):** Built.
- `src-tauri/src/build_kind.rs`:
  - `BuildKind` has three kinds: Owner, Store and UnpackagedStoreExe.
  - `kind_from(feature, debug, packaged)` holds the rule, tested both ways.
  - Ticket 08 should read the tier from `build_kind::current()`.
- Debug builds count as Owner. So `npm run tauri dev` is unlimited without a change to the dev script, and only release builds (what CI ships) look at the feature.
- `is_owner_build` command and `bridge.isOwnerBuild()`. The fake bridge takes `ownerBuild` and `?owner=1`.
- Settings > About shows "Owner build: no tiers or limits".
- The startup log line is now `startup: build Owner|Store|UnpackagedStoreExe`.
- CI:
  - `build` compiles NSIS with `--features unlimited` and no longer uploads `Sigil-exe`.
  - `msix` no longer `needs: build`. It installs Rust and compiles `npx tauri build --no-bundle` without the feature, with its own cache key.
  - A second step runs `cargo test --lib --features unlimited build_kind`.
- Extra guard: the Owner build embeds the marker `SIGIL-OWNER-BUILD-7f3a`, and `scripts/msix.mjs` refuses to pack an exe that contains it.
  - Checked locally: a Linux release build with the feature contains it.
  - A Vitest checks that the marker string matches the one in build_kind.rs.
