//! Host tests for the sync-folder fence (#2412). Rows named `folder_sync_*`;
//! `cargo test --lib folder_sync` selects them. Every row runs against the fake file
//! system; the record is written by the real producer (`SyncState::pick_root`,
//! `forget`) into a scratch directory, so the reader sees what the app writes.

use std::fs;
use std::path::PathBuf;

use serde_json::Value;

use super::commands::{Addr, Ctx, PickReply, ReadOptions, WalkCapsArg};
use super::fake::{logical, Calls, Fake, FinalMode};
use super::grants::{new_state as new_grants, CreateArgs, GrantPickReply, GrantsLock, Now, SubjectArg};
use super::roots::{new_state as new_roots, roots_file_path, with_roots, EnvInput, Policy, RawEnv, RootsLock};
use super::sync_fence::{fence_of_tree, Fence, SyncSource};
use super::walk::{self, PER_FILE_MAX, TOTAL_MAX, WALK_MAX_BYTES, WALK_MAX_MS};
use super::write::{DeleteArgs, MoveArgs, RemoveTempArgs, WriteArgs};
use super::{Code, FResult};
use crate::durable_write::RealOps;
use crate::saf_tree::key::derive_key;
use crate::sync_folder::record::{record_file_path, RootRec, SyncState};

const AT: u64 = 1_700_000_000_000;
const NOW: Now = Now { wall: AT, mono: 1_000 };
const BOTH: [FinalMode; 2] = [FinalMode::Some, FinalMode::None];
const SECRET: &[u8] = b"SECRET";

struct Scratch(PathBuf);

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

/// A fake file system with the layout below, both locks, a real scratch directory for
/// the roots file and the sync record, and the managed sync state.
///
/// - `/data` is the folder the assistant works in.
/// - `/data/vault` is the sync folder: `slot.bin` and `sub/deep.txt`.
/// - `/data/vault2` is a sibling that only shares a name prefix.
/// - `/data/notes/a.txt` is an ordinary file.
struct Rig {
    fake: Fake,
    lock: RootsLock,
    grants: GrantsLock,
    state: SyncState,
    roots_path: PathBuf,
    record_path: PathBuf,
    env: EnvInput,
    fold: bool,
    /// Dropped last, after the hold on the roots file.
    _scratch: Scratch,
}

impl Rig {
    fn new() -> Rig {
        Rig::with(Fake::new(FinalMode::Some), false)
    }

    fn with(fake: Fake, fold: bool) -> Rig {
        fake.dir("/home/u").dir("/appdata/risu").dir("/data/notes").dir("/data/vault/sub").dir("/data/vault2");
        fake.file("/data/vault/slot.bin", SECRET)
            .file("/data/vault/sub/deep.txt", b"deep")
            .file("/data/vault2/x.txt", b"sibling")
            .file("/data/notes/a.txt", b"note");
        let path = std::env::temp_dir().join(format!("risu-folder-sync-{}", uuid::Uuid::new_v4().simple()));
        let local = path.join("local");
        fs::create_dir_all(&local).expect("create the scratch directory");
        Rig {
            fake,
            lock: new_roots(),
            grants: new_grants(),
            state: SyncState::new(),
            roots_path: roots_file_path(&local),
            record_path: record_file_path(&local),
            env: Ok(RawEnv {
                app_data: logical("/appdata/risu"),
                app_local_data: logical("/appdata/risu"),
                home: logical("/home/u"),
            }),
            fold,
            _scratch: Scratch(path),
        }
    }

