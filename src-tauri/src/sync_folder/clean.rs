//! The confirmed clean-up of the sync folder (#410): a list of the damaged and unused files, and
//! the deletes and moves of what the user chose from it.
//!
//! Both commands take a view with every index read from disk and pass it through the same take as
//! the sweep. They give nothing and keep the run's `bad` and `seen`, so the only change they can
//! make to the record is that ages go. Neither needs a verified push, and both run while a pull, a
//! recorded choice or an open question stands.
//!
//! The page's list is never trusted: `run_apply` builds the list again and acts on an item only
//! when its kind, name and size stand in the new list exactly once. A damaged root or index is
//! moved aside and never deleted, and it is read once more directly before the move.

use std::collections::{BTreeMap, BTreeSet};

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::base::{BaseFile, BaseState};
use super::envelope::ObjKeys;
use super::gc::{self, Answer, Gap, Look, Looked, NamedSync, Skip, Waiting};
use super::pack::{classify_pair, Pair};
use super::push::{check_root_body, BodyCheck};
use super::removed::{Removed, BY_CLEAN};
use super::session::{Lease, SessionCode, SessionState};
use super::sink::{
    Deleted, EntryKind, Id26, ObjName, OwnDir, SetAside, SinkCode, SinkError, StrayRef, SyncSink,
};
use super::view::{now_ms, open_root, RootState, ViewData};
use crate::durable_write::FileOps;

/// The length of an id, as a name may hold one.
const ID_TEXT_LEN: usize = 26;

/// One file, or one pack pair, the user may choose.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Item {
    /// `root`, `index`, `pack`, `half`, `temp` or `stray`.
    pub(crate) kind: &'static str,
    /// The file name without a path; for a pair the `.rtp`.
    pub(crate) name: String,
    /// The size of the file, for a pair of its first file.
    pub(crate) size: u64,
    /// The bytes of every file of the item.
    pub(crate) bytes: u64,
    pub(crate) first_seen: u64,
    /// For a root: `bytes` when it does not open, `body` when this build refuses what is in it.
    pub(crate) why: Option<&'static str>,
}

/// A copy of a root that is not here: it is never offered.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Held {
    pub(crate) name: String,
    pub(crate) size: u64,
}

/// What the clean-up would do. `stop` without items and with no `waiting` is a stop for
/// everything; `stop` beside items closes only the deletes.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ListReply {
    pub(crate) stop: Option<&'static str>,
    pub(crate) by: Option<NamedSync>,
    pub(crate) items: Vec<Item>,
    pub(crate) held: Vec<Held>,
    pub(crate) waiting: Option<Waiting>,
    pub(crate) gaps: Vec<Gap>,
}

/// An item the user chose. Every other member the page sends back is ignored.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub(crate) struct Chosen {
    pub(crate) kind: String,
    pub(crate) name: String,
    pub(crate) size: u64,
}

#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ApplyReply {
    pub(crate) stop: Option<&'static str>,
    pub(crate) by: Option<NamedSync>,
    pub(crate) moved: u64,
    pub(crate) deleted: u64,
    pub(crate) failed: u64,
    /// Chosen items that were not done because they are no longer what was shown.
    pub(crate) skipped: u64,
    pub(crate) freed_bytes: u64,
    /// Whether the local list took a line for every delete and move, or none was needed.
    pub(crate) logged: bool,
}

/// How an item is done.
enum Act {
    Root(Id26),
    Index { pack: Id26, rtp: Option<u64> },
    Stray(StrayRef),
    Files(Vec<(ObjName, u64)>),
}

/// An item with its place in the order of the apply: moves, strays, halves and temps, packs.
struct Found {
    order: u8,
    item: Item,
    act: Act,
}

struct Listed {
    reply: ListReply,
    /// In apply order, `reply.items` in the same order.
    found: Vec<Found>,
}

impl Listed {
    fn stopped(stop: &'static str) -> Listed {
        Listed { reply: ListReply { stop: Some(stop), ..ListReply::default() }, found: Vec::new() }
    }
}

