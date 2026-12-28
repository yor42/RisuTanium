//! The Android document-tree store (#1920, S1a): the store codec, the tree key, the
//! document-URI builder, the authority and the seam to the Kotlin plugin. Only `plugin`
//! talks to the plugin, and it implements the `tree_io` traits the rest is written against.
//!
//! - `store`: `<noBackupFilesDir>/.folder-roots.saf.json`, strict and keep-unreadable.
//! - `key`: the opaque `saf:<hex>` key of a tree, frozen by golden vectors.
//! - `uri`: the one place a document URI is built, with Android's own encoding.
//! - `folder_fs`: the Android folder reads, `walk.rs` over a tree, checked before and after.
//! - `folder_write`: the Android folder writes over a tree: the phases of a write, the verb
//!   wrapper that keeps an unknown outcome from becoming a code, and the five operations.
//! - `measure_hold` (measurement builds): holds the next write at a named phase.
//! - `measure_release` (measurement builds): releases a folder's persisted grants on demand.
//! - `tree_io`: the read verbs of a granted tree (`TreeIo`) and the Kotlin error map.
//! - `refuse`: the pure refusals of a picked tree, run before anything is taken.
//! - `authority`: pick, forget, retain, forget_all, sweep, check and the sync folder's pick,
//!   forget and tree lookup under one lock.
//! - `tree_write`: the write verbs of a tree over the transport, and the one rule that
//!   settles a mutating call that did not succeed.
//! - `selftest` (measurement builds): the write verbs run on a scratch tree, with a pure verdict.
//! - `wire`: the arguments and reply decoders of the Kotlin plugin, with no Tauri type.
//! - `plugin`: the transport, the `tree_io` implementations over it and the `saf-tree`
//!   Tauri plugin; the only module that names a Tauri type.

// Part of this module serves later stages (the read verbs, the write half) and has no
// non-test caller yet.
#![cfg_attr(not(test), allow(dead_code))]

pub(crate) mod authority;
pub(crate) mod folder_fs;
pub(crate) mod folder_write;
pub(crate) mod key;
#[cfg(feature = "measure")]
pub(crate) mod measure_hold;
#[cfg(feature = "measure")]
pub(crate) mod measure_release;
pub(crate) mod plugin;
pub(crate) mod refuse;
#[cfg(feature = "measure")]
pub(crate) mod selftest;
pub(crate) mod store;
pub(crate) mod tree_io;
pub(crate) mod tree_write;
pub(crate) mod uri;
pub(crate) mod wire;

#[cfg(test)]
mod fake;
#[cfg(test)]
mod fake_provider;
#[cfg(test)]
mod tests;
#[cfg(test)]
mod tests_authority;
#[cfg(test)]
mod tests_folder_write;
#[cfg(test)]
mod tests_plugin;
#[cfg(test)]
mod tests_read;
#[cfg(test)]
mod tests_refuse;
#[cfg(test)]
mod tests_strict;
#[cfg(test)]
mod tests_write;

/// The only authority whose trees are honoured: the device's own storage provider.
pub(crate) const EXTERNAL_STORAGE_AUTHORITY: &str = "com.android.externalstorage.documents";

/// The `use` of a workspace-folder row. Rows of any other `use` are kept unchanged and
/// never honoured as a workspace folder.
pub(crate) const USE_FOLDER: &str = "folder";

/// The `use` of the row of the sync folder. A store holds more than one while a pick is
/// under way, and after a pick that was stopped or could not remove the older row.
pub(crate) const USE_SYNC: &str = "sync";
