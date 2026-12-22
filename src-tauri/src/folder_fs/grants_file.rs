//! The grants file (D1-1b): `<app_local_data_dir>/.folder-roots.grants.json`, the
//! saved half of the grant registry. Only `remembered` grants of an assistant are
//! written; Session and Once grants, runs, handles, claims, budgets and revisions never
//! reach it.
//!
//! ```text
//! {"v":2,"grants":[{"id":"<32 hex>","subject":{"kind":"assistant","id":"<1..128 bytes>"},
//!   "canon":"<path>","ident":{"vol":"<16 hex>","file":"<32 hex>"|null}|null,
//!   "rights":["read",...],"at":<unix ms>,"auto":{"create":<1..=50>},
//!   "name":"<1..128 bytes>","always":{"changes":true,"delete":"<32 hex>"}}]}
//! ```
//!
//! Version 2 adds the optional `name` (only ever the user's edited text) and `always`
//! (`changes`: always allow changes; `delete`: the epoch of the delete that is always
//! allowed). Both keys are absent when unset; a `null` is refused, an `always` holds at
//! least one slot, and a slot needs its right (`changes`: Create, Modify or Move;
//! `delete`: Delete). A version 1 file is read as it is and may carry neither key; the
//! next write stores it as version 2.
//!
//! The file is strict: an unknown key at any level, a missing `ident` or `file` key
//! (only `null` is an absent value), another version, a duplicate id, a malformed or
//! upper-case hex id, an unknown kind or right, rights that break D-07 and an `auto`
//! outside its range, with another key or on a row without the Create right make the
//! whole file unreadable. An unreadable or newer file is honoured for nothing and kept
//! byte for byte; only `revoke_all` (and its retry at exit) replaces it.
//!
//! `auto` is stored and written back unchanged; nothing in this build honours it and
//! no command sets it. A row whose `ident` is `null` is loaded, never honoured and
//! written back as it was read: a build does not originate one (every grant it
//! creates has a volume), but dropping a row it merely met would revoke it silently.
//!
//! On Windows the process holds the file from before the first webview exists until the
//! exit hook (`store_plugin`), through `HeldStore`. A failed write is retried once at
//! exit: `Pending::Rewrite` rewrites the memory set, `Pending::Clear` (a failed
//! `revoke_all`) replaces the file with the memory set even over an unreadable file.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Deserializer, Serialize};

use super::grants::{
    is_id, lock_grants, valid_name, Always, Duration, Grant, GrantState, GrantsLock, Right, Rights, Subject, SubjectArg,
    SubjectKind,
};
use super::held_file::{HeldStore, StoreState, TempNames};
use super::ident::{file_hex, parse_file, parse_vol, vol_hex, DirIdent};
use super::{Code, FResult};
use crate::durable_write::FileOps;

pub(crate) const GRANTS_FILE_NAME: &str = ".folder-roots.grants.json";
pub(crate) const GRANTS_TEMP_PREFIX: &str = ".folder-roots-grants-";
pub(crate) const GRANTS_TEMPS: TempNames = TempNames::new(GRANTS_TEMP_PREFIX);
/// The bytes of a file with no grants: the creation at start and the `revoke_all`
/// replacement. Equal to `encode` of an empty set.
pub(crate) const EMPTY_V2: &[u8] = br#"{"v":2,"grants":[]}"#;

/// Frozen by grants file v1 (MC-12940). Never lower it without a version change: a
/// lower value makes existing files unreadable (B14). A higher value makes files this
/// build writes unreadable to older v1 builds.
pub(crate) const AUTO_CREATE_MAX: u32 = 50;
const _: () = assert!(AUTO_CREATE_MAX >= 50);

pub(crate) fn grants_file_path(app_local_data_dir: &Path) -> PathBuf {
    app_local_data_dir.join(GRANTS_FILE_NAME)
}

/// The per-grant allowance of `auto`: the automatic creates a run's handle of the grant
/// may make, armed at `run_open`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Auto {
    pub(crate) create: u32,
}