/// Why nothing is offered, moved or deleted: a newer format, a record write that failed, or a
/// view that would not count.
fn stop_for_all(look: &Look, failed: bool) -> Option<&'static str> {
    if look.newer() {
        return Some("newer");
    }
    if failed {
        return Some("io");
    }
    match look.answer {
        Answer::Drop => Some("delete-rules"),
        Answer::Skip(Skip::Io) => Some("io"),
        Answer::Skip(Skip::Vanished) => Some("vanished"),
        Answer::Skip(Skip::Clock) => Some("clock"),
        Answer::Skip(Skip::NoHead) => Some("no-head"),
        Answer::Count { gap: true, .. } => Some("absence"),
        Answer::Count { .. } => None,
    }
}

/// Whether a name in `snapshots/` holds, in any case, the id of a root that is neither here and
/// readable nor named by a readable root. It may be the only copy of that root.
fn names_absent_root(view: &ViewData, stray: &StrayRef) -> bool {
    let name = stray.name_lossy.to_ascii_lowercase();
    name.as_bytes()
        .windows(ID_TEXT_LEN)
        .filter_map(|part| std::str::from_utf8(part).ok().and_then(Id26::parse))
        .any(|id| !gc::head_named(view, id.as_str()))
}

/// The items and the held strays of a look that nothing stops for all.
fn offer(view: &ViewData, look: &Look, file: &BaseFile, now: u64) -> Listed {
    let closed = gc::gate(view, look);
    let missing = look.missing();
    let mut kept = gc::recorded_roots(file);
    kept.extend(file.base.as_ref().map(|base| base.snap_id.clone()));
    let pending: BTreeSet<&str> = file.pending.iter().flat_map(|pending| pending.packs.iter()).map(String::as_str).collect();
    let held: Vec<&StrayRef> = view
        .strays
        .iter()
        .filter(|stray| stray.kind == EntryKind::File && stray.dir == OwnDir::Snapshots && names_absent_root(view, stray))
        .collect();
    let strays: BTreeMap<String, &StrayRef> = view.strays.iter().map(|stray| (gc::stray_key(stray), stray)).collect();

    let mut found: Vec<Found> = Vec::new();
    let mut waiting = Waiting::default();
    for (key, candidate) in &look.facts.candidates {
        let Some(size) = candidate.sizes[0].or(candidate.sizes[1]) else {
            continue;
        };
        let bytes: u64 = candidate.sizes.iter().flatten().sum();
        let (kind, name, why, order, act, open) = if let Some(snap) = key.strip_prefix("rts:").and_then(Id26::parse) {
            if kept.contains(snap.as_str()) {
                continue;
            }
            let why = if view.rejected.contains(&snap) { "body" } else { "bytes" };
            ("root", ObjName::Root(snap.clone()).file_name(), Some(why), 0u8, Act::Root(snap), true)
        } else if let Some(pack) = key.strip_prefix("rti:").and_then(Id26::parse) {
            if pending.contains(pack.as_str()) {
                continue;
            }
            let rtp = view.pairs.get(&pack).and_then(|pair| pair.0);
            ("index", ObjName::PackIndex(pack.clone()).file_name(), None, 0u8, Act::Index { pack, rtp }, true)
        } else if key.starts_with("stray:") {
            let Some(stray) = strays.get(key).copied() else {
                continue;
            };
            if held.iter().any(|other| other.dir == stray.dir && other.name == stray.name) {
                continue;
            }
            let open = closed.is_none() && !missing;
            ("stray", stray.name_lossy.clone(), None, 1u8, Act::Stray(stray.clone()), open)
        } else {
            let files = gc::files_of(key, candidate.sizes);
            // The index stands first, so the last file is the `.rtp` when there is one.
            let Some(name) = files.last().map(|(name, _)| name.file_name()) else {
                continue;
            };
            let whole = candidate.whole;
            let kind = if key.starts_with("tmp:") {
                "temp"
            } else if whole {
                "pack"
            } else {
                "half"
            };
            let used = whole && look.facts.live_packs.contains(key);
            // A missing object may lie in a half file, never in a pack that nothing uses.
            let open = closed.is_none() && !used && (whole || !missing);
            (kind, name, None, if whole { 3u8 } else { 2u8 }, Act::Files(files), open)
        };
        let Some(entry) = look.ages.entries.get(key) else {
            continue;
        };
        if open && gc::is_due(entry, candidate.sizes, now) {
            let item = Item { kind, name, size, bytes, first_seen: entry.first_seen, why };
            found.push(Found { order, item, act });
        } else {
            waiting.count += 1;
            waiting.bytes += bytes;
        }
    }
    found.sort_by_key(|found| found.order);
    let reply = ListReply {
        stop: closed,
        by: gc::named_by(view, closed),
        items: found.iter().map(|found| found.item.clone()).collect(),
        held: held.iter().map(|stray| Held { name: stray.name_lossy.clone(), size: stray.size }).collect(),
        waiting: Some(waiting),
        gaps: look.gaps(view),
    };
    Listed { reply, found }
}

