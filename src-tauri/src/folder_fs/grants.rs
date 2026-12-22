//! The grant registry: the native memory authority for folder grants.
//!
//! A grant gives one subject (an assistant or a utility task) a set of rights on one
//! folder. The page holds no right: a command addresses a folder either by `root`
//! (the allow set, every right, unchanged) or by `handle`, a native-minted capability
//! that resolves to one grant through one run. Session and Once grants, claims, runs
//! and handles die with the process. A `remembered` grant of an assistant is also
//! written to the grants file (`grants_file`); it is loaded `unchecked` at start and
//! checked against its folder's identity each time a run opens.
//!
//! Two locks guard shared state: `RootsLock` (the allow set) and `GrantsLock` (this
//! registry). Both are taken only through `with_both` and `with_both_then`, always
//! `RootsLock` first. Neither lock is held across a `FolderFs` call: the root and
//! identity checks of a handle call or a run open, the dialog and every pick read run
//! outside both. The one write under the locks is the grants-file write of a
//! remembered change. A settled Once budget and a handle step run under `GrantsLock`
//! alone.
//!
//! Ids (claims, grants, runs, handles) are 32 lower-case hex digits. A claim is the
//! single-use result of a pick: at most `CLAIM_MAX` live, each for `CLAIM_TTL_MS` of
//! monotonic time. A refused create keeps its claim; only a successful create
//! consumes it.

use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use super::arming::OnceArm;
use super::commands::{EmptyReply, Ctx};
use super::grants_file::{Auto, GrantsStore, AUTO_CREATE_MAX};
use super::ident::{self, identity_yes, revalidate_ident, share_conflict, DirIdent, GrantClass, NetView};
use super::roots::{
    check_pick, check_root, env_idents, env_net_keys, env_share_conflict, protected_by_identity, with_roots_ops,
    EnvIdents, EnvInput, EnvMode, FileState, FolderRoots, Policy, RootsLock,
};
use super::walk::starts_with_components;
use super::{Code, FResult, FolderFs};
use crate::durable_write::FileOps;

pub(crate) const CLAIM_MAX: usize = 4;
pub(crate) const CLAIM_TTL_MS: u64 = 600_000;
pub(crate) const RUN_MAX: usize = 32;
pub(crate) const OPEN_GRANTS_MAX: usize = 32;
const SUBJECT_ID_MAX: usize = 128;

/// Frozen by grants file v2 (MC-15010): the reader's rule for a stored `name`. Never
/// lower `NAME_MAX` or tighten `valid_name` without a version change, since that makes
/// saved files unreadable (MC-350). A stricter create-time rule is a second function;
/// uniqueness is never checked here.
pub(crate) const NAME_MAX: usize = 128;
const _: () = assert!(NAME_MAX >= 128);

/// A grant's edited name: 1..=`NAME_MAX` bytes (not characters), no control character.
pub(crate) fn valid_name(text: &str) -> bool {
    (1..=NAME_MAX).contains(&text.len()) && !text.chars().any(char::is_control)
}

/// The managed state beside `RootsLock`.
pub(crate) type GrantsLock = Mutex<GrantRegistry>;

pub(crate) fn new_state() -> GrantsLock {
    Mutex::new(GrantRegistry::default())
}

/// The registry stays consistent at every unlock, so a poisoned lock is recovered.
pub(super) fn lock_grants(lock: &GrantsLock) -> MutexGuard<'_, GrantRegistry> {
    lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn new_id() -> String {
    uuid::Uuid::new_v4().simple().to_string()
}

/// `^[0-9a-f]{32}$`.
pub(crate) fn is_id(text: &str) -> bool {
    text.len() == 32 && text.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

/// The two clocks of one call: wall milliseconds for a grant's `at`, process-monotonic
/// milliseconds for a claim's age (a wall clock that steps back never revives or kills
/// a claim).
#[derive(Clone, Copy, Debug)]
pub(crate) struct Now {
    pub(crate) wall: u64,
    pub(crate) mono: u64,
}

// ---------------------------------------------------------------------------
// Rights, subjects, durations
// ---------------------------------------------------------------------------

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Right {
    Discover,
    Read,
    Create,
    Modify,
    Move,
    Delete,
}

const RIGHTS: [Right; 6] = [Right::Discover, Right::Read, Right::Create, Right::Modify, Right::Move, Right::Delete];

impl Right {
    const fn bit(self) -> u8 {
        1 << self as u8
    }

    const fn name(self) -> &'static str {
        match self {
            Right::Discover => "discover",
            Right::Read => "read",
            Right::Create => "create",
            Right::Modify => "modify",
            Right::Move => "move",
            Right::Delete => "delete",
        }
    }

    fn parse(text: &str) -> Option<Right> {
        RIGHTS.iter().copied().find(|right| right.name() == text)
    }
}

/// A set of rights.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Rights(u8);

impl Rights {
    /// Non-empty, known names; Create, Modify, Move and Delete each need Read (D-07).
    pub(crate) fn parse(names: &[String]) -> FResult<Rights> {
        let mut bits = 0u8;
        for name in names {
            bits |= Right::parse(name).ok_or(Code::Invalid)?.bit();
        }
        let rights = Rights(bits);
        let writes = [Right::Create, Right::Modify, Right::Move, Right::Delete];
        if bits == 0 || (writes.iter().any(|right| rights.has(*right)) && !rights.has(Right::Read)) {
            return Err(Code::Invalid);
        }
        Ok(rights)
    }

    pub(crate) fn has(self, right: Right) -> bool {
        self.0 & right.bit() != 0
    }

    fn any_write(self) -> bool {
        [Right::Create, Right::Modify, Right::Move, Right::Delete].iter().any(|right| self.has(*right))
    }

    fn within(self, other: Rights) -> bool {
        self.0 & !other.0 == 0
    }

