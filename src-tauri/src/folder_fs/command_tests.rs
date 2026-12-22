//! Host tests for the allow set, the root check and the command bodies (#1269 T6-1,
//! second half). Rows named `folder_*`; `cargo test --lib folder` selects them. A
//! row whose precondition is missing prints `SKIPPED <row>: <reason>`.

use std::cell::{Cell, RefCell};
use std::ffi::{OsStr, OsString};
use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::TryLockError;

use serde_json::Value;
use tauri::test::{mock_builder, mock_context, noop_assets, MockRuntime};
use tauri::utils::config::{AppDirectoriesOverride, AppDirectoryOverrides, FsScope};
use tauri::Manager;

use super::commands::{Ctx, PickReply, ReadOptions, RootsReply, WalkCapsArg};
use super::fake::{logical, Fake, FinalMode};
use super::grants::{new_state as new_grants, GrantsLock};
use super::roots::{
    check_pick, check_root, is_roots_temp_name, new_state, roots_file_path, with_roots, EnvInput, FileState, FolderRoots,
    Policy, RawEnv, RootsLock,
};
use super::sync_fence::SyncSource;
use super::walk::{self, WalkCaps, PER_FILE_MAX, TOTAL_MAX, WALK_MAX_BYTES, WALK_MAX_MS};
use super::{Code, FolderFs, Kind, Meta, RealFs};
use crate::durable_write::{FileOps, RealOps};

const OWN: &str = "io.github.yor42.risutanium";
const BOTH: [FinalMode; 2] = [FinalMode::Some, FinalMode::None];
const AT: u64 = 1_700_000_000_000;

fn skipped(row: &str, reason: &str) {
    println!("SKIPPED {row}: {reason}");
}

fn policy(fold: bool) -> Policy {
    Policy { fold, mount_check: false }
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Scratch {
        let path = std::env::temp_dir().join(format!("risu-folder-cmd-{}", uuid::Uuid::new_v4().simple()));
        fs::create_dir_all(&path).expect("create the scratch directory");
        Scratch(path)
    }

    fn path(&self) -> &Path {
        &self.0
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        if self.0.starts_with(std::env::temp_dir()) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }
}

/// A fake file system with the env directories, an allow-set lock and a real
/// scratch directory for the roots file.
struct Rig {
    fake: Fake,
    lock: RootsLock,
    grants: GrantsLock,
    roots_path: PathBuf,
    env: EnvInput,
    /// Owns the directory the roots file lives in. It is the last field so the
    /// hold on the roots file drops before the directory is removed.
    _scratch: Scratch,
}

impl Rig {
    fn with_fake(fake: Fake) -> Rig {
        fake.dir("/work/proj").dir("/home/u").dir("/appdata/risu");
        let scratch = Scratch::new();
        let roots_path = roots_file_path(&scratch.path().join("local"));
        Rig {
            fake,
            lock: new_state(),
            grants: new_grants(),
            roots_path,
            env: Ok(RawEnv {
                app_data: logical("/appdata/risu"),
                app_local_data: logical("/appdata/risu"),
                home: logical("/home/u"),
            }),
            _scratch: scratch,
        }
    }

    fn new(mode: FinalMode) -> Rig {
        Rig::with_fake(Fake::new(mode))
    }

    fn ctx<'a, O: FileOps>(&'a self, ops: &'a O) -> Ctx<'a, Fake, O> {
        Ctx {
            fs: &self.fake,
            ops,
            lock: &self.lock,
            grants: &self.grants,
            roots_path: &self.roots_path,
            env: &self.env,
            policy: policy(false),
            sync: SyncSource::Off,
        }
    }

    fn pick(&self, dir: &str) -> PickReply {
        self.ctx(&RealOps).pick(Some(logical(dir)), AT).expect("the pick passes")
    }

    fn consented(&self, root: &str) -> bool {
        with_roots(&self.lock, &self.roots_path, |r| r.contains(root))
    }

    /// The roots file's bytes: through the hold when there is one (a by-name read
    /// of a held file is a sharing violation), by name otherwise. It never opens
    /// the file, so it cannot start the hold. A read error on a hold fails the row.
    fn file_bytes(&self) -> Option<Vec<u8>> {
        let guard = self.lock.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if let Some(held) = guard.as_ref().and_then(|roots| roots.held_bytes()) {
            return Some(held.expect("the hold reads back"));
        }
        fs::read(&self.roots_path).ok()
    }

    /// The roots the file names, read as `file_bytes` reads it. A by-name
    /// `FolderRoots::load` of a held file is `Unreadable`, which would make a
    /// `!contains` assertion vacuous.
    fn file_roots(&self) -> Vec<String> {
        let bytes = self.file_bytes().expect("the roots file exists");
        let json: Value = serde_json::from_slice(&bytes).expect("the roots file is JSON");
        json["roots"].as_array().expect("a roots array").iter().map(|row| row["canon"].as_str().unwrap().to_owned()).collect()
    }

    fn plant(&self, bytes: &[u8]) {
        fs::create_dir_all(self.roots_path.parent().unwrap()).unwrap();
        fs::write(&self.roots_path, bytes).unwrap();
    }
}

fn root_text() -> String {
    logical("/work/proj").to_string_lossy().into_owned()
}

/// The real file system with a record of the order of steps; it can fail the
/// rename, and it reports whether the allow-set lock was held during each one.
struct Recorder<'a> {
    steps: RefCell<Vec<String>>,
    lock: Option<&'a RootsLock>,
    held_at_rename: RefCell<Vec<bool>>,
    /// Fails every kind of rename.
    fail_rename: Cell<bool>,
    /// Fails only the old file's rename aside (kind A), the temp's rename onto
    /// the target (kind B) or the side file's rename back (kind rollback).
    fail_away: Cell<bool>,
    fail_temp: Cell<bool>,
    fail_back: Cell<bool>,
    /// The side name of the write in progress, set by its rename aside.
    side: RefCell<Option<PathBuf>>,
    /// The temp of each write, pushed on the first temp rename of that write only.
    renamed_from: RefCell<Vec<PathBuf>>,
    /// Windows: at the first rename of each write, try to open the temp.
    #[cfg(windows)]
    probe_at_rename: Cell<bool>,
    #[cfg(windows)]
    probe_results: RefCell<Vec<Probe>>,
    /// Windows: at the first rename of each write, rename another file onto the
    /// temp's 8.3 name (its long name when the volume has none).
    #[cfg(windows)]
    attack_at_rename: Cell<bool>,
    /// One entry per write: `None` when the attack succeeded, else the OS error.
    #[cfg(windows)]
    attack_results: RefCell<Vec<Option<i32>>>,
}

/// What the opens of the temp returned during the rename: `None` is success, else
/// the raw OS error.
#[cfg(windows)]
#[derive(Debug)]
struct Probe {
    long_write: Option<i32>,
    long_read: Option<i32>,
    short_write: Option<i32>,
    /// The 8.3 name differs from the long name.
    has_short_name: bool,
}

impl<'a> Recorder<'a> {
    fn new(lock: Option<&'a RootsLock>) -> Recorder<'a> {
        Recorder {
            steps: RefCell::new(Vec::new()),
            lock,
            held_at_rename: RefCell::new(Vec::new()),
            fail_rename: Cell::new(false),
            fail_away: Cell::new(false),
            fail_temp: Cell::new(false),
            fail_back: Cell::new(false),
            side: RefCell::new(None),
            renamed_from: RefCell::new(Vec::new()),
            #[cfg(windows)]
            probe_at_rename: Cell::new(false),
            #[cfg(windows)]
            probe_results: RefCell::new(Vec::new()),
            #[cfg(windows)]
            attack_at_rename: Cell::new(false),
            #[cfg(windows)]
            attack_results: RefCell::new(Vec::new()),
        }
    }

    fn steps(&self) -> Vec<String> {
        self.steps.borrow().clone()
    }

    fn note(&self, step: &str) {
        self.steps.borrow_mut().push(step.to_owned());
    }

    /// Everything a rename of a roots write records, and the refusal. The kind
    /// follows from the names: a `to` that is a roots temp name is the old file
    /// renamed aside (`rename_away`), a `from` that is this write's side name is
    /// the rollback (`rename_back`), anything else is the write's own temp renamed
    /// onto the target (`rename`). A temp rename that is retried calls this again
    /// with the same `from`; only the first call of each write records, probes and
    /// attacks.
    fn at_rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        let away = to.file_name().and_then(|name| name.to_str()).map_or(false, is_roots_temp_name);
        let back = self.side.borrow().as_deref() == Some(from);
        if away {
            self.note("rename_away");
            *self.side.borrow_mut() = Some(to.to_path_buf());
            if self.fail_rename.get() || self.fail_away.get() {
                return Err(io::Error::new(io::ErrorKind::Other, "rename refused"));
            }
            return Ok(());
        }
        if back {
            self.note("rename_back");
            if self.fail_rename.get() || self.fail_back.get() {
                return Err(io::Error::new(io::ErrorKind::Other, "rename refused"));
            }
            return Ok(());
        }
        self.note("rename");
        let first = !self.renamed_from.borrow().iter().any(|seen| seen == from);
        if first {
            if let Some(lock) = self.lock {
                let blocked = matches!(lock.try_lock(), Err(TryLockError::WouldBlock));
                self.held_at_rename.borrow_mut().push(blocked);
            }
            self.renamed_from.borrow_mut().push(from.to_path_buf());
            #[cfg(windows)]
            {
                if self.probe_at_rename.get() {
                    self.probe_results.borrow_mut().push(probe_temp(from));
                }
                if self.attack_at_rename.get() {
                    let attempt = self.attack_results.borrow().len();
                    self.attack_results.borrow_mut().push(attack_temp(from, attempt));
                }
            }
        } else {
            println!("NOTE rename retried for {}", from.display());
        }
        if self.fail_rename.get() || self.fail_temp.get() {
            return Err(io::Error::new(io::ErrorKind::Other, "rename refused"));
        }
        Ok(())
    }
}

/// The 8.3 name of an existing path, or `None` when the call fails.
#[cfg(windows)]
fn short_name(path: &Path) -> Option<PathBuf> {
    use std::os::windows::ffi::{OsStrExt, OsStringExt};

    #[link(name = "kernel32")]
    extern "system" {
        fn GetShortPathNameW(long: *const u16, short: *mut u16, len: u32) -> u32;
    }

    let wide: Vec<u16> = path.as_os_str().encode_wide().chain(Some(0)).collect();
    let mut buffer = vec![0u16; 1024];
    // SAFETY: `wide` is NUL terminated and `buffer` holds `len` units.
    let written = unsafe { GetShortPathNameW(wide.as_ptr(), buffer.as_mut_ptr(), buffer.len() as u32) };
    if written == 0 || written as usize >= buffer.len() {
        return None;
    }
    buffer.truncate(written as usize);
    Some(PathBuf::from(OsString::from_wide(&buffer)))
}

#[cfg(windows)]
fn os_code(result: io::Result<()>) -> Option<i32> {
    result.err().map(|error| error.raw_os_error().unwrap_or(-1))
}

/// Opens of the temp that change no byte when they succeed: write without create
/// or truncate on the long name, read on the long name, write on the 8.3 name.
#[cfg(windows)]
fn probe_temp(long: &Path) -> Probe {
    let long_write = os_code(fs::OpenOptions::new().write(true).open(long).map(|_| ()));
    let long_read = os_code(fs::File::open(long).map(|_| ()));
    let short = short_name(long).filter(|short| short != long);
    let short_write = short.as_ref().and_then(|short| os_code(fs::OpenOptions::new().write(true).open(short).map(|_| ())));
    Probe { long_write, long_read, short_write, has_short_name: short.is_some() }
}

/// The planted root the attacker file names; a write that takes the attacker file
/// loads this root.
#[cfg(windows)]
fn planted_root() -> String {
    logical("/planted/elsewhere").to_string_lossy().into_owned()
}

/// The bytes of the attacker file, in the producer's key order.
#[cfg(windows)]
fn attacker_bytes() -> Vec<u8> {
    format!(r#"{{"v":1,"roots":[{{"canon":{},"at":{}}}]}}"#, serde_json::to_string(&planted_root()).unwrap(), AT).into_bytes()
}

/// Case A: another file renamed onto the temp's 8.3 name, or onto its long name
/// when the volume has no 8.3 name. Share mode applies to the file, not to a
/// name, so the long name is an attack too and this case never skips.
#[cfg(windows)]
fn attack_temp(temp: &Path, attempt: usize) -> Option<i32> {
    let attacker = temp.parent().unwrap().join(format!("attacker-{attempt}.json"));
    fs::write(&attacker, attacker_bytes()).expect("write the attacker file");
    let destination = match short_name(temp).filter(|short| short != temp) {
        Some(short) => short,
        None => {
            println!("NOTE folder_r39 case A by long name: no 8.3 name");
            temp.to_path_buf()
        }
    };
    os_code(fs::rename(&attacker, &destination))
}

impl FileOps for Recorder<'_> {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        self.note("create_synced");
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        self.note("create_empty");
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        self.note("append");
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        self.note("sync_file");
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        self.at_rename(from, to)?;
        RealOps.rename(from, to)
    }
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        self.at_rename(from, to)?;
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        self.note("sync_dir");
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        self.note("remove");
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
    fn create_dir_all(&self, dir: &Path) -> io::Result<()> {
        self.note("create_dir_all");
        fs::create_dir_all(dir)
    }
}

/// The fake with one canonicalize that fails with an error other than NotFound.
struct FailCanon<'a> {
    inner: &'a Fake,
    bad: PathBuf,
}