/// A new view, the take, and the list. It offers nothing once nothing could be stored.
fn list_anew<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now: u64) -> Result<Listed, SessionCode> {
    lease.checkpoint()?;
    if lease.session().writes_stopped() {
        return Ok(Listed::stopped("io"));
    }
    // The walk must know the places that failed before.
    lease.session_mut().load_view_state(ops);
    let view = match gc::fresh_view(lease) {
        Ok(view) => view,
        Err(SessionCode::Io) => return Ok(Listed::stopped("io")),
        Err(code) => return Err(code),
    };
    let look = match gc::look_only(lease, ops, &view, now)? {
        Looked::Walked(look) => look,
        Looked::Newer => {
            lease.session_mut().stop_writes();
            return Ok(Listed::stopped("newer"));
        }
        Looked::SetUpTwice => {
            lease.session_mut().stop_writes();
            return Ok(Listed::stopped("set-up-twice"));
        }
    };
    let file = match lease.session_mut().load_base(ops) {
        BaseState::Ok(file) => file.clone(),
        _ => return Ok(Listed::stopped("record")),
    };
    let failed = look.failed || lease.session().store().write_failed();
    if let Some(stop) = stop_for_all(&look, failed) {
        let mut listed = Listed::stopped(stop);
        listed.reply.by = gc::named_by(&view, Some(stop));
        listed.reply.gaps = look.gaps(&view);
        return Ok(listed);
    }
    Ok(offer(&view, &look, &file, now))
}

pub(crate) fn run_list<O: FileOps>(lease: &mut Lease<'_>, ops: &O, now: u64) -> Result<ListReply, SessionCode> {
    Ok(list_anew(lease, ops, now)?.reply)
}

/// Whether the root still does not open, or is still refused, at the size it was listed with. A
/// file that left answers false, and `set_aside` leaves one that changed its length.
fn still_damaged_root<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    folder: &Id26,
    snap: &Id26,
    size: u64,
) -> Result<bool, SinkError> {
    Ok(match open_root(sink, keys, snap, size)? {
        Some(RootState::Damaged(_)) => true,
        Some(RootState::Ok(plain)) => check_root_body(&plain, Some((snap, folder))) == BodyCheck::Rejected,
        Some(RootState::Newer(_)) | None => false,
    })
}

/// The same for an index beside its `.rtp`.
fn still_damaged_index<S: SyncSink>(
    sink: &S,
    keys: &ObjKeys,
    pack: &Id26,
    rtp: Option<u64>,
    size: u64,
) -> Result<bool, SinkError> {
    match classify_pair(sink, keys, pack, rtp, Some(size)) {
        Ok(Pair::Damaged(_)) => Ok(true),
        Ok(_) => Ok(false),
        Err(e) if matches!(e.code(), SinkCode::NotFound | SinkCode::PastEof) => Ok(false),
        Err(e) => Err(e),
    }
}

/// Moves one file aside when the read just made still finds it damaged.
fn move_aside<S: SyncSink, O: FileOps>(
    sink: &S,
    still: Result<bool, SinkError>,
    name: &ObjName,
    kind: &str,
    size: u64,
    reply: &mut ApplyReply,
    removed: &mut Removed<'_, O>,
) {
    match still {
        Ok(true) => match sink.set_aside(name, size) {
            Ok(SetAside::Moved) => {
                reply.moved += 1;
                removed.note("move", kind, Some(&name.file_name()), size);
            }
            Ok(SetAside::Absent | SetAside::SizeChanged) => reply.skipped += 1,
            Err(_) => reply.failed += 1,
        },
        Ok(false) => reply.skipped += 1,
        Err(_) => reply.failed += 1,
    }
}

