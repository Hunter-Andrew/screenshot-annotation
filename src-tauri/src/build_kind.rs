//! Which exe this is (ADR 0013, Microsoft Store ticket 21). Decided when the exe is compiled, never by
//! where it runs from, so a Store exe copied out of its install folder gains nothing:
//!
//! - **Owner:** compiled with the `unlimited` Cargo feature. The NSIS build, for Andrew's own use only. No
//!   tiers, no limits, no licence check. Debug builds count as Owner too, so `npm run tauri dev` is never
//!   limited (CI only ships release builds).
//! - **Store:** compiled without it and running with MSIX package identity. The tiers apply (ticket 08).
//! - **Unpackaged Store exe:** compiled without it but run with no package identity (copied out of its
//!   folder). It cannot check a subscription, so it is Free, with no trial.

/// Bytes only the Owner build carries. `scripts/msix.mjs` refuses to pack an exe that contains them, so the
/// Owner build can never reach the Store by mistake. Keep the two in step.
#[cfg(feature = "unlimited")]
static OWNER_MARKER: &[u8] = b"SIGIL-OWNER-BUILD-7f3a: compiled with the unlimited feature";

/// The kind of build this run is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BuildKind {
    Owner,
    Store,
    UnpackagedStoreExe,
}

/// The rule, kept apart from the compile-time inputs so both sides are tested.
pub fn kind_from(unlimited_feature: bool, debug_build: bool, packaged: bool) -> BuildKind {
    if unlimited_feature || debug_build {
        BuildKind::Owner
    } else if packaged {
        BuildKind::Store
    } else {
        BuildKind::UnpackagedStoreExe
    }
}

/// This run's kind.
pub fn current() -> BuildKind {
    // Reading the marker keeps it in the exe (the linker drops unused data).
    #[cfg(feature = "unlimited")]
    std::hint::black_box(OWNER_MARKER);
    kind_from(cfg!(feature = "unlimited"), cfg!(debug_assertions), crate::package::is_packaged())
}

/// Whether this exe was compiled as the Owner build (shown as "Owner build" in Settings > About).
pub fn is_owner() -> bool {
    current() == BuildKind::Owner
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_unlimited_feature_makes_the_owner_build_wherever_it_runs() {
        assert_eq!(kind_from(true, false, false), BuildKind::Owner);
        assert_eq!(kind_from(true, false, true), BuildKind::Owner);
    }

    #[test]
    fn without_the_feature_being_unpackaged_never_unlocks_anything() {
        assert_eq!(kind_from(false, false, true), BuildKind::Store);
        assert_eq!(kind_from(false, false, false), BuildKind::UnpackagedStoreExe);
    }

    #[test]
    fn debug_builds_are_never_limited() {
        assert_eq!(kind_from(false, true, false), BuildKind::Owner);
        assert_eq!(kind_from(false, true, true), BuildKind::Owner);
    }
}