    fn source(&self) -> SyncSource<'_> {
        SyncSource::Record { state: &self.state, path: &self.record_path }
    }

    fn ctx(&self) -> Ctx<'_, Fake, RealOps> {
        Ctx {
            fs: &self.fake,
            ops: &RealOps,
            lock: &self.lock,
            grants: &self.grants,
            roots_path: &self.roots_path,
            env: &self.env,
            policy: Policy { fold: self.fold, mount_check: false },
            sync: self.source(),
        }
    }

    /// The sync pick's own write, through the real producer.
    fn bind(&self, canon: &str) {
        let root = RootRec::path(logical(canon).to_string_lossy().into_owned(), "sync".to_owned(), AT);
        self.state.pick_root(&RealOps, &self.record_path, root).expect("the sync folder is bound");
    }

    fn forget_sync(&self) {
        self.state.forget(&RealOps, &self.record_path).expect("the sync folder is forgotten");
    }

    /// The workspace pick of `dir`, answering its root text.
    fn pick(&self, dir: &str) -> String {
        match self.ctx().pick(Some(logical(dir)), AT).expect("the pick passes") {
            PickReply::Picked { canon, .. } => canon,
            other => panic!("{other:?}"),
        }
    }

    /// The common start: `/data` is the consented root and `/data/vault` the sync folder.
    fn bound() -> (Rig, String) {
        let rig = Rig::new();
        let root = rig.pick("/data");
        rig.bind("/data/vault");
        (rig, root)
    }

    fn file_is_open_below(&self, dir: &str) -> bool {
        let dir = logical(dir);
        self.fake.opens().iter().any(|open| open.path.starts_with(&dir))
    }

    fn grant_count(&self) -> usize {
        self.ctx().grants_list().grants.len()
    }
}

fn caps() -> WalkCapsArg {
    WalkCapsArg { max_files: 100, max_bytes: WALK_MAX_BYTES, ms: WALK_MAX_MS }
}

fn read_options() -> ReadOptions {
    ReadOptions { per_file: PER_FILE_MAX, total: TOTAL_MAX }
}

fn sha_secret() -> String {
    walk::sha256_hex(SECRET)
}

fn tmp(n: u64) -> String {
    format!(".rt-{n:016x}.tmp")
}

fn tok(n: u64) -> String {
    format!("{n:016x}")
}

fn write_args(root: &str, rel: &str, n: u64) -> WriteArgs {
    WriteArgs {
        root: Some(root.to_owned()),
        handle: None,
        rel: rel.to_owned(),
        expect_pre_hash: "absent".to_owned(),
        tmp: tmp(n),
        size: 3,
        mode: None,
        auto: false,
    }
}

fn mv_args(root: &str, from: &str, to: &str, n: u64) -> MoveArgs {
    MoveArgs {
        root: Some(root.to_owned()),
        handle: None,
        from: from.to_owned(),
        to: to.to_owned(),
        expect_pre_hash: sha_secret(),
        token: tok(n),
    }
}

fn del_args(root: &str, rel: &str, n: u64) -> DeleteArgs {
    DeleteArgs { root: Some(root.to_owned()), handle: None, rel: rel.to_owned(), expect_pre_hash: sha_secret(), token: tok(n) }
}

fn rt_args(root: &str, dir: &str, n: u64) -> RemoveTempArgs {
    RemoveTempArgs { root: Some(root.to_owned()), handle: None, dir: dir.to_owned(), tmp: tmp(9), token: tok(n) }
}

/// The per-entry codes of a `folder_read_many` reply frame, in request order.
fn frame_codes(frame: &[u8]) -> Vec<(String, Option<String>)> {
    let len = u32::from_le_bytes(frame[..4].try_into().expect("a length prefix")) as usize;
    let header: Value = serde_json::from_slice(&frame[4..4 + len]).expect("a JSON header");
    header["files"]
        .as_array()
        .expect("a files array")
        .iter()
        .map(|entry| (entry["rel"].as_str().unwrap().to_owned(), entry["code"].as_str().map(str::to_owned)))
        .collect()
}

fn read_codes(rig: &Rig, root: &str, rels: &[&str]) -> Vec<Option<String>> {
    let rels: Vec<String> = rels.iter().map(|rel| (*rel).to_owned()).collect();
    let frame = rig.ctx().read_many_at(&Addr::Root(root), &rels, &read_options()).expect("the frame is built");
    frame_codes(&frame).into_iter().map(|(_, code)| code).collect()
}

fn names(reply: &walk::ListReply) -> Vec<&str> {
    reply.entries.iter().map(|entry| entry.name.as_str()).collect()
}

const SYNC: Option<Code> = Some(Code::SyncFolder);

