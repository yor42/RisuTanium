//! The measurement hook that revokes a folder's grant while a read runs
//! (`saf_measure_release`, measurement builds on Android only).
//!
//! It takes only the canon of a folder the page already holds, releases the persisted
//! tree grants of that folder's identity and leaves the store row alone, so a device run
//! can observe a grant lost in the middle of a call. A canon with no honoured row releases
//! nothing. This is the one measure-only exception to the rule that only the authority's
//! own paths release a grant, and it is registered only under the measure feature.

// The command is registered on Android only; the host builds compile it for the check.
#![cfg_attr(not(target_os = "android"), allow(dead_code))]

use serde::Serialize;
use tauri::{AppHandle, Runtime};

use super::plugin;

#[derive(Serialize)]
pub(crate) struct Released {
    /// The persisted tree-form grants held after the release.
    grants: u32,
}

/// `saf_measure_release`: releases the grants of the folder `canon` names.
#[tauri::command]
pub async fn saf_measure_release<R: Runtime>(app: AppHandle<R>, canon: String) -> Result<Released, String> {
    plugin::measure_release(app, canon)
        .await
        .map(|grants| Released { grants })
        .map_err(|code| code.as_str().to_owned())
}