/// Lists anew and does what of `chosen` is still in the list, in the order of `Found`.
pub(crate) fn run_apply<O: FileOps>(
    lease: &mut Lease<'_>,
    ops: &O,
    chosen: &[Chosen],
    now: u64,
) -> Result<ApplyReply, SessionCode> {
    // Old files stay for a PC to remove: nothing is listed, moved or deleted. The list stays readable.
    if lease.session().sink().leaves_old_files_to_pcs() {
        lease.checkpoint()?;
        return Ok(ApplyReply { stop: Some("phone"), logged: true, ..ApplyReply::default() });
    }
    let Listed { reply: listed, found } = list_anew(lease, ops, now)?;
    let mut reply = ApplyReply { stop: listed.stop, by: listed.by, logged: true, ..ApplyReply::default() };
    let wanted: BTreeSet<(&str, &str, u64)> =
        chosen.iter().map(|item| (item.kind.as_str(), item.name.as_str(), item.size)).collect();
    let mut picked = vec![false; found.len()];
    for (kind, name, size) in wanted {
        let mut same = found
            .iter()
            .enumerate()
            .filter(|(_, found)| found.item.kind == kind && found.item.name == name && found.item.size == size);
        match (same.next(), same.next()) {
            (Some((at, _)), None) => picked[at] = true,
            _ => reply.skipped += 1,
        }
    }

    let folder = lease.session().folder_id().clone();
    let mut removed = Removed::new(ops, lease.session().store().dir(), folder.as_str(), BY_CLEAN, now);
    for (found, _) in found.into_iter().zip(picked).filter(|(_, picked)| *picked) {
        lease.checkpoint()?;
        let Item { kind, size, .. } = found.item;
        let session = lease.session();
        let sink = session.sink();
        match found.act {
            Act::Root(snap) => {
                let still = still_damaged_root(sink, &session.obj_keys()?, &folder, &snap, size);
                move_aside(sink, still, &ObjName::Root(snap), kind, size, &mut reply, &mut removed);
            }
            Act::Index { pack, rtp } => {
                let still = still_damaged_index(sink, &session.obj_keys()?, &pack, rtp, size);
                move_aside(sink, still, &ObjName::PackIndex(pack), kind, size, &mut reply, &mut removed);
            }
            Act::Stray(stray) => match gc::unlink_stray(sink, &stray, size) {
                Ok(Deleted::Deleted) => {
                    reply.deleted += 1;
                    reply.freed_bytes += size;
                    removed.note("delete", kind, None, size);
                }
                Ok(Deleted::Absent | Deleted::SizeChanged) => reply.skipped += 1,
                Err(_) => reply.failed += 1,
            },
            Act::Files(files) => {
                let done = gc::unlink_files(sink, &files, |name, size| {
                    reply.freed_bytes += size;
                    removed.note("delete", kind, Some(&name.file_name()), size);
                });
                if done.failed {
                    reply.failed += 1;
                } else if done.deleted {
                    reply.deleted += 1;
                } else {
                    reply.skipped += 1;
                }
            }
        }
    }
    reply.logged = removed.logged();
    Ok(reply)
}

/// PCs only: phones delete no old packs (MC-17280).
fn platform() -> Result<(), String> {
    crate::folder_fs::platform_gate(cfg!(desktop)).map_err(|code| super::SyncCode::from(code).as_str().to_owned())
}

/// Lists what the clean-up may delete and move.
#[tauri::command]
pub(crate) async fn sync_folder_clean_list(app: AppHandle, token: u64) -> Result<ListReply, String> {
    use tauri::Manager;

    platform()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_list(&mut lease, &crate::durable_write::RealOps, now_ms())
    })
    .await
    .map_err(|_| SessionCode::Io.as_str().to_owned())?
    .map_err(|code| code.as_str().to_owned())
}

/// Deletes and moves what the user chose from that list.
#[tauri::command]
pub(crate) async fn sync_folder_clean_apply(app: AppHandle, token: u64, items: Vec<Chosen>) -> Result<ApplyReply, String> {
    use tauri::Manager;

    platform()?;
    tauri::async_runtime::spawn_blocking(move || {
        let sessions = app.state::<SessionState>();
        let mut lease = sessions.lease(token)?;
        run_apply(&mut lease, &crate::durable_write::RealOps, &items, now_ms())
    })
    .await
    .map_err(|_| SessionCode::Io.as_str().to_owned())?
    .map_err(|code| code.as_str().to_owned())
}