// ---------------------------------------------------------------------------
// T31: every command refuses a path inside the sync folder
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t31_every_command_refuses_a_path_in_the_sync_folder() {
    for mode in BOTH {
        let (rig, root) = {
            let rig = Rig::with(Fake::new(mode), false);
            let root = rig.pick("/data");
            rig.bind("/data/vault");
            (rig, root)
        };
        let ctx = rig.ctx();
        let addr = Addr::Root(&root);
        let hash = sha_secret();
        assert_eq!(ctx.list_at(&addr, "vault", 10).err(), SYNC, "{mode:?} list of the folder");
        assert_eq!(ctx.list_at(&addr, "vault/sub", 10).err(), SYNC, "{mode:?} list below it");
        assert_eq!(ctx.walk_at(&addr, "vault", &caps()).err(), SYNC, "{mode:?} walk prefix");
        assert_eq!(ctx.walk_at(&addr, "vault/sub", &caps()).err(), SYNC, "{mode:?} walk prefix below it");
        assert_eq!(ctx.hash_at(&addr, "vault/slot.bin").err(), SYNC, "{mode:?} hash");
        assert_eq!(
            read_codes(&rig, &root, &["vault/slot.bin", "vault/sub/deep.txt", "notes/a.txt"]),
            vec![Some("sync-folder".to_owned()), Some("sync-folder".to_owned()), None],
            "{mode:?} read_many fails only the covered entries"
        );
        assert_eq!(ctx.write(&write_args(&root, "vault/new.txt", 1), b"abc").err(), SYNC, "{mode:?} create");
        assert_eq!(
            ctx.write(&WriteArgs { expect_pre_hash: hash.clone(), ..write_args(&root, "vault/slot.bin", 2) }, b"abc").err(),
            SYNC,
            "{mode:?} replace"
        );
        assert_eq!(ctx.mv(&mv_args(&root, "vault/slot.bin", "notes/out.bin", 3)).err(), SYNC, "{mode:?} move out of it");
        assert_eq!(ctx.mv(&mv_args(&root, "notes/a.txt", "vault/in.txt", 4)).err(), SYNC, "{mode:?} move into it");
        assert_eq!(ctx.delete(&del_args(&root, "vault/slot.bin", 5)).err(), SYNC, "{mode:?} delete");
        assert_eq!(ctx.remove_temp(&rt_args(&root, "vault", 6)).err(), SYNC, "{mode:?} remove_temp");
        assert_eq!(ctx.remove_temp(&rt_args(&root, "vault/sub", 7)).err(), SYNC, "{mode:?} remove_temp below it");
        // Nothing below the sync folder was opened and nothing changed.
        assert!(!rig.file_is_open_below("/data/vault"), "{mode:?} the fence is judged before the resolver opens anything");
        assert_eq!(rig.fake.bytes_of("/data/vault/slot.bin"), Some(SECRET.to_vec()), "{mode:?} the file is intact");
        assert!(!rig.fake.exists("/data/vault/new.txt"), "{mode:?} no create");
        assert!(!rig.fake.exists("/data/notes/out.bin"), "{mode:?} no move out");
        assert!(!rig.fake.exists("/data/vault/in.txt"), "{mode:?} no move in");
        assert!(rig.fake.exists("/data/notes/a.txt"), "{mode:?} the source of the move into it stays");
        assert!(rig.fake.temps_in("/data/vault").is_empty(), "{mode:?} no temp");
    }
}

#[test]
fn folder_sync_t31_check_root_refuses_a_root_in_the_sync_folder() {
    for (root_dir, file) in [("/data/vault", "slot.bin"), ("/data/vault/sub", "deep.txt")] {
        let rig = Rig::new();
        let root = rig.pick(root_dir);
        assert_eq!(rig.ctx().check_root_at(&Addr::Root(&root)), Ok(super::commands::OkReply { ok: true }));
        rig.bind("/data/vault");
        let ctx = rig.ctx();
        let addr = Addr::Root(&root);
        assert_eq!(ctx.check_root_at(&addr).err(), SYNC, "{root_dir} check_root");
        assert_eq!(ctx.list_at(&addr, "", 10).err(), SYNC, "{root_dir} list");
        assert_eq!(ctx.walk_at(&addr, "", &caps()).err(), SYNC, "{root_dir} walk");
        assert_eq!(ctx.hash_at(&addr, file).err(), SYNC, "{root_dir} hash");
        assert_eq!(ctx.write(&write_args(&root, "n.txt", 1), b"abc").err(), SYNC, "{root_dir} write");
        assert_eq!(ctx.remove_temp(&rt_args(&root, "", 2)).err(), SYNC, "{root_dir} remove_temp");
    }
}

