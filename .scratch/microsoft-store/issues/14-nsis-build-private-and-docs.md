# 14: Make the NSIS build private (Andrew's own copy) and update the docs

**What to build:** the NSIS build stays for good, for Andrew's own use only (ADR 0013). It is unlicensed and unlocked, so it must never be public. After the first Store release has passed (ticket 12), change the following on `main`:

- **`release` job:** stop writing public-facing Release notes and drop SHA256SUMS and the provenance attestation. Either publish the setup `.exe` as a Release of the now-private repository or keep it as a CI artifact only; ask Andrew which he prefers to download from.
- **Guard:** fail the `release` job if the repository is public (`github.event.repository.private` is false). That way an unlocked installer can never be published by mistake.
- **Keep:** the NSIS build job, the optional Azure signing, `src-tauri/windows/hooks.nsh`, the Run-key launch at sign-in and "Check for updates" for unpackaged builds. Point "Check for updates" at the private Releases page, or drop it and keep only the version number.

Update the docs:
- **README:** Install and update, Releasing, Status, and the ADR table including 0009 to 0013. The public install route is the Store; the NSIS build is described as the owner's build.
- **ADR 0001:** its status.
- **Release checklist:** an MSIX section beside the NSIS one.
- **Network wording:** change "never connects to the internet" to say that Windows checks the subscription with the Store (Store build only).
- **`GLOSSARY.md`:** add Subscription and Trial once ticket 08 has settled the terms.

**Blocked by:** 12, 13

**Status:** ready-for-agent

## Acceptance criteria
- [ ] Every push still builds the NSIS installer; nothing publishes it while the repository is public
- [ ] Docs describe the Store as the way to install, and the NSIS build as Andrew's own