impl FolderFs for FailCanon<'_> {
    type Dir = <Fake as FolderFs>::Dir;
    type File = <Fake as FolderFs>::File;

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        if path == self.bad {
            return Err(io::Error::from(io::ErrorKind::PermissionDenied));
        }
        self.inner.canonicalize(path)
    }
    fn lstat(&self, path: &Path) -> io::Result<Meta> {
        self.inner.lstat(path)
    }
    fn open_root(&self, canon: &Path) -> io::Result<Self::Dir> {
        self.inner.open_root(canon)
    }
    fn lstat_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Meta> {
        self.inner.lstat_at(dir, name)
    }
    fn open_dir_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::Dir> {
        self.inner.open_dir_at(dir, name)
    }
    fn open_file_at(&self, dir: &Self::Dir, name: &OsStr) -> io::Result<Self::File> {
        self.inner.open_file_at(dir, name)
    }
    fn dir_meta(&self, dir: &Self::Dir) -> io::Result<Meta> {
        self.inner.dir_meta(dir)
    }
    fn file_meta(&self, file: &Self::File) -> io::Result<Meta> {
        self.inner.file_meta(file)
    }
    fn final_path_dir(&self, dir: &Self::Dir) -> Option<io::Result<PathBuf>> {
        self.inner.final_path_dir(dir)
    }
    fn final_path_file(&self, file: &Self::File) -> Option<io::Result<PathBuf>> {
        self.inner.final_path_file(file)
    }
    fn list(&self, dir: &Self::Dir) -> io::Result<Vec<(OsString, Meta)>> {
        self.inner.list(dir)
    }
    fn read_into(&self, file: &mut Self::File, buf: &mut [u8]) -> io::Result<usize> {
        self.inner.read_into(file, buf)
    }
}

/// Every path is canonical and a directory. For path-shape rows only.
struct Identity;

impl FolderFs for Identity {
    type Dir = ();
    type File = ();

    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        Ok(path.to_path_buf())
    }
    fn lstat(&self, _: &Path) -> io::Result<Meta> {
        Ok(Meta { kind: Kind::Dir, dev: 1, ino: 1, len: 0, attrs: 0, perm: None })
    }
    fn open_root(&self, _: &Path) -> io::Result<()> {
        unreachable!()
    }
    fn lstat_at(&self, _: &(), _: &OsStr) -> io::Result<Meta> {
        unreachable!()
    }
    fn open_dir_at(&self, _: &(), _: &OsStr) -> io::Result<()> {
        unreachable!()
    }
    fn open_file_at(&self, _: &(), _: &OsStr) -> io::Result<()> {
        unreachable!()
    }
    fn dir_meta(&self, _: &()) -> io::Result<Meta> {
        unreachable!()
    }
    fn file_meta(&self, _: &()) -> io::Result<Meta> {
        unreachable!()
    }
    fn final_path_dir(&self, _: &()) -> Option<io::Result<PathBuf>> {
        unreachable!()
    }
    fn final_path_file(&self, _: &()) -> Option<io::Result<PathBuf>> {
        unreachable!()
    }
    fn list(&self, _: &()) -> io::Result<Vec<(OsString, Meta)>> {
        unreachable!()
    }
    fn read_into(&self, _: &mut (), _: &mut [u8]) -> io::Result<usize> {
        unreachable!()
    }
}

fn env_of(app_data: &str, app_local_data: &str, home: &str) -> EnvInput {
    Ok(RawEnv { app_data: logical(app_data), app_local_data: logical(app_local_data), home: logical(home) })
}

fn root_code(f: &Fake, env: &EnvInput, root: &str, fold: bool) -> Result<PathBuf, Code> {
    check_root(f, env, &logical(root).to_string_lossy(), policy(fold))
}

// ---------------------------------------------------------------------------
// R4: the root check
// ---------------------------------------------------------------------------

fn r4_fake() -> Fake {
    let f = Fake::new(FinalMode::Some);
    f.dir("/work/proj")
        .dir("/work/app")
        .dir("/work/app2")
        .file("/work/file.txt", b"x")
        .dir("/home/u/Documents")
        .dir("/appdata/risu/inside")
        .dir("/wsl/ubuntu/home/u")
        .dir("/other");
    f.link("/work/link", "/other");
    f
}

#[test]
fn folder_r4_root_missing_for_a_file_a_missing_path_and_a_non_canonical_spelling() {
    let f = r4_fake();
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    for root in ["/work/file.txt", "/work/gone", "/work/link"] {
        assert_eq!(root_code(&f, &env, root, false).err(), Some(Code::RootMissing), "{root}");
    }
    // A spelling that is not the canonical one.
    assert_eq!(check_root(&f, &env, "/work/proj/../proj", policy(false)).err(), Some(Code::RootMissing));
    assert_eq!(root_code(&f, &env, "/work/proj", false).unwrap(), logical("/work/proj"));
}

#[test]
fn folder_r4_app_data_equal_inside_and_containing_but_app_vs_app2_allowed() {
    let f = r4_fake();
    let env = env_of("/work/app", "/appdata/risu", "/home/u");
    assert_eq!(root_code(&f, &env, "/work/app", false).err(), Some(Code::AppData));
    f.dir("/work/app/sub");
    assert_eq!(root_code(&f, &env, "/work/app/sub", false).err(), Some(Code::AppData));
    assert_eq!(root_code(&f, &env, "/work", false).err(), Some(Code::AppData));
    assert_eq!(root_code(&f, &env, "/appdata/risu", false).err(), Some(Code::AppData));
    assert_eq!(root_code(&f, &env, "/appdata/risu/inside", false).err(), Some(Code::AppData));
    // `app` and `app2` are not nested.
    assert!(root_code(&f, &env, "/work/app2", false).is_ok());
    let env2 = env_of("/work/app2", "/appdata/risu", "/home/u");
    assert!(root_code(&f, &env2, "/work/app", false).is_ok());
}

#[test]
fn folder_r4_drive_root_and_profile_root_come_before_app_data() {
    let f = r4_fake();
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    // `/` contains app data too, and still answers drive-root.
    assert_eq!(check_root(&f, &env, "/", policy(false)).err(), Some(Code::DriveRoot));
    assert_eq!(root_code(&f, &env, "/home/u", false).err(), Some(Code::ProfileRoot));
    assert!(root_code(&f, &env, "/home/u/Documents", false).is_ok());
    // A WSL distro home is not refused.
    assert!(root_code(&f, &env, "/wsl/ubuntu/home/u", false).is_ok());
    // The home contains app data: profile-root wins.
    let nested = env_of("/home/u/risu", "/home/u/risu", "/home/u");
    f.dir("/home/u/risu");
    assert_eq!(root_code(&f, &nested, "/home/u", false).err(), Some(Code::ProfileRoot));
}

#[test]
fn folder_r4_the_environment_is_canonicalized_before_the_comparison() {
    // A symlinked home: `/home/u` canonicalizes to `/var/home/u`.
    let f = Fake::new(FinalMode::Some);
    f.dir("/var/home/u/proj").dir("/appdata/risu");
    f.link("/home/u", "/var/home/u");
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    assert_eq!(root_code(&f, &env, "/var/home/u", false).err(), Some(Code::ProfileRoot));
    assert!(root_code(&f, &env, "/var/home/u/proj", false).is_ok());

    // An app local data directory that does not exist yet, below the picked root.
    let g = Fake::new(FinalMode::Some);
    g.dir("/work/proj").dir("/home/u");
    let env = env_of("/work/proj/appdata/data", "/work/proj/appdata/local", "/home/u");
    assert_eq!(root_code(&g, &env, "/work/proj", false).err(), Some(Code::AppData));
    // The same, for a symlinked parent of a missing directory.
    let h = Fake::new(FinalMode::Some);
    h.dir("/real/proj").dir("/home/u");
    h.link("/alias", "/real");
    let env = env_of("/alias/proj/data", "/alias/proj/local", "/home/u");
    assert_eq!(root_code(&h, &env, "/real/proj", false).err(), Some(Code::AppData));
}

#[test]
fn folder_r4_a_resolver_or_canonicalize_failure_refuses_unusable() {
    let f = r4_fake();
    let env: EnvInput = Err(Code::Unusable);
    assert_eq!(root_code(&f, &env, "/work/proj", false).err(), Some(Code::Unusable));
    // A canonicalize failure other than NotFound, on any env directory.
    for bad in ["/home/u", "/appdata/risu"] {
        let wrapped = FailCanon { inner: &f, bad: logical(bad) };
        let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
        assert_eq!(
            check_root(&wrapped, &env, &logical("/work/proj").to_string_lossy(), policy(false)).err(),
            Some(Code::Unusable),
            "{bad}"
        );
    }
    // A drive root needs no env.
    assert_eq!(check_root(&f, &env, "/", policy(false)).err(), Some(Code::DriveRoot));
}

