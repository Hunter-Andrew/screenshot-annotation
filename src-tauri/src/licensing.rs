//! The app's **tier** (Microsoft Store ticket 08; spec: Licensing): Free, Premium trial, Premium, or unlimited.
//! Rust is the authority: the webview asks (`get_tier`) and is told of changes (`tier-changed`).
//!
//! - **Owner build** (compiled with `unlimited`, or a debug build): always unlimited (`build_kind`, ticket 21).
//! - **A Store exe run without package identity**: Free, with no trial and no Store check.
//! - **The Store build**:
//!   - **Premium:** a valid licence on one of the subscription add-ons, as the Store reports it (`store.rs`).
//!   - **Premium trial:** 3 weeks from the first run, run by the app (no card, no Store trial).
//!   - **Free:** otherwise. When a trial or subscription ends, an Expired notice waits until the UI has shown it.
//!
//! **The saved licence record** (spec item 17): the last Premium state Microsoft confirmed, kept in a file signed
//! with HMAC-SHA256. It counts until the earlier of the subscription's end date and 30 days after the last real
//! confirmation, measured against the latest time the app has seen, so a clock moved backwards never extends it.
//! It is used when the Store cannot be asked, and also when the Store answers "no licence" for a paying user (a
//! reported Store glitch). An edited file fails the signature: the trial is then over and no record is trusted.
//!
//! Everything here is pure except `load` and `save`; `store.rs` asks the Store, `lib.rs` wires it up.

use hmac::{Hmac, Mac};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::path::Path;

use crate::build_kind::BuildKind;

pub const DAY_MS: i64 = 24 * 60 * 60 * 1000;
/// The Premium trial: 3 weeks from the first run of the Store build.
pub const TRIAL_MS: i64 = 21 * DAY_MS;
/// A saved licence record counts for at most this long after Microsoft last confirmed it.
pub const RECORD_GRACE_MS: i64 = 30 * DAY_MS;
/// The file, in the app's local data folder (MSIX removes it on uninstall).
pub const FILE_NAME: &str = "licence.json";

/// A Premium subscription add-on.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Plan {
    Monthly,
    Yearly,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Tier {
    Free,
    Trial,
    Premium,
    Unlimited,
}

/// What ended, for the one-time Expired message (spec item 4).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Expired {
    Trial,
    Premium,
}

/// What the Store said about the subscription add-ons.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum StoreAnswer {
    /// An active licence on an add-on; `ends_at` in ms since the epoch, when the Store gives one.
    Active { plan: Plan, ends_at: Option<i64> },
    /// The Store answered, and no add-on licence is active.
    NoLicence,
    /// The Store could not be asked (offline, service error); the reason is logged.
    Failed(String),
}

/// The last Premium state Microsoft confirmed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Record {
    pub plan: Plan,
    pub ends_at: Option<i64>,
    pub confirmed_at: i64,
}

impl Record {
    /// The last moment it counts: the earlier of its end date and 30 days after the confirmation.
    pub fn valid_until(&self) -> i64 {
        let grace = self.confirmed_at.saturating_add(RECORD_GRACE_MS);
        self.ends_at.map_or(grace, |end| end.min(grace))
    }
}

/// What the licence file keeps (all of it signed).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Saved {
    /// When the Premium trial started; none on a new install (it starts at the first check).
    pub trial_started_at: Option<i64>,
    /// The latest time the app has seen, so a clock moved back counts as this.
    pub latest_seen: i64,
    pub record: Option<Record>,
    /// The tier reported last time, to notice a trial or subscription ending.
    pub last_tier: Option<Tier>,
    /// An Expired message not yet shown.
    pub expired: Option<Expired>,
}

/// What the webview is told.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub tier: Tier,
    pub plan: Option<Plan>,
    /// Premium: when the subscription renews or ends, if known (ms since the epoch).
    pub ends_at: Option<i64>,
    /// Premium trial: whole days left, at least 1.
    pub trial_days_left: Option<u32>,
    /// A trial or subscription ended and the Expired message has not been shown yet.
    pub expired_notice: Option<Expired>,
    /// The Store could not be asked; the tier comes from the saved record or the trial.
    pub offline: bool,
}

impl Status {
    pub fn unlimited() -> Self {
        Status { tier: Tier::Unlimited, plan: None, ends_at: None, trial_days_left: None, expired_notice: None, offline: false }
    }
    fn free() -> Self {
        Status { tier: Tier::Free, plan: None, ends_at: None, trial_days_left: None, expired_notice: None, offline: false }
    }
}