// ---------------------------------------------------------------------------
// The codec
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct FileIn {
    #[allow(dead_code)] // checked through the raw value before this parse
    v: u8,
    grants: Vec<RowIn>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct RowIn {
    id: String,
    subject: SubjectIn,
    canon: String,
    #[serde(deserialize_with = "Option::deserialize")]
    ident: Option<IdentIn>,
    rights: Vec<String>,
    at: u64,
    #[serde(default)]
    auto: Option<AutoIn>,
    #[serde(default, deserialize_with = "present")]
    name: Option<String>,
    #[serde(default, deserialize_with = "present")]
    always: Option<AlwaysIn>,
}

/// The frozen v2 null rule: an absent key is `None` (through `default`), a present key
/// must hold a value, so `null` makes the whole file unreadable. Plain `default` would
/// read `null` as absent.
fn present<'de, D: Deserializer<'de>, T: Deserialize<'de>>(deserializer: D) -> Result<Option<T>, D::Error> {
    T::deserialize(deserializer).map(Some)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AlwaysIn {
    #[serde(default, deserialize_with = "present")]
    changes: Option<bool>,
    #[serde(default, deserialize_with = "present")]
    delete: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct SubjectIn {
    kind: String,
    id: String,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct IdentIn {
    vol: String,
    #[serde(deserialize_with = "Option::deserialize")]
    file: Option<String>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct AutoIn {
    create: u64,
}

#[derive(Serialize)]
struct FileOut<'a> {
    v: u8,
    grants: Vec<RowOut<'a>>,
}

#[derive(Serialize)]
struct RowOut<'a> {
    id: &'a str,
    subject: SubjectOut<'a>,
    canon: &'a str,
    ident: Option<IdentOut>,
    rights: Vec<&'static str>,
    at: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    auto: Option<Auto>,
    #[serde(skip_serializing_if = "Option::is_none")]
    name: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    always: Option<AlwaysOut<'a>>,
}

#[derive(Serialize)]
struct AlwaysOut<'a> {
    #[serde(skip_serializing_if = "is_false")]
    changes: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    delete: Option<&'a str>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

#[derive(Serialize)]
struct SubjectOut<'a> {
    kind: &'static str,
    id: &'a str,
}

#[derive(Serialize)]
struct IdentOut {
    vol: String,
    file: Option<String>,
}

/// The grants of a v1 or v2 file, every one `remembered` and `unchecked`; `None` when
/// the file is unreadable for any reason (the whole file is then honoured for nothing).
/// A v1 file with a `name` or `always` key is unreadable: those keys belong to v2.
pub(crate) fn decode(bytes: &[u8]) -> Option<Vec<Grant>> {
    let value: serde_json::Value = serde_json::from_slice(bytes).ok()?;
    let version = value.get("v")?.as_u64()?;
    if version != 1 && version != 2 {
        return None;
    }
    if version == 1 {
        let rows = value.get("grants")?.as_array()?;
        if rows.iter().any(|row| row.get("name").is_some() || row.get("always").is_some()) {
            return None;
        }
    }
    let file: FileIn = serde_json::from_value(value).ok()?;
    let mut seen = BTreeSet::new();
    let mut grants = Vec::with_capacity(file.grants.len());
    for row in file.grants {
        if !is_id(&row.id) || !seen.insert(row.id.clone()) || row.canon.is_empty() {
            return None;
        }
        let subject = Subject::parse(&SubjectArg { kind: row.subject.kind, id: row.subject.id }).ok()?;
        if subject.kind != SubjectKind::Assistant {
            return None;
        }
        let rights = Rights::parse(&row.rights).ok()?;
        let ident = match row.ident {
            None => None,
            Some(ident) => {
                let file = match ident.file {
                    None => None,
                    Some(text) => Some(parse_file(&text)?),
                };
                Some(DirIdent { vol: parse_vol(&ident.vol)?, file })
            }
        };
        let auto = match row.auto {
            None => None,
            Some(auto) => {
                if auto.create == 0 || auto.create > u64::from(AUTO_CREATE_MAX) || !rights.has(super::grants::Right::Create) {
                    return None;
                }
                Some(Auto { create: auto.create as u32 })
            }
        };
        if row.name.as_deref().is_some_and(|name| !valid_name(name)) {
            return None;
        }
        let always = match row.always {
            None => Always::default(),
            Some(always) => {
                let changes = match always.changes {
                    None => false,
                    Some(true) => true,
                    Some(false) => return None,
                };
                if changes && !(rights.has(Right::Create) || rights.has(Right::Modify) || rights.has(Right::Move)) {
                    return None;
                }
                if let Some(epoch) = &always.delete {
                    if !is_id(epoch) || !rights.has(Right::Delete) {
                        return None;
                    }
                }
                if !changes && always.delete.is_none() {
                    return None;
                }
                Always { changes, delete: always.delete }
            }
        };
        grants.push(Grant {
            id: row.id,
            subject,
            canon: row.canon,
            rights,
            duration: Duration::Remembered,
            at: row.at,
            rev: 1,
            state: GrantState::Unchecked,
            ident,
            chain: None,
            auto,
            name: row.name,
            always,
        });
    }
    Some(grants)
}

/// The file bytes of the remembered grants among `grants`, in id order.
pub(crate) fn encode<'a>(grants: impl IntoIterator<Item = &'a Grant>) -> Vec<u8> {
    let mut kept: Vec<&Grant> = grants
        .into_iter()
        .filter(|grant| matches!(grant.duration, Duration::Remembered) && grant.subject.kind == SubjectKind::Assistant)
        .collect();
    kept.sort_by(|a, b| a.id.cmp(&b.id));
    let rows = kept
        .into_iter()
        .map(|grant| RowOut {
            id: &grant.id,
            subject: SubjectOut { kind: "assistant", id: &grant.subject.id },
            canon: &grant.canon,
            ident: grant
                .ident
                .map(|ident| IdentOut { vol: vol_hex(ident.vol), file: ident.file.map(file_hex) }),
            rights: grant.rights.names(),
            at: grant.at,
            auto: grant.auto,
            name: grant.name.as_deref(),
            always: (!grant.always.is_empty())
                .then(|| AlwaysOut { changes: grant.always.changes, delete: grant.always.delete.as_deref() }),
        })
        .collect();
    serde_json::to_vec(&FileOut { v: 2, grants: rows }).unwrap_or_else(|_| EMPTY_V2.to_vec())
}

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