#[test]
fn folder_r4_windows_spellings_of_a_drive_root_and_a_share() {
    if !cfg!(windows) {
        return skipped("folder_r4_windows_spellings_of_a_drive_root_and_a_share", "Windows path syntax");
    }
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    for root in [r"\\?\C:\", r"\\?\UNC\srv\share\", r"\\?\UNC\srv\share"] {
        assert_eq!(check_root(&Identity, &env, root, policy(true)).err(), Some(Code::DriveRoot), "{root}");
    }
    // A directory below a share passes, and so do a `home/Documents`-like path.
    assert!(check_root(&Identity, &env, r"\\?\UNC\srv\share\proj", policy(true)).is_ok());
    // `C:\` is not the canonical spelling: the pick canonicalizes it first and refuses the root.
    let real = check_pick(&RealFs, &env, Path::new(r"C:\"), policy(true));
    assert_eq!(real.err(), Some(Code::DriveRoot));
}

#[test]
fn folder_r4_windows_verbatim_root_against_a_non_verbatim_environment() {
    if !cfg!(windows) {
        return skipped("folder_r4_windows_verbatim_root_against_a_non_verbatim_environment", "Windows path syntax");
    }
    let scratch = Scratch::new();
    // `temp_dir()` is not verbatim, and may be an 8.3 spelling; the canonical root is verbatim.
    fs::create_dir_all(scratch.path().join("local")).unwrap();
    fs::create_dir_all(scratch.path().join("other")).unwrap();
    let canon = fs::canonicalize(scratch.path()).unwrap();
    assert!(canon.to_string_lossy().starts_with(r"\\?\"));
    let env: EnvInput = Ok(RawEnv {
        app_data: scratch.path().join("data"),
        app_local_data: scratch.path().join("local"),
        home: std::env::temp_dir().join("risu-folder-no-such-home"),
    });
    let text = canon.to_string_lossy().into_owned();
    // The root contains both env directories, one of which does not exist.
    assert_eq!(check_root(&RealFs, &env, &text, policy(true)).err(), Some(Code::AppData));
    let inside = canon.join("other");
    assert!(check_root(&RealFs, &env, &inside.to_string_lossy(), policy(true)).is_ok());
}

// ---------------------------------------------------------------------------
// R21 and R29: floor directories and mount points
// ---------------------------------------------------------------------------

#[test]
fn folder_r21_a_root_in_or_equal_to_a_floor_directory_is_floor_dir() {
    let f = Fake::new(FinalMode::Some);
    for dir in [
        "/p/.ssh",
        "/p/.ssh/keys",
        "/p/.gnupg",
        "/p/.aws",
        "/p/.git",
        "/p/.docker",
        "/p/.SSH",
        "/p/.Git/sub",
        "/p/ssh",
        "/p/.sshx",
        "/p/ok",
    ] {
        f.dir(dir);
    }
    f.dir("/home/u").dir("/appdata/risu");
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    for refused in ["/p/.ssh", "/p/.ssh/keys", "/p/.gnupg", "/p/.aws", "/p/.git", "/p/.docker"] {
        assert_eq!(root_code(&f, &env, refused, false).err(), Some(Code::FloorDir), "{refused}");
        assert_eq!(root_code(&f, &env, refused, true).err(), Some(Code::FloorDir), "{refused} folded");
    }
    for allowed in ["/p/ssh", "/p/.sshx", "/p/ok"] {
        assert!(root_code(&f, &env, allowed, false).is_ok(), "{allowed}");
        assert!(root_code(&f, &env, allowed, true).is_ok(), "{allowed} folded");
    }
    // Case variants fold on an insensitive volume only.
    assert_eq!(root_code(&f, &env, "/p/.SSH", true).err(), Some(Code::FloorDir));
    assert_eq!(root_code(&f, &env, "/p/.Git/sub", true).err(), Some(Code::FloorDir));
    assert!(root_code(&f, &env, "/p/.SSH", false).is_ok());
}

#[test]
fn folder_r21_credential_trees_and_straddling_shape_roots_are_floor_dir() {
    let f = Fake::new(FinalMode::Some);
    for dir in [
        "/p/.kube",
        "/p/.azure",
        "/p/.password-store",
        "/p/Google",
        "/p/Google/Chrome/User Data",
        "/p/.config",
        "/p/Roaming/gcloud",
        "/p/Google Drive",
        "/p/Docs/Google/Photos",
        "/p/Profiles",
        "/p/Default",
    ] {
        f.dir(dir);
    }
    f.dir("/home/u").dir("/appdata/risu");
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    for refused in [
        "/p/.kube",
        "/p/.azure",
        "/p/.password-store",
        "/p/Google",
        "/p/Google/Chrome/User Data",
        "/p/.config",
        "/p/Roaming/gcloud",
    ] {
        assert_eq!(root_code(&f, &env, refused, false).err(), Some(Code::FloorDir), "{refused}");
        assert_eq!(root_code(&f, &env, refused, true).err(), Some(Code::FloorDir), "{refused} folded");
    }
    for allowed in ["/p/Google Drive", "/p/Docs/Google/Photos", "/p/Profiles", "/p/Default"] {
        assert!(root_code(&f, &env, allowed, false).is_ok(), "{allowed}");
        assert!(root_code(&f, &env, allowed, true).is_ok(), "{allowed} folded");
    }
}

#[test]
fn folder_r21_more_browser_and_mail_roots_are_floor_dir() {
    let f = Fake::new(FinalMode::Some);
    // Every real spelling of a table entry is refused without folding: a
    // lower-cased table entry would let the exact volume bind it.
    let exact = [
        "/p/Chromium",
        "/p/Chromium/User Data",
        "/p/Vivaldi",
        "/p/Vivaldi/User Data",
        "/p/Thunderbird",
        "/p/Thunderbird/Profiles",
        "/p/.thunderbird",
        "/p/Opera Software",
        "/p/Application Support",
        "/p/Application Support/Chromium",
        "/p/Application Support/Vivaldi",
        "/p/Google/Chrome Beta",
        "/p/Google/Chrome Dev",
        "/p/Google/Chrome SxS",
        "/p/Google/Chrome Canary",
        "/p/Microsoft/Edge Beta",
        "/p/Microsoft/Edge Dev",
        "/p/Microsoft/Edge SxS",
        "/p/Microsoft Edge Beta",
        "/p/Microsoft Edge Dev",
        "/p/Microsoft Edge Canary",
        "/p/com.operasoftware.Opera",
        "/p/com.operasoftware.OperaGX",
        "/p/com.opera.Opera",
        "/p/org.chromium.Chromium",
        "/p/com.vivaldi.Vivaldi",
        "/p/org.mozilla.firefox",
        "/p/legacy_credentials",
        "/p/google-chrome-beta",
        "/p/microsoft-edge-dev",
        "/p/.config/chromium",
        "/p/.config/vivaldi",
        "/p/.config/opera",
    ];
    let folded_only = ["/p/chromium", "/p/VIVALDI/user data", "/p/thunderbird", "/p/.THUNDERBIRD", "/p/opera software", "/p/application support"];
    let allowed = ["/p/Opera", "/p/Docs/Chromium/src", "/p/Thunderbird Backup", "/p/Vivaldi Concertos", "/p/.config/operator"];
    for dir in exact.iter().chain(&folded_only).chain(&allowed) {
        f.dir(dir);
    }
    f.dir("/home/u").dir("/appdata/risu");
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    for refused in exact {
        assert_eq!(root_code(&f, &env, refused, false).err(), Some(Code::FloorDir), "{refused}");
        assert_eq!(root_code(&f, &env, refused, true).err(), Some(Code::FloorDir), "{refused} folded");
    }
    for spelled in folded_only {
        assert_eq!(root_code(&f, &env, spelled, true).err(), Some(Code::FloorDir), "{spelled} folded");
        assert!(root_code(&f, &env, spelled, false).is_ok(), "{spelled} exact");
    }
    for ok in allowed {
        assert!(root_code(&f, &env, ok, false).is_ok(), "{ok}");
        assert!(root_code(&f, &env, ok, true).is_ok(), "{ok} folded");
    }
}

#[test]
fn folder_r29_a_mount_point_and_the_filesystem_root_are_drive_roots() {
    let f = Fake::new(FinalMode::Some);
    f.dir("/mnt/usb").dir("/work/proj").dir("/home/u").dir("/appdata/risu");
    f.set_dev("/mnt/usb", 2);
    let env = env_of("/appdata/risu", "/appdata/risu", "/home/u");
    let mounts = Policy { fold: false, mount_check: true };
    assert_eq!(check_root(&f, &env, &logical("/mnt/usb").to_string_lossy(), mounts).err(), Some(Code::DriveRoot));
    assert_eq!(check_root(&f, &env, "/", mounts).err(), Some(Code::DriveRoot));
    assert!(check_root(&f, &env, &logical("/work/proj").to_string_lossy(), mounts).is_ok());
    // The device test is a Unix rule, a parameter: without it a mount point passes.
    assert!(check_root(&f, &env, &logical("/mnt/usb").to_string_lossy(), policy(false)).is_ok());
}

#[test]
fn folder_r29_the_real_proc_mount_is_a_drive_root() {
    if !cfg!(target_os = "linux") || !Path::new("/proc/self").exists() {
        return skipped("folder_r29_the_real_proc_mount_is_a_drive_root", "no /proc on this host");
    }
    let env: EnvInput = Ok(RawEnv {
        app_data: PathBuf::from("/nonexistent-risu/app"),
        app_local_data: PathBuf::from("/nonexistent-risu/app"),
        home: PathBuf::from("/nonexistent-risu/home"),
    });
    let mounts = Policy { fold: false, mount_check: true };
    assert_eq!(check_root(&RealFs, &env, "/proc", mounts).err(), Some(Code::DriveRoot));
}

// ---------------------------------------------------------------------------
// R15: a root that goes away is root-missing in every command
// ---------------------------------------------------------------------------

#[test]
fn folder_r15_a_root_that_is_gone_renamed_or_replaced_is_root_missing_everywhere() {
    type Mutate = fn(&Fake);
    let cases: [(&str, Mutate); 4] = [
        ("deleted", |f| f.remove("/work/proj")),
        ("renamed", |f| f.rename("/work/proj", "/work/proj2")),
        ("case renamed", |f| f.rename("/work/proj", "/work/PROJ")),
        ("junction", |f| {
            f.remove("/work/proj");
            f.link("/work/proj", "/other");
        }),
    ];
    for mode in BOTH {
        for (name, mutate) in cases {
            let rig = Rig::with_fake(Fake::new(mode).insensitive());
            rig.fake.dir("/other");
            rig.fake.file("/work/proj/a.txt", b"a");
            rig.pick("/work/proj");
            assert!(rig.consented(&root_text()));
            mutate(&rig.fake);
            let ctx = rig.ctx(&RealOps);
            let root = root_text();
            let label = format!("{name} {mode:?}");
            let caps = WalkCapsArg { max_files: 10, max_bytes: WALK_MAX_BYTES, ms: WALK_MAX_MS };
            let options = ReadOptions { per_file: PER_FILE_MAX, total: TOTAL_MAX };
            assert_eq!(ctx.check_root(&root).err(), Some(Code::RootMissing), "check_root {label}");
            assert_eq!(ctx.list(&root, "", 10).err(), Some(Code::RootMissing), "list {label}");
            assert_eq!(ctx.walk(&root, "", &caps).err(), Some(Code::RootMissing), "walk {label}");
            assert_eq!(
                ctx.read_many(&root, &["a.txt".to_owned()], &options).err(),
                Some(Code::RootMissing),
                "read_many {label}"
            );
            assert_eq!(ctx.hash(&root, "a.txt").err(), Some(Code::RootMissing), "hash {label}");
        }
    }
}

// ---------------------------------------------------------------------------
// R17: the allow set
// ---------------------------------------------------------------------------

#[test]
fn folder_r17_an_unknown_root_is_not_consented_with_zero_fs_calls() {
    for mode in BOTH {
        let rig = Rig::new(mode);
        let ctx = rig.ctx(&RealOps);
        let root = root_text();
        let caps = WalkCapsArg { max_files: 10, max_bytes: 1, ms: 1 };
        let options = ReadOptions { per_file: 1, total: 1 };
        assert_eq!(ctx.check_root(&root).err(), Some(Code::NotConsented));
        assert_eq!(ctx.list(&root, "", 10).err(), Some(Code::NotConsented));
        assert_eq!(ctx.walk(&root, "", &caps).err(), Some(Code::NotConsented));
        assert_eq!(ctx.read_many(&root, &[], &options).err(), Some(Code::NotConsented));
        assert_eq!(ctx.hash(&root, "a.txt").err(), Some(Code::NotConsented));
        assert_eq!(rig.fake.total_calls(), 0, "{mode:?}");
        // Byte-exact: a case or separator variant of a consented root is not consented.
        rig.pick("/work/proj");
        let before = rig.fake.total_calls();
        assert_eq!(ctx.list(&root.to_uppercase(), "", 10).err(), Some(Code::NotConsented));
        assert_eq!(ctx.list(&format!("{root}/"), "", 10).err(), Some(Code::NotConsented));
        assert_eq!(rig.fake.total_calls(), before);
    }
}

#[test]
fn folder_r17_pick_adds_and_persists_and_a_cancel_changes_nothing() {
    let rig = Rig::new(FinalMode::Some);
    let ctx = rig.ctx(&RealOps);
    assert_eq!(ctx.pick(None, AT).unwrap(), PickReply::Cancelled { cancelled: true });
    assert!(rig.file_bytes().is_none());
    let reply = rig.pick("/work/proj");
    assert_eq!(reply, PickReply::Picked { canon: root_text(), label: "proj".to_owned(), kept: true });
    assert!(rig.consented(&root_text()));
    assert!(rig.file_roots().contains(&root_text()));
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Loaded);
    let text = String::from_utf8(rig.file_bytes().unwrap()).unwrap();
    let json: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(json["v"], 1);
    assert_eq!(json["roots"][0]["canon"], root_text());
    assert_eq!(json["roots"][0]["at"], AT);
    // A refused root is never added.
    let refused = ctx.pick(Some(logical("/home/u")), AT);
    assert_eq!(refused.err(), Some(Code::ProfileRoot));
    assert!(!rig.consented(&logical("/home/u").to_string_lossy()));
}

#[test]
fn folder_r17_retain_narrows_and_never_adds_and_forget_removes_exactly_one() {
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/a").dir("/work/b").dir("/work/c");
    for dir in ["/work/a", "/work/b", "/work/c"] {
        rig.pick(dir);
    }
    let ctx = rig.ctx(&RealOps);
    let a = logical("/work/a").to_string_lossy().into_owned();
    let b = logical("/work/b").to_string_lossy().into_owned();
    let c = logical("/work/c").to_string_lossy().into_owned();
    let never = logical("/work/never").to_string_lossy().into_owned();

    assert_eq!(ctx.retain(&[a.clone(), b.clone(), never.clone()]), RootsReply { roots: 2, kept: true });
    assert!(rig.consented(&a) && rig.consented(&b) && !rig.consented(&c) && !rig.consented(&never));
    assert_eq!(ctx.forget(&a), RootsReply { roots: 1, kept: true });
    assert!(!rig.consented(&a) && rig.consented(&b));
    let on_disk = rig.file_roots();
    assert!(on_disk.contains(&b) && !on_disk.contains(&a) && !on_disk.contains(&c) && on_disk.len() == 1);
    // Forgetting an unknown root removes nothing.
    assert_eq!(ctx.forget(&never), RootsReply { roots: 1, kept: true });
}

#[test]
fn folder_r17_forget_all_empties_memory_and_file() {
    let rig = Rig::new(FinalMode::Some);
    rig.pick("/work/proj");
    let ctx = rig.ctx(&RealOps);
    assert_eq!(ctx.forget_all().unwrap(), super::commands::EmptyReply {});
    assert!(!rig.consented(&root_text()));
    assert_eq!(rig.file_roots().len(), 0);
    assert_eq!(ctx.list(&root_text(), "", 10).err(), Some(Code::NotConsented));
}

fn unreadable_files() -> Vec<(&'static str, Vec<u8>)> {
    let named = format!(r#"{{"v":2,"roots":[{{"canon":{:?},"at":1}}]}}"#, root_text());
    vec![
        ("garbage", b"not json".to_vec()),
        ("newer", named.into_bytes()),
        ("wrong shape", br#"{"v":1}"#.to_vec()),
        ("no version", br#"{"roots":[]}"#.to_vec()),
        ("version zero", br#"{"v":0,"roots":[]}"#.to_vec()),
    ]
}

#[test]
fn folder_r17_an_unreadable_or_newer_file_honours_nothing_keeps_its_bytes_and_holds_session_picks() {
    for (name, bytes) in unreadable_files() {
        let rig = Rig::new(FinalMode::Some);
        rig.plant(&bytes);
        let ctx = rig.ctx(&RealOps);
        // Nothing in the file is honoured, even a root a newer build named.
        assert_eq!(ctx.list(&root_text(), "", 10).err(), Some(Code::NotConsented), "{name}");
        assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Unreadable, "{name}");

        // A pick is held in memory only.
        let reply = rig.pick("/work/proj");
        assert_eq!(reply, PickReply::Picked { canon: root_text(), label: "proj".to_owned(), kept: false }, "{name}");
        assert!(ctx.list(&root_text(), "", 10).is_ok(), "{name}: the session pick works");
        assert_eq!(rig.file_bytes().unwrap(), bytes, "{name}: pick left the bytes");

        // Retain and forget change memory only and answer kept:false.
        rig.fake.dir("/work/b");
        rig.pick("/work/b");
        let b = logical("/work/b").to_string_lossy().into_owned();
        assert_eq!(ctx.forget(&b), RootsReply { roots: 1, kept: false }, "{name}");
        assert!(!rig.consented(&b));
        assert_eq!(ctx.retain(&[root_text()]), RootsReply { roots: 1, kept: false }, "{name}");
        assert_eq!(rig.file_bytes().unwrap(), bytes, "{name}: retain and forget left the bytes");

        // forget_all replaces the file with an empty v1.
        ctx.forget_all().unwrap();
        assert_eq!(rig.file_bytes().unwrap(), br#"{"v":1,"roots":[]}"#.to_vec(), "{name}");
        assert!(!rig.consented(&root_text()));
        assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Loaded);
    }
}

#[test]
fn folder_r17_only_a_missing_file_is_missing_any_other_read_error_is_unreadable() {
    let rig = Rig::new(FinalMode::Some);
    assert_eq!(FolderRoots::load(&rig.roots_path).file_state(), FileState::Missing);
    // A directory where the file belongs reads with an error that is not NotFound.
    fs::create_dir_all(&rig.roots_path).unwrap();
    assert_eq!(FolderRoots::load(&rig.roots_path).file_state(), FileState::Unreadable);
    // The pick then stays in memory and the directory is untouched.
    let reply = rig.pick("/work/proj");
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }));
    assert!(rig.roots_path.is_dir());
}

/// The roots temp name as the name grammar defines it, written out here so a
/// wrong production matcher cannot also satisfy the test: `.folder-roots-`, 16
/// characters of `0-9a-f`, `.tmp`.
fn is_hand_written_roots_temp(name: &str) -> bool {
    let Some(rest) = name.strip_prefix(".folder-roots-") else {
        return false;
    };
    let Some(hex) = rest.strip_suffix(".tmp") else {
        return false;
    };
    hex.len() == 16 && hex.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

#[test]
fn folder_r36_the_write_sweeps_only_roots_temps_and_renames_one_in_the_files_directory() {
    let rig = Rig::new(FinalMode::Some);
    let dir = rig.roots_path.parent().unwrap().to_path_buf();
    fs::create_dir_all(&dir).unwrap();
    let stale = ".folder-roots-0123456789abcdef.tmp";
    let foreign = "risu-write-0123456789abcdef.tmp";
    let look_alikes = [
        // Upper-case hex with other digits than the stale name: an insensitive file
        // system would fold the same digits onto the stale file.
        ".folder-roots-FEDCBA9876543210.tmp",
        ".folder-roots-0123456789abcde.tmp",
        ".folder-roots-0123456789abcdef.tmp.bak",
        "x.folder-roots-0123456789abcdef.tmp",
    ];
    fs::write(dir.join(stale), b"stale").unwrap();
    fs::write(dir.join(foreign), b"foreign").unwrap();
    for name in look_alikes {
        fs::write(dir.join(name), b"look-alike").unwrap();
    }
    fs::write(dir.join("keep.txt"), b"other").unwrap();

    let recorder = Recorder::new(None);
    rig.ctx(&recorder).pick(Some(logical("/work/proj")), AT).unwrap();
    let steps = recorder.steps();
    assert_eq!(fs::read(dir.join(foreign)).unwrap(), b"foreign", "a store temp is not a roots temp: {steps:?}");
    let renamed_from = recorder.renamed_from.borrow().clone();
    // Windows: the creation of the missing file at the first use, then the pick.
    assert_eq!(renamed_from.len(), if cfg!(windows) { 2 } else { 1 }, "{renamed_from:?}");
    for temp in &renamed_from {
        let temp_name = temp.file_name().unwrap().to_string_lossy().into_owned();
        assert!(is_hand_written_roots_temp(&temp_name), "{temp_name}");
        assert_ne!(temp_name, stale, "the write names its own temp");
        assert_eq!(temp.parent(), rig.roots_path.parent(), "the temp sits beside the file");
    }
    assert!(!dir.join(stale).exists(), "the stale roots temp is swept");
    let position = |step: &str| steps.iter().position(|s| s == step).unwrap_or_else(|| panic!("{step} missing in {steps:?}"));
    assert!(position("remove") < position("rename"), "leftovers go first: {steps:?}");
    assert!(position("rename") < position("sync_dir"), "{steps:?}");
    assert!(!steps.contains(&"create_dir_all".to_owned()), "no mkdir of the roots directory: {steps:?}");
    for name in look_alikes {
        assert_eq!(fs::read(dir.join(name)).unwrap(), b"look-alike", "{name} is not a roots temp");
    }
    assert!(dir.join("keep.txt").exists(), "only roots temps are swept");
    assert!(rig.roots_path.exists());
    let names: Vec<String> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    assert!(!names.iter().any(|name| is_hand_written_roots_temp(name)), "no roots temp is left: {names:?}");
}

#[test]
fn folder_r40_a_write_that_creates_directories_flushes_them_into_their_parents_after_the_rename() {
    let rig = Rig::new(FinalMode::Some);
    let parent = rig.roots_path.parent().unwrap();
    // Directories the write creates: the missing ones from the file's directory up.
    let missing = parent.ancestors().take_while(|ancestor| !ancestor.exists()).count();
    assert!(missing >= 1, "the roots directory does not exist yet");

    let recorder = Recorder::new(None);
    rig.ctx(&recorder).pick(Some(logical("/work/proj")), AT).unwrap();
    let steps = recorder.steps();
    let rename = steps.iter().position(|s| s == "rename").unwrap_or_else(|| panic!("rename missing in {steps:?}"));
    let flushes: Vec<usize> = steps.iter().enumerate().filter(|(_, s)| *s == "sync_dir").map(|(i, _)| i).collect();
    // Windows: the first use creates the file (the write that makes the directories),
    // then the pick replaces it with one more flush.
    assert_eq!(flushes.len(), if cfg!(windows) { 2 + missing } else { 1 + missing }, "{steps:?}");
    assert!(flushes.iter().all(|at| *at > rename), "every flush follows the rename: {steps:?}");
    if cfg!(windows) {
        let away = steps.iter().position(|s| s == "rename_away").unwrap_or_else(|| panic!("rename_away missing in {steps:?}"));
        assert!(
            flushes[..1 + missing].iter().all(|at| *at < away),
            "the creation's flushes precede the pick's rename aside: {steps:?}"
        );
    }
}

#[cfg(windows)]
#[test]
fn folder_r39_during_a_roots_write_no_other_handle_opens_the_temp_or_renames_over_it() {
    let rig = Rig::new(FinalMode::Some);
    let dir = rig.roots_path.parent().unwrap().to_path_buf();
    let recorder = Recorder::new(None);
    recorder.probe_at_rename.set(true);
    recorder.attack_at_rename.set(true);
    let ctx = rig.ctx(&recorder);
    let root = root_text();
    let with_root =
        format!(r#"{{"v":1,"roots":[{{"canon":{},"at":{}}}]}}"#, serde_json::to_string(&root).unwrap(), AT).into_bytes();
    let empty = br#"{"v":1,"roots":[]}"#.to_vec();
    let check = |write: usize, kept: bool| {
        let attack = recorder.attack_results.borrow()[write];
        assert!(attack.is_some(), "write {write}: another file was renamed onto the temp's name: {attack:?}");
        let probe = &recorder.probe_results.borrow()[write];
        assert_eq!(probe.long_write, Some(32), "write {write}: {probe:?}");
        assert_eq!(probe.long_read, Some(32), "write {write}: {probe:?}");
        if probe.has_short_name {
            assert_eq!(probe.short_write, Some(32), "write {write}: {probe:?}");
        } else {
            skipped("folder_r39 short name", "no 8.3 name on this volume");
        }
        assert!(kept, "write {write}: the roots write reported not kept");
        assert!(!rig.file_roots().contains(&planted_root()), "write {write}: the planted root was loaded");
        let attacker = dir.join(format!("attacker-{write}.json"));
        assert_eq!(fs::read(&attacker).unwrap(), attacker_bytes(), "write {write}: the attacker file changed");
        fs::remove_file(&attacker).unwrap();
        let names: Vec<String> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert!(!names.iter().any(|name| is_hand_written_roots_temp(name)), "write {write}: a roots temp is left: {names:?}");
    };

    // The first use creates the file (write 0), then a replace by the pick (write 1)
    // and another by the forget (write 2).
    let picked = ctx.pick(Some(logical("/work/proj")), AT).unwrap();
    check(0, true);
    check(1, matches!(picked, PickReply::Picked { kept: true, .. }));
    assert_eq!(rig.file_bytes().unwrap(), with_root, "the pick's bytes");
    let forgotten = ctx.forget(&root);
    check(2, forgotten.kept);
    assert_eq!(rig.file_bytes().unwrap(), empty, "the forget's bytes");
    assert_eq!(recorder.attack_results.borrow().len(), 3, "one record for each write");
}

#[test]
fn folder_r17_every_mutation_writes_while_the_allow_set_lock_is_held() {
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    let recorder = Recorder::new(Some(&rig.lock));
    let ctx = rig.ctx(&recorder);
    ctx.pick(Some(logical("/work/proj")), AT).unwrap();
    ctx.pick(Some(logical("/work/b")), AT).unwrap();
    ctx.retain(&[root_text(), logical("/work/b").to_string_lossy().into_owned()]);
    ctx.forget(&root_text());
    ctx.forget_all().unwrap();
    let held = recorder.held_at_rename.borrow().clone();
    // Windows: the first use also creates the file, under the same lock.
    assert_eq!(held.len(), if cfg!(windows) { 6 } else { 5 }, "one write for each mutation");
    assert!(held.iter().all(|h| *h), "the lock was free during a rename: {held:?}");
    // The lock is released afterwards.
    assert!(rig.lock.try_lock().is_ok());
}

#[test]
fn folder_r17_failure_replies_pick_forget_retain_and_forget_all() {
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    rig.pick("/work/proj");
    let b = logical("/work/b").to_string_lossy().into_owned();

    let failing = Recorder::new(None);
    failing.fail_rename.set(true);
    let ctx = rig.ctx(&failing);

    // pick: the root is held in memory, kept:false
    let reply = ctx.pick(Some(logical("/work/b")), AT).unwrap();
    assert_eq!(reply, PickReply::Picked { canon: b.clone(), label: "b".to_owned(), kept: false });
    assert!(rig.consented(&b));
    // forget and retain narrow memory and answer kept:false
    assert_eq!(ctx.forget(&b), RootsReply { roots: 1, kept: false });
    assert!(!rig.consented(&b));
    assert_eq!(ctx.retain(&[]), RootsReply { roots: 0, kept: false });
    assert!(!rig.consented(&root_text()));
    // The file still names the first root: the failed writes changed nothing.
    assert!(rig.file_roots().contains(&root_text()));
    // A failed write keeps the file's state, and on Windows the hold.
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Loaded);
    #[cfg(windows)]
    assert_eq!(open_code(&read_options(), &rig.roots_path), Some(32), "the file is still held");
    // forget_all answers io and still empties memory
    rig.pick("/work/proj");
    assert!(rig.consented(&root_text()));
    assert_eq!(ctx.forget_all().err(), Some(Code::Io));
    assert!(!rig.consented(&root_text()));
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.len()), 0);
    // No temp is left behind by the failed writes.
    let names: Vec<String> = fs::read_dir(rig.roots_path.parent().unwrap())
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, vec![".folder-roots.json".to_owned()]);
}

// ---------------------------------------------------------------------------
// Commands: order, bounds, replies, unaddressable
// ---------------------------------------------------------------------------

#[test]
fn folder_commands_run_grammar_and_bounds_after_the_root_check_and_before_the_resolver() {
    for mode in BOTH {
        let rig = Rig::new(mode);
        rig.fake.file("/work/proj/a.txt", b"a");
        rig.pick("/work/proj");
        let ctx = rig.ctx(&RealOps);
        let root = root_text();
        let before = rig.fake.calls();
        assert_eq!(ctx.list(&root, "../x", 10).err(), Some(Code::Invalid));
        assert_eq!(ctx.list(&root, ".ssh", 10).err(), Some(Code::Floor));
        assert_eq!(ctx.list(&root, "", 5001).err(), Some(Code::Invalid));
        assert_eq!(ctx.hash(&root, "con").err(), Some(Code::Invalid));
        assert_eq!(ctx.hash(&root, ".env").err(), Some(Code::Floor));
        let after = rig.fake.calls();
        assert_eq!((after.list, after.open, after.read), (before.list, before.open, before.read), "{mode:?}");

        let walk_caps = |max_files, max_bytes, ms| WalkCapsArg { max_files, max_bytes, ms };
        assert_eq!(ctx.walk(&root, "", &walk_caps(5001, 1, 1)).err(), Some(Code::Invalid));
        assert_eq!(ctx.walk(&root, "", &walk_caps(1, WALK_MAX_BYTES + 1, 1)).err(), Some(Code::Invalid));
        assert_eq!(ctx.walk(&root, "", &walk_caps(1, 1, WALK_MAX_MS + 1)).err(), Some(Code::Invalid));
        let too_many: Vec<String> = (0..257).map(|i| format!("f{i}")).collect();
        let ok = ReadOptions { per_file: 1, total: 1 };
        assert_eq!(ctx.read_many(&root, &too_many, &ok).err(), Some(Code::Invalid));
        let big_file = ReadOptions { per_file: PER_FILE_MAX + 1, total: 1 };
        assert_eq!(ctx.read_many(&root, &[], &big_file).err(), Some(Code::Invalid));
        let big_total = ReadOptions { per_file: 1, total: TOTAL_MAX + 1 };
        assert_eq!(ctx.read_many(&root, &[], &big_total).err(), Some(Code::Invalid));
    }
}

#[test]
fn folder_read_many_replies_with_the_frame_and_hash_with_the_digest() {
    let rig = Rig::new(FinalMode::Some);
    rig.fake.file("/work/proj/a.txt", b"hello");
    rig.pick("/work/proj");
    let ctx = rig.ctx(&RealOps);
    let options = ReadOptions { per_file: PER_FILE_MAX, total: TOTAL_MAX };
    let frame = ctx.read_many(&root_text(), &["a.txt".to_owned(), ".env".to_owned()], &options).unwrap();
    let header_len = u32::from_le_bytes(frame[..4].try_into().unwrap()) as usize;
    let header: Value = serde_json::from_slice(&frame[4..4 + header_len]).unwrap();
    assert_eq!(header["v"], 1);
    assert_eq!(header["files"][0]["rel"], "a.txt");
    assert_eq!(header["files"][0]["len"], 5);
    assert_eq!(header["files"][1]["code"], "floor");
    assert_eq!(&frame[4 + header_len..], b"hello");
    let digest = ctx.hash(&root_text(), "a.txt").unwrap();
    assert_eq!(digest.size, 5);
    assert_eq!(digest.hash, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");
}

#[test]
fn folder_list_flags_names_the_grammar_refuses_and_walk_skips_them() {
    for mode in BOTH {
        let f = Fake::new(mode);
        f.file("/proj/a.txt", b"a").file("/proj/a?b", b"b").file("/proj/con", b"c").file("/proj/sub/ok.txt", b"d");
        f.file("/proj/sub/lpt1.log", b"e");
        let root = logical("/proj");
        let listed = walk::list(&f, &root, "", 20, false).unwrap();
        let flag = |name: &str| listed.entries.iter().find(|e| e.name == name).map(|e| e.unaddressable);
        assert_eq!(flag("a.txt"), Some(false), "{mode:?}");
        assert_eq!(flag("a?b"), Some(true), "{mode:?}");
        assert_eq!(flag("con"), Some(true), "{mode:?}");
        assert_eq!(flag("sub"), Some(false), "{mode:?}");
        let sub = walk::list(&f, &root, "sub", 20, false).unwrap();
        assert!(sub.entries.iter().any(|e| e.name == "lpt1.log" && e.unaddressable));
        let caps = WalkCaps { max_files: 100, max_bytes: WALK_MAX_BYTES, ms: WALK_MAX_MS };
        let walked = walk::walk(&f, &root, "", caps, false).unwrap();
        let rels: Vec<&str> = walked.files.iter().map(|f| f.rel.as_str()).collect();
        assert_eq!(rels, vec!["a.txt", "sub/ok.txt"], "{mode:?}");
    }
}

// ---------------------------------------------------------------------------
// R30, R32, R33, R34: the app's own directories
// ---------------------------------------------------------------------------

#[test]
fn folder_r30_the_key_commands_refuse_the_roots_file() {
    use crate::app_fs::{exists_key, remove_key_guarded};
    use crate::chunked_io::{read_key_range, write_chunk_key};
    use crate::durable_write::write_key_durable;
    use base64::{engine::general_purpose, Engine};

    let scratch = Scratch::new();
    let base = scratch.path().join("base");
    let original = br#"{"v":1,"roots":[]}"#;
    let keys = [".folder-roots.json", ".folder-roots-0123456789abcdef.tmp", ".folder-roots/roots.json"];
    for key in keys {
        let planted = base.join(key);
        fs::create_dir_all(planted.parent().unwrap()).unwrap();
        fs::write(&planted, original).unwrap();
    }
    let listing = |dir: &Path| -> Vec<String> {
        let mut names: Vec<String> =
            fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        names
    };
    let top = listing(&base);
    assert_eq!(top, vec![".folder-roots", ".folder-roots-0123456789abcdef.tmp", ".folder-roots.json"]);
    let chunk = general_purpose::STANDARD.encode(b"OVERWRITTEN");

    for key in keys {
        assert!(write_key_durable(&base, key, b"OVERWRITTEN").is_err(), "write_durable {key}");
        assert!(write_chunk_key(&base, key, "0123456789abcdef", 0, &chunk, true, false, None).is_err(), "write_chunk {key}");
        assert!(remove_key_guarded(&base, key).is_err(), "remove {key}");
        assert!(read_key_range(&base, key, 0, 64).is_err(), "read_range {key}");
        assert!(exists_key(&base, key).is_err(), "exists {key}");
        assert_eq!(fs::read(base.join(key)).unwrap(), original, "{key}");
    }
    assert_eq!(listing(&base), top);
    assert_eq!(listing(&base.join(".folder-roots")), vec!["roots.json".to_owned()]);
}

fn mock_app(directories: Option<AppDirectoriesOverride>) -> tauri::App<MockRuntime> {
    let mut context = mock_context(noop_assets());
    context.config_mut().identifier = OWN.into();
    context.config_mut().app.app_directories_override = directories;
    crate::app_plugins::<MockRuntime>(mock_builder(), std::env::consts::OS).build(context).expect("the mock app builds")
}

#[test]
fn folder_r32_the_roots_directory_is_outside_what_the_page_can_reach_on_the_real_resolver() {
    let app = mock_app(None);
    let data = app.path().app_data_dir().expect("an app data directory");
    let local = app.path().app_local_data_dir().expect("an app local data directory");
    // The production resolution itself, not a path the test picks.
    let file = super::commands::roots_path(app.path()).expect("the roots path resolves");
    assert_eq!(file, local.join(".folder-roots.json"));
    assert_eq!(file, roots_file_path(&local));
    let env = super::commands::raw_env(app.path()).expect("the environment resolves");
    assert_eq!((&env.app_data, &env.app_local_data), (&data, &local));
    assert_eq!(file.parent().unwrap(), local);
    assert_eq!(file.file_name().unwrap(), ".folder-roots.json");
    if cfg!(windows) {
        assert!(!local.starts_with(&data), "{} is under {}", local.display(), data.display());
    } else {
        // One directory: the file's name is a dot name, which the key rules refuse.
        assert_eq!(data, local);
    }
}

fn desktop_scope_lists() -> (Vec<PathBuf>, Vec<PathBuf>) {
    let text = include_str!("../../capabilities/desktop.json");
    let capability: Value = serde_json::from_str(text).expect("desktop.json is JSON");
    let strings = |list: &Value| -> Vec<PathBuf> {
        list.as_array().map(|a| a.iter().map(|v| PathBuf::from(v.as_str().unwrap())).collect()).unwrap_or_default()
    };
    for permission in capability["permissions"].as_array().unwrap() {
        if permission["identifier"] == "fs:scope" {
            return (strings(&permission["allow"]), strings(&permission["deny"]));
        }
    }
    panic!("desktop.json has no fs:scope");
}

fn reachable(scope: &tauri::scope::fs::Scope, path: &Path) -> bool {
    scope.is_allowed(path) && !scope.is_forbidden(path)
}

#[test]
fn folder_r33_the_fs_scope_never_reaches_the_roots_file_in_any_spelling() {
    let scratch = Scratch::new();
    let (data, local) = if cfg!(windows) {
        (scratch.path().join("roaming"), scratch.path().join("local"))
    } else {
        (scratch.path().join("home"), scratch.path().join("home"))
    };
    let directories = if cfg!(windows) {
        AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            data: Some(data.clone()),
            local_data: Some(local.clone()),
            ..Default::default()
        })
    } else {
        AppDirectoriesOverride::Root(data.clone())
    };
    let app = mock_app(Some(directories));
    assert_eq!(app.path().app_data_dir().unwrap(), data);
    assert_eq!(app.path().app_local_data_dir().unwrap(), local);
    fs::create_dir_all(&data).unwrap();
    fs::create_dir_all(&local).unwrap();
    let (allow, deny) = desktop_scope_lists();
    let scope = tauri::scope::fs::Scope::new(&app, &FsScope::Scope { allow, deny, require_literal_leading_dot: None })
        .expect("the desktop scope resolves");

    // The file, its temp and the old directory, each in the spellings the deny must catch.
    let spellings = [
        ".folder-roots.json",
        ".folder-roots.json.",
        ".folder-roots.json ",
        ".FOLDER-ROOTS.JSON",
        ".folder-roots-0123456789abcdef.tmp",
        ".folder-roots",
        ".folder-roots.",
        ".folder-roots ",
        ".FOLDER-ROOTS",
    ];
    let targets = |local: &Path| -> Vec<PathBuf> {
        let mut out = Vec::new();
        for spelling in spellings {
            out.push(local.join(spelling));
        }
        for spelling in [".folder-roots", ".folder-roots.", ".folder-roots ", ".FOLDER-ROOTS"] {
            out.push(local.join(spelling).join("roots.json"));
        }
        out
    };
    let check = |phase: &str| {
        let mut failures = Vec::new();
        for path in targets(&local) {
            if reachable(&scope, &path) {
                failures.push(format!("{phase}: reachable {}", path.display()));
            }
        }
        failures
    };
    let mut failures = check("absent");
    fs::write(local.join(".folder-roots.json"), br#"{"v":1,"roots":[]}"#).unwrap();
    fs::write(local.join(".folder-roots-0123456789abcdef.tmp"), b"temp").unwrap();
    fs::create_dir_all(local.join(".folder-roots")).unwrap();
    fs::write(local.join(".folder-roots").join("roots.json"), br#"{"v":1,"roots":[]}"#).unwrap();
    failures.extend(check("present"));
    // A dialog grant adds an allow entry; the deny still wins.
    scope.allow_directory(&local, true).expect("allow the local data directory");
    failures.extend(check("after a grant on the directory"));
    scope.allow_directory(local.parent().unwrap(), true).expect("allow the parent of the local data directory");
    failures.extend(check("after a grant on its parent"));
    // Positive control: the grants do reach an ordinary file, so a clean result is not vacuous.
    let control = local.join("control.json");
    fs::write(&control, b"{}").unwrap();
    assert!(reachable(&scope, &control), "the grants should reach {}", control.display());
    assert!(failures.is_empty(), "{failures:#?}");
}

#[test]
fn desktop_shell_the_key_commands_refuse_the_prefs_file_and_its_temp() {
    use crate::app_fs::{exists_key, remove_key_guarded};
    use crate::chunked_io::{read_key_range, write_chunk_key};
    use crate::durable_write::write_key_durable;
    use base64::{engine::general_purpose, Engine};

    let scratch = Scratch::new();
    let base = scratch.path().join("base");
    let original = br#"{"version":1,"closeToTray":true}"#;
    let keys = [".desktop-shell.json", ".desktop-shell-0123456789abcdef.tmp"];
    for key in keys {
        let planted = base.join(key);
        fs::create_dir_all(planted.parent().unwrap()).unwrap();
        fs::write(&planted, original).unwrap();
    }
    let chunk = general_purpose::STANDARD.encode(b"OVERWRITTEN");
    for key in keys {
        assert!(write_key_durable(&base, key, b"OVERWRITTEN").is_err(), "write_durable {key}");
        assert!(write_chunk_key(&base, key, "0123456789abcdef", 0, &chunk, true, false, None).is_err(), "write_chunk {key}");
        assert!(remove_key_guarded(&base, key).is_err(), "remove {key}");
        assert!(read_key_range(&base, key, 0, 64).is_err(), "read_range {key}");
        assert!(exists_key(&base, key).is_err(), "exists {key}");
        assert_eq!(fs::read(base.join(key)).unwrap(), original, "{key}");
    }
}

#[test]
fn desktop_shell_the_fs_scope_never_reaches_the_prefs_file_in_any_spelling() {
    let scratch = Scratch::new();
    let (data, local) = if cfg!(windows) {
        (scratch.path().join("roaming"), scratch.path().join("local"))
    } else {
        (scratch.path().join("home"), scratch.path().join("home"))
    };
    let directories = if cfg!(windows) {
        AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            data: Some(data.clone()),
            local_data: Some(local.clone()),
            ..Default::default()
        })
    } else {
        AppDirectoriesOverride::Root(data.clone())
    };
    let app = mock_app(Some(directories));
    fs::create_dir_all(&data).unwrap();
    fs::create_dir_all(&local).unwrap();
    let (allow, deny) = desktop_scope_lists();
    let scope = tauri::scope::fs::Scope::new(&app, &FsScope::Scope { allow, deny, require_literal_leading_dot: None })
        .expect("the desktop scope resolves");

    let spellings = [
        ".desktop-shell.json",
        ".desktop-shell.json.",
        ".desktop-shell.json ",
        ".DESKTOP-SHELL.JSON",
        ".desktop-shell-0123456789abcdef.tmp",
        ".desktop-shell",
        ".desktop-shell.",
        ".desktop-shell ",
        ".DESKTOP-SHELL",
    ];
    let targets = |local: &Path| -> Vec<PathBuf> {
        let mut out = Vec::new();
        for spelling in spellings {
            out.push(local.join(spelling));
        }
        for spelling in [".desktop-shell", ".desktop-shell.", ".desktop-shell ", ".DESKTOP-SHELL"] {
            out.push(local.join(spelling).join("prefs.json"));
        }
        out
    };
    let check = |phase: &str| {
        let mut failures = Vec::new();
        for path in targets(&local) {
            if reachable(&scope, &path) {
                failures.push(format!("{phase}: reachable {}", path.display()));
            }
        }
        failures
    };
    let mut failures = check("absent");
    fs::write(local.join(".desktop-shell.json"), br#"{"version":1,"closeToTray":true}"#).unwrap();
    fs::write(local.join(".desktop-shell-0123456789abcdef.tmp"), b"temp").unwrap();
    fs::create_dir_all(local.join(".desktop-shell")).unwrap();
    fs::write(local.join(".desktop-shell").join("prefs.json"), b"{}").unwrap();
    failures.extend(check("present"));
    // A dialog grant adds an allow entry; the deny still wins.
    scope.allow_directory(&local, true).expect("allow the local data directory");
    failures.extend(check("after a grant on the directory"));
    scope.allow_directory(local.parent().unwrap(), true).expect("allow the parent of the local data directory");
    failures.extend(check("after a grant on its parent"));
    // Positive control: the grants do reach an ordinary file, so a clean result is not vacuous.
    let control = local.join("control.json");
    fs::write(&control, b"{}").unwrap();
    assert!(reachable(&scope, &control), "the grants should reach {}", control.display());
    assert!(failures.is_empty(), "{failures:#?}");
}

#[test]
fn folder_r34_planted_files_at_the_old_spellings_are_never_loaded() {
    let dirs = Scratch::new();
    let (data, local) = if cfg!(windows) {
        (dirs.path().join("roaming"), dirs.path().join("local"))
    } else {
        (dirs.path().join("home"), dirs.path().join("home"))
    };
    let directories = if cfg!(windows) {
        AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            data: Some(data.clone()),
            local_data: Some(local.clone()),
            ..Default::default()
        })
    } else {
        AppDirectoriesOverride::Root(data.clone())
    };
    let app = mock_app(Some(directories));
    let app_data = app.path().app_data_dir().unwrap();
    let app_local = app.path().app_local_data_dir().unwrap();

    let folder = Scratch::new();
    fs::write(folder.path().join("a.txt"), b"a").unwrap();
    let canon = fs::canonicalize(folder.path()).unwrap();
    let text = canon.to_string_lossy().into_owned();
    let planted = format!(r#"{{"v":1,"roots":[{{"canon":{text:?},"at":1}}]}}"#);
    for spelling in ["folder-roots", "folder-roots.", "FOLDER-ROOTS", ".folder-roots-old", ".FOLDER-ROOTS."] {
        let dir = app_data.join(spelling);
        if fs::create_dir_all(&dir).is_ok() {
            let _ = fs::write(dir.join("roots.json"), &planted);
        }
    }
    // File spellings next to the real name. A case variant of the real name is
    // planted only where roaming and local data differ (Windows) and the file
    // system does not fold it onto the real file (macOS).
    let mut file_spellings = vec!["folder-roots.json", "roots.json", ".folder-roots-old.json"];
    if cfg!(windows) {
        file_spellings.push(".FOLDER-ROOTS.JSON");
    }
    fs::create_dir_all(&app_data).unwrap();
    for spelling in &file_spellings {
        fs::write(app_data.join(spelling), &planted).unwrap();
    }
    // The real roots file does not exist: only the planted spellings do.
    let roots_path = roots_file_path(&app_local);
    assert!(!roots_path.exists());

    let lock = new_state();
    let grants = new_grants();
    let env: EnvInput = Ok(RawEnv { app_data, app_local_data: app_local, home: dirs.path().join("no-home") });
    let ctx = Ctx { fs: &RealFs, ops: &RealOps, lock: &lock, grants: &grants, roots_path: &roots_path, env: &env, policy: Policy::host(), sync: SyncSource::Off };
    let options = ReadOptions { per_file: PER_FILE_MAX, total: TOTAL_MAX };
    assert_eq!(ctx.read_many(&text, &["a.txt".to_owned()], &options).err(), Some(Code::NotConsented));
    assert_eq!(ctx.list(&text, "", 10).err(), Some(Code::NotConsented));
    // A pick through the real file system works and writes only the real spelling.
    let reply = ctx.pick(Some(canon.clone()), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: true, .. }), "{reply:?}");
    assert!(roots_path.exists());
    assert!(ctx.list(&text, "", 10).is_ok());
    // The planted spellings are untouched: the write went to the real name only.
    for spelling in &file_spellings {
        assert_eq!(fs::read(data.join(spelling)).unwrap(), planted.as_bytes(), "{spelling}");
    }
}