/// Decides the tier at `now` (ms since the epoch) and updates `saved`, which the caller then saves.
pub fn decide(kind: BuildKind, now: i64, saved: &mut Saved, answer: StoreAnswer) -> Status {
    match kind {
        BuildKind::Owner => return Status::unlimited(),
        BuildKind::UnpackagedStoreExe => return Status::free(),
        BuildKind::Store => {}
    }
    let now = now.max(saved.latest_seen);
    saved.latest_seen = now;
    let trial_started = *saved.trial_started_at.get_or_insert(now);
    let record_holds = |saved: &Saved| saved.record.as_ref().filter(|r| now < r.valid_until()).cloned();

    let (premium, offline) = match answer {
        StoreAnswer::Active { plan, ends_at } => {
            let record = Record { plan, ends_at, confirmed_at: now };
            saved.record = Some(record.clone());
            (Some(record), false)
        }
        // The glitch: the Store says "no licence" to a paying user. A record within its validity wins.
        StoreAnswer::NoLicence => (record_holds(saved), false),
        StoreAnswer::Failed(_) => (record_holds(saved), true),
    };
    if premium.is_none() && saved.record.as_ref().is_some_and(|r| now >= r.valid_until()) {
        saved.record = None;
    }

    let trial_end = trial_started.saturating_add(TRIAL_MS);
    let mut status = if let Some(record) = premium {
        Status { tier: Tier::Premium, plan: Some(record.plan), ends_at: record.ends_at, ..Status::free() }
    } else if now < trial_end {
        let days = ((trial_end - now) + DAY_MS - 1) / DAY_MS;
        Status { tier: Tier::Trial, trial_days_left: Some(days.max(1) as u32), ..Status::free() }
    } else {
        Status::free()
    };
    status.offline = offline;

    match (saved.last_tier, status.tier) {
        (Some(Tier::Trial), Tier::Free) => saved.expired = Some(Expired::Trial),
        (Some(Tier::Premium), Tier::Free) => saved.expired = Some(Expired::Premium),
        (_, Tier::Trial | Tier::Premium) => saved.expired = None,
        _ => {}
    }
    saved.last_tier = Some(status.tier);
    status.expired_notice = saved.expired;
    status
}

/// When the tier could next change by itself (the trial ending, the record running out), after `now`.
pub fn next_change(saved: &Saved, now: i64) -> Option<i64> {
    let trial_end = saved.trial_started_at.map(|t| t.saturating_add(TRIAL_MS));
    let record_end = saved.record.as_ref().map(Record::valid_until);
    [trial_end, record_end].into_iter().flatten().filter(|&t| t > now).min()
}

type HmacSha256 = Hmac<Sha256>;

/// The signing key: built from `SIGIL_LICENCE_KEY` when the exe is compiled (a CI secret, so it is not in the
/// repository), else a development key that is only good for local builds.
pub fn signing_key() -> [u8; 32] {
    let secret = option_env!("SIGIL_LICENCE_KEY").unwrap_or("development key: not for a Store build");
    Sha256::new().chain_update(b"sigil-licence-v1\0").chain_update(secret.as_bytes()).finalize().into()
}

/// Whether this exe was compiled with the real signing key (the Store build must be).
pub fn has_release_key() -> bool {
    option_env!("SIGIL_LICENCE_KEY").is_some_and(|k| !k.is_empty())
}

#[derive(Serialize, Deserialize)]
struct File {
    data: String,
    sig: String,
}

fn sign(key: &[u8], data: &str) -> String {
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC takes any key length");
    mac.update(data.as_bytes());
    mac.finalize().into_bytes().iter().map(|b| format!("{b:02x}")).collect()
}

fn verify(key: &[u8], data: &str, sig: &str) -> bool {
    let Some(bytes) = (0..sig.len())
        .step_by(2)
        .map(|i| sig.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok()))
        .collect::<Option<Vec<u8>>>()
    else {
        return false;
    };
    let mut mac = HmacSha256::new_from_slice(key).expect("HMAC takes any key length");
    mac.update(data.as_bytes());
    mac.verify_slice(&bytes).is_ok()
}

/// The file's text for `saved`.
pub fn to_file(key: &[u8], saved: &Saved) -> String {
    let data = serde_json::to_string(saved).expect("Saved serializes");
    serde_json::to_string_pretty(&File { sig: sign(key, &data), data }).expect("File serializes")
}

/// What a licence file holds. A missing file is a new install; one that does not verify (edited, damaged) ends the
/// trial and trusts no record, so deleting nothing and editing anything gains nothing.
pub fn from_file(key: &[u8], text: Option<&str>) -> (Saved, Option<&'static str>) {
    let Some(text) = text else { return (Saved::default(), None) };
    let tampered = Saved { trial_started_at: Some(0), ..Saved::default() };
    let Ok(file) = serde_json::from_str::<File>(text) else { return (tampered, Some("unreadable")) };
    if !verify(key, &file.data, &file.sig) {
        return (tampered, Some("signature does not match"));
    }
    match serde_json::from_str::<Saved>(&file.data) {
        Ok(saved) => (saved, None),
        Err(_) => (tampered, Some("unreadable data")),
    }
}

