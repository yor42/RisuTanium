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
use super::roots::{
    check_pick, check_root, new_state, roots_file_path, with_roots, EnvInput, FileState, FolderRoots, Policy, RawEnv,
    RootsLock,
};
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
    /// Owns the directory the roots file lives in.
    _scratch: Scratch,
    lock: RootsLock,
    roots_path: PathBuf,
    env: EnvInput,
}

impl Rig {
    fn with_fake(fake: Fake) -> Rig {
        fake.dir("/work/proj").dir("/home/u").dir("/appdata/risu");
        let scratch = Scratch::new();
        let roots_path = roots_file_path(&scratch.path().join("local"));
        Rig {
            fake,
            _scratch: scratch,
            lock: new_state(),
            roots_path,
            env: Ok(RawEnv {
                app_data: logical("/appdata/risu"),
                app_local_data: logical("/appdata/risu"),
                home: logical("/home/u"),
            }),
        }
    }

    fn new(mode: FinalMode) -> Rig {
        Rig::with_fake(Fake::new(mode))
    }

    fn ctx<'a, O: FileOps>(&'a self, ops: &'a O) -> Ctx<'a, Fake, O> {
        Ctx { fs: &self.fake, ops, lock: &self.lock, roots_path: &self.roots_path, env: &self.env, policy: policy(false) }
    }

    fn pick(&self, dir: &str) -> PickReply {
        self.ctx(&RealOps).pick(Some(logical(dir)), AT).expect("the pick passes")
    }

    fn consented(&self, root: &str) -> bool {
        with_roots(&self.lock, &self.roots_path, |r| r.contains(root))
    }

    fn file_bytes(&self) -> Option<Vec<u8>> {
        fs::read(&self.roots_path).ok()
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
    fail_rename: Cell<bool>,
    /// The temp of each write, pushed on the first rename of that write only.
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

    /// Everything a rename of a roots temp records, and the refusal. A write whose
    /// rename is retried calls this again with the same `from`; only the first
    /// call of each write records, probes and attacks.
    fn at_rename(&self, from: &Path) -> io::Result<()> {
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
        if self.fail_rename.get() {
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
        self.at_rename(from)?;
        RealOps.rename(from, to)
    }
    fn rename_open(&self, file: &fs::File, from: &Path, to: &Path) -> io::Result<()> {
        self.at_rename(from)?;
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
        Ok(Meta { kind: Kind::Dir, dev: 1, ino: 1, len: 0, attrs: 0 })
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
    let on_disk = FolderRoots::load(&rig.roots_path);
    assert!(on_disk.contains(&root_text()));
    assert_eq!(on_disk.file_state(), FileState::Loaded);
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
    let on_disk = FolderRoots::load(&rig.roots_path);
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
    assert_eq!(FolderRoots::load(&rig.roots_path).len(), 0);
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
    assert_eq!(renamed_from.len(), 1, "{renamed_from:?}");
    let temp_name = renamed_from[0].file_name().unwrap().to_string_lossy().into_owned();
    assert!(is_hand_written_roots_temp(&temp_name), "{temp_name}");
    assert_ne!(temp_name, stale, "the write names its own temp");
    assert_eq!(renamed_from[0].parent(), rig.roots_path.parent(), "the temp sits beside the file");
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
    assert_eq!(flushes.len(), 1 + missing, "{steps:?}");
    assert!(flushes.iter().all(|at| *at > rename), "every flush follows the rename: {steps:?}");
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
    let producer = [
        format!(r#"{{"v":1,"roots":[{{"canon":{},"at":{}}}]}}"#, serde_json::to_string(&root).unwrap(), AT).into_bytes(),
        br#"{"v":1,"roots":[]}"#.to_vec(),
    ];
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
        assert_eq!(fs::read(&rig.roots_path).unwrap(), producer[write], "write {write}: the file holds the writer's bytes");
        assert!(
            !FolderRoots::load(&rig.roots_path).contains(&planted_root()),
            "write {write}: the planted root was loaded"
        );
        let attacker = dir.join(format!("attacker-{write}.json"));
        assert_eq!(fs::read(&attacker).unwrap(), attacker_bytes(), "write {write}: the attacker file changed");
        fs::remove_file(&attacker).unwrap();
        let names: Vec<String> = fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        assert!(!names.iter().any(|name| is_hand_written_roots_temp(name)), "write {write}: a roots temp is left: {names:?}");
    };

    // First creation of the file, then a replace.
    let picked = ctx.pick(Some(logical("/work/proj")), AT).unwrap();
    check(0, matches!(picked, PickReply::Picked { kept: true, .. }));
    let forgotten = ctx.forget(&root);
    check(1, forgotten.kept);
    assert_eq!(recorder.attack_results.borrow().len(), 2, "one record for each write");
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
    assert_eq!(held.len(), 5, "one write for each mutation");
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
    assert!(FolderRoots::load(&rig.roots_path).contains(&root_text()));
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
    let env: EnvInput = Ok(RawEnv { app_data, app_local_data: app_local, home: dirs.path().join("no-home") });
    let ctx = Ctx { fs: &RealFs, ops: &RealOps, lock: &lock, roots_path: &roots_path, env: &env, policy: Policy::host() };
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
    let env: EnvInput = Ok(RawEnv { app_data, app_local_data: app_local, home: dirs.path().join("no-home") });
    let ctx = Ctx { fs: &RealFs, ops: &RealOps, lock: &lock, roots_path: &roots_path, env: &env, policy: Policy::host() };
    assert_eq!(ctx.list(&text, "", 10).err(), Some(Code::NotConsented));
    assert_eq!(with_roots(&lock, &roots_path, |r| r.file_state()), FileState::Missing);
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
    assert!(FolderRoots::load(&rig.roots_path).contains(&root_text()));
    assert!(dir.join("FOLDER~1.JSO").is_dir());
    assert_eq!(fs::read(dir.join("FOLDER~1.TMP")).unwrap(), b"planted");
    if short_name(&rig.roots_path).as_deref() == Some(rig.roots_path.as_path()) {
        skipped("folder_r33b", "no short name for the roots file on this volume");
    }
}