    pub(crate) fn names(self) -> Vec<&'static str> {
        RIGHTS.iter().filter(|right| self.has(**right)).map(|right| right.name()).collect()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum SubjectKind {
    Assistant,
    UtilityTask,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Subject {
    pub(crate) kind: SubjectKind,
    pub(crate) id: String,
}

/// A subject as the page spells it; the kind and the id are checked in the body so a
/// bad one answers `invalid`, never a decode failure.
#[derive(Clone, Debug, Deserialize)]
pub(crate) struct SubjectArg {
    pub(crate) kind: String,
    pub(crate) id: String,
}

impl Subject {
    pub(crate) fn parse(arg: &SubjectArg) -> FResult<Subject> {
        let kind = match arg.kind.as_str() {
            "assistant" => SubjectKind::Assistant,
            "utility-task" => SubjectKind::UtilityTask,
            _ => return Err(Code::Invalid),
        };
        if arg.id.is_empty() || arg.id.len() > SUBJECT_ID_MAX {
            return Err(Code::Invalid);
        }
        Ok(Subject { kind, id: arg.id.clone() })
    }
}

/// The Once budget: `InFlight` holds the token of the one mutation that took it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Budget {
    Free,
    InFlight(String),
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Duration {
    Once { run: String, budget: Budget },
    Session,
    /// Written to the grants file; assistants only.
    Remembered,
}

impl Duration {
    fn rank(&self) -> u8 {
        match self {
            Duration::Once { .. } => 0,
            Duration::Session => 1,
            Duration::Remembered => 2,
        }
    }

    fn name(&self) -> &'static str {
        match self {
            Duration::Once { .. } => "once",
            Duration::Session => "session",
            Duration::Remembered => "remembered",
        }
    }
}

/// What the page asked for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DurationKind {
    Once,
    Session,
    Remembered,
}

impl DurationKind {
    fn parse(text: &str) -> FResult<DurationKind> {
        match text {
            "once" => Ok(DurationKind::Once),
            "session" => Ok(DurationKind::Session),
            "remembered" => Ok(DurationKind::Remembered),
            _ => Err(Code::Invalid),
        }
    }