pub fn load(dir: &Path) -> Saved {
    let text = std::fs::read_to_string(dir.join(FILE_NAME)).ok();
    let (saved, problem) = from_file(&signing_key(), text.as_deref());
    if let Some(problem) = problem {
        crate::diag::log(&format!("licence: {FILE_NAME} {problem}; the trial counts as over and no saved licence is used"));
    }
    saved
}

pub fn save(dir: &Path, saved: &Saved) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let tmp = dir.join(format!("{FILE_NAME}.tmp"));
    std::fs::write(&tmp, to_file(&signing_key(), saved))?;
    std::fs::rename(tmp, dir.join(FILE_NAME))
}

#[cfg(test)]
mod tests {
    use super::*;

    const T0: i64 = 1_800_000_000_000;
    const DAY: i64 = DAY_MS;
    const STORE: BuildKind = BuildKind::Store;

    fn active(plan: Plan, ends_at: Option<i64>) -> StoreAnswer {
        StoreAnswer::Active { plan, ends_at }
    }
    fn failed() -> StoreAnswer {
        StoreAnswer::Failed("offline".into())
    }

    #[test]
    fn the_owner_build_is_unlimited_and_an_unpackaged_store_exe_is_free_with_no_trial() {
        let mut saved = Saved::default();
        assert_eq!(decide(BuildKind::Owner, T0, &mut saved, StoreAnswer::NoLicence).tier, Tier::Unlimited);
        let status = decide(BuildKind::UnpackagedStoreExe, T0, &mut saved, active(Plan::Monthly, None));
        assert_eq!(status, Status::free());
        assert_eq!(saved, Saved::default(), "nothing is started or stored for them");
    }

    #[test]
    fn a_new_install_starts_the_trial_with_21_days() {
        let mut saved = Saved::default();
        let status = decide(STORE, T0, &mut saved, StoreAnswer::NoLicence);
        assert_eq!((status.tier, status.trial_days_left), (Tier::Trial, Some(21)));
        assert_eq!(saved.trial_started_at, Some(T0));
    }

    #[test]
    fn day_20_is_still_the_trial_with_one_day_left() {
        let mut saved = Saved { trial_started_at: Some(T0), ..Saved::default() };
        let status = decide(STORE, T0 + 20 * DAY + 1, &mut saved, StoreAnswer::NoLicence);
        assert_eq!((status.tier, status.trial_days_left), (Tier::Trial, Some(1)));
    }

    #[test]
    fn day_22_is_free_with_the_expired_notice_until_it_is_acknowledged() {
        let mut saved = Saved { trial_started_at: Some(T0), ..Saved::default() };
        decide(STORE, T0 + DAY, &mut saved, StoreAnswer::NoLicence);
        let status = decide(STORE, T0 + 22 * DAY, &mut saved, StoreAnswer::NoLicence);
        assert_eq!((status.tier, status.expired_notice), (Tier::Free, Some(Expired::Trial)));
        // Still waiting until the UI says it was shown.
        assert_eq!(decide(STORE, T0 + 22 * DAY + 1, &mut saved, StoreAnswer::NoLicence).expired_notice, Some(Expired::Trial));
        saved.expired = None;
        assert_eq!(decide(STORE, T0 + 23 * DAY, &mut saved, StoreAnswer::NoLicence).expired_notice, None);
    }

    #[test]
    fn a_subscription_during_the_trial_wins() {
        let mut saved = Saved::default();
        decide(STORE, T0, &mut saved, StoreAnswer::NoLicence);
        let status = decide(STORE, T0 + DAY, &mut saved, active(Plan::Yearly, Some(T0 + 366 * DAY)));
        assert_eq!((status.tier, status.plan, status.ends_at, status.trial_days_left), (Tier::Premium, Some(Plan::Yearly), Some(T0 + 366 * DAY), None));
    }

