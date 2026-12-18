//! The grant registry (D1-1a): the native memory authority for folder grants.
//!
//! A grant gives one subject (an assistant or a utility task) a set of rights on one
//! folder. The page holds no right: a command addresses a folder either by `root`
//! (the allow set, every right, unchanged) or by `handle`, a native-minted capability
//! that resolves to one grant through one run. Nothing here is persisted; every grant,
//! claim, run and handle dies with the process, and `remembered` answers `not-saved`.
//!
//! Two locks guard shared state: `RootsLock` (the allow set) and `GrantsLock` (this
//! registry). Both are taken only through `with_both` and `with_both_then`, always
//! `RootsLock` first. Neither lock is held across I/O of this module's own: the root
//! check of a handle call, the dialog and every `FolderFs` call run outside both. A
//! settled Once budget and a handle step run under `GrantsLock` alone.
//!
//! Ids (claims, grants, runs, handles) are 32 lower-case hex digits. A claim is the
//! single-use result of a pick: at most `CLAIM_MAX` live, each for `CLAIM_TTL_MS` of
//! monotonic time. A refused create keeps its claim; only a successful create
//! consumes it.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

use serde::{Deserialize, Serialize};

use super::arming::OnceArm;
use super::commands::{EmptyReply, Ctx};
use super::roots::{check_pick, with_roots_ops, FolderRoots, RootsLock};
use super::walk::starts_with_components;
use super::{Code, FResult, FolderFs};
use crate::durable_write::FileOps;

pub(crate) const CLAIM_MAX: usize = 4;
pub(crate) const CLAIM_TTL_MS: u64 = 600_000;
pub(crate) const RUN_MAX: usize = 32;
pub(crate) const OPEN_GRANTS_MAX: usize = 32;
const SUBJECT_ID_MAX: usize = 128;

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

    fn names(self) -> Vec<&'static str> {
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
}

impl Duration {
    fn rank(&self) -> u8 {
        match self {
            Duration::Once { .. } => 0,
            Duration::Session => 1,
        }
    }

    fn name(&self) -> &'static str {
        match self {
            Duration::Once { .. } => "once",
            Duration::Session => "session",
        }
    }
}

/// What the page asked for; `Remembered` has no stored form until the grants file.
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
}

// ---------------------------------------------------------------------------
// The registry
// ---------------------------------------------------------------------------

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
}

#[derive(Debug)]
struct Claim {
    id: String,
    canon: String,
    mono_at: u64,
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
}

#[derive(Debug, Default)]
pub(crate) struct GrantRegistry {
    pub(crate) grants: BTreeMap<String, Grant>,
    claims: VecDeque<Claim>,
    runs: HashMap<String, Run>,
    handles: HashMap<String, HandleEntry>,
}

fn related(a: &Path, b: &Path, fold: bool) -> bool {
    starts_with_components(a, b, fold) || starts_with_components(b, a, fold)
}

fn label_of(canon: &str) -> String {
    Path::new(canon).file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

impl GrantRegistry {
    /// Whether `canon` equals, lies inside or contains any grant root.
    pub(super) fn overlaps_any(&self, canon: &Path, fold: bool) -> bool {
        self.grants.values().any(|grant| related(canon, Path::new(&grant.canon), fold))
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
        }
    }

    fn mint_handle(&mut self, run: &str, grant: &Grant, undo: bool) -> String {
        let handle = new_id();
        self.handles.insert(handle.clone(), HandleEntry { grant: grant.id.clone(), rev: grant.rev, undo });
        if let Some(run) = self.runs.get_mut(run) {
            run.handles.push(handle.clone());
        }
        handle
    }

    fn drop_run(&mut self, run: &str) {
        if let Some(run_entry) = self.runs.remove(run) {
            for handle in run_entry.handles {
                self.handles.remove(&handle);
            }
        }
        self.grants.retain(|_, grant| !matches!(&grant.duration, Duration::Once { run: owner, .. } if owner == run));
    }

    fn create(&mut self, roots: &FolderRoots, new: &NewGrant<'_>, now: Now, fold: bool) -> FResult<CreateReply> {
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
            } else if related(path, Path::new(&grant.canon), fold) {
                return Err(Code::Overlap);
            }
        }
        let duration = match (new.kind, new.run) {
            (DurationKind::Once, Some(run)) => Duration::Once { run: run.to_owned(), budget: Budget::Free },
            (DurationKind::Once, None) => return Err(Code::Invalid),
            (DurationKind::Session, _) => Duration::Session,
            (DurationKind::Remembered, _) => return Err(Code::NotSaved),
        };
        self.claims.remove(at);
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
        };
        let view = GrantRegistry::view(&grant);
        let handle = new.run.map(|run| self.mint_handle(run, &grant, false));
        self.grants.insert(id, grant);
        Ok(CreateReply { grant: view, kept: true, handle })
    }
}