/// Data directories for a mock app under `root`, spelled with the real identifier:
/// roaming and local data apart on Windows, one directory elsewhere.
fn app_dirs(root: &Path) -> (PathBuf, PathBuf, AppDirectoriesOverride) {
    if cfg!(windows) {
        let data = root.join("roaming").join(OWN);
        let local = root.join("local").join(OWN);
        let directories = AppDirectoriesOverride::Directories(AppDirectoryOverrides {
            data: Some(data.clone()),
            local_data: Some(local.clone()),
            ..Default::default()
        });
        (data, local, directories)
    } else {
        let data = root.join("home").join(OWN);
        (data.clone(), data.clone(), AppDirectoriesOverride::Root(data))
    }
}

/// Every entry directly in `dir` with its bytes (a directory has none), sorted.
fn entries_with_bytes(dir: &Path) -> Vec<(String, Vec<u8>)> {
    let mut out: Vec<(String, Vec<u8>)> = fs::read_dir(dir)
        .unwrap()
        .map(|e| {
            let e = e.unwrap();
            (e.file_name().to_string_lossy().into_owned(), fs::read(e.path()).unwrap_or_default())
        })
        .collect();
    out.sort();
    out
}

#[test]
fn folder_r35_an_old_roots_file_is_never_read_and_never_touched() {
    let dirs = Scratch::new();
    let (_, local, directories) = app_dirs(dirs.path());
    let app = mock_app(Some(directories));
    let app_data = app.path().app_data_dir().unwrap();
    let app_local = app.path().app_local_data_dir().unwrap();
    assert_eq!(app_local, local);

    let folder = Scratch::new();
    fs::write(folder.path().join("a.txt"), b"a").unwrap();
    let canon = fs::canonicalize(folder.path()).unwrap();
    let text = canon.to_string_lossy().into_owned();
    // The old producer's bytes: compact, `v` then `roots`, a row's `canon` then `at`.
    let old = format!(r#"{{"v":1,"roots":[{{"canon":{},"at":1}}]}}"#, serde_json::to_string(&text).unwrap());
    let old_dir = app_local.join(".folder-roots");
    fs::create_dir_all(&old_dir).unwrap();
    fs::write(old_dir.join("roots.json"), &old).unwrap();
    fs::write(old_dir.join("risu-write-0123456789abcdef.tmp"), b"old temp").unwrap();
    let before = entries_with_bytes(&old_dir);
    assert_eq!(before.len(), 2);

    let roots_path = super::commands::roots_path(app.path()).unwrap();
    let lock = new_state();
    let grants = new_grants();
    let env: EnvInput = Ok(RawEnv { app_data, app_local_data: app_local, home: dirs.path().join("no-home") });
    let ctx = Ctx { fs: &RealFs, ops: &RealOps, lock: &lock, grants: &grants, roots_path: &roots_path, env: &env, policy: Policy::host(), sync: SyncSource::Off };
    assert_eq!(ctx.list(&text, "", 10).err(), Some(Code::NotConsented));
    if cfg!(windows) {
        // The start creates the empty v1 file and holds it; the old file is not read.
        assert_eq!(with_roots(&lock, &roots_path, |r| r.file_state()), FileState::Loaded);
        assert!(roots_path.exists());
    } else {
        assert_eq!(with_roots(&lock, &roots_path, |r| r.file_state()), FileState::Missing);
    }
    assert_eq!(entries_with_bytes(&old_dir), before, "a read left the old file alone");

    let reply = ctx.pick(Some(canon), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: true, .. }), "{reply:?}");
    assert!(roots_path.exists());
    assert_eq!(entries_with_bytes(&old_dir), before, "a pick left the old file alone");

    ctx.forget_all().unwrap();
    assert_eq!(entries_with_bytes(&old_dir), before, "forget_all left the old file alone");
}