// ---------------------------------------------------------------------------
// T32: spelling and identity
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t32a_case_variant_answers_sync_folder_not_not_exact() {
    for mode in BOTH {
        let rig = Rig::with(Fake::new(mode).insensitive(), true);
        let root = rig.pick("/data");
        rig.bind("/data/vault");
        let ctx = rig.ctx();
        assert_eq!(ctx.hash_at(&Addr::Root(&root), "VAULT/slot.bin").err(), SYNC, "{mode:?} hash");
        assert_eq!(read_codes(&rig, &root, &["Vault/sub/deep.txt"]), vec![Some("sync-folder".to_owned())], "{mode:?} read");
        assert_eq!(ctx.write(&write_args(&root, "vAuLt/new.txt", 1), b"abc").err(), SYNC, "{mode:?} write");
        let listed = ctx.list_at(&Addr::Root(&root), "", 10).expect("the root lists");
        assert_eq!(names(&listed), ["notes", "vault2"], "{mode:?} list omits the folder");
        assert!(!rig.file_is_open_below("/data/vault"), "{mode:?} nothing opened below it");
    }
}

#[test]
fn folder_sync_t32b_identity_alone_refuses_a_root_that_is_the_sync_folder() {
    // `/other/spelled` is another path of the sync folder: same volume and file id.
    let rig = Rig::new();
    rig.fake.dir("/other/spelled");
    let root = rig.pick("/other/spelled");
    let (vol, file) = rig.fake.natural_ident("/data/vault");
    rig.fake.set_ident("/other/spelled", Some((vol, Some(file))));
    rig.bind("/data/vault");
    let ctx = rig.ctx();
    assert_eq!(ctx.check_root_at(&Addr::Root(&root)).err(), SYNC);
    assert_eq!(ctx.list_at(&Addr::Root(&root), "", 10).err(), SYNC);
}

#[test]
fn folder_sync_t32b_identity_alone_refuses_a_root_inside_the_sync_folder() {
    // The parent of `/other/deeper/x` is another path of the sync folder.
    let rig = Rig::new();
    rig.fake.dir("/other/deeper/x");
    let root = rig.pick("/other/deeper/x");
    let (vol, file) = rig.fake.natural_ident("/data/vault");
    rig.fake.set_ident("/other/deeper", Some((vol, Some(file))));
    rig.bind("/data/vault");
    let ctx = rig.ctx();
    assert_eq!(ctx.check_root_at(&Addr::Root(&root)).err(), SYNC);
    assert_eq!(ctx.hash_at(&Addr::Root(&root), "a.txt").err(), SYNC);
}

#[test]
fn folder_sync_t32b_identity_alone_fences_a_sync_folder_below_a_root() {
    // The record spells the sync folder under `/mnt/alias`, which is the same directory
    // as the root `/data` by identity: the path test finds nothing.
    let rig = Rig::new();
    rig.fake.dir("/mnt/alias/vault");
    let root = rig.pick("/data");
    let (vol, file) = rig.fake.natural_ident("/mnt/alias");
    rig.fake.set_ident("/data", Some((vol, Some(file))));
    rig.bind("/mnt/alias/vault");
    let ctx = rig.ctx();
    let addr = Addr::Root(&root);
    assert_eq!(ctx.hash_at(&addr, "vault/slot.bin").err(), SYNC);
    assert_eq!(ctx.write(&write_args(&root, "vault/new.txt", 1), b"abc").err(), SYNC);
    assert_eq!(ctx.hash_at(&addr, "notes/a.txt").err(), None, "a path beside the folder passes");
}

#[test]
fn folder_sync_t32b_a_missing_identity_adds_no_refusal() {
    let rig = Rig::new();
    rig.fake.dir("/other/spelled");
    let root = rig.pick("/other/spelled");
    rig.fake.set_ident("/other/spelled", Some((1, None)));
    rig.bind("/data/vault");
    assert_eq!(rig.ctx().check_root_at(&Addr::Root(&root)).err(), None);
}

