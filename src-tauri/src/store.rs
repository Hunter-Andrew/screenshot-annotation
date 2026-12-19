//! Asking the Microsoft Store about the Premium subscription add-ons (Microsoft Store ticket 08), through
//! `Windows.Services.Store.StoreContext`. Only the Store build (with package identity) asks; `licensing.rs`
//! decides what the answer means.
//!
//! There is no test mode: a real answer needs the app published (a hidden listing is enough) and installed from
//! the Store. Until Partner Center has the add-ons, their Store IDs below are placeholders and every answer is
//! "no licence".

use crate::licensing::{Plan, StoreAnswer};

/// The two subscription add-ons, by their Store IDs from Partner Center (Andrew's to-do list).
pub const ADD_ONS: [(Plan, &str); 2] = [(Plan::Monthly, "PLACEHOLDER-MONTHLY"), (Plan::Yearly, "PLACEHOLDER-YEARLY")];

/// True until the real Store IDs are pasted in above.
pub const ADD_ONS_ARE_PLACEHOLDERS: bool = true;

/// One add-on licence as the Store lists it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Licence {
    /// The SKU's Store ID: the add-on's Store ID, a slash and the SKU number ("9NBLGGH4R2R6/0010").
    pub sku_store_id: String,
    pub active: bool,
    /// Ms since the epoch; none when the Store gives no real date.
    pub ends_at: Option<i64>,
}

/// The answer for a list of add-on licences: the active one of ours that runs longest, or "no licence".
pub fn answer_from(licences: &[Licence]) -> StoreAnswer {
    let ours = |l: &Licence| {
        ADD_ONS
            .iter()
            .find(|(_, id)| l.sku_store_id == *id || l.sku_store_id.starts_with(&format!("{id}/")))
            .map(|(plan, _)| *plan)
    };
    licences
        .iter()
        .filter(|l| l.active)
        .filter_map(|l| ours(l).map(|plan| (plan, l.ends_at)))
        .max_by_key(|(_, ends_at)| ends_at.unwrap_or(i64::MAX))
        .map_or(StoreAnswer::NoLicence, |(plan, ends_at)| StoreAnswer::Active { plan, ends_at })
}

/// A WinRT `DateTime` (100 ns ticks since 1601) as ms since the epoch; none for a date past the year 9000, which
/// the Store uses for "no end".
pub fn ticks_to_ms(ticks: i64) -> Option<i64> {
    const EPOCH_TICKS: i64 = 116_444_736_000_000_000;
    const YEAR_9000_MS: i64 = 221_845_392_000_000;
    let ms = (ticks - EPOCH_TICKS) / 10_000;
    (ms > 0 && ms < YEAR_9000_MS).then_some(ms)
}

#[cfg(windows)]
mod windows_store {
    use super::*;
    use std::sync::Mutex;
    use windows::Services::Store::StoreContext;