    #[test]
    fn a_subscription_that_ended_is_free_with_the_premium_notice() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Monthly, Some(T0 + 10 * DAY)));
        let status = decide(STORE, T0 + 11 * DAY, &mut saved, StoreAnswer::NoLicence);
        assert_eq!((status.tier, status.expired_notice), (Tier::Free, Some(Expired::Premium)));
        assert_eq!(saved.record, None);
    }

    #[test]
    fn offline_within_30_days_keeps_premium_and_says_offline() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Monthly, Some(T0 + 60 * DAY)));
        let status = decide(STORE, T0 + 29 * DAY, &mut saved, failed());
        assert_eq!((status.tier, status.offline), (Tier::Premium, true));
    }

    #[test]
    fn offline_after_30_days_without_a_confirmation_is_free() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Yearly, Some(T0 + 300 * DAY)));
        let status = decide(STORE, T0 + 31 * DAY, &mut saved, failed());
        assert_eq!((status.tier, status.offline, status.expired_notice), (Tier::Free, true, Some(Expired::Premium)));
    }

    #[test]
    fn offline_past_the_end_date_is_free() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Monthly, Some(T0 + 5 * DAY)));
        assert_eq!(decide(STORE, T0 + 6 * DAY, &mut saved, failed()).tier, Tier::Free);
    }

    #[test]
    fn a_no_licence_glitch_within_the_record_keeps_premium() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Monthly, Some(T0 + 30 * DAY)));
        let status = decide(STORE, T0 + 2 * DAY, &mut saved, StoreAnswer::NoLicence);
        assert_eq!((status.tier, status.offline), (Tier::Premium, false));
        assert!(saved.record.is_some(), "the glitch does not throw the record away");
    }

    #[test]
    fn every_confirmation_renews_the_30_days() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Yearly, Some(T0 + 300 * DAY)));
        decide(STORE, T0 + 25 * DAY, &mut saved, active(Plan::Yearly, Some(T0 + 300 * DAY)));
        assert_eq!(decide(STORE, T0 + 50 * DAY, &mut saved, failed()).tier, Tier::Premium);
    }

    #[test]
    fn moving_the_clock_back_never_extends_the_record_or_the_trial() {
        let mut saved = Saved { trial_started_at: Some(T0 - 100 * DAY), ..Saved::default() };
        decide(STORE, T0, &mut saved, active(Plan::Yearly, Some(T0 + 300 * DAY)));
        // The app saw day 40 (past the 30 days), then the clock is set back to day 1.
        assert_eq!(decide(STORE, T0 + 40 * DAY, &mut saved, failed()).tier, Tier::Free);
        assert_eq!(decide(STORE, T0 + DAY, &mut saved, failed()).tier, Tier::Free);

        let mut trial = Saved::default();
        decide(STORE, T0 + 30 * DAY, &mut trial, StoreAnswer::NoLicence);
        let mut after = trial.clone();
        after.trial_started_at = Some(T0); // started on day 0, seen on day 30: over
        assert_eq!(decide(STORE, T0 + DAY, &mut after, StoreAnswer::NoLicence).tier, Tier::Free);
    }

    #[test]
    fn the_next_change_is_the_trial_end_or_the_record_running_out() {
        let saved = Saved { trial_started_at: Some(T0), ..Saved::default() };
        assert_eq!(next_change(&saved, T0), Some(T0 + TRIAL_MS));
        let with_record = Saved { record: Some(Record { plan: Plan::Monthly, ends_at: Some(T0 + 5 * DAY), confirmed_at: T0 }), ..saved };
        assert_eq!(next_change(&with_record, T0), Some(T0 + 5 * DAY));
        assert_eq!(next_change(&with_record, T0 + 400 * DAY), None);
    }

    #[test]
    fn the_file_round_trips_and_an_edited_one_is_not_trusted() {
        let key = [7u8; 32];
        let saved = Saved {
            trial_started_at: Some(T0),
            latest_seen: T0 + DAY,
            record: Some(Record { plan: Plan::Monthly, ends_at: Some(T0 + 30 * DAY), confirmed_at: T0 }),
            last_tier: Some(Tier::Premium),
            expired: None,
        };
        let text = to_file(&key, &saved);
        assert_eq!(from_file(&key, Some(&text)), (saved.clone(), None));

        // A "forever" record typed into the file breaks the signature.
        let forged = text.replace(&format!("{}", T0 + 30 * DAY), "99999999999999");
        assert_ne!(forged, text);
        let (read, problem) = from_file(&key, Some(&forged));
        assert_eq!(problem, Some("signature does not match"));
        assert_eq!(read.record, None);
        let mut read = read;
        assert_eq!(decide(STORE, T0 + DAY, &mut read, failed()).tier, Tier::Free, "and the trial counts as over");

        // Another key (another build) does not verify either; garbage is not trusted; no file is a new install.
        assert_eq!(from_file(&[8u8; 32], Some(&text)).1, Some("signature does not match"));
        assert_eq!(from_file(&key, Some("not json")).1, Some("unreadable"));
        assert_eq!(from_file(&key, None), (Saved::default(), None));
    }
}