    fn rank(self) -> u8 {
        match self {
            DurationKind::Once => 0,
            DurationKind::Session => 1,
            DurationKind::Remembered => 2,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum GrantState {
    Ok,
    /// The folder is gone or no longer a root.
    RootMissing,
    /// The folder at the path is another directory than the one granted.
    IdentityChanged,
    /// The folder's identity could not be read or was never stored.
    Unverifiable,
    /// The folder is now the profile root, app data or a floor directory.
    Protected,
    /// Loaded from the grants file; not checked since.
    Unchecked,
}

// ---------------------------------------------------------------------------
// The registry
// ---------------------------------------------------------------------------

/// The "always" slots of a grant: `changes` allows changes without asking, `delete`
/// holds the epoch of the delete that is always allowed. Held in memory for every
/// duration, written only for a Remembered grant.
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Always {
    pub(crate) changes: bool,
    pub(crate) delete: Option<String>,
}

impl Always {
    pub(crate) fn is_empty(&self) -> bool {
        !self.changes && self.delete.is_none()
    }
}

/// What a list reply carries of `Always`.
#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct AlwaysView {
    pub(crate) changes: bool,
    pub(crate) delete: Option<String>,
}

#[derive(Clone, Debug)]
pub(crate) struct Grant {
    pub(crate) id: String,
    pub(crate) subject: Subject,
    pub(crate) canon: String,
    pub(crate) rights: Rights,
    pub(crate) duration: Duration,
    pub(crate) at: u64,
    pub(crate) rev: u32,
    pub(crate) state: GrantState,
    /// The folder's identity at the pick; `None` only for a file row that carried
    /// `null`, which is never honoured.
    pub(crate) ident: Option<DirIdent>,
    /// Memory only: the identities of the folder and its ancestors, stored by the last
    /// successful check, for the "around" overlap by identity.
    pub(crate) chain: Option<Vec<DirIdent>>,
    /// The per-run allowance of automatic creates: `run_open` arms each live handle
    /// with it, and `step4` spends it. Set by a create, lowered or removed by a
    /// narrow, dropped when a narrow removes Create and taken from the call by a
    /// replace.
    pub(crate) auto: Option<Auto>,
    /// The user's edited name; `None` until edited (the label stands in then).
    pub(crate) name: Option<String>,
    /// Dropped when a narrow runs and absent after a replace.
    pub(crate) always: Always,
}

#[derive(Debug)]
struct Claim {
    id: String,
    canon: String,
    mono_at: u64,
    ident: DirIdent,
    chain: Vec<DirIdent>,
    /// The share key of a Network folder, memory only: the create tests it against
    /// every share in use.
    net: Option<String>,
}

#[derive(Debug)]
struct Run {
    subject: Subject,
    handles: Vec<String>,
    undo: bool,
}

#[derive(Debug)]
struct HandleEntry {
    grant: String,
    rev: u32,
    undo: bool,
    /// Automatic creates this handle may still make. Armed only by `run_open`, spent
    /// by `step4` under the lock before any I/O and never refunded; only a narrow
    /// lowers it.
    remaining: u32,
    /// Automatic creates this handle has spent.
    used: u32,
}

#[derive(Debug, Default)]
pub(crate) struct GrantRegistry {
    pub(crate) grants: BTreeMap<String, Grant>,
    claims: VecDeque<Claim>,
    runs: HashMap<String, Run>,
    handles: HashMap<String, HandleEntry>,
    /// The grants file; `NotHeld` until `grants_file::install` runs.
    pub(crate) store: GrantsStore,
}

fn related(a: &Path, b: &Path, fold: bool) -> bool {
    starts_with_components(a, b, fold) || starts_with_components(b, a, fold)
}

fn label_of(canon: &str) -> String {
    Path::new(canon).file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

impl GrantRegistry {
    /// Whether `canon` equals, lies inside or contains any grant root.
    pub(crate) fn overlaps_any(&self, canon: &Path, fold: bool) -> bool {
        self.grants.values().any(|grant| related(canon, Path::new(&grant.canon), fold))
    }

    /// Whether the candidate (identity `c` and its chain) is the same folder as, inside
    /// or around any grant root, by identity. No evidence is `false`.
    pub(crate) fn overlaps_ident(&self, c: Option<&DirIdent>, c_chain: &[DirIdent]) -> bool {
        self.grants.values().any(|grant| identity_yes(c, c_chain, grant.ident.as_ref(), grant.chain.as_deref()))
    }

    fn view(grant: &Grant) -> GrantView {
        GrantView {
            id: grant.id.clone(),
            subject: grant.subject.clone(),
            label: label_of(&grant.canon),
            canon: grant.canon.clone(),
            rights: grant.rights.names(),
            duration: grant.duration.name(),
            state: grant.state,
            at: grant.at,
            name: grant.name.clone(),
            auto: grant.auto,
            always: AlwaysView { changes: grant.always.changes, delete: grant.always.delete.clone() },
        }
    }

    fn mint_handle(&mut self, run: &str, grant: &Grant, undo: bool, armed: u32) -> String {
        let handle = new_id();
        self.handles.insert(
            handle.clone(),
            HandleEntry { grant: grant.id.clone(), rev: grant.rev, undo, remaining: armed, used: 0 },
        );
        if let Some(run) = self.runs.get_mut(run) {
            run.handles.push(handle.clone());
        }
        handle
    }

    /// A handle's `(remaining, used)` automatic-create counter.
    #[cfg(test)]
    pub(crate) fn handle_counter(&self, handle: &str) -> Option<(u32, u32)> {
        self.handles.get(handle).map(|entry| (entry.remaining, entry.used))
    }

    /// Forces a handle's `remaining` counter, so a test can reach a step 4 layer that
    /// the layers before it would otherwise mask.
    #[cfg(test)]
    pub(crate) fn set_handle_counter(&mut self, handle: &str, remaining: u32) {
        if let Some(entry) = self.handles.get_mut(handle) {
            entry.remaining = remaining;
        }
    }

    fn drop_run(&mut self, run: &str) {
        if let Some(run_entry) = self.runs.remove(run) {
            for handle in run_entry.handles {
                self.handles.remove(&handle);
            }
        }
        self.grants.retain(|_, grant| !matches!(&grant.duration, Duration::Once { run: owner, .. } if owner == run));
    }

    fn create<O: FileOps>(
        &mut self,
        roots: &FolderRoots,
        new: &NewGrant<'_>,
        shares: Option<&ShareContext<'_>>,
        now: Now,
        fold: bool,
        ops: &O,
    ) -> FResult<CreateReply> {
        let at = self.claims.iter().position(|claim| claim.id == new.claim).ok_or(Code::ClaimGone)?;
        if now.mono.saturating_sub(self.claims[at].mono_at) > CLAIM_TTL_MS {
            self.claims.remove(at);
            return Err(Code::ClaimGone);
        }
        if let Some(run) = new.run {
            match self.runs.get(run) {
                Some(found) if found.subject == new.subject && !found.undo => {}
                _ => return Err(Code::BadHandle),
            }
        }
        let canon = self.claims[at].canon.clone();
        let (claim_ident, claim_chain) = (self.claims[at].ident, self.claims[at].chain.clone());
        let claim_net = self.claims[at].net.clone();
        let path = Path::new(&canon);
        if roots.canons().any(|root| related(path, Path::new(root), fold)) {
            return Err(Code::Overlap);
        }
        let mut replace: Option<String> = None;
        for (id, grant) in &self.grants {
            if grant.subject == new.subject && grant.canon == canon {
                if new.kind.rank() < grant.duration.rank() {
                    return Err(Code::Overlap);
                }
                replace = Some(id.clone());
            } else if related(path, Path::new(&grant.canon), fold)
                || identity_yes(Some(&claim_ident), &claim_chain, grant.ident.as_ref(), grant.chain.as_deref())
            {
                return Err(Code::Overlap);
            }
        }
        // After every overlap test, so an overlap keeps its code; text only.
        if let Some(key) = &claim_net {
            let context = shares.ok_or(Code::Unverifiable)?;
            let held = roots.canons().chain(self.grants.values().map(|grant| grant.canon.as_str()));
            if share_conflict(key, held, context.view, context.own) {
                return Err(Code::OtherShare);
            }
        }
        let duration = match (new.kind, new.run) {
            (DurationKind::Once, Some(run)) => Duration::Once { run: run.to_owned(), budget: Budget::Free },
            (DurationKind::Once, None) => return Err(Code::Invalid),
            (DurationKind::Session, _) => Duration::Session,
            (DurationKind::Remembered, _) => {
                // A grant overlapping an on-disk root could not be seen while the
                // roots file is not held, and nothing is written to a grants file
                // that is unreadable or not held.
                if roots.file_state() == FileState::NotHeld || !self.store.writable() {
                    return Err(Code::NotSaved);
                }
                Duration::Remembered
            }
        };
        let (id, rev) = match &replace {
            Some(id) => (id.clone(), self.grants.get(id).map_or(1, |old| old.rev.wrapping_add(1))),
            None => (new_id(), 1),
        };
        let grant = Grant {
            id: id.clone(),
            subject: new.subject.clone(),
            canon,
            rights: new.rights,
            duration,
            at: now.wall,
            rev,
            state: GrantState::Ok,
            ident: Some(claim_ident),
            chain: Some(claim_chain),
            auto: new.auto,
            name: new.name.map(str::to_owned),
            always: Always::default(),
        };
        if matches!(grant.duration, Duration::Remembered) {
            let would_be = self.grants.values().filter(|other| other.id != id).chain(std::iter::once(&grant));
            if !self.store.persist(would_be, ops) {
                return Err(Code::NotSaved);
            }
        }
        self.claims.remove(at);
        let view = GrantRegistry::view(&grant);
        // A handle made here is never armed: only `run_open` arms, so a re-pick in a
        // run does not refill what the run's own handle spent.
        let handle = new.run.map(|run| self.mint_handle(run, &grant, false, 0));
        self.grants.insert(id, grant);
        Ok(CreateReply { grant: view, kept: true, handle })
    }
}

/// What a create of a Network claim needs for the share rule, read before any lock.
struct ShareContext<'a> {
    view: &'a NetView,
    own: &'a [String],
}

/// Everything `create` reads from the page, checked.
struct NewGrant<'a> {
    claim: &'a str,
    subject: Subject,
    rights: Rights,
    kind: DurationKind,
    run: Option<&'a str>,
    /// The edited name only; never derived from the label.
    name: Option<&'a str>,
    /// The checked allowance of automatic creates; absent unless the call sent one.
    auto: Option<Auto>,
}

// ---------------------------------------------------------------------------
// The lock helpers
// ---------------------------------------------------------------------------

/// Both locks, `RootsLock` first; `f` runs with both held and must do no I/O except
/// the grants-file write of a remembered change.
pub(crate) fn with_both<O: FileOps, T>(
    roots_lock: &RootsLock,
    roots_path: &Path,
    ops: &O,
    grants_lock: &GrantsLock,
    f: impl FnOnce(&mut FolderRoots, &mut GrantRegistry) -> T,
) -> T {
    with_roots_ops(roots_lock, roots_path, ops, |roots| {
        let mut grants = lock_grants(grants_lock);
        f(roots, &mut grants)
    })
}

/// `check` under both locks, then `then` under `RootsLock` alone: the roots-file write
/// of `then` never holds `GrantsLock`. A grant insert needs `RootsLock` too (through
/// `with_both`), so no grant lands between the check and `then`.
pub(crate) fn with_both_then<O: FileOps, T>(
    roots_lock: &RootsLock,
    roots_path: &Path,
    ops: &O,
    grants_lock: &GrantsLock,
    check: impl FnOnce(&FolderRoots, &GrantRegistry) -> FResult<()>,
    then: impl FnOnce(&mut FolderRoots) -> T,
) -> FResult<T> {
    with_roots_ops(roots_lock, roots_path, ops, |roots| {
        {
            let grants = lock_grants(grants_lock);
            check(roots, &grants)?;
        }
        Ok(then(roots))
    })
}

// ---------------------------------------------------------------------------
// Step 4 of a handle call
// ---------------------------------------------------------------------------

/// What a handle call needs of its grant.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Need {
    /// Any live handle.
    Any,
    One(Right),
    /// A mutation: the right, and the Once budget.
    Budgeted(Right),
    /// Any one of Create, Modify, Move and Delete; never budgeted.
    AnyWrite,
    /// An automatic create: Create on a non-undo handle of a grant that is not Once and
    /// carries `auto`, with the handle's counter above zero. The counter is spent.
    AutoCreate,
}