#[test]
fn folder_r37_the_store_boot_sweep_removes_only_store_temps() {
    use crate::app_fs::sweep_write_temps;

    let scratch = Scratch::new();
    let base = scratch.path().join("base");
    fs::create_dir_all(base.join(".folder-roots")).unwrap();
    fs::write(base.join("risu-write-0123456789abcdef.tmp"), b"store temp").unwrap();
    fs::write(base.join(".folder-roots.json"), br#"{"v":1,"roots":[]}"#).unwrap();
    fs::write(base.join(".folder-roots-0123456789abcdef.tmp"), b"roots temp").unwrap();
    fs::write(base.join(".folder-roots").join("roots.json"), br#"{"v":1,"roots":[]}"#).unwrap();

    let report = sweep_write_temps(&base, &[]);

    assert_eq!(report.removed, 1, "the store temp is the one removal: {:?}", report.failures);
    assert!(!base.join("risu-write-0123456789abcdef.tmp").exists());
    assert_eq!(fs::read(base.join(".folder-roots.json")).unwrap(), br#"{"v":1,"roots":[]}"#);
    assert_eq!(fs::read(base.join(".folder-roots-0123456789abcdef.tmp")).unwrap(), b"roots temp");
    assert!(base.join(".folder-roots").join("roots.json").exists());
}

#[cfg(windows)]
#[test]
fn folder_r33a_the_scope_refuses_the_roots_file_through_the_short_name_of_every_directory_on_its_path() {
    let dirs = Scratch::new();
    let (_, local, directories) = app_dirs(dirs.path());
    let app = mock_app(Some(directories));
    let (allow, deny) = desktop_scope_lists();
    let scope = tauri::scope::fs::Scope::new(&app, &FsScope::Scope { allow, deny, require_literal_leading_dot: None })
        .expect("the desktop scope resolves");
    let roots_file = super::commands::roots_path(app.path()).expect("the roots path resolves");
    // The directories from the identifier directory down to the roots file's own, none holding the file yet.
    let roots_dir = roots_file.parent().unwrap().to_path_buf();
    fs::create_dir_all(&roots_dir).unwrap();
    // A dialog grant over the parent of the identifier directory.
    scope.allow_directory(local.parent().unwrap(), true).expect("allow the parent");

    let alias = short_name(&local).expect("a short name for the identifier directory");
    // Controls: the grant reaches an existing ordinary file through both spellings.
    fs::write(local.join("control.json"), b"{}").unwrap();
    for control in [local.join("control.json"), alias.join("control.json")] {
        assert!(reachable(&scope, &control), "control {} should be reachable", control.display());
    }
    // Every directory on the chain with a short name that differs from its long name.
    let chain: Vec<PathBuf> =
        roots_dir.ancestors().take_while(|dir| *dir != local.parent().unwrap()).map(Path::to_path_buf).collect();
    let mut checked = 0;
    let mut failures = Vec::new();
    for dir in &chain {
        let Some(short) = short_name(dir).and_then(|short| short.file_name().map(|n| n.to_owned())) else {
            continue;
        };
        if Some(short.as_os_str()) == dir.file_name() {
            continue;
        }
        let rest = roots_file.strip_prefix(dir).unwrap();
        let through = dir.parent().unwrap().join(&short).join(rest);
        checked += 1;
        if reachable(&scope, &through) {
            failures.push(format!("absent: reachable {}", through.display()));
        }
    }
    if checked == 0 {
        skipped("folder_r33a", "no short names on this volume");
    }
    // With the file present: its own short name and the temp's name, under both spellings of the directory.
    fs::write(&roots_file, br#"{"v":1,"roots":[]}"#).unwrap();
    let mut names = vec![roots_file.file_name().unwrap().to_owned(), OsString::from(".folder-roots-0123456789abcdef.tmp")];
    if let Some(short) = short_name(&roots_file).and_then(|short| short.file_name().map(|n| n.to_owned())) {
        names.push(short);
    }
    for name in names {
        for parent in [&roots_dir, &alias] {
            let path = parent.join(&name);
            if reachable(&scope, &path) {
                failures.push(format!("present: reachable {}", path.display()));
            }
        }
    }
    assert!(failures.is_empty(), "{failures:#?}");
}

#[cfg(windows)]
#[test]
fn folder_r33b_planted_short_spellings_do_not_block_a_pick_and_are_left_alone() {
    let rig = Rig::new(FinalMode::Some);
    let dir = rig.roots_path.parent().unwrap().to_path_buf();
    fs::create_dir_all(&dir).unwrap();
    fs::create_dir(dir.join("FOLDER~1.JSO")).unwrap();
    fs::write(dir.join("FOLDER~1.TMP"), b"planted").unwrap();

    let reply = rig.pick("/work/proj");

    assert_eq!(reply, PickReply::Picked { canon: root_text(), label: "proj".to_owned(), kept: true });
    assert!(rig.file_roots().contains(&root_text()));
    assert!(dir.join("FOLDER~1.JSO").is_dir());
    assert_eq!(fs::read(dir.join("FOLDER~1.TMP")).unwrap(), b"planted");
    if short_name(&rig.roots_path).as_deref() == Some(rig.roots_path.as_path()) {
        skipped("folder_r33b", "no short name for the roots file on this volume");
    }
}

// ---------------------------------------------------------------------------
// R43 to R47: the roots file lifetime hold (#1532). The hold exists only on Windows.
// ---------------------------------------------------------------------------

/// The producer's bytes naming one root: compact, `v` then `roots`, a row's
/// `canon` then `at`.
#[cfg(windows)]
fn producer_bytes(root: &str) -> Vec<u8> {
    format!(r#"{{"v":1,"roots":[{{"canon":{},"at":{}}}]}}"#, serde_json::to_string(root).unwrap(), AT).into_bytes()
}

/// The raw OS error of an open with `options`, or `None` when it succeeds.
#[cfg(windows)]
fn open_code(options: &fs::OpenOptions, path: &Path) -> Option<i32> {
    os_code(options.open(path).map(|_| ()))
}

#[cfg(windows)]
fn read_options() -> fs::OpenOptions {
    let mut options = fs::OpenOptions::new();
    options.read(true);
    options
}

#[cfg(windows)]
fn write_options() -> fs::OpenOptions {
    let mut options = fs::OpenOptions::new();
    options.write(true);
    options
}

/// The 8.3 spelling of an existing path, `None` when the volume has none.
#[cfg(windows)]
fn alias_of(path: &Path) -> Option<PathBuf> {
    short_name(path).filter(|alias| alias != path)
}

/// The final path the system reports for an open handle.
#[cfg(windows)]
fn final_path_of(file: &fs::File) -> Option<PathBuf> {
    use std::ffi::c_void;
    use std::os::windows::ffi::OsStringExt;
    use std::os::windows::io::AsRawHandle;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetFinalPathNameByHandleW(file: *mut c_void, path: *mut u16, len: u32, flags: u32) -> u32;
    }

    let mut buffer = vec![0u16; 1024];
    // SAFETY: `buffer` holds `len` units and the handle is open for the call.
    let written = unsafe {
        GetFinalPathNameByHandleW(file.as_raw_handle().cast::<c_void>(), buffer.as_mut_ptr(), buffer.len() as u32, 0)
    };
    if written == 0 || written as usize >= buffer.len() {
        return None;
    }
    buffer.truncate(written as usize);
    Some(PathBuf::from(OsString::from_wide(&buffer)))
}

/// The real file system with a hook at each handle rename of a roots write. The
/// kind of a rename follows from its names: away (the target is renamed to a
/// side name), the temp onto the target, or back (the side onto the target).
#[cfg(windows)]
struct Hooks {
    target: PathBuf,
    steps: RefCell<Vec<String>>,
    side: RefCell<Option<PathBuf>>,
    alias: RefCell<Option<PathBuf>>,
    /// The raw error of a by-name open of the target at the temp rename, per write.
    target_open_at_temp_rename: RefCell<Vec<Option<i32>>>,
    /// The final path of the file a page-like create through the target's 8.3 name made.
    alias_created: RefCell<Vec<PathBuf>>,
    alias_create_errors: RefCell<Vec<String>>,
    /// Keep a duplicate of the temp's handle at the temp rename.
    duplicate_at_temp_rename: Cell<bool>,
    duplicate: Cell<usize>,
}

#[cfg(windows)]
impl Hooks {
    fn new(target: PathBuf) -> Hooks {
        Hooks {
            target,
            steps: RefCell::new(Vec::new()),
            side: RefCell::new(None),
            alias: RefCell::new(None),
            target_open_at_temp_rename: RefCell::new(Vec::new()),
            alias_created: RefCell::new(Vec::new()),
            alias_create_errors: RefCell::new(Vec::new()),
            duplicate_at_temp_rename: Cell::new(false),
            duplicate: Cell::new(0),
        }
    }

    fn note(&self, step: &str) {
        self.steps.borrow_mut().push(step.to_owned());
    }

    /// Deletes what the alias creates made, after the write.
    fn cleanup(&self) {
        for path in self.alias_created.borrow().iter() {
            let _ = fs::remove_file(path);
        }
    }
}

#[cfg(windows)]
impl FileOps for Hooks {
    fn create_synced(&self, temp: &Path, bytes: &[u8]) -> io::Result<()> {
        RealOps.create_synced(temp, bytes)
    }
    fn create_empty(&self, temp: &Path) -> io::Result<()> {
        RealOps.create_empty(temp)
    }
    fn append(&self, temp: &Path, offset: u64, bytes: &[u8]) -> io::Result<()> {
        RealOps.append(temp, offset, bytes)
    }
    fn sync_file(&self, path: &Path) -> io::Result<()> {
        RealOps.sync_file(path)
    }
    fn rename(&self, from: &Path, to: &Path) -> io::Result<()> {
        RealOps.rename(from, to)
    }
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        if to != self.target {
            self.note("rename_away");
            *self.alias.borrow_mut() = alias_of(&self.target);
            *self.side.borrow_mut() = Some(to.to_path_buf());
        } else if self.side.borrow().as_deref() == Some(from) {
            self.note("rename_back");
        } else {
            self.note("rename");
            self.target_open_at_temp_rename.borrow_mut().push(open_code(&read_options(), &self.target));
            let alias = self.alias.borrow_mut().take();
            if let Some(alias) = alias {
                match fs::OpenOptions::new().write(true).create_new(true).open(&alias) {
                    Ok(made) => match final_path_of(&made) {
                        Some(path) => self.alias_created.borrow_mut().push(path),
                        None => self.alias_create_errors.borrow_mut().push("no final path".to_owned()),
                    },
                    Err(error) => self.alias_create_errors.borrow_mut().push(error.to_string()),
                }
            }
            if self.duplicate_at_temp_rename.get() {
                self.duplicate.set(duplicate_handle(file));
            }
        }
        RealOps.rename_open(file, from, to)
    }
    fn sync_dir(&self, dir: &Path) -> io::Result<()> {
        self.note("sync_dir");
        RealOps.sync_dir(dir)
    }
    fn remove(&self, path: &Path) -> io::Result<()> {
        self.note("remove");
        RealOps.remove(path)
    }
    fn sleep_ms(&self, ms: u64) {
        RealOps.sleep_ms(ms)
    }
    fn temp_name(&self) -> String {
        RealOps.temp_name()
    }
}

/// A duplicate of `file`'s handle, as a raw value (0 when the call fails).
#[cfg(windows)]
fn duplicate_handle(file: &fs::File) -> usize {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    #[link(name = "kernel32")]
    extern "system" {
        fn GetCurrentProcess() -> *mut c_void;
        fn DuplicateHandle(
            source_process: *mut c_void,
            source: *mut c_void,
            target_process: *mut c_void,
            target: *mut *mut c_void,
            access: u32,
            inherit: i32,
            options: u32,
        ) -> i32;
    }

    const DUPLICATE_SAME_ACCESS: u32 = 2;
    let mut duplicate: *mut c_void = std::ptr::null_mut();
    // SAFETY: both process arguments are the current process pseudo handle, the source
    // handle is open for the call and `duplicate` is a valid out pointer.
    let done = unsafe {
        let process = GetCurrentProcess();
        DuplicateHandle(process, file.as_raw_handle().cast::<c_void>(), process, &mut duplicate, 0, 0, DUPLICATE_SAME_ACCESS)
    };
    if done == 0 {
        0
    } else {
        duplicate as usize
    }
}

#[cfg(windows)]
fn assert_still_held(rig: &Rig, label: &str) {
    let file = &rig.roots_path;
    let parent = file.parent().unwrap();
    assert_eq!(open_code(&read_options(), file), Some(32), "{label}: a by-name open of the file");
    match alias_of(file) {
        Some(alias) => assert_eq!(open_code(&read_options(), &alias), Some(32), "{label}: an open through the 8.3 name"),
        None => skipped("folder_r45 alias", "no 8.3 name on this volume"),
    }
    assert!(fs::remove_dir_all(parent).is_err(), "{label}: a recursive remove of the directory");
    assert!(file.exists(), "{label}: the file survives");
}

#[cfg(windows)]
fn assert_write_hooks(hooks: &Hooks, dir: &Path, label: &str) {
    let steps = hooks.steps.borrow().clone();
    let at_temp = hooks.target_open_at_temp_rename.borrow().clone();
    assert_eq!(at_temp, vec![Some(2)], "{label}: the target is absent, never open, when the temp is renamed in: {steps:?}");
    if hooks.alias_created.borrow().is_empty() && hooks.alias_create_errors.borrow().is_empty() {
        skipped("folder_r45 alias create", "no 8.3 name on this volume");
    } else {
        assert!(hooks.alias_create_errors.borrow().is_empty(), "{label}: {:?}", hooks.alias_create_errors.borrow());
        for made in hooks.alias_created.borrow().iter() {
            assert_ne!(made.file_name().unwrap(), ".folder-roots.json", "{label}: a page create took the live name");
        }
    }
    hooks.cleanup();
    let rename = steps.iter().position(|s| s == "rename").unwrap_or_else(|| panic!("{label}: no rename in {steps:?}"));
    assert!(!steps[rename..].contains(&"remove".to_owned()), "{label}: a by-name removal follows the rename: {steps:?}");
    let names: Vec<String> = fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    assert!(!names.iter().any(|name| is_hand_written_roots_temp(name)), "{label}: a roots temp is left: {names:?}");
}

#[cfg(windows)]
#[test]
fn folder_r43_a_started_session_holds_the_roots_file_against_every_other_handle() {
    let rig = Rig::new(FinalMode::Some);
    let root = root_text();
    let plant = producer_bytes(&root);
    rig.plant(&plant);
    let ctx = rig.ctx(&RealOps);
    assert!(ctx.check_root(&root).is_ok(), "the planted root is consented");

    let file = rig.roots_path.clone();
    let parent = file.parent().unwrap().to_path_buf();
    match alias_of(&file) {
        Some(alias) => {
            assert_eq!(open_code(&read_options(), &alias), Some(32), "an open for reading through the 8.3 name");
            assert_eq!(open_code(&write_options(), &alias), Some(32), "an open for writing through the 8.3 name");
            assert_eq!(os_code(fs::remove_file(&alias)), Some(32), "a delete through the 8.3 name");
        }
        None => skipped("folder_r43 alias", "no 8.3 name on this volume"),
    }
    assert_eq!(open_code(&read_options(), &file), Some(32), "an open for reading by the long name");
    assert_eq!(os_code(fs::remove_file(&file)), Some(32), "a delete by the long name");
    assert_eq!(os_code(fs::rename(&file, parent.join("renamed.json"))), Some(32), "a rename of the file");
    assert_eq!(os_code(fs::rename(&parent, parent.with_file_name("moved-local"))), Some(5), "a rename of the directory");
    assert!(fs::remove_dir_all(&parent).is_err(), "a recursive remove of the directory");
    assert!(rig.consented(&root));
    assert_eq!(rig.file_bytes().unwrap(), plant, "the file survives");
}

#[cfg(windows)]
#[test]
fn folder_r44_a_missing_file_is_created_empty_and_held_at_start() {
    let rig = Rig::new(FinalMode::Some);
    assert!(!with_roots(&rig.lock, &rig.roots_path, |r| r.contains(&root_text())));
    assert!(rig.roots_path.exists(), "the file is created");
    assert_eq!(open_code(&read_options(), &rig.roots_path), Some(32), "and held");
    *rig.lock.lock().unwrap() = None;
    assert_eq!(fs::read(&rig.roots_path).unwrap(), br#"{"v":1,"roots":[]}"#.to_vec());
}

#[cfg(windows)]
#[test]
fn folder_r45_the_file_stays_held_through_every_replacing_write() {
    let rig = Rig::new(FinalMode::Some);
    let dir = rig.roots_path.parent().unwrap().to_path_buf();
    // The first hold comes from the start, not from a write.
    rig.plant(&producer_bytes(&root_text()));
    rig.fake.dir("/work/b");

    let hooks = Hooks::new(rig.roots_path.clone());
    rig.ctx(&hooks).pick(Some(logical("/work/b")), AT).unwrap();
    assert_write_hooks(&hooks, &dir, "pick");
    assert_still_held(&rig, "pick");

    let hooks = Hooks::new(rig.roots_path.clone());
    rig.ctx(&hooks).forget(&root_text());
    assert_write_hooks(&hooks, &dir, "forget");
    assert_still_held(&rig, "forget");

    let hooks = Hooks::new(rig.roots_path.clone());
    rig.ctx(&hooks).retain(&[]);
    assert_write_hooks(&hooks, &dir, "retain");
    assert_still_held(&rig, "retain");

    let hooks = Hooks::new(rig.roots_path.clone());
    rig.ctx(&hooks).forget_all().unwrap();
    assert_write_hooks(&hooks, &dir, "forget_all");
    assert_still_held(&rig, "forget_all");
}

/// Clears the read-only attribute when dropped, so the scratch directory can go.
#[cfg(windows)]
struct Unlock(PathBuf);

#[cfg(windows)]
impl Drop for Unlock {
    fn drop(&mut self) {
        if let Ok(meta) = fs::metadata(&self.0) {
            let mut permissions = meta.permissions();
            permissions.set_readonly(false);
            let _ = fs::set_permissions(&self.0, permissions);
        }
    }
}

#[cfg(windows)]
#[test]
fn folder_r46_a_read_only_roots_file_is_not_honoured_and_not_replaced() {
    let rig = Rig::new(FinalMode::Some);
    let root = root_text();
    let plant = producer_bytes(&root);
    rig.plant(&plant);
    let mut permissions = fs::metadata(&rig.roots_path).unwrap().permissions();
    permissions.set_readonly(true);
    fs::set_permissions(&rig.roots_path, permissions).unwrap();
    let _unlock = Unlock(rig.roots_path.clone());

    let ctx = rig.ctx(&RealOps);
    assert_eq!(ctx.check_root(&root).err(), Some(Code::NotConsented));
    assert!(matches!(rig.pick("/work/proj"), PickReply::Picked { kept: false, .. }));
    assert_eq!(ctx.forget_all().err(), Some(Code::Io));
    drop(_unlock);
    assert_eq!(rig.file_bytes().unwrap(), plant, "the saved bytes are untouched");
}

#[cfg(windows)]
#[test]
fn folder_r47_a_file_another_process_holds_is_not_honoured_and_not_replaced() {
    use std::os::windows::fs::OpenOptionsExt;

    let rig = Rig::new(FinalMode::Some);
    let root = root_text();
    let plant = producer_bytes(&root);
    rig.plant(&plant);
    let holder = fs::OpenOptions::new().read(true).write(true).share_mode(0).open(&rig.roots_path).unwrap();
    let ctx = rig.ctx(&RealOps);
    assert!(!rig.consented(&root), "a file held past the retries is not honoured");
    drop(holder);
    assert_eq!(ctx.forget_all().err(), Some(Code::Io));
    assert_eq!(rig.file_bytes().unwrap(), plant, "the saved bytes are untouched");
    assert!(!rig.consented(&root));
}

#[cfg(windows)]
#[test]
fn folder_r48_a_directory_at_the_path_or_another_holder_leaves_the_file_alone() {
    use std::os::windows::fs::OpenOptionsExt;

    // A directory where the file belongs: not held, the directory is untouched.
    let rig = Rig::new(FinalMode::Some);
    fs::create_dir_all(&rig.roots_path).unwrap();
    assert!(matches!(rig.pick("/work/proj"), PickReply::Picked { kept: false, .. }));
    assert!(rig.roots_path.is_dir());
    assert_eq!(rig.ctx(&RealOps).forget_all().err(), Some(Code::Io));
    assert!(rig.roots_path.is_dir());

    // Another holder past the retries: nothing is written.
    let rig = Rig::new(FinalMode::Some);
    let plant = producer_bytes(&root_text());
    rig.plant(&plant);
    let holder = fs::OpenOptions::new().read(true).write(true).share_mode(0).open(&rig.roots_path).unwrap();
    assert!(matches!(rig.pick("/work/proj"), PickReply::Picked { kept: false, .. }));
    drop(holder);
    assert_eq!(rig.ctx(&RealOps).forget_all().err(), Some(Code::Io));
    assert_eq!(rig.file_bytes().unwrap(), plant, "the saved bytes are untouched");
}

/// Whether two handles refer to the same kernel object. `CompareObjectHandles` is
/// not in kernel32's import library, so it is bound from kernelbase directly.
#[cfg(windows)]
fn same_object(a: usize, b: usize) -> bool {
    use std::ffi::c_void;

    #[link(name = "kernelbase", kind = "raw-dylib")]
    extern "system" {
        fn CompareObjectHandles(first: *mut c_void, second: *mut c_void) -> i32;
    }

    // SAFETY: both values are open handles of this process for the call.
    unsafe { CompareObjectHandles(a as *mut c_void, b as *mut c_void) != 0 }
}

#[cfg(windows)]
fn close_handle(handle: usize) {
    use std::ffi::c_void;

    #[link(name = "kernel32")]
    extern "system" {
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    // SAFETY: `handle` is a duplicate this test owns and closes once.
    unsafe { CloseHandle(handle as *mut c_void) };
}

#[cfg(windows)]
#[test]
fn folder_r49_the_temp_handle_of_a_write_becomes_the_hold() {
    let rig = Rig::new(FinalMode::Some);
    rig.plant(&producer_bytes(&root_text()));
    rig.fake.dir("/work/b");
    let hooks = Hooks::new(rig.roots_path.clone());
    hooks.duplicate_at_temp_rename.set(true);
    rig.ctx(&hooks).pick(Some(logical("/work/b")), AT).unwrap();
    let duplicate = hooks.duplicate.get();
    assert_ne!(duplicate, 0, "the temp's handle was duplicated at its rename");
    let held = with_roots(&rig.lock, &rig.roots_path, |r| r.held_raw()).expect("a hold");
    let same = same_object(duplicate, held);
    close_handle(duplicate);
    assert!(same, "the hold is the temp's own handle, not a reopen by name");
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Loaded);
}

#[cfg(windows)]
fn dir_names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> =
        fs::read_dir(dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    names.sort();
    names
}

#[cfg(windows)]
#[test]
fn folder_r50_a_failed_temp_rename_rolls_back_and_a_failed_rollback_leaves_the_file_not_held() {
    // Case 0: the old file's rename aside fails; the old file stays at the target, still held.
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    rig.pick("/work/proj");
    let before = rig.file_bytes().unwrap();
    let recorder = Recorder::new(None);
    recorder.fail_away.set(true);
    let reply = rig.ctx(&recorder).pick(Some(logical("/work/b")), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }), "{reply:?}");
    assert_eq!(rig.file_bytes().unwrap(), before, "the old bytes are untouched");
    assert_eq!(open_code(&read_options(), &rig.roots_path), Some(32), "and held");
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Loaded);
    let dir = rig.roots_path.parent().unwrap();
    assert_eq!(dir_names(dir), vec![".folder-roots.json".to_owned()], "no temp or side file is left");

    // Case 1: only the temp's rename fails; the old file goes back, still held.
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    rig.pick("/work/proj");
    let before = rig.file_bytes().unwrap();
    let recorder = Recorder::new(None);
    recorder.fail_temp.set(true);
    let reply = rig.ctx(&recorder).pick(Some(logical("/work/b")), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }), "{reply:?}");
    assert_eq!(recorder.steps().iter().filter(|s| *s == "rename_back").count(), 1, "{:?}", recorder.steps());
    assert_eq!(rig.file_bytes().unwrap(), before, "the old bytes are back");
    assert_eq!(open_code(&read_options(), &rig.roots_path), Some(32), "and held");
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::Loaded);
    let dir = rig.roots_path.parent().unwrap();
    assert_eq!(dir_names(dir), vec![".folder-roots.json".to_owned()], "no temp or side file is left");

    // Case 2: the rollback fails too; nothing is held and nothing is written.
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    rig.pick("/work/proj");
    let recorder = Recorder::new(None);
    recorder.fail_temp.set(true);
    recorder.fail_back.set(true);
    let reply = rig.ctx(&recorder).pick(Some(logical("/work/b")), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }), "{reply:?}");
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::NotHeld);
    assert_eq!(rig.ctx(&RealOps).forget_all().err(), Some(Code::Io));
    let dir = rig.roots_path.parent().unwrap();
    assert!(!rig.roots_path.exists(), "the target is absent");
    let names = dir_names(dir);
    assert_eq!(names.len(), 1, "one side file: {names:?}");
    assert!(is_hand_written_roots_temp(&names[0]), "{names:?}");
    // The next start sweeps the side file and creates an empty v1.
    *rig.lock.lock().unwrap() = None;
    assert!(!rig.consented(&root_text()));
    assert_eq!(rig.file_bytes().unwrap(), br#"{"v":1,"roots":[]}"#.to_vec());
    assert_eq!(dir_names(dir), vec![".folder-roots.json".to_owned()]);
}