#[test]
fn folder_sync_t32c_a_short_name_alias_inside_the_fence_is_not_exact_and_reads_nothing() {
    for mode in BOTH {
        let rig = Rig::with(Fake::new(mode), false);
        rig.fake.alias("VAULT~1", "vault");
        let root = rig.pick("/data");
        rig.bind("/data/vault");
        let codes = read_codes(&rig, &root, &["VAULT~1/slot.bin"]);
        assert_eq!(codes, vec![Some("not-exact".to_owned())], "{mode:?}");
        assert!(
            !rig.fake.opens().iter().any(|open| open.path == logical("/data/vault/slot.bin")),
            "{mode:?} the file behind the alias is never opened"
        );
    }
}

// ---------------------------------------------------------------------------
// T33, T34: list and walk skip the folder; a sibling is not fenced
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t33_walk_and_list_omit_the_sync_folder_and_keep_a_sibling() {
    for mode in BOTH {
        let rig = Rig::with(Fake::new(mode), false);
        let root = rig.pick("/data");
        rig.bind("/data/vault");
        let ctx = rig.ctx();
        let listed = ctx.list_at(&Addr::Root(&root), "", 10).expect("the root lists");
        assert_eq!(names(&listed), ["notes", "vault2"], "{mode:?} list");
        let walked = ctx.walk_at(&Addr::Root(&root), "", &caps()).expect("the root walks");
        let rels: Vec<&str> = walked.files.iter().map(|file| file.rel.as_str()).collect();
        assert_eq!(rels, ["notes/a.txt", "vault2/x.txt"], "{mode:?} walk");
        assert!(!rig.file_is_open_below("/data/vault"), "{mode:?} the walk never enters the folder");
        assert_eq!(ctx.walk_at(&Addr::Root(&root), "vault2", &caps()).expect("a sibling walks").files.len(), 1);
    }
}

#[test]
fn folder_sync_t34_a_sibling_that_shares_a_name_prefix_is_not_fenced() {
    for mode in BOTH {
        let rig = Rig::with(Fake::new(mode), false);
        let root = rig.pick("/data");
        rig.bind("/data/vault");
        let ctx = rig.ctx();
        assert_eq!(ctx.hash_at(&Addr::Root(&root), "vault2/x.txt").err(), None, "{mode:?} hash");
        assert_eq!(read_codes(&rig, &root, &["vault2/x.txt"]), vec![None], "{mode:?} read");
        assert_eq!(ctx.write(&write_args(&root, "vault2/new.txt", 1), b"abc").err(), None, "{mode:?} write");
        assert_eq!(ctx.list_at(&Addr::Root(&root), "vault2", 10).err(), None, "{mode:?} list");
    }
}

// ---------------------------------------------------------------------------
// T35: the record is read on every call
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t35_a_later_pick_and_a_later_forget_take_effect_on_the_next_call() {
    let rig = Rig::new();
    let root = rig.pick("/data");
    let addr = Addr::Root(&root);
    assert_eq!(rig.ctx().hash_at(&addr, "vault/slot.bin").err(), None, "no sync folder yet");
    rig.bind("/data/vault");
    assert_eq!(rig.ctx().hash_at(&addr, "vault/slot.bin").err(), SYNC, "picked after the root was bound");
    rig.forget_sync();
    assert_eq!(rig.ctx().hash_at(&addr, "vault/slot.bin").err(), None, "forgotten");
    rig.bind("/data/vault2");
    assert_eq!(rig.ctx().hash_at(&addr, "vault/slot.bin").err(), None, "another folder is the sync folder now");
    assert_eq!(rig.ctx().hash_at(&addr, "vault2/x.txt").err(), SYNC);
}

// ---------------------------------------------------------------------------
// T36: a record that names no sync folder refuses nothing
// ---------------------------------------------------------------------------

fn passes_with_record(rig: &Rig, root: &str, why: &str) {
    assert_eq!(rig.ctx().hash_at(&Addr::Root(root), "vault/slot.bin").err(), None, "{why}");
    assert_eq!(rig.ctx().check_root_at(&Addr::Root(root)).err(), None, "{why}");
}