/// The Once budget a step 4 took, for the arm that settles it.
pub(crate) struct Ticket {
    pub(crate) grant: String,
    pub(crate) token: String,
}

/// Step 4 under `GrantsLock` alone: handle known, grant present at the handle's
/// revision, the right (unless an undo handle), then the Once budget, or for an
/// automatic create the counter. Returns the grant's canon and, when this call took a
/// Once budget, the arm that settles it. The arm is built right after the lock is
/// released and is never built or dropped under it. An automatic create spends one
/// count here, before the root check and any I/O, and the count is never refunded.
pub(crate) fn step4<'a>(
    grants: &'a GrantsLock,
    handle: &str,
    need: Need,
    token: Option<&str>,
) -> FResult<(String, Option<OnceArm<'a>>)> {
    let (canon, ticket) = {
        let mut registry = lock_grants(grants);
        let entry = registry.handles.get(handle).ok_or(Code::BadHandle)?;
        let (grant_id, rev, undo, remaining) = (entry.grant.clone(), entry.rev, entry.undo, entry.remaining);
        let grant = registry.grants.get_mut(&grant_id).filter(|grant| grant.rev == rev).ok_or(Code::GrantExpired)?;
        let auto_create = matches!(need, Need::AutoCreate);
        if auto_create && undo {
            return Err(Code::Invalid);
        }
        if !undo {
            let allowed = match need {
                Need::Any => true,
                Need::One(right) | Need::Budgeted(right) => grant.rights.has(right),
                Need::AnyWrite => grant.rights.any_write(),
                Need::AutoCreate => grant.rights.has(Right::Create),
            };
            if !allowed {
                return Err(Code::NoRight);
            }
        }
        if auto_create && (matches!(grant.duration, Duration::Once { .. }) || grant.auto.is_none() || remaining == 0) {
            return Err(Code::Invalid);
        }
        // Every allocation happens before the budget write, which is the last
        // statement of the section.
        let canon = grant.canon.clone();
        let take = !undo && matches!(need, Need::Budgeted(_)) && matches!(grant.duration, Duration::Once { .. });
        let mut ticket = None;
        if take {
            let token = token.ok_or(Code::Invalid)?;
            let (budget_token, ticket_token, ticket_grant) = (token.to_owned(), token.to_owned(), grant_id);
            if let Duration::Once { budget, .. } = &mut grant.duration {
                if matches!(budget, Budget::InFlight(_)) {
                    return Err(Code::OnceUsed);
                }
                *budget = Budget::InFlight(budget_token);
                ticket = Some(Ticket { grant: ticket_grant, token: ticket_token });
            }
        }
        if auto_create {
            if let Some(entry) = registry.handles.get_mut(handle) {
                entry.remaining -= 1;
                entry.used += 1;
            }
        }
        (canon, ticket)
    };
    Ok((canon, ticket.map(|ticket| OnceArm::new(grants, ticket))))
}