#[cfg(windows)]
#[test]
fn folder_r51_the_hold_is_taken_while_the_app_builds_before_any_webview() {
    let make_context = |directories: AppDirectoriesOverride| {
        let mut context = mock_context(noop_assets());
        context.config_mut().identifier = OWN.into();
        context.config_mut().app.app_directories_override = Some(directories);
        context
    };

    // The override resolves under the scratch directory without the plugin.
    let dirs = Scratch::new();
    let (_, local, directories) = app_dirs(dirs.path());
    {
        let app = mock_builder().build(make_context(directories)).expect("the plain mock app builds");
        let resolved = super::commands::roots_path(app.path()).expect("the roots path resolves");
        assert!(resolved.starts_with(dirs.path()), "{}", resolved.display());
    }

    // With the plugin, the state is filled and the file held by the end of the build.
    let (_, _, directories) = app_dirs(dirs.path());
    let app = mock_builder()
        .manage(new_state())
        .plugin(super::roots::hold_plugin::<MockRuntime>())
        .build(make_context(directories))
        .expect("the mock app with the hold builds");
    let file = roots_file_path(&local);
    assert!(app.state::<RootsLock>().lock().unwrap().is_some(), "the state is filled at build");
    assert!(file.exists(), "the file is created at build");
    assert_eq!(open_code(&read_options(), &file), Some(32), "and held");
    assert_eq!(fs::read_dir(&local).unwrap().count(), 1, "nothing else is left in the directory");

    // The hold goes before the scratch directory does.
    *app.state::<RootsLock>().lock().unwrap() = None;
    drop(app);

    // A start-up open that fails is stored as `NotHeld`, so no folder command reopens
    // the file inside the session.
    let blocked = Scratch::new();
    let (_, local, directories) = app_dirs(blocked.path());
    fs::create_dir_all(roots_file_path(&local)).unwrap();
    let app = mock_builder()
        .manage(new_state())
        .plugin(super::roots::hold_plugin::<MockRuntime>())
        .build(make_context(directories))
        .expect("the mock app builds when the hold fails");
    let stored = app.state::<RootsLock>().lock().unwrap().as_ref().map(|r| r.file_state());
    assert_eq!(stored, Some(FileState::NotHeld), "the state is stored at build, not left empty");
    drop(app);
}