/// Everything `create` reads from the page, checked.
struct NewGrant<'a> {
    claim: &'a str,
    subject: Subject,
    rights: Rights,
    kind: DurationKind,
    run: Option<&'a str>,
}

// ---------------------------------------------------------------------------
// The lock helpers
// ---------------------------------------------------------------------------

/// Both locks, `RootsLock` first; `f` runs with both held and must do no I/O.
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
}

/// The Once budget a step 4 took, for the arm that settles it.
pub(crate) struct Ticket {
    pub(crate) grant: String,
    pub(crate) token: String,
}

/// Step 4 under `GrantsLock` alone: handle known, grant present at the handle's
/// revision, the right (unless an undo handle), then the Once budget. Returns the
/// grant's canon and, when this call took a Once budget, the arm that settles it. The
/// arm is built right after the lock is released and is never built or dropped under
/// it.
pub(crate) fn step4<'a>(
    grants: &'a GrantsLock,
    handle: &str,
    need: Need,
    token: Option<&str>,
) -> FResult<(String, Option<OnceArm<'a>>)> {
    let (canon, ticket) = {
        let mut registry = lock_grants(grants);
        let entry = registry.handles.get(handle).ok_or(Code::BadHandle)?;
        let (grant_id, rev, undo) = (entry.grant.clone(), entry.rev, entry.undo);
        let grant = registry.grants.get_mut(&grant_id).filter(|grant| grant.rev == rev).ok_or(Code::GrantExpired)?;
        if !undo {
            let allowed = match need {
                Need::Any => true,
                Need::One(right) | Need::Budgeted(right) => grant.rights.has(right),
                Need::AnyWrite => grant.rights.any_write(),
            };
            if !allowed {
                return Err(Code::NoRight);
            }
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
        (canon, ticket)
    };
    Ok((canon, ticket.map(|ticket| OnceArm::new(grants, ticket))))
}

// ---------------------------------------------------------------------------
// The grant class (design 6.2, string part)
// ---------------------------------------------------------------------------

/// Where a grant root lives. The network class arrives with the identity stage.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum GrantClass {
    Local,
    #[cfg_attr(not(windows), allow(dead_code))]
    Unusable,
}

/// Windows: only a verbatim drive path (`\\?\X:\`) is Local; a UNC, volume-GUID or
/// device path is `Unusable`.
#[cfg(windows)]
pub(crate) fn classify_canon(canon: &Path) -> GrantClass {
    use std::path::{Component, Prefix};
    match canon.components().next() {
        Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::VerbatimDisk(_)) => GrantClass::Local,
        _ => GrantClass::Unusable,
    }
}

/// Unix desktop keeps the path rule: it has no network class and a Unix path has no
/// prefix to classify, so every canon is Local.
#[cfg(not(windows))]
pub(crate) fn classify_canon(_canon: &Path) -> GrantClass {
    GrantClass::Local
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
}

// ---------------------------------------------------------------------------
// The command bodies
// ---------------------------------------------------------------------------