// ---------------------------------------------------------------------------
// Replies and arguments
// ---------------------------------------------------------------------------

#[derive(Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct GrantView {
    pub(crate) id: String,
    pub(crate) subject: Subject,
    pub(crate) label: String,
    pub(crate) canon: String,
    pub(crate) rights: Vec<&'static str>,
    pub(crate) duration: &'static str,
    pub(crate) state: GrantState,
    pub(crate) at: u64,
    pub(crate) name: Option<String>,
    pub(crate) auto: Option<Auto>,
    pub(crate) always: AlwaysView,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(untagged)]
pub(crate) enum GrantPickReply {
    Picked { claim: String, canon: String, label: String },
    Cancelled { cancelled: bool },
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct CreateReply {
    pub(crate) grant: GrantView,
    pub(crate) kept: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) handle: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct NarrowReply {
    pub(crate) grant: GrantView,
    pub(crate) kept: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct KeptReply {
    pub(crate) kept: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct RevokedReply {
    pub(crate) revoked: usize,
    pub(crate) kept: bool,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct ListReply {
    pub(crate) grants: Vec<GrantView>,
    pub(crate) store: &'static str,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct HandleView {
    pub(crate) grant: String,
    pub(crate) handle: String,
    pub(crate) rights: Vec<&'static str>,
    /// The automatic creates the handle was armed with, or `null` when it is unarmed.
    pub(crate) auto: Option<u32>,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct Refused {
    pub(crate) grant: String,
    pub(crate) code: &'static str,
}

#[derive(Debug, PartialEq, Serialize)]
pub(crate) struct RunOpenReply {
    pub(crate) run: String,
    pub(crate) handles: Vec<HandleView>,
    pub(crate) refused: Vec<Refused>,
}

/// The page's arguments of `folder_grant_create`, unchecked.
#[derive(Debug)]
pub(crate) struct CreateArgs {
    pub(crate) claim: String,
    pub(crate) subject: SubjectArg,
    pub(crate) rights: Vec<String>,
    pub(crate) duration: String,
    pub(crate) run: Option<String>,
    /// The user's edited name; absent when the user did not edit it.
    pub(crate) name: Option<String>,
    /// The per-run allowance of automatic creates; absent when the call sent none.
    pub(crate) auto: Option<AutoArg>,
}

/// The page's `auto` of `folder_grant_create`, unchecked.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct AutoArg {
    pub(crate) create: u64,
}

// ---------------------------------------------------------------------------
// Run-open revalidation
// ---------------------------------------------------------------------------

/// What phase 1 of a run open keeps of a grant: its revision, root and identity.
struct Snapshot {
    rev: u32,
    canon: String,
    ident: Option<DirIdent>,
}

/// A grant after phase 1: refused by id, or to be checked.
enum Screened {
    Refused(Code),
    Check(Snapshot),
}

/// A grant after phase 2: refused by id, or the revision it was checked at with the
/// verdict: the chain of its folder, or the code and the state to record.
enum Checked {
    Refused(Code),
    Verdict(u32, Result<Vec<DirIdent>, (Code, GrantState)>),
}

/// One grant's root against the disk: the root check, the stored identity against the
/// current one and the protected-root identity check. A stored identity of `None` or
/// an unreadable current one is never honoured. The chain it returns is computed
/// before the protected-root check, which needs it.
fn revalidate<F: FolderFs>(
    fs: &F,
    env: &EnvInput,
    env_idents: &EnvIdents,
    policy: Policy,
    snapshot: &Snapshot,
) -> Result<Vec<DirIdent>, (Code, GrantState)> {
    if let Err(code) = check_root(fs, env, &snapshot.canon, policy) {
        let state = match code {
            Code::RootMissing => GrantState::RootMissing,
            Code::DriveRoot | Code::ProfileRoot | Code::AppData | Code::FloorDir => GrantState::Protected,
            _ => GrantState::Unverifiable,
        };
        return Err((code, state));
    }
    let unverifiable = (Code::Unverifiable, GrantState::Unverifiable);
    let stored = snapshot.ident.ok_or(unverifiable)?;
    let canon = Path::new(&snapshot.canon);
    let now = fs.dir_ident(canon).map_err(|_| unverifiable)?;
    revalidate_ident(&stored, &now).map_err(|code| (code, GrantState::IdentityChanged))?;
    let chain = ident::chain(fs, canon);
    protected_by_identity(env_idents, &now, &chain).map_err(|code| (code, GrantState::Protected))?;
    Ok(chain)
}

// ---------------------------------------------------------------------------
// The command bodies
// ---------------------------------------------------------------------------

impl<F: FolderFs, O: FileOps> Ctx<'_, F, O> {
    /// The grant pick after the dialog: the pick check, the sync-folder refusal
    /// (`sync-folder` for the sync folder or a folder inside it), the class, the identity of the
    /// folder and its chain, and the protected-root identity check, all outside every
    /// lock, then the claim under `GrantsLock`. `None` is a cancelled dialog. An
    /// unusable class is refused. A local folder whose identity cannot be read, or an
    /// environment directory whose identity cannot be read, is `unusable`. A network
    /// folder is refused when it is a spelling of this PC or a WSL folder
    /// (`this-pc`, `wsl-folder`), when its identity or the local volumes cannot be
    /// read (`unverifiable`), and when an environment directory lives on another share
    /// (`profile-share`). Its share against the shares in use is tested at the create.
    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    pub(crate) fn grant_pick(&self, chosen: Option<PathBuf>, now: Now) -> FResult<GrantPickReply> {
        let Some(chosen) = chosen else {
            return Ok(GrantPickReply::Cancelled { cancelled: true });
        };
        let (canon, text) = check_pick(self.fs, self.env, &chosen, self.policy)?;
        self.refuse_in_sync_folder(&canon)?;
        let view = self.fs.net_view();
        let class = view.class(&canon);
        if class == GrantClass::Unusable {
            return Err(Code::Unusable);
        }
        let read = self.fs.dir_ident(&canon);
        let (ident, net) = if class == GrantClass::Network {
            let own = self.fs.host_names();
            let key = ident::network_candidate(self.fs, &view, &canon, read.as_ref().ok(), &own)?;
            env_share_conflict(&key, &env_net_keys(self.fs, self.env, &view)?, &own)?;
            (read.map_err(|_| Code::Unverifiable)?, Some(key))
        } else {
            (read.map_err(|_| Code::Unusable)?, None)
        };
        let chain = ident::chain(self.fs, &canon);
        if net.is_none() {
            let env = env_idents(self.fs, self.env, EnvMode::Strict)?;
            protected_by_identity(&env, &ident, &chain)?;
        }
        let claim = new_id();
        let label = label_of(&text);
        let mut registry = lock_grants(self.grants);
        registry.claims.push_back(Claim { id: claim.clone(), canon: text.clone(), mono_at: now.mono, ident, chain, net });
        while registry.claims.len() > CLAIM_MAX {
            registry.claims.pop_front();
        }
        Ok(GrantPickReply::Picked { claim, canon: text, label })
    }

    pub(crate) fn grant_create(&self, args: &CreateArgs, now: Now) -> FResult<CreateReply> {
        if !is_id(&args.claim) {
            return Err(Code::Invalid);
        }
        let subject = Subject::parse(&args.subject)?;
        let rights = Rights::parse(&args.rights)?;
        let kind = DurationKind::parse(&args.duration)?;
        if (kind == DurationKind::Once && args.run.is_none())
            || (kind == DurationKind::Remembered && subject.kind != SubjectKind::Assistant)
        {
            return Err(Code::Invalid);
        }
        if args.name.as_deref().is_some_and(|name| !valid_name(name)) {
            return Err(Code::Invalid);
        }
        // An allowance needs Create to spend and a grant that outlives one run.
        let auto = match args.auto {
            None => None,
            Some(arg) => {
                let in_range = (1..=u64::from(AUTO_CREATE_MAX)).contains(&arg.create);
                if !in_range || !rights.has(Right::Create) || kind == DurationKind::Once {
                    return Err(Code::Invalid);
                }
                Some(Auto { create: arg.create as u32 })
            }
        };
        let new = NewGrant {
            claim: &args.claim,
            subject,
            rights,
            kind,
            run: args.run.as_deref(),
            name: args.name.as_deref(),
            auto,
        };
        let fold = self.policy.fold;
        // The snapshot and the names are read before any lock, and only for a Network claim.
        let network = lock_grants(self.grants).claims.iter().any(|claim| claim.id == args.claim && claim.net.is_some());
        let shares = network.then(|| (self.fs.net_view(), self.fs.host_names()));
        let context = shares.as_ref().map(|(view, own)| ShareContext { view, own });
        with_both(self.lock, self.roots_path, self.ops, self.grants, |roots, registry| {
            registry.create(roots, &new, context.as_ref(), now, fold, self.ops)
        })
    }

    /// Narrows to a subset: the revision moves, so a live handle is `grant-expired`.
    /// Narrowing away Create drops `auto`. `kept` is whether a remembered grant's new
    /// state is on disk; a failed write leaves the narrowed grant in memory and the
    /// write owed at exit.
    #[cfg_attr(not(test), allow(dead_code))] // the command goes through `grant_narrow_with`
    pub(crate) fn grant_narrow(&self, grant: &str, rights: &[String]) -> FResult<NarrowReply> {
        self.grant_narrow_with(grant, rights, None)
    }

    /// `grant_narrow` with an optional `auto`: a count to lower the allowance to, 0 to
    /// remove it. A raise, or a nonzero count when the grant has no allowance, is `invalid`; a
    /// raise goes through a new pick; a count above `AUTO_CREATE_MAX` is `invalid`.
    /// Those refusals apply only when the new rights keep Create. When they lack
    /// Create, any `auto`, whatever its value, is ignored and the allowance is dropped
    /// with the right, so a removal of Create is never refused for its `auto`. When
    /// the rights equal the current ones and `auto` is sent with Create kept, only the
    /// allowance changes: the revision and `always` stay, so a live handle keeps
    /// working and its remaining count is lowered to what the new count leaves after
    /// the creates it has spent.
    pub(crate) fn grant_narrow_with(&self, grant: &str, rights: &[String], auto: Option<u64>) -> FResult<NarrowReply> {
        let rights = Rights::parse(rights)?;
        let auto = auto.filter(|_| rights.has(Right::Create));
        if auto.is_some_and(|count| count > u64::from(AUTO_CREATE_MAX)) {
            return Err(Code::Invalid);
        }
        with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            let found = registry.grants.get_mut(grant).ok_or(Code::GrantExpired)?;
            if !rights.within(found.rights) {
                return Err(Code::Invalid);
            }
            let next = match auto {
                None => found.auto,
                Some(count) => {
                    if count > u64::from(found.auto.map_or(0, |current| current.create)) {
                        return Err(Code::Invalid);
                    }
                    (count > 0).then(|| Auto { create: count as u32 })
                }
            };
            if auto.is_some() && rights == found.rights {
                let changed = next != found.auto;
                found.auto = next;
                let (id, rev) = (found.id.clone(), found.rev);
                let remembered = matches!(found.duration, Duration::Remembered);
                let view = GrantRegistry::view(found);
                let allowed = next.map_or(0, |value| value.create);
                for entry in registry.handles.values_mut() {
                    if entry.grant == id && !entry.undo && entry.rev == rev {
                        entry.remaining = entry.remaining.min(allowed.saturating_sub(entry.used));
                    }
                }
                let kept = !(remembered && changed) || registry.store.persist(registry.grants.values(), self.ops);
                return Ok(NarrowReply { grant: view, kept });
            }
            found.rights = rights;
            if !rights.has(Right::Create) {
                found.auto = None;
            } else {
                found.auto = next;
            }
            found.always = Always::default();
            found.rev = found.rev.wrapping_add(1);
            let remembered = matches!(found.duration, Duration::Remembered);
            let view = GrantRegistry::view(found);
            let kept = !remembered || registry.store.persist(registry.grants.values(), self.ops);
            Ok(NarrowReply { grant: view, kept })
        })
    }

    /// Sets one "always" slot of a grant through a live handle of its current revision.
    /// `changes` takes no epoch; `delete` takes the epoch of the delete (32 lower-case
    /// hex digits) and replaces an earlier one. A Remembered grant is written first and
    /// changes in memory only when the write succeeded (`not-saved` otherwise, memory
    /// unchanged); any other duration is memory only. The revision never moves, so a
    /// live handle stays valid.
    pub(crate) fn grant_always_set(&self, handle: &str, slot: &str, epoch: Option<&str>) -> FResult<KeptReply> {
        match (slot, epoch) {
            ("changes", None) => {}
            ("delete", Some(epoch)) if is_id(epoch) => {}
            _ => return Err(Code::Invalid),
        }
        if !is_id(handle) {
            return Err(Code::BadHandle);
        }
        let needed = if slot == "changes" { None } else { Some(Right::Delete) };
        with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            let entry = registry.handles.get(handle).ok_or(Code::BadHandle)?;
            if entry.undo {
                return Err(Code::BadHandle);
            }
            let (id, rev) = (entry.grant.clone(), entry.rev);
            let found = registry.grants.get(&id).filter(|grant| grant.rev == rev).ok_or(Code::GrantExpired)?;
            if matches!(found.duration, Duration::Once { .. }) {
                return Err(Code::Invalid);
            }
            let allowed = match needed {
                Some(right) => found.rights.has(right),
                None => found.rights.has(Right::Create) || found.rights.has(Right::Modify) || found.rights.has(Right::Move),
            };
            if !allowed {
                return Err(Code::NoRight);
            }
            let mut always = found.always.clone();
            match epoch {
                Some(epoch) => always.delete = Some(epoch.to_owned()),
                None => always.changes = true,
            }
            if matches!(found.duration, Duration::Remembered) {
                if !registry.store.writable() {
                    return Err(Code::NotSaved);
                }
                let mut clone = found.clone();
                clone.always = always;
                let would_be = registry.grants.values().filter(|other| other.id != id).chain(std::iter::once(&clone));
                if !registry.store.persist(would_be, self.ops) {
                    return Err(Code::NotSaved);
                }
                if let Some(stored) = registry.grants.get_mut(&id) {
                    stored.always = clone.always;
                }
            } else if let Some(stored) = registry.grants.get_mut(&id) {
                stored.always = always;
            }
            Ok(KeptReply { kept: true })
        })
    }

    /// Clears "always" slots of a grant (`None` clears both). No handle, no revision
    /// move; an unknown grant is already clear. A Remembered grant that changed is
    /// written, and a failed write leaves memory cleared and the write owed at exit
    /// (`kept` is the write's result).
    pub(crate) fn grant_always_clear(&self, grant: &str, slot: Option<&str>) -> FResult<KeptReply> {
        if !matches!(slot, None | Some("changes") | Some("delete")) {
            return Err(Code::Invalid);
        }
        Ok(with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            let Some(found) = registry.grants.get_mut(grant) else {
                return KeptReply { kept: true };
            };
            let before = found.always.clone();
            if slot != Some("delete") {
                found.always.changes = false;
            }
            if slot != Some("changes") {
                found.always.delete = None;
            }
            let changed = found.always != before && matches!(found.duration, Duration::Remembered);
            let kept = !changed || registry.store.persist(registry.grants.values(), self.ops);
            KeptReply { kept }
        }))
    }

    /// Clears the `delete` slot of every grant and keeps `changes`; writes only when a
    /// Remembered grant changed.
    pub(crate) fn grants_clear_delete_always(&self) -> KeptReply {
        let kept = with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            let mut changed = false;
            for grant in registry.grants.values_mut() {
                if grant.always.delete.take().is_some() && matches!(grant.duration, Duration::Remembered) {
                    changed = true;
                }
            }
            !changed || registry.store.persist(registry.grants.values(), self.ops)
        });
        KeptReply { kept }
    }

    /// An unknown grant is already gone.
    pub(crate) fn grant_revoke(&self, grant: &str) -> KeptReply {
        let kept = with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            match registry.grants.remove(grant) {
                Some(removed) if matches!(removed.duration, Duration::Remembered) => {
                    registry.store.persist(registry.grants.values(), self.ops)
                }
                _ => true,
            }
        });
        KeptReply { kept }
    }

    pub(crate) fn grants_revoke_subject(&self, subject: &SubjectArg) -> FResult<RevokedReply> {
        let subject = Subject::parse(subject)?;
        Ok(with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            let before = registry.grants.len();
            let had_remembered = registry
                .grants
                .values()
                .any(|grant| grant.subject == subject && matches!(grant.duration, Duration::Remembered));
            registry.grants.retain(|_, grant| grant.subject != subject);
            let kept = !had_remembered || registry.store.persist(registry.grants.values(), self.ops);
            RevokedReply { revoked: before - registry.grants.len(), kept }
        }))
    }

    /// Grants, claims, runs and handles, all dropped, and the grants file replaced by
    /// an empty one (an unreadable or newer file too). Memory is empty whatever the
    /// write does; a store that is not held or a failed write answers `io` and owes
    /// the clear at exit.
    pub(crate) fn grants_revoke_all(&self) -> FResult<EmptyReply> {
        with_both(self.lock, self.roots_path, self.ops, self.grants, |_roots, registry| {
            registry.grants.clear();
            registry.claims.clear();
            registry.runs.clear();
            registry.handles.clear();
            registry.store.clear(self.ops)
        })?;
        Ok(EmptyReply {})
    }

    /// No I/O: `store` is the state of the grants file (`loaded`, `missing`,
    /// `unreadable` or `not-held`).
    pub(crate) fn grants_list(&self) -> ListReply {
        let registry = lock_grants(self.grants);
        ListReply { grants: registry.grants.values().map(GrantRegistry::view).collect(), store: registry.store.label() }
    }

    pub(crate) fn run_open(&self, subject: &SubjectArg, grants: &[String], undo: bool) -> FResult<RunOpenReply> {
        let subject = Subject::parse(subject)?;
        if grants.len() > OPEN_GRANTS_MAX || (undo && grants.len() != 1) {
            return Err(Code::Invalid);
        }
        // Phase 1, under `GrantsLock`: the run limit and each grant's verdict by id.
        let screened: Vec<Screened> = {
            let registry = lock_grants(self.grants);
            if registry.runs.len() >= RUN_MAX {
                return Err(Code::RunLimit);
            }
            grants
                .iter()
                .map(|id| match registry.grants.get(id) {
                    None => Screened::Refused(Code::GrantExpired),
                    Some(grant) if grant.subject != subject => Screened::Refused(Code::BadHandle),
                    Some(grant) if !undo && matches!(grant.duration, Duration::Once { .. }) => {
                        Screened::Refused(Code::BadHandle)
                    }
                    Some(grant) => Screened::Check(Snapshot {
                        rev: grant.rev,
                        canon: grant.canon.clone(),
                        ident: grant.ident,
                    }),
                })
                .collect()
        };
        // Phase 2, outside every lock: the environment identities once, then the root
        // check, the identity and the protected-root identity check of each grant.
        let env = screened
            .iter()
            .any(|entry| matches!(entry, Screened::Check(_)))
            .then(|| env_idents(self.fs, self.env, EnvMode::Strict));
        let checked: Vec<Checked> = screened
            .into_iter()
            .map(|entry| match (entry, &env) {
                (Screened::Refused(code), _) => Checked::Refused(code),
                (Screened::Check(snapshot), Some(Ok(env))) => {
                    let verdict = revalidate(self.fs, self.env, env, self.policy, &snapshot);
                    Checked::Verdict(snapshot.rev, verdict)
                }
                (Screened::Check(snapshot), Some(Err(code))) => {
                    Checked::Verdict(snapshot.rev, Err((*code, GrantState::Unverifiable)))
                }
                (Screened::Check(snapshot), None) => Checked::Verdict(snapshot.rev, Err((Code::Unusable, GrantState::Unverifiable))),
            })
            .collect();
        // Phase 3, under `GrantsLock`: the run, the states and the handles. A grant
        // that is gone or has moved on since phase 1 is `grant-expired` and keeps its
        // state.
        let mut registry = lock_grants(self.grants);
        if registry.runs.len() >= RUN_MAX {
            return Err(Code::RunLimit);
        }
        // One armed handle per grant per run: a repeated id mints an unarmed handle.
        let mut armed_ids: HashSet<&str> = HashSet::new();
        let run = new_id();
        registry.runs.insert(run.clone(), Run { subject: subject.clone(), handles: Vec::new(), undo });
        let mut handles = Vec::new();
        let mut refused = Vec::new();
        for (id, entry) in grants.iter().zip(checked) {
            let outcome: Result<Grant, Code> = match entry {
                Checked::Refused(code) => Err(code),
                Checked::Verdict(rev, verdict) => match registry.grants.get_mut(id) {
                    Some(grant) if grant.rev == rev => match verdict {
                        Ok(chain) => {
                            grant.state = GrantState::Ok;
                            grant.chain = Some(chain);
                            Ok(grant.clone())
                        }
                        Err((code, state)) => {
                            grant.state = state;
                            Err(code)
                        }
                    },
                    _ => Err(Code::GrantExpired),
                },
            };
            match outcome {
                Ok(grant) => {
                    let armed = if undo || !armed_ids.insert(id.as_str()) { None } else { grant.auto.map(|auto| auto.create) };
                    let handle = registry.mint_handle(&run, &grant, undo, armed.unwrap_or(0));
                    handles.push(HandleView { grant: id.clone(), handle, rights: grant.rights.names(), auto: armed });
                }
                Err(code) => refused.push(Refused { grant: id.clone(), code: code.as_str() }),
            }
        }
        Ok(RunOpenReply { run, handles, refused })
    }

    /// Closes the run, its handles and the Once grants it owns. An unknown run is
    /// already closed.
    pub(crate) fn run_close(&self, run: &str) -> EmptyReply {
        lock_grants(self.grants).drop_run(run);
        EmptyReply {}
    }

    /// Every run closed, every Session and Once grant deleted, every claim dropped;
    /// remembered grants stay and nothing is written.
    pub(crate) fn page_reset(&self) -> EmptyReply {
        let mut registry = lock_grants(self.grants);
        registry.runs.clear();
        registry.handles.clear();
        registry.grants.retain(|_, grant| matches!(grant.duration, Duration::Remembered));
        registry.claims.clear();
        EmptyReply {}
    }
}