#[test]
fn folder_r52_the_hold_plugin_is_registered_after_single_instance_and_outside_app_plugins() {
    let text = include_str!("../lib.rs").replace("\r\n", "\n");
    let app_plugins = text.find("pub fn app_plugins").expect("app_plugins");
    let run = text.find("pub fn run()").expect("run");
    let end = text.find("mod dependency_guard_tests").expect("the test module follows run");
    assert!(app_plugins < run && run < end);
    let plugins_body = &text[app_plugins..run];
    let run_body = &text[run..end];
    assert!(!plugins_body.contains("hold_plugin"), "the hold is not in app_plugins, which mock_app builds");
    let single = run_body.find("tauri_plugin_single_instance::init").expect("single instance");
    let hold = run_body.find("hold_plugin").expect("the hold plugin is registered in run");
    let setup = run_body.find(".setup(").expect("setup");
    assert!(single < hold && hold < setup, "single instance, then the hold, then setup: {single} {hold} {setup}");
    assert!(run_body.contains("release_for_exit"), "the exit arm releases the hold");
    let exit = run_body.find("RunEvent::Exit").expect("the exit arm");
    let release = run_body.find("release_for_exit").unwrap();
    assert!(exit < release);
}

#[cfg(windows)]
#[test]
fn folder_r53_a_holder_that_lets_go_during_the_start_ladder_does_not_cost_the_hold() {
    use std::os::windows::fs::OpenOptionsExt;

    let rig = Rig::new(FinalMode::Some);
    rig.plant(&producer_bytes(&root_text()));
    let holder = fs::OpenOptions::new().read(true).write(true).share_mode(0).open(&rig.roots_path).unwrap();
    let releaser = std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(120));
        drop(holder);
    });
    let state = FolderRoots::open(&rig.roots_path, &RealOps);
    releaser.join().unwrap();
    assert_eq!(state.file_state(), FileState::Loaded);
    assert!(state.contains(&root_text()));
    assert!(state.held_raw().is_some(), "the hold was taken after the other holder let go");
}