/// A write still owed at exit.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Pending {
    No,
    /// A failed persist: the memory set is rewritten.
    Rewrite,
    /// A failed `revoke_all`: the file is replaced by the memory set, over an
    /// unreadable file too.
    Clear,
}

/// The grants file and its owed write. Every method runs under `GrantsLock` (it is a
/// field of the registry) except `install`'s open, which runs before it.
#[derive(Debug)]
pub(crate) struct GrantsStore {
    file: HeldStore,
    pending: Pending,
}

impl Default for GrantsStore {
    fn default() -> GrantsStore {
        GrantsStore::unopened()
    }
}

impl GrantsStore {
    /// `NotHeld`: nothing is read or written until `install` runs.
    pub(crate) fn unopened() -> GrantsStore {
        GrantsStore { file: HeldStore::unopened(GRANTS_TEMPS, "grants"), pending: Pending::No }
    }

    /// Whether a Remember may be persisted now.
    pub(crate) fn writable(&self) -> bool {
        matches!(self.file.state(), StoreState::Loaded | StoreState::Missing)
    }

    #[cfg(test)]
    pub(crate) fn pending(&self) -> Pending {
        self.pending
    }

    /// The file's bytes as the tests read them (through the hold on Windows).
    #[cfg(test)]
    pub(crate) fn read_back(&self) -> Option<Vec<u8>> {
        self.file.read_back()
    }