    /// Runs `f` on a new multithreaded-apartment thread (WinRT async calls block there, never on the UI thread).
    fn on_mta<T: Send + 'static>(f: impl FnOnce() -> windows::core::Result<T> + Send + 'static) -> Result<T, String> {
        std::thread::spawn(move || {
            use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
            // SAFETY: balanced with CoUninitialize below on this same thread.
            let init = unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) };
            let result = f();
            if init.is_ok() {
                // SAFETY: matches the successful CoInitializeEx above.
                unsafe { CoUninitialize() };
            }
            result
        })
        .join()
        .map_err(|_| "the Store thread panicked".to_string())?
        .map_err(|e| e.to_string())
    }

    fn licences() -> windows::core::Result<Vec<Licence>> {
        let licence = StoreContext::GetDefault()?.GetAppLicenseAsync()?.join()?;
        let add_ons = licence.AddOnLicenses()?;
        let mut found = Vec::new();
        let it = add_ons.First()?;
        while it.HasCurrent()? {
            let l = it.Current()?.Value()?;
            found.push(Licence {
                sku_store_id: l.SkuStoreId()?.to_string(),
                active: l.IsActive()?,
                ends_at: ticks_to_ms(l.ExpirationDate()?.UniversalTime),
            });
            it.MoveNext()?;
        }
        Ok(found)
    }

    /// Asks the Store now. Blocks for as long as the Store takes (call from a worker thread).
    pub fn query() -> StoreAnswer {
        match on_mta(licences) {
            Ok(found) => answer_from(&found),
            Err(e) => StoreAnswer::Failed(e),
        }
    }

    /// Kept alive so its event keeps firing.
    static WATCHED: Mutex<Option<(StoreContext, i64)>> = Mutex::new(None);

    /// Calls `changed` whenever the Store's licences change on this PC (a purchase, a renewal, an end).
    pub fn watch(changed: impl Fn() + Send + Sync + 'static) -> Result<(), String> {
        let (context, token) = on_mta(move || {
            let context = StoreContext::GetDefault()?;
            let handler = windows::Foundation::TypedEventHandler::new(move |_, _| {
                changed();
                Ok(())
            });
            let token = context.OfflineLicensesChanged(&handler)?;
            Ok((context, token))
        })?;
        *WATCHED.lock().unwrap() = Some((context, token));
        Ok(())
    }
}

#[cfg(windows)]
pub use windows_store::{query, watch};

/// Not Windows: there is no Store (tests and the Linux build only).
#[cfg(not(windows))]
pub fn query() -> StoreAnswer {
    StoreAnswer::Failed("no Microsoft Store on this platform".into())
}

#[cfg(not(windows))]
pub fn watch(_changed: impl Fn() + Send + Sync + 'static) -> Result<(), String> {
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn licence(sku: &str, active: bool, ends_at: Option<i64>) -> Licence {
        Licence { sku_store_id: sku.into(), active, ends_at }
    }

    #[test]
    fn an_active_licence_on_one_of_our_add_ons_is_premium() {
        let (monthly, yearly) = (ADD_ONS[0].1, ADD_ONS[1].1);
        assert_eq!(answer_from(&[licence(&format!("{monthly}/0010"), true, Some(5))]), StoreAnswer::Active { plan: Plan::Monthly, ends_at: Some(5) });
        assert_eq!(answer_from(&[licence(yearly, true, None)]), StoreAnswer::Active { plan: Plan::Yearly, ends_at: None });
    }

    #[test]
    fn inactive_or_other_add_ons_are_no_licence() {
        let monthly = ADD_ONS[0].1;
        assert_eq!(answer_from(&[]), StoreAnswer::NoLicence);
        assert_eq!(answer_from(&[licence(&format!("{monthly}/0010"), false, Some(5))]), StoreAnswer::NoLicence);
        assert_eq!(answer_from(&[licence("9SOMETHINGELSE/0010", true, Some(5))]), StoreAnswer::NoLicence);
        // A longer ID that merely starts with ours is someone else's.
        assert_eq!(answer_from(&[licence(&format!("{monthly}X/0010"), true, Some(5))]), StoreAnswer::NoLicence);
    }

    #[test]
    fn of_two_active_licences_the_one_that_runs_longer_counts() {
        let (monthly, yearly) = (ADD_ONS[0].1, ADD_ONS[1].1);
        let answer = answer_from(&[licence(monthly, true, Some(10)), licence(yearly, true, Some(400))]);
        assert_eq!(answer, StoreAnswer::Active { plan: Plan::Yearly, ends_at: Some(400) });
    }

    #[test]
    fn store_dates_become_ms_and_no_end_becomes_none() {
        assert_eq!(ticks_to_ms(116_444_736_000_000_000 + 10_000), Some(1));
        assert_eq!(ticks_to_ms(i64::MAX), None);
        assert_eq!(ticks_to_ms(0), None);
    }
}
