//! Launch at sign-in for the Microsoft Store build (Microsoft Store ticket 05). A packaged app's writes
//! to the HKCU Run key are redirected into its private registry copy, which Windows never reads at
//! sign-in (ADR 0014). So when packaged, the manifest's `windows.startupTask` (TaskId `SigilStartup`,
//! src-tauri/windows/msix/AppxManifest.template.xml) is used instead, through `StartupTask`.
//!
//! Unlike the Run key, a task the user turned off in Task Manager or Settings > Apps > Startup
//! (`DisabledByUser`) cannot be turned back on by the app, and IT policy can force it either way. The
//! Settings checkbox then shows what Windows does, with a note saying where to change it.
//!
//! The rule is pure and tested on any OS; `WindowsTask` is exercised by hand (docs/release-checklist.md).

/// The manifest's TaskId.
pub const TASK_ID: &str = "SigilStartup";

/// `Windows.ApplicationModel.StartupTaskState`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TaskState {
    Disabled,
    DisabledByUser,
    Enabled,
    DisabledByPolicy,
    EnabledByPolicy,
}

impl TaskState {
    pub fn from_raw(raw: i32) -> TaskState {
        match raw {
            1 => TaskState::DisabledByUser,
            2 => TaskState::Enabled,
            3 => TaskState::DisabledByPolicy,
            4 => TaskState::EnabledByPolicy,
            _ => TaskState::Disabled,
        }
    }

    /// Whether Windows will start the app at sign-in.
    pub fn starts_at_sign_in(self) -> bool {
        matches!(self, TaskState::Enabled | TaskState::EnabledByPolicy)
    }

    /// Who, other than the app, decides; `None` when the app may change it.
    pub fn block(self) -> Option<Block> {
        match self {
            TaskState::DisabledByUser => Some(Block::User),
            TaskState::DisabledByPolicy | TaskState::EnabledByPolicy => Some(Block::Policy),
            TaskState::Disabled | TaskState::Enabled => None,
        }
    }
}

/// Why the app cannot change launch at sign-in.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Block {
    /// Turned off in Task Manager or Settings > Apps > Startup; only the user can turn it on there.
    User,
    /// Set by the organization's policy.
    Policy,
}

/// What to do so the task matches `wanted`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    None,
    Enable,
    Disable,
    /// Cannot be done by the app (see `Block`).
    Refused(Block),
}

pub fn action(state: TaskState, wanted: bool) -> Action {
    if state.starts_at_sign_in() == wanted {
        return Action::None;
    }
    match (state, wanted) {
        (TaskState::Disabled, true) => Action::Enable,
        (TaskState::Enabled, false) => Action::Disable,
        (other, _) => Action::Refused(other.block().unwrap_or(Block::Policy)),
    }
}

/// The message for a refused change, shown under the Settings checkbox.
pub fn refusal_message(block: Block) -> &'static str {
    match block {
        Block::User => "Windows has launch at sign-in turned off for Sigil. Turn it on in Windows Settings > Apps > Startup (or Task Manager > Startup apps).",
        Block::Policy => "Your organization's policy decides whether Sigil starts at sign-in.",
    }
}

/// The app's startup task, as Windows sees it.
pub trait Task {
    fn state(&self) -> Result<TaskState, String>;
    /// Asks Windows to enable it; returns the state afterwards.
    fn request_enable(&self) -> Result<TaskState, String>;
    fn disable(&self) -> Result<(), String>;
}

/// Makes the task match `wanted` and returns the resulting state. A refused change is an error carrying
/// `refusal_message`, and nothing is changed.
pub fn apply(task: &dyn Task, wanted: bool) -> Result<TaskState, String> {
    let state = task.state()?;
    match action(state, wanted) {
        Action::None => Ok(state),
        Action::Enable => {
            let after = task.request_enable()?;
            if after.starts_at_sign_in() {
                Ok(after)
            } else {
                Err(refusal_message(after.block().unwrap_or(Block::User)).to_string())
            }
        }
        Action::Disable => task.disable().map(|()| TaskState::Disabled),
        Action::Refused(block) => Err(refusal_message(block).to_string()),
    }
}

/// The real startup task. WinRT calls run on a short-lived thread in the multithreaded apartment, so
/// their blocking waits never run on the UI thread.
#[cfg(windows)]
pub struct WindowsTask;