    /// Writes the remembered grants among `grants`. A refused or failed write leaves a
    /// rewrite owed at exit (unless a clear is already owed); the caller keeps its
    /// memory as it is.
    pub(crate) fn persist<'a, O: FileOps>(&mut self, grants: impl IntoIterator<Item = &'a Grant>, ops: &O) -> bool {
        let bytes = encode(grants);
        if self.file.write(&bytes, ops, false) {
            self.pending = Pending::No;
            true
        } else {
            if self.pending != Pending::Clear {
                self.pending = Pending::Rewrite;
            }
            false
        }
    }

    /// Replaces the file, an unreadable or newer one included, with an empty v2.
    /// `NotHeld` or a failed write owes the clear at exit and answers `io`.
    pub(crate) fn clear<O: FileOps>(&mut self, ops: &O) -> FResult<()> {
        if self.file.write(EMPTY_V2, ops, true) {
            self.pending = Pending::No;
            Ok(())
        } else {
            self.pending = Pending::Clear;
            Err(Code::Io)
        }
    }

    /// The `store` word of `folder_grants_list`.
    pub(crate) fn label(&self) -> &'static str {
        match self.file.state() {
            StoreState::Loaded => "loaded",
            StoreState::Missing => "missing",
            StoreState::Unreadable => "unreadable",
            StoreState::NotHeld => "not-held",
        }
    }
}

/// Opens the file and decodes it outside every lock, then installs the store and the
/// loaded grants under `GrantsLock` alone. On Windows a missing file is created here,
/// during plugin setup before any webview exists, so no command can race it.
#[cfg_attr(not(any(desktop, test)), allow(dead_code))] // the plugin exists on desktop only
pub(crate) fn install<O: FileOps>(lock: &GrantsLock, path: &Path, ops: &O) {
    let (mut file, bytes) = HeldStore::open(path, GRANTS_TEMPS, "grants", EMPTY_V2, ops);
    let loaded = match bytes {
        Some(bytes) => match decode(&bytes) {
            Some(grants) => grants,
            None => {
                file.mark_unreadable();
                Vec::new()
            }
        },
        None => Vec::new(),
    };
    let mut registry = lock_grants(lock);
    registry.store = GrantsStore { file, pending: Pending::No };
    for grant in loaded {
        registry.grants.insert(grant.id.clone(), grant);
    }
}

/// The exit attempt, under `GrantsLock` alone: the owed write, then the release of
/// the hold. This is the one grants-file write outside `with_both` after start-up (the
/// start-up creation in `install` runs before any webview); the roots lock is not taken
/// because the exit hook must not wait on a command.
#[cfg_attr(not(any(desktop, test)), allow(dead_code))] // the exit hook exists on desktop only
pub(crate) fn exit_attempt<O: FileOps>(lock: &GrantsLock, ops: &O) {
    let mut guard = lock_grants(lock);
    let registry = &mut *guard;
    match registry.store.pending {
        Pending::No => {}
        Pending::Rewrite => {
            if !registry.store.persist(registry.grants.values(), ops) {
                eprintln!("the grants file rewrite owed at exit failed");
            }
        }
        Pending::Clear => {
            let bytes = encode(registry.grants.values());
            if registry.store.file.write(&bytes, ops, true) {
                registry.store.pending = Pending::No;
            } else {
                eprintln!("the grants file clear owed at exit failed");
            }
        }
    }
    registry.store.file.release_for_exit();
}

/// The plugin whose setup opens the file: on Windows it takes the hold, so the file
/// is held before the page can reach it. It has no commands. The setup always
/// succeeds: a failed path resolution leaves the store unopened and logs the code
/// only.
#[cfg(desktop)]
pub(crate) fn store_plugin<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    use tauri::Manager;

    tauri::plugin::Builder::<R>::new("risu-grants-hold")
        .setup(|app, _api| {
            let Some(state) = app.try_state::<GrantsLock>() else {
                eprintln!("the grants state is not managed; the grants file is not opened");
                return Ok(());
            };
            match super::commands::grants_path(app.path()) {
                Ok(path) => {
                    install(&state, &path, &crate::durable_write::RealOps);
                    let label = lock_grants(&state).store.label();
                    if label == "not-held" || label == "unreadable" {
                        eprintln!("the grants file is {label}; remembered grants are not honoured this session");
                    }
                }
                Err(code) => eprintln!("the grants path did not resolve at start: {}", code.as_str()),
            }
            Ok(())
        })
        .build()
}
