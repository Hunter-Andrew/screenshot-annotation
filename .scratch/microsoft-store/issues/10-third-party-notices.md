# 10: Third-party notices in the app

**What to build:** generate a notices file for every shipped dependency: npm production dependencies (React, Fabric.js, the Tauri API) and Rust crates (`cargo about`, or `cargo-license` with the licence texts). Do it in CI or a `scripts/` command, and fail the build if a dependency has a licence that is not on an allow-list (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, MPL-2.0 file-level). Ship the file in the app and show it from Settings > About ("Third-party notices").

**Blocked by:** None

**Status:** resolved

## Acceptance criteria
- [ ] Notices generated from the lockfiles, with no hand-kept list
- [ ] A dependency with a disallowed licence fails CI
- [ ] Settings > About opens the notices inside the app; no network is needed

## Comments

- 2026-12-13 (agent): built on `ms-store`.
  - **Generator:** `npm run notices` (`scripts/third-party-notices.mjs`) builds the notices from `package-lock.json` and `cargo metadata` for the Windows target. It covers 245 packages: the npm packages bundled into the UI, plus the Rust crates linked into the exe. Build-only, dev and proc-macro crates are left out because they don't ship.
  - **Output:** the result is committed as `src/settings/third-party-notices.txt`, about 257 KB. It is loaded only when the screen opens.
  - **Licence choice:** where a crate offers a choice ("MIT OR Apache-2.0"), only the MIT text is included. Identical texts are listed once.
  - **Missing files:** five crates publish no licence file (webview2-com, webview2-com-sys, selectors, alloc-stdlib, clipboard-win). They get the standard SPDX text from `scripts/licenses/`.
  - **CI:** the build job runs `--check`. It fails on a disallowed licence, or when a dependency update wasn't followed by `npm run notices`.