#[cfg(windows)]
#[test]
fn folder_r55_a_creation_that_fails_at_any_step_leaves_the_file_not_held_and_never_retries() {
    // Case 1: the creation's rename fails, then would succeed.
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    let recorder = Recorder::new(None);
    recorder.fail_rename.set(true);
    let reply = rig.ctx(&recorder).pick(Some(logical("/work/proj")), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }), "{reply:?}");
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::NotHeld);
    recorder.fail_rename.set(false);
    let reply = rig.ctx(&recorder).pick(Some(logical("/work/b")), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }), "a later pick does not create the file: {reply:?}");
    assert_eq!(rig.ctx(&recorder).forget_all().err(), Some(Code::Io));
    let dir = rig.roots_path.parent().unwrap();
    assert_eq!(dir_names(dir), Vec::<String>::new(), "neither the file nor a temp");

    // Case 2: a file where the roots directory belongs.
    let rig = Rig::new(FinalMode::Some);
    let local = rig.roots_path.parent().unwrap().to_path_buf();
    fs::write(&local, b"not a directory").unwrap();
    assert!(matches!(rig.pick("/work/proj"), PickReply::Picked { kept: false, .. }));
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::NotHeld);
    fs::remove_file(&local).unwrap();
    assert!(matches!(rig.pick("/work/proj"), PickReply::Picked { kept: false, .. }));
    assert!(!rig.roots_path.exists(), "no roots file");
}

#[cfg(windows)]
#[test]
fn folder_r56_a_write_with_no_hold_refuses_before_it_touches_the_disk() {
    let rig = Rig::new(FinalMode::Some);
    let mut roots = FolderRoots::load(&rig.roots_path);
    assert_eq!(roots.file_state(), FileState::Missing);
    assert!(!roots.add(root_text(), AT, &RealOps), "an unheld Missing state does not write");
    let parent = rig.roots_path.parent().unwrap();
    assert!(!parent.exists() || dir_names(parent).is_empty(), "no roots file or temp exists");
}

#[cfg(windows)]
#[test]
fn folder_r57_the_exit_release_frees_the_file_and_keeps_the_state_not_held() {
    let rig = Rig::new(FinalMode::Some);
    rig.fake.dir("/work/b");
    rig.pick("/work/proj");
    let before = rig.file_bytes().unwrap();
    super::roots::release_for_exit(&rig.lock);
    assert_eq!(with_roots(&rig.lock, &rig.roots_path, |r| r.file_state()), FileState::NotHeld);
    assert_eq!(open_code(&read_options(), &rig.roots_path), None, "the file is free for a restart child");
    let reply = rig.ctx(&RealOps).pick(Some(logical("/work/b")), AT).unwrap();
    assert!(matches!(reply, PickReply::Picked { kept: false, .. }), "a late command does not reopen: {reply:?}");
    assert_eq!(rig.file_bytes().unwrap(), before);
}

// ---------------------------------------------------------------------------
// Android: the five root commands answer through the saf authority; handles stay unsupported
// ---------------------------------------------------------------------------

#[test]
fn folder_c10_the_always_commands_run_through_the_gate_and_are_registered() {
    let source = include_str!("commands.rs").replace("\r\n", "\n");
    for name in ["folder_grant_always_set", "folder_grant_always_clear", "folder_grants_clear_delete_always"] {
        let start = source.find(&format!("pub(crate) async fn {name}(")).unwrap_or_else(|| panic!("{name} is defined"));
        let rest = &source[start..];
        let end = rest.find("#[tauri::command]").unwrap_or(rest.len());
        assert!(rest[..end].contains("run(app,"), "{name} goes through the gated run");
    }
    let lib = include_str!("../lib.rs").replace("\r\n", "\n");
    let list = &lib[lib.find("generate_handler!").expect("the handler list")..];
    let list = &list[..list.find(']').expect("the list end")];
    for name in ["folder_grant_always_set", "folder_grant_always_clear", "folder_grants_clear_delete_always"] {
        assert!(list.contains(&format!("folder_fs::commands::{name},")), "{name} is registered");
    }
    assert_eq!(super::platform_gate(false), Err(Code::FolderUnsupported));
}

#[test]
fn android_handle_calls_stay_unsupported() {
    use super::commands::{android_pick_reply, android_root_of};
    use crate::saf_tree::authority::PickReply as SafPickReply;

    // A handle names a desktop grant: every spelling of it is refused, with or without a root.
    for handle in ["0123456789abcdef0123456789abcdef", "bad", ""] {
        assert_eq!(android_root_of(None, Some(handle)), Err(Code::FolderUnsupported), "{handle:?}");
        assert_eq!(android_root_of(Some("saf:0123456789abcdef0123456789abcdef"), Some(handle)), Err(Code::FolderUnsupported));
    }
    assert_eq!(android_root_of(Some("saf:0123456789abcdef0123456789abcdef"), None), Ok("saf:0123456789abcdef0123456789abcdef"));
    assert_eq!(android_root_of(None, None), Err(Code::Invalid));
    // The grant, run and handle commands are gated off every non-desktop target.
    assert_eq!(super::platform_gate(false), Err(Code::FolderUnsupported));

    // An Android pick is never `kept:false`.
    assert_eq!(android_pick_reply(SafPickReply::Cancelled), PickReply::Cancelled { cancelled: true });
    assert_eq!(
        android_pick_reply(SafPickReply::Picked { canon: "saf:abc".into(), label: "Notes".into() }),
        PickReply::Picked { canon: "saf:abc".into(), label: "Notes".into(), kept: true }
    );
}