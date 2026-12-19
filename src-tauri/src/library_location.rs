//! Where the Library lives (Microsoft Store ticket 19). The default is `Pictures\Sigil (Screenshot
//! Annotation)`; Settings > Library > Change folder… picks another, stored in `settings.json`.
//!
//! The chosen folder is looked up on every use rather than once at start-up, so:
//! - an unplugged drive or deleted folder sends the Library back to the default (Settings says so)
//! - plugging the drive back in brings the chosen folder back
//! - a missing chosen folder is never created, so nothing appears in its place silently
//!
//! Changing the folder never moves, copies or deletes a file: the old folder is just no longer looked at.

use std::path::{Path, PathBuf};

/// A folder holding more PNGs than this gets a warning before Sigil switches to it: the Library lists every one.
pub const MANY_PNGS: usize = 1000;

/// The Library folder in use, and why.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Location {
    /// The folder the Library reads and saves to now.
    pub root: PathBuf,
    /// A chosen folder is in use (not the default).
    pub custom: bool,
    /// The chosen folder, when it cannot be found and the default is used instead.
    pub missing: Option<PathBuf>,
}

/// Picks the folder in use from the stored choice (`None`: the default).
pub fn resolve(chosen: Option<&Path>, default: &Path, is_dir: impl Fn(&Path) -> bool) -> Location {
    match chosen {
        Some(folder) if is_dir(folder) => Location { root: folder.to_path_buf(), custom: true, missing: None },
        Some(folder) => Location { root: default.to_path_buf(), custom: false, missing: Some(folder.to_path_buf()) },
        None => Location { root: default.to_path_buf(), custom: false, missing: None },
    }
}

/// What `settings.json` stores for a folder the user picked: nothing for the default itself, so the
/// default keeps following Pictures (OneDrive may move it).
pub fn stored_choice(picked: &Path, default: &Path) -> Option<PathBuf> {
    if same_folder(picked, default) {
        None
    } else {
        Some(picked.to_path_buf())
    }
}

/// Windows paths are not case-sensitive, and a trailing separator does not make a different folder.
fn same_folder(a: &Path, b: &Path) -> bool {
    let norm = |p: &Path| p.to_string_lossy().trim_end_matches(['\\', '/']).to_lowercase();
    norm(a) == norm(b)
}

/// Why a picked folder cannot be the Library, or `None` when it can: it must exist and take a new file.
pub fn refusal(folder: &Path) -> Option<String> {
    if !folder.is_absolute() || !folder.is_dir() {
        return Some(format!("{} is not a folder Sigil can find.", folder.display()));
    }
    let probe = folder.join(format!(".sigil-write-check-{}.tmp", std::process::id()));
    match std::fs::write(&probe, b"") {
        Ok(()) => {
            let _ = std::fs::remove_file(&probe);
            None
        }
        Err(e) => Some(format!("Sigil cannot save into {}: {e}", folder.display())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(s: &str) -> PathBuf {
        PathBuf::from(s)
    }

    #[test]
    fn no_choice_is_the_default() {
        let at = resolve(None, &p("/pics/Sigil"), |_| panic!("not looked up"));
        assert_eq!(at, Location { root: p("/pics/Sigil"), custom: false, missing: None });
    }

    #[test]
    fn a_chosen_folder_that_exists_is_used() {
        let at = resolve(Some(&p("/usb/shots")), &p("/pics/Sigil"), |_| true);
        assert_eq!(at, Location { root: p("/usb/shots"), custom: true, missing: None });
    }

    #[test]
    fn a_missing_chosen_folder_falls_back_to_the_default_and_says_so() {
        let at = resolve(Some(&p("/usb/shots")), &p("/pics/Sigil"), |_| false);
        assert_eq!(at, Location { root: p("/pics/Sigil"), custom: false, missing: Some(p("/usb/shots")) });
    }

    #[test]
    fn picking_the_default_stores_no_choice() {
        assert_eq!(stored_choice(&p(r"C:\Users\a\Pictures\Sigil\"), &p(r"c:\users\a\pictures\sigil")), None);
        assert_eq!(stored_choice(&p(r"D:\Shots"), &p(r"C:\Users\a\Pictures\Sigil")), Some(p(r"D:\Shots")));
    }

    #[test]
    fn a_writable_folder_is_accepted_and_left_as_it_was() {
        let dir = std::env::temp_dir().join(format!("sigil-location-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        assert_eq!(refusal(&dir), None);
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 0, "the write check leaves nothing behind");
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn a_missing_or_relative_folder_is_refused() {
        assert!(refusal(&std::env::temp_dir().join("sigil-no-such-folder-xyz")).is_some());
        assert!(refusal(&p("relative/folder")).is_some());
    }
}