#[test]
fn folder_sync_t36_garbage_newer_unknown_kind_null_root_and_unreadable_records_refuse_nothing() {
    let rig = Rig::new();
    let root = rig.pick("/data");
    rig.bind("/data/vault");
    let good = fs::read(&rig.record_path).expect("the producer wrote the record");
    let edit = |change: &dyn Fn(&mut Value)| {
        let mut value: Value = serde_json::from_slice(&good).unwrap();
        change(&mut value);
        fs::write(&rig.record_path, serde_json::to_vec(&value).unwrap()).unwrap();
    };

    fs::write(&rig.record_path, b"not json {").unwrap();
    passes_with_record(&rig, &root, "garbage");
    edit(&|value| value["v"] = Value::from(2));
    passes_with_record(&rig, &root, "newer v");
    edit(&|value| value["root"]["kind"] = Value::from("future"));
    passes_with_record(&rig, &root, "unknown root kind");
    edit(&|value| value["root"] = Value::Null);
    passes_with_record(&rig, &root, "null root");
    edit(&|value| value["root"]["canon"] = Value::from(""));
    passes_with_record(&rig, &root, "empty canon");
    fs::write(&rig.record_path, &good).unwrap();
    assert_eq!(rig.ctx().hash_at(&Addr::Root(&root), "vault/slot.bin").err(), SYNC, "the producer's record fences");
    fs::remove_file(&rig.record_path).unwrap();
    passes_with_record(&rig, &root, "missing");
    fs::create_dir(&rig.record_path).unwrap();
    passes_with_record(&rig, &root, "unreadable (a directory at the record path)");
}

#[test]
fn folder_sync_t36_forget_through_the_producer_refuses_nothing() {
    let (rig, root) = Rig::bound();
    assert_eq!(rig.ctx().hash_at(&Addr::Root(&root), "vault/slot.bin").err(), SYNC);
    rig.forget_sync();
    passes_with_record(&rig, &root, "forgotten by the producer");
}

// ---------------------------------------------------------------------------
// T38: a refused Once call keeps its budget
// ---------------------------------------------------------------------------

fn sub() -> SubjectArg {
    SubjectArg { kind: "assistant".to_owned(), id: "a1".to_owned() }
}

/// A Once grant over `dir` with a handle in a fresh run, made through the pick, the
/// run and the create the commands run.
fn once_handle(rig: &Rig, dir: &str) -> String {
    let ctx = rig.ctx();
    let claim = match ctx.grant_pick(Some(logical(dir)), NOW).expect("the grant pick passes") {
        GrantPickReply::Picked { claim, .. } => claim,
        other => panic!("{other:?}"),
    };
    let run = ctx.run_open(&sub(), &[], false).expect("the run opens").run;
    let args = CreateArgs {
        claim,
        subject: sub(),
        rights: ["discover", "read", "create"].iter().map(|right| (*right).to_owned()).collect(),
        duration: "once".to_owned(),
        run: Some(run),
        name: None,
        auto: None,
    };
    ctx.grant_create(&args, NOW).expect("the grant is created").handle.expect("a handle is minted in the run")
}

fn handle_write(handle: &str, rel: &str, n: u64) -> WriteArgs {
    WriteArgs { root: None, handle: Some(handle.to_owned()), ..write_args("", rel, n) }
}

#[test]
fn folder_sync_t38a_a_path_refused_inside_the_body_keeps_the_once_budget() {
    let rig = Rig::new();
    let handle = once_handle(&rig, "/data");
    rig.bind("/data/vault");
    let ctx = rig.ctx();
    assert_eq!(ctx.write(&handle_write(&handle, "vault/new.txt", 1), b"abc").err(), SYNC);
    assert_eq!(rig.grant_count(), 1, "the refusal released the budget");
    assert!(ctx.write(&handle_write(&handle, "notes/new.txt", 2), b"abc").is_ok(), "the budget is still there");
    assert_eq!(ctx.write(&handle_write(&handle, "notes/again.txt", 3), b"abc").err(), Some(Code::GrantExpired));
}

