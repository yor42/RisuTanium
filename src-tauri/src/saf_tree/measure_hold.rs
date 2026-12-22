//! The measurement hook that holds the next folder write at a named phase
//! (`saf_measure_hold_write`, measurement builds on Android only).
//!
//! `before-open` sleeps just before the file is opened for writing; `after-half` writes
//! the first half of the body and sleeps before the second half. The hold is taken by the
//! next write only (a model write or an Undo restore), so a device run can kill or reload
//! the app, or revoke the grant, inside a known window. Nothing else reads it.

// The command is registered on Android only; the host builds compile it for the check.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use std::sync::Mutex;
use std::time::Duration;

/// The longest hold a run may ask for.
const MAX_HOLD_MS: u64 = 120_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Phase {
    BeforeOpen,
    AfterHalf,
}

static HOLD: Mutex<Option<(Phase, Duration)>> = Mutex::new(None);

/// The pause the next write owes at `phase`; it is taken, so only one write holds.
pub(crate) fn take(phase: Phase) -> Option<Duration> {
    let mut slot = HOLD.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    match *slot {
        Some((armed, pause)) if armed == phase => {
            *slot = None;
            Some(pause)
        }
        _ => None,
    }
}

fn arm(phase: &str, ms: u64) -> Result<(), String> {
    let phase = match phase {
        "before-open" => Phase::BeforeOpen,
        "after-half" => Phase::AfterHalf,
        _ => return Err("invalid".to_owned()),
    };
    let pause = Duration::from_millis(ms.min(MAX_HOLD_MS));
    *HOLD.lock().unwrap_or_else(|poisoned| poisoned.into_inner()) = Some((phase, pause));
    Ok(())
}

/// `saf_measure_hold_write({phase, ms})`: arms the hold for the next write.
#[tauri::command]
pub fn saf_measure_hold_write(phase: String, ms: u64) -> Result<(), String> {
    arm(&phase, ms)
}
