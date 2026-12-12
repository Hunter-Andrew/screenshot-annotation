# 10: Third-party notices in the app

**What to build:** generate a notices file for every shipped dependency: npm production dependencies (React, Fabric.js, the Tauri API) and Rust crates (`cargo about`, or `cargo-license` with the licence texts). Do it in CI or a `scripts/` command, and fail the build if a dependency has a licence that is not on an allow-list (MIT, Apache-2.0, BSD, ISC, Zlib, Unicode, MPL-2.0 file-level). Ship the file in the app and show it from Settings > About ("Third-party notices").

**Blocked by:** None

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Notices generated from the lockfiles, with no hand-kept list
- [ ] A dependency with a disallowed licence fails CI
- [ ] Settings > About opens the notices inside the app; no network is needed