#[test]
fn folder_sync_t38b_a_root_refused_at_the_address_keeps_the_once_budget() {
    let rig = Rig::new();
    let handle = once_handle(&rig, "/data/vault");
    rig.bind("/data/vault");
    let ctx = rig.ctx();
    assert_eq!(ctx.write(&handle_write(&handle, "new.txt", 1), b"abc").err(), SYNC);
    assert_eq!(rig.grant_count(), 1, "the refusal released the budget");
    assert!(!rig.fake.exists("/data/vault/new.txt"));
    rig.forget_sync();
    assert!(rig.ctx().write(&handle_write(&handle, "new.txt", 2), b"abc").is_ok(), "the budget is still there");
}

// ---------------------------------------------------------------------------
// T39: the picks
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t39_both_picks_refuse_the_sync_folder_and_a_folder_inside_it() {
    let rig = Rig::new();
    rig.bind("/data/vault");
    let ctx = rig.ctx();
    for dir in ["/data/vault", "/data/vault/sub"] {
        assert_eq!(ctx.pick(Some(logical(dir)), AT).err(), SYNC, "workspace pick of {dir}");
        assert_eq!(ctx.grant_pick(Some(logical(dir)), NOW).err(), SYNC, "grant pick of {dir}");
    }
    assert!(!with_roots(&rig.lock, &rig.roots_path, |roots| roots.contains(&logical("/data/vault").to_string_lossy())));
    // A folder around the sync folder, and a sibling, are allowed.
    assert!(ctx.pick(Some(logical("/data")), AT).is_ok());
    assert!(ctx.grant_pick(Some(logical("/data")), NOW).is_ok());
    assert!(ctx.pick(Some(logical("/data/vault2")), AT).is_ok());
}

// ---------------------------------------------------------------------------
// T40: a link to the sync folder
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t40_a_link_to_the_sync_folder_is_skipped_by_walk_and_refused_by_read() {
    for mode in BOTH {
        let rig = Rig::with(Fake::new(mode), false);
        rig.fake.link("/data/lnk", "/data/vault");
        let root = rig.pick("/data");
        rig.bind("/data/vault");
        let walked = rig.ctx().walk_at(&Addr::Root(&root), "", &caps()).expect("the root walks");
        assert!(walked.files.iter().all(|file| !file.rel.starts_with("lnk/")), "{mode:?}");
        assert_eq!(read_codes(&rig, &root, &["lnk/slot.bin"]), vec![Some("link".to_owned())], "{mode:?}");    }
}

// ---------------------------------------------------------------------------
// T42: with no sync folder the calls are the calls of today
// ---------------------------------------------------------------------------

fn exercise(rig: &Rig, root: &str) -> Calls {
    let ctx = rig.ctx();
    let addr = Addr::Root(root);
    ctx.check_root_at(&addr).unwrap();
    ctx.list_at(&addr, "", 10).unwrap();
    ctx.walk_at(&addr, "", &caps()).unwrap();
    ctx.hash_at(&addr, "vault/slot.bin").unwrap();
    assert_eq!(read_codes(rig, root, &["notes/a.txt"]), vec![None]);
    ctx.write(&write_args(root, "notes/new.txt", 1), b"abc").unwrap();
    rig.fake.calls()
}

#[test]
fn folder_sync_t42_no_record_makes_exactly_the_calls_of_a_rig_without_a_sync_source() {
    let wired = Rig::new();
    let wired_root = wired.pick("/data");
    let off = Rig::new();
    let off_root = off.pick("/data");
    wired.fake.clear_ident_reads();
    off.fake.clear_ident_reads();
    // Same calls, but the second rig has no sync source at all.
    let wired_calls = exercise(&wired, &wired_root);
    let off_calls = {
        let ctx = Ctx { sync: SyncSource::Off, ..off.ctx() };
        let addr = Addr::Root(&off_root);
        ctx.check_root_at(&addr).unwrap();
        ctx.list_at(&addr, "", 10).unwrap();
        ctx.walk_at(&addr, "", &caps()).unwrap();
        ctx.hash_at(&addr, "vault/slot.bin").unwrap();
        let rels = ["notes/a.txt".to_owned()];
        ctx.read_many_at(&addr, &rels, &read_options()).unwrap();
        ctx.write(&write_args(&off_root, "notes/new.txt", 1), b"abc").unwrap();
        off.fake.calls()
    };
    assert_eq!(wired_calls, off_calls);
    assert_eq!(wired.fake.ident_reads(), off.fake.ident_reads(), "no identity read without a record");
}