impl<F: FolderFs, O: FileOps> Ctx<'_, F, O> {
    /// The grant pick after the dialog: the pick check and the class outside every
    /// lock, then the claim under `GrantsLock`. `None` is a cancelled dialog.
    #[cfg_attr(not(desktop), allow(dead_code))] // the dialog exists on desktop only
    pub(crate) fn grant_pick(&self, chosen: Option<PathBuf>, now: Now) -> FResult<GrantPickReply> {
        let Some(chosen) = chosen else {
            return Ok(GrantPickReply::Cancelled { cancelled: true });
        };
        let (canon, text) = check_pick(self.fs, self.env, &chosen, self.policy)?;
        if self.fs.grant_class(&canon) != GrantClass::Local {
            return Err(Code::Unusable);
        }
        let claim = new_id();
        let label = label_of(&text);
        let mut registry = lock_grants(self.grants);
        registry.claims.push_back(Claim { id: claim.clone(), canon: text.clone(), mono_at: now.mono });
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
        let new = NewGrant { claim: &args.claim, subject, rights, kind, run: args.run.as_deref() };
        let fold = self.policy.fold;
        with_both(self.lock, self.roots_path, self.ops, self.grants, |roots, registry| registry.create(roots, &new, now, fold))
    }

    pub(crate) fn grant_narrow(&self, grant: &str, rights: &[String]) -> FResult<NarrowReply> {
        let rights = Rights::parse(rights)?;
        let mut registry = lock_grants(self.grants);
        let found = registry.grants.get_mut(grant).ok_or(Code::GrantExpired)?;
        if !rights.within(found.rights) {
            return Err(Code::Invalid);
        }
        found.rights = rights;
        found.rev = found.rev.wrapping_add(1);
        Ok(NarrowReply { grant: GrantRegistry::view(found), kept: true })
    }

    /// An unknown grant is already gone.
    pub(crate) fn grant_revoke(&self, grant: &str) -> KeptReply {
        lock_grants(self.grants).grants.remove(grant);
        KeptReply { kept: true }
    }

    pub(crate) fn grants_revoke_subject(&self, subject: &SubjectArg) -> FResult<RevokedReply> {
        let subject = Subject::parse(subject)?;
        let mut registry = lock_grants(self.grants);
        let before = registry.grants.len();
        registry.grants.retain(|_, grant| grant.subject != subject);
        Ok(RevokedReply { revoked: before - registry.grants.len(), kept: true })
    }

    /// Grants, claims, runs and handles, all dropped.
    pub(crate) fn grants_revoke_all(&self) -> FResult<EmptyReply> {
        let mut registry = lock_grants(self.grants);
        registry.grants.clear();
        registry.claims.clear();
        registry.runs.clear();
        registry.handles.clear();
        Ok(EmptyReply {})
    }

    /// No I/O: `store` is `missing` until the grants file exists (a missing file is an
    /// empty loaded set, so the page raises no notice for it).
    pub(crate) fn grants_list(&self) -> ListReply {
        let registry = lock_grants(self.grants);
        ListReply { grants: registry.grants.values().map(GrantRegistry::view).collect(), store: "missing" }
    }

    pub(crate) fn run_open(&self, subject: &SubjectArg, grants: &[String], undo: bool) -> FResult<RunOpenReply> {
        let subject = Subject::parse(subject)?;
        if grants.len() > OPEN_GRANTS_MAX || (undo && grants.len() != 1) {
            return Err(Code::Invalid);
        }
        let mut registry = lock_grants(self.grants);
        if registry.runs.len() >= RUN_MAX {
            return Err(Code::RunLimit);
        }
        let run = new_id();
        registry.runs.insert(run.clone(), Run { subject: subject.clone(), handles: Vec::new(), undo });
        let mut handles = Vec::new();
        let mut refused = Vec::new();
        for id in grants {
            let verdict = match registry.grants.get(id) {
                None => Err(Code::GrantExpired),
                Some(grant) if grant.subject != subject => Err(Code::BadHandle),
                Some(grant) if !undo && matches!(grant.duration, Duration::Once { .. }) => Err(Code::BadHandle),
                Some(grant) => Ok(grant.clone()),
            };
            match verdict {
                Ok(grant) => {
                    let handle = registry.mint_handle(&run, &grant, undo);
                    handles.push(HandleView { grant: id.clone(), handle, rights: grant.rights.names() });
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

    /// Every run closed, every Session and Once grant (all grants in this stage)
    /// deleted, every claim dropped.
    pub(crate) fn page_reset(&self) -> EmptyReply {
        let mut registry = lock_grants(self.grants);
        registry.runs.clear();
        registry.handles.clear();
        registry.grants.clear();
        registry.claims.clear();
        EmptyReply {}
    }
}