#[cfg(windows)]
impl WindowsTask {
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
        .map_err(|_| "the startup task thread panicked".to_string())?
        .map_err(|e| format!("startup task: {e}"))
    }

    fn task() -> windows::core::Result<windows::ApplicationModel::StartupTask> {
        windows::ApplicationModel::StartupTask::GetAsync(&windows::core::HSTRING::from(TASK_ID))?.join()
    }
}

#[cfg(windows)]
impl Task for WindowsTask {
    fn state(&self) -> Result<TaskState, String> {
        Self::on_mta(|| Ok(TaskState::from_raw(Self::task()?.State()?.0)))
    }

    fn request_enable(&self) -> Result<TaskState, String> {
        Self::on_mta(|| Ok(TaskState::from_raw(Self::task()?.RequestEnableAsync()?.join()?.0)))
    }

    fn disable(&self) -> Result<(), String> {
        Self::on_mta(|| Self::task()?.Disable())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    struct FakeTask {
        state: RefCell<TaskState>,
        /// What `request_enable` leaves (Windows may refuse).
        after_enable: TaskState,
        calls: RefCell<Vec<&'static str>>,
    }

    impl FakeTask {
        fn new(state: TaskState) -> FakeTask {
            FakeTask { state: RefCell::new(state), after_enable: TaskState::Enabled, calls: RefCell::new(vec![]) }
        }
    }

    impl Task for FakeTask {
        fn state(&self) -> Result<TaskState, String> {
            Ok(*self.state.borrow())
        }
        fn request_enable(&self) -> Result<TaskState, String> {
            self.calls.borrow_mut().push("enable");
            *self.state.borrow_mut() = self.after_enable;
            Ok(self.after_enable)
        }
        fn disable(&self) -> Result<(), String> {
            self.calls.borrow_mut().push("disable");
            *self.state.borrow_mut() = TaskState::Disabled;
            Ok(())
        }
    }

    #[test]
    fn maps_windows_raw_states() {
        assert_eq!(TaskState::from_raw(0), TaskState::Disabled);
        assert_eq!(TaskState::from_raw(1), TaskState::DisabledByUser);
        assert_eq!(TaskState::from_raw(2), TaskState::Enabled);
        assert_eq!(TaskState::from_raw(3), TaskState::DisabledByPolicy);
        assert_eq!(TaskState::from_raw(4), TaskState::EnabledByPolicy);
    }

    #[test]
    fn a_fresh_install_enables_its_task() {
        let task = FakeTask::new(TaskState::Disabled);
        assert_eq!(apply(&task, true), Ok(TaskState::Enabled));
        assert_eq!(*task.calls.borrow(), vec!["enable"]);
    }

    #[test]
    fn unticking_disables_and_ticking_enables_again() {
        let task = FakeTask::new(TaskState::Enabled);
        assert_eq!(apply(&task, false), Ok(TaskState::Disabled));
        assert_eq!(apply(&task, true), Ok(TaskState::Enabled));
        assert_eq!(*task.calls.borrow(), vec!["disable", "enable"]);
    }

    #[test]
    fn already_as_wanted_changes_nothing() {
        for (state, wanted) in [(TaskState::Enabled, true), (TaskState::Disabled, false), (TaskState::DisabledByUser, false)] {
            let task = FakeTask::new(state);
            assert_eq!(apply(&task, wanted), Ok(state));
            assert!(task.calls.borrow().is_empty());
        }
    }

    #[test]
    fn turned_off_by_the_user_in_windows_cannot_be_turned_on_by_the_app() {
        let task = FakeTask::new(TaskState::DisabledByUser);
        let error = apply(&task, true).unwrap_err();
        assert!(error.contains("Settings > Apps > Startup"));
        assert!(task.calls.borrow().is_empty());
        assert_eq!(TaskState::DisabledByUser.block(), Some(Block::User));
    }

    #[test]
    fn policy_wins_either_way() {
        let off = FakeTask::new(TaskState::DisabledByPolicy);
        assert!(apply(&off, true).unwrap_err().contains("policy"));
        let on = FakeTask::new(TaskState::EnabledByPolicy);
        assert!(apply(&on, false).unwrap_err().contains("policy"));
        assert!(TaskState::EnabledByPolicy.starts_at_sign_in());
        assert_eq!(TaskState::EnabledByPolicy.block(), Some(Block::Policy));
    }

    #[test]
    fn windows_refusing_the_enable_request_is_reported() {
        let mut task = FakeTask::new(TaskState::Disabled);
        task.after_enable = TaskState::DisabledByUser;
        assert!(apply(&task, true).unwrap_err().contains("Settings > Apps > Startup"));
    }
}