// ---------------------------------------------------------------------------
// T43: no lock cycle between the record and the folder locks (diagnostic)
// ---------------------------------------------------------------------------

#[test]
fn folder_sync_t43_picks_and_forgets_against_calls_complete_without_a_deadlock() {
    let (rig, root) = Rig::bound();
    let rig = &rig;
    let root = root.as_str();
    std::thread::scope(|scope| {
        let flipper = scope.spawn(|| {
            for round in 0..200 {
                rig.bind("/data/vault");
                if round % 2 == 0 {
                    rig.forget_sync();
                }
            }
        });
        let caller = scope.spawn(|| {
            for _ in 0..200 {
                let listed: FResult<_> = rig.ctx().list_at(&Addr::Root(root), "", 10);
                assert!(listed.is_ok(), "the root lists whether or not the folder is bound");
            }
        });
        flipper.join().expect("the record thread finishes");
        caller.join().expect("the calling thread finishes");
    });
}

// ---------------------------------------------------------------------------
// The fence of a document tree
// ---------------------------------------------------------------------------

const DEVICE: &str = crate::saf_tree::EXTERNAL_STORAGE_AUTHORITY;

/// The fence of the tree `root` against the sync folder `sync`.
fn tree_fence(sync: &str, root: &str) -> FResult<Fence> {
    let key = derive_key(DEVICE, sync).expect("a sync tree");
    fence_of_tree(Some(&key), DEVICE, root)
}

#[test]
fn folder_sync_tree_fence_compares_tree_keys() {
    const SYNC: &str = "primary:Work/Sync";
    for root in [SYNC, "primary:Work/Sync/a/b", "primary:work/SYNC"] {
        assert_eq!(tree_fence(SYNC, root), Err(Code::SyncFolder), "{root}");
    }

    let around = tree_fence(SYNC, "primary:Work").expect("a parent of the sync folder");
    for fold in [false, true] {
        for path in [&["Sync"][..], &["sync", "a"], &["SYNC", "a", "b"]] {
            assert!(around.covers(path, fold), "{path:?}");
        }
        for path in [&[][..], &["Sync2"], &["Syn"], &["a", "Sync"]] {
            assert!(!around.covers(path, fold), "{path:?}");
        }
    }

    // A sibling, a shared name start and another volume cover nothing by these names.
    for root in ["primary:Work/Other", "primary:Work/Sync2", "1A2B-3C4D:Work", "primary:Wor"] {
        let fence = tree_fence(SYNC, root).unwrap_or_else(|code| panic!("{root}: {code:?}"));
        assert!(!fence.covers(&["Sync"], false), "{root}");
    }

    let hangul = tree_fence("primary:\u{bb38}\u{c11c}/\u{b3d9}\u{ae30}", "primary:\u{bb38}\u{c11c}").unwrap();
    assert!(hangul.covers(&["\u{b3d9}\u{ae30}"], false));

    // Capital sigma, small sigma and final sigma are one folder.
    let greek = "primary:Work/\u{39f}\u{394}\u{39f}\u{3a3}";
    let above = tree_fence(greek, "primary:Work").unwrap();
    for name in ["\u{3bf}\u{3b4}\u{3bf}\u{3c3}", "\u{3bf}\u{3b4}\u{3bf}\u{3c2}"] {
        assert!(above.covers(&[name], false), "{name}");
        assert_eq!(tree_fence(greek, &format!("primary:Work/{name}")), Err(Code::SyncFolder), "{name}");
    }

    // The volume itself as the root: the names are joined with no leading slash.
    assert!(tree_fence("primary:Sync", "primary:").unwrap().covers(&["sync"], false));

    assert_eq!(fence_of_tree(None, DEVICE, SYNC), Ok(Fence::Open));
    for odd in ["Work", "home:Work"] {
        assert_eq!(tree_fence(SYNC, odd), Err(Code::SyncFolder), "{odd}");
    }
}

#[test]
fn folder_sync_android_calls_take_the_fence_of_their_check() {
    // These lines are compiled for Android only, so no host test can run them.
    let commands = include_str!("commands.rs");
    assert_eq!(commands.matches("fs.fence()").count(), 8);
    assert!(!commands.contains("android_fence") && !commands.contains("Fence::Open"));
}
