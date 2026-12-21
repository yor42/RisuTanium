STATUS: PLAN READY

# #1920 S1b plan delta r3 (writes): designer, 2026-12-21

## Changes from r2

- **N1, option (b) (the mechanism, not the fold, is changed):** `create_exact` never decides a definite code from a listing taken after its create call failed. Every non-success of `createFile` other than a refusal raised before the call answers `Unknown` (`StateCheck::Never`, as for `wt`), with 0 listings. The r2 create predicate (`to_lowercase`/`to_uppercase` fold) and every claim that depended on it are removed.
- **Successful create, unchanged and now the only place a create collision is decided:** a returned leaf that differs from the requested name is a stray, whatever the reason (case, NFD, a directory of that name). It is deleted through the rebuilt leaf with `Some(0)` and the answer is `Exists`; if that delete fails, the answer is `Unknown`. Rust no longer models the volume's name equality anywhere on the create path (see "Where a create stray can arise").
- **Tests and mutants:** the create-listing rows in T-B1 are replaced by `Unknown` rows, including Gate 1 r2's rows (i)-(iii) adapted to (b). T-B7 gains `createFile` rejection rows. M82 is retired, and M92 ("create answers a definite code after a post-call failure") is added. M86's kill rows are re-pointed to T-B2 and T-B6.
- **Text:** the Summary, §2, the state-check table, I-13, the acceptance scenario, Risks, Premises and the C-list are updated for the removed listing.
- **Editorials N2-N7** are answered with text only. No rename, move, delete or open rule changes, and no change to the selftest steps or the pass rule (see Finding dispositions).

## Summary

- Revision after Gate 1 r2 [REJECT] (`gate1-s1b-r2.md`, N1). It is self-contained and replaces `plan-s1b-r2.md`. It is a delta on PLAN.md r4, then r3; where this file is silent, r3/r4 stand. Base: worktree `saf1b` at d22716f68.
- The write half of `TreeIo` goes in `AndroidTreeIo`. The algorithms go in a new `saf_tree/tree_write.rs` with no Tauri type. Five Kotlin mutating verbs. `saf_selftest` sits under `measure`.
- **Uniform rule (F1, as amended by r3):** one Rust helper, `settle_mutation`, decides every non-success of a mutating call:
  - Timeout or Malformed -> `Unknown`.
  - A refusal Kotlin raised before the provider call (`refused`, `is-directory`, `security`) -> its definite code.
  - Any other kind -> one state check (a listing) -> `Io` or `Unknown`. **For create and `wt` there is no check: the answer is `Unknown` outright.**
  - Kotlin tags every post-call failure, `null` and `false` as `uncertain`, never as `io`.
- **F2:** per-step expected outcomes, a census rule and a pass rule. T-B12 asserts that the overall `ok` is false on any mismatch.
- **F4:** P-2 and P-4 were MEASURED on the Note 9 (`run1/result.md`), so `SAF_SET_LEN = true`. The selftest steps confirm the route. P-3 and P-8 are UNMEASURED.
- `free_bytes`: `fstatvfs` on a held fd (§3). No product question.

## Requirements and scope

- In:
  - `create_exact`; `open_append` (`wa`), `open_replace` (`wt`) and `open_in_place` (`rw`), never `w`; `write_all`, `sync`, `set_len`, `sync_dir` (a no-op), `rename_exact`, `move_into`, `delete_file(expect_len)`, `free_bytes`/`free_bytes_at` and `caps()`.
  - The Kotlin verbs; `saf_selftest`; fake-provider Rust tests; JVM tests; the harness commit (F4e).
- Out: S2/S3, page code, `authority.rs`, `store.rs`, `key.rs`, `refuse.rs`, `uri.rs`, `folder_fs/**`, capabilities, the app's `MainActivity.kt`, the manifest and `build.rs`.
- `create_exact` and `rename_exact` are r3's rows `create_exclusive` and `rename_noreplace`. The #410 mapping is unchanged.

## Approach and stages

### (1) Rust surface (`tree_io.rs`)

```rust
pub(crate) enum WriteMode { Replace /*"wt"*/, Append /*"wa"*/, InPlace /*"rw"*/ }   // no "w"
pub(crate) enum Publish { None, NoReplace, Link, Plain }
pub(crate) struct Caps { pub publish: Publish, pub sync_dir: bool, pub set_len: bool, pub read_at: bool, pub free_bytes: bool }
// TreeErr += Changed (OI-2). KotlinKind += Refused, IsDirectory, Uncertain.
type WFile;
fn create_exact(&self, dir, name) -> TreeResult<WFile>;
fn open_write(&self, dir, name, mode: WriteMode) -> TreeResult<WFile>;   // + open_append/_replace/_in_place defaults
fn write_all(&self, f, bytes) -> TreeResult<()>;  fn sync(&self, f) -> TreeResult<()>;
fn set_len(&self, f, len) -> TreeResult<()>;      fn sync_dir(&self, dir) -> TreeResult<()>; // Ok, no call
fn rename_exact(&self, dir, from, to) -> TreeResult<()>;
fn move_into(&self, from_dir, name, to_dir) -> TreeResult<()>;
fn delete_file(&self, dir, name, expect_len: Option<u64>) -> TreeResult<()>;
fn free_bytes(&self) -> Option<u64>;                       // SAF: None, no call
fn free_bytes_at(&self, f: &WFile) -> Option<u64> { None } // SAF unix: fstatvfs
fn caps(&self) -> Caps; // SAF: publish None, sync_dir false, set_len SAF_SET_LEN=true (P-2), read_at true, free_bytes SAF_FREE_BYTES (P-3)
```

- `WFile = SafWriteFile { file: File, mode }`.
  - `write_all`, `sync` and `set_len` use portable `std::fs::File` calls. Only fd adoption is `cfg(unix)`.
  - A `cfg(test)` constructor from a temp file makes them host-testable (F5).
  - `FakeTree` gains recording write verbs.
- **Caps seam (N6):** `AndroidTreeIo` holds a `caps: Caps` field. `new` fills it from the constants. A `cfg(test)` constructor overrides it. `set_len` reads `self.caps().set_len`. T-B5 varies this field.
- **Shared target rules:**
  - Every target URI is rebuilt by `uri::document_uri` from a grammar-valid leaf. A name outside the grammar -> `NotFound`, 0 calls.
  - A returned id is used only if it equals `<parent>/<leaf>` with `valid_segment(leaf)`. Otherwise -> `Unknown`, no further call.
  - `{unrepresentable:true}` -> `Unknown`, no further call.

### (2) The uniform failure rule (F1)

**Kotlin (`SafTreePolicy`, pure, JVM-tested):**

- `refuseUnless(cond)` throws `Refused` (kind `refused`).
  - Every argument check of a mutating verb uses it: URI shape, mode in {wt, wa, rw}, and strict `decodeName`.
  - Today these checks are `require` -> IAE -> `not-found` (OBS `SafTreeOps.kt:88-105`, `SafTreePolicy.kt:34`). The mutating verbs switch to `refuseUnless`; the read verbs keep theirs.
- `afterCall(block: () -> T?): T` wraps the provider call and everything after it:
  - `SecurityException` passes through (`security`).
  - Any other Throwable -> `Uncertain(cause)` (kind `uncertain`).
  - A `null` result -> `Uncertain`. `deleteDocument`'s `false` is adapted to `null`.
- `kindFor` matches `Refused`, `IsDirectory` and `Uncertain` first. They are plain `RuntimeException` subclasses, so they are never caught as IAE.
- `changedReply(idOf)` never throws. It returns `{id}` or `{unrepresentable:true}`. The r1 `{id:null}` reply is removed.

**Rust (`tree_write.rs`), every mutating verb except `wa`/`rw`:**

```text
settle_mutation(err, held, unchanged: StateCheck) -> TreeErr
  Timeout | Malformed     -> Unknown                      (no check: the call may still land)
  Kotlin(Security)        -> Revoked / Denied             (pre-call enforcement, INF)
  Kotlin(Refused)         -> NotFound                     (pre-call)
  Kotlin(IsDirectory)     -> IsDir                        (pre-call MIME check)
  Kotlin(any other kind)  -> unchanged(): Ok(true) -> Io; Ok(false) | Err(_) -> Unknown
  StateCheck::Never       -> Unknown, zero listings       (create_exact, wt open)
```

- **Fail-safe by construction.** `io`, `not-found`, `uncertain`, an unknown string or a provider "Already exists" all take the verb's check. For create and `wt`, they answer `Unknown`. A missed `refuseUnless` therefore costs one listing, or a conservative `Unknown`, never a wrong definite code.
- A failed confirm listing -> `Unknown` (F3).
- The read verbs keep `to_tree_err` (S1a CG). For exhaustiveness, the new kinds map there to `NotFound`, `IsDir` and `Io`.

**State checks.** On the one supported authority, the id is `<dir>/<name>` (OBS `refuse.rs:91-93`). So "present" means an entry with exactly that name, of kind File, in `list`. `Entry` has no id (OBS `tree_io.rs:119-124`).

**The checks below never model the volume's name equality.** Each one asks whether the verb's own source document is still present under its exact listed name, or, for move, whether `to_dir` holds the exact name. Create has no check (r3).

| Verb | `unchanged` = true when |
|---|---|
| `create_exact(dir,name)` | **`Never`** (r3): after the call any failure may have created `name` or a suffixed stray, under whatever equality the volume uses |
| `rename_exact(dir,from,to)` | `list(dir)` holds `from` |
| `move_into(from_dir,name,to_dir)` | `list(from_dir)` holds `name` **and** `list(to_dir)` lacks `name`. The precheck showed it absent, and this catches copy-then-fail. For variants, see the N5 note under Risks. |
| `delete_file(dir,name,_)` | `list(dir)` holds `name` |
| `wt` open | `Never`: once issued, any failure may have truncated |

**`wa`/`rw`** skip the helper. Neither mode truncates.

- `security` -> `Revoked`/`Denied`.
- `refused` -> `NotFound`.
- Everything else (Timeout, Malformed, any kind) -> `Io`.
- Residual (INF: `parseMode` adds `MODE_CREATE`): if an external actor deletes the file between `row_of` and the open, the open may recreate it empty. This is a known limitation, caused only by an external actor.

**Where a create stray can arise (r3 check, brief item).**

- **A successful `createFile`:** the provider returns the id of the document it actually made, so its leaf is the stored name (INF: externalstorage ids are paths, and N-5 measured `dup (1).dat` for ASCII, INHERITED). The compare is plain byte equality, `L != name`. It needs no theory of why the name differs: an ASCII case variant, an NFD/NFC variant, a full-fold variant such as `ẞ`/`ss`, or a directory of that name all produce `L != name`. Each is then deleted through the rebuilt leaf `L` with `Some(0)` -> `Exists`; a failed delete -> `Unknown`. A successful create that returns exactly `<dir>/<name>` made that name itself. On a volume that does not fold, an NFC file beside an NFD one is a real, distinct create, not a stray.
- **A `createFile` that fails after the call:** a stray may physically remain, for example an applied `Café (1).dat` followed by an `uncertain`. The answer is now always `Unknown`, which is not a definite claim, and S3 keeps the entry pending (§3 `tree_err_code`). Nothing is silent.
- **A colliding variant where the provider does not suffix:** `createNewFile` returns false and the provider throws (INF). That is a post-call failure -> `Unknown`.
- **Result:** on the create path, a stray can coexist with a definite answer on no path. The only remaining stray is the r3 crash window between a create and its stray delete (Risks).

### (3) Per-verb algorithms

| Method | Steps | Answers |
|---|---|---|
| `create_exact` | `createFile(parent, nameEnc)` | **`{id}`=`<dir>/<name>`:** `openWrite(doc,"wt")` ok -> `Ok(WFile)`. Open Timeout/Malformed -> `Unknown`, no cleanup; this includes a non-unix fd adoption failure, which `adopt_fd` reports as `Malformed` (OBS `plugin.rs:247-251`) and which cannot happen on Android (N3). Any open rejection with a Kotlin kind -> `delete_file(dir,name,Some(0))`: Ok -> `Io`, else `Unknown`. **`{id}`=`<dir>/<L>`, L != name:** `delete_file(dir,L,Some(0))`, URI from L: Ok -> `Exists`, else `Unknown`. **Invalid id / unrepresentable:** `Unknown`. **Rejection:** `settle_mutation(.., Never)`: `refused` -> `NotFound`, `security` -> `Revoked`/`Denied`, everything else -> `Unknown`, 0 listings |
| `open_write(m)` | `row_of`: dir -> `IsDir`, missing -> `NotFound`, 0 opens; `openWrite(doc,m)` | `wt`: `settle_mutation(.., Never)`; `wa`/`rw`: §2 |
| `write_all`, `sync` | on `&File`, EINTR retried | error -> `Io` |
| `set_len` | requires `mode==InPlace && self.caps().set_len`, else `Unsupported`, no syscall; `File::set_len`, then `metadata().len()==len` | error or mismatch -> `Io` |
| `rename_exact` | `from==to` -> `Exists`, 0 calls; `row_of(from)` dir -> `IsDir` (OI-3); `rename(doc, nameEnc(to))` | `<dir>/<to>` -> Ok. **`<dir>/<from>` (F3): unchanged** -> confirm listing, no rename: present -> `Io`, else `Unknown`. Other valid L: `rename(doc(L), from)`; returns `<dir>/<from>` -> `Exists`, else `Unknown`. Rejection: `settle_mutation` |
| `move_into` | `row_of`: dir -> `IsDir`; `flags&256==0` -> `Unsupported`; `to_dir` holds `name` -> `Exists`; 0 moves in each case; `move(doc, fromParent, toParent)` | `<to_dir>/<name>` -> Ok. Other L in `to_dir`: move back (expect `<from_dir>/L`) + `rename(L->name)` (expect `<from_dir>/<name>`) -> `Exists`; any failure or mismatch -> `Unknown` (C15). Rejection: `settle_mutation` |
| `delete_file` | `row_of`: dir -> `IsDir`; `expect_len` set and `size != n` -> `Changed`; 0 deletes in each case; `deleteFile(doc)` | `{}` -> Ok. Rejection: `settle_mutation` |
| `free_bytes` / `free_bytes_at` | none / unix `libc::fstatvfs(fd)` -> `free_space::free_bytes(frsize,bsize,bavail)` (OBS `free_space.rs:13-16`) | `None` / rc != 0 or non-unix -> `None` |

**`free_bytes` choice: `fstatvfs` on a held fd, not the roots query.**

- It needs no provider call and rests on no permission premise.
- The roots URI lies outside the tree grant, and the externalstorage provider is protected by `MANAGE_DOCUMENTS`. The roots query would therefore likely throw `SecurityException` everywhere (INF, AOSP not re-read).
- The fd is on the target's file system by construction, and the helper is already tested.
- Cost: it is only available after an open. `Sink::free_bytes()` has no caller yet (grep: `tests_sink.rs:795` only); S3 maps it.

**`tree_err_code`:** `Exists`, `Changed` -> `Code::Changed`; `Unsupported` -> `UnsupportedFs`; `Unknown` -> `Io` (S3 keeps the entry pending).

### (4) Kotlin verbs (`SafTreeOps`; `SafTreePlugin` forwards via `onWorker`)

Arguments and replies are ASCII. Each call is settled once via `complete`/`Settler` and bounded by `CALL_WAIT`.

| Verb | Args | `refuseUnless` | Inside `afterCall` | Reply |
|---|---|---|---|---|
| `createFile` | `parentUri`, `nameEnc` | shape, `decodeName` | `createDocument(.., "application/octet-stream", name)` | `changedReply` |
| `openWrite` | `docUri`, `mode` | shape, mode | `openFileDescriptor` + `detachFd` | `{fd}`; `lost = closeDetached` |
| `rename` | `docUri`, `nameEnc` | shape, `decodeName` | `renameDocument` | `changedReply` |
| `move` | `docUri`, `fromParentUri`, `toParentUri` | shape | `moveDocument` | `changedReply` |
| `deleteFile` | `docUri` | shape | `deleteChecked(mimeOf, delete)`: a dir MIME -> `IsDirectory` and a null MIME -> FNFE, both before the delete; only `delete` runs inside `afterCall` | `{}` |

`errors.txt` gets 3 new rows, and its column-3 comment is updated: `io.github.yor42.risutanium.Refused refused Refused`, `...IsDirectory is-directory IsDirectory`, `...Uncertain uncertain Uncertain`.

### (5) `saf_selftest` (`measure`; `saf_tree/selftest.rs`)

- **Registration:** the module compiles under `cfg(feature="measure")`. Only the handler registration is `cfg(all(feature="measure", target_os="android"))`, as at `lib.rs:1141-1142`. The only input is canon.
- **Guard** (a failure -> `invalid`, 0 mutating calls):
  - `check(canon)`;
  - the last component is exactly `RisuSafSelftest`;
  - `a` and `b` are listed as Dir;
  - the root holds only `a`, `b` and files matching `^[0-9a-f]{16}-`;
  - `a` and `b` hold only such files.
- **Run setup:** the prefix `p` is 16 lowercase hex (uuid v4). A counting transport wrapper records verbs and modes. The census is the names, kinds and sizes in the root, `a` and `b`.
- **Structure (N4):** the script is generic over `TreeIo`. The verdict is a pure function `verdict(steps, census_before, census_after, modes) -> ok`.
- **Reply:** ASCII `{ok, census_equal, steps:[{id,expect,got,match,diag}], caps, free}`. No listing is echoed.

| Step | Action | Expected (non-diag unless marked) |
|---|---|---|
| S01 | guard | pass |
| S02 | census before | recorded |
| S03 | raw `deleteFile` verb on `a` (first) | rejected `is-directory`; `a` still Dir |
| S04 | `delete_file(root,"a",None)` | `IsDir`, 0 `deleteFile` |
| S05 | create `p-plain.dat`, write 11 B, sync | Ok; fstat = listing = 11; read-back equal |
| S06-09 | create `p-50%.txt`, `p-#1.txt`, `p- sp.txt`, `p-é日本😀.txt` with distinct bytes | each Ok; the listing has exactly these names; each file reads back its own bytes |
| S10 | create `p-plain.dat` again | `Exists`; no ` (n)` stray; length 11 |
| S11 | create `p-Case.dat`, then `p-CASE.dat` | **diag:** Ok or `Exists`, recorded; non-diag: no ` (n)` stray |
| S12 | P-4 route: `open_replace(p-plain.dat)` + 5 B + sync; zero-byte `wt` on `p-z.dat` | 5 and 0 by fstat and listing; bytes equal |
| S13 | `open_append` + 3 B | length 8; bytes = old + new |
| S14 | P-2 route: `open_in_place`, `set_len(2)`, `set_len(64)` | Ok; exact; bytes 2..64 are zero (zero fill, first check) |
| S15 | `set_len` on a `wt` handle | `Unsupported`; length unchanged |
| S16 | `rename_exact(p-r1 -> p-r2)` | Ok; only `p-r2` |
| S17 | `rename_exact(p-r2 -> p-plain.dat)` | `Exists`; `p-r2` present; no stray |
| S18 | `rename_exact(x -> x)` | `Exists`, 0 calls |
| S19 | `move_into(a, p-m.dat, b)`, then back | Ok, Ok; file at source |
| S20 | same name in `b`, then move | `Exists`, 0 `move` |
| S21 | `delete_file(.., Some(wrong))` | `Changed`; file present |
| S22 | `delete_file(.., Some(right))` | Ok; file absent |
| S23 | P-3: `free_bytes_at(fd)` | **diag** |
| S24 | P-8: pread + fstat on a write fd after detach | **diag** |
| S25 | cleanup: `delete_file` on every `p`-name in the root, `a` and `b` | each Ok |
| S26 | census after | equals S02 |

**Precondition creates (N7).** These are not new steps: each is recorded inside its step, is expected `Ok` and is non-diag, so the pass rule covers it. Each is a `create_exact` + write + sync of a file the step acts on that no earlier step made:

- S12: `p-z.dat`;
- S16: `p-r1`;
- S19: `a/p-m.dat`;
- S20: the same name in both `a` and `b`;
- S21/S22: a fresh `p-d.dat` of known length.

**Overall `ok`** = every non-diag `got == expect` AND `census_equal` AND no `w` mode recorded. Any `Unknown` on a non-diag step is a mismatch. r3 adds no selftest step: no step expected a definite `Io` from a create failure.

### Track order and r3/r4 conflicts

- Track R (Rust) runs first, then Track K (Kotlin), in the same worktree. R freezes the verbs, keys, reply shapes and fixtures.
- Carried from r2:
  - C1: Timeout/Malformed on a mutating verb -> `Unknown` (`wire.rs:49-54` gave `Io`, OBS REOPENED).
  - C4: synthetic fixture.
  - C5: `Changed`.
  - C6: M26 via `deleteChecked`/T-K2.
  - C7: `tree_err_code`.
  - C8: file list.
  - C10: `nameEnc`.
  - C13: `IsDir`.
  - C15: move back + rename back.
- C2 and C3 are superseded by §2.
- **C11 now settles via `settle_mutation`.** For create, that means `Unknown` with no state check (r3). For rename, move and delete, it means the state check.
- **C9 is deleted:** the harness is tracked (5 files), and P-2/P-4 ran.

## Expected files

| Track | Files |
|---|---|
| R | `src-tauri/src/saf_tree/{tree_io.rs, wire.rs, plugin.rs, mod.rs, fake.rs, tests.rs}`; new `tree_write.rs`, `fake_provider.rs` (cfg test), `tests_write.rs`, `selftest.rs` (cfg measure); `lib.rs` (one cfg'd handler line); fixtures `saf-tree-v1/errors.txt` (+3 rows) and a new `names.txt` (raw names, then the `encode_component` output, Rust-produced, MC-329) |
| K | `SafTreeOps.kt`, `SafTreePlugin.kt`, `SafTreePolicy.kt`, `SafTreePolicyTest.kt` (reads the fixtures, never edits them) |
| Harness (F4e) | `Agents/Tools/saf-spike/src/dev/risu/safspike/MainActivity.java` (uncommitted P-2/P-4 phases, +97): **its own commit in the S1b PR**, content unchanged; CI-skipped and imported by no CI-covered file |

**`fake_provider.rs`** models externalstorage:

- Suffixing: `name (n).ext`. Any existing entry of any kind with an equal name counts as taken, under the fake's own configured equality: exact or case-insensitive.
- Per-doc flags.
- Per-verb injections: `Reject(kind)`, `Timeout`, `Malformed`, `Unrepresentable` and `ReturnId(s)`, each with `apply: bool` (apply the change first, then fail). `CopyThenFail` for move.
- `list` failure injection.
- It records verbs, modes and URIs, and uses scratch-file fds on unix.
- The NFD rows use `ReturnId`, so the fake needs no Unicode normalization and `Cargo.toml` is unchanged. The fake's equality is a test fixture only; production Rust has none.

Not touched: `Cargo.toml`, `free_space.rs` (reused), `authority.rs`, `store.rs`, `uri.rs`, `folder_fs/**`, capabilities, `build.rs`, `MainActivity.kt`, the manifest and page code.

## Invariants and compatibility

- r3 I-6, I-7 and I-8 stand.
- **I-13 (amended in r3):** a create, rename, move, delete or `wt` open by this process ends in one of three ways:
  - it completes;
  - it answers a definite code, but only when a pre-call refusal shows nothing changed; or when a returned id compared after a successful call shows what changed and what it removed again; or (rename, move and delete only) when a state check read after the call returned shows nothing changed;
  - it answers `Unknown`.
  - **A create or `wt` open whose call failed after it was issued always answers `Unknown`.**
  - External-actor races are known limitations: the `deleteChecked` TOCTOU, and create-on-open for `wa`/`rw`.
- **I-16:** no write decision reaches a document through a returned id. Every target is rebuilt from a validated leaf.
- **I-17 (restated):** after a mutating verb's provider call is issued, Kotlin's only outcomes are success, `{unrepresentable:true}`, `security` or `uncertain`.
- **I-18:** all arguments and replies are printable ASCII.
- **I-19 (new in r3, a restatement):** no mutating verb's definite answer depends on Rust reproducing the volume's name equality. Create compares bytes on success and has no check on failure. Rename and delete check their source's own exact name. For move's `to_dir` leg, see Risks (N5).
- **Compatibility:** no persisted format change; the wire codes already exist; the S1a read mapping is unchanged (T-A18/T-A19); the selftest is absent from release builds.

## Acceptance scenarios

r3 Scenario 10 at the primitive level (host + D-8):

- A collision is never silent and leaves no stray: a successful create's returned name is compared, and a failed create answers `Unknown`.
- A directory is never deleted.
- `wt` replaces exactly.
- Special names reach exactly the named file.
- A lost or post-call failure of a mutating verb answers `Unknown`, unless a state check proves nothing changed. Create and `wt` always answer `Unknown`.
- `set_len` is exact or `Unsupported`.

## Required tests

- All new rows are NC (new contract, no pre-fix base). There is no RR this round.
- `[u]` = cfg(unix) for fd adoption. Its evidence is the Linux `rust-check` run (non-required, path-filtered, `ci-gate.md:31`), which Gate 2 must see green.
- Every mutant has a host-runnable killing row.

| Id | Scen. | Class | Pre-fix base / failure | Fixture rows |
|---|---|---|---|---|
| T-B1 `saf_create_exact_name_compare` | 10 | NC | none | match + open -> Ok, 1 create + 1 `wt` [u]. **Success-path collisions:** returned strays `dup (1).dat`, `case (1).dat`, `noext (1)`; `Café (1).dat` beside an NFD `Cafe\u{301}.dat` (`ReturnId`); `dup (1).dat` beside a **directory** `dup.dat` (fake suffix model) -> the recorded delete URI is the suffixed leaf, a **pre-existing 0-byte `dup.dat` survives**, the directory is untouched, `Exists`. Stray delete fails -> `Unknown`. Other parent / unrepresentable -> `Unknown`, 0 calls. **Open rejected after match -> exact name deleted (`Some(0)`) -> `Io` (host)**; cleanup fails -> `Unknown`; open Timeout/Malformed -> `Unknown`, 0 deletes. **Post-call create failure (r3):** reject `io`/`uncertain`/`not-found`/unknown string, each with `apply` on and off -> `Unknown`, **0 lists, 0 deletes**. (i) NFD `Cafe\u{301}.dat` listed, apply the NFC stray `Café (1).dat`, reject `uncertain` -> `Unknown`; (ii) directory `dup.dat`, apply `dup (1).dat`, reject `io` -> `Unknown`; (iii) nothing applied, name absent, reject `io` -> `Unknown` (r2 gave `Io`); `refused` -> `NotFound`, 0 lists; `security` -> `Revoked`/`Denied`, 0 lists; Timeout/Malformed -> `Unknown`, 0 lists |
| T-B2 `saf_rename_exact_compare_and_rename_back` | 10 | NC | none | Ok; suffix + rename back -> `Exists`; back fails / `x (2)` / Timeout -> `Unknown`; `from==to` -> `Exists`, 0 calls; dir -> `IsDir`. **`{id}` = from -> listing, 0 further renames: present -> `Io`, absent -> `Unknown`.** Apply + reject -> `Unknown`; no apply + reject -> `Io`; listing fails -> `Unknown`; `refused` -> `NotFound` |
| T-B3 `saf_delete_refuses_directory_without_call` | 10 | NC | none | dir -> `IsDir`, 0 deletes; `expect_len` mismatch -> `Changed`, 0; match -> 1; `is-directory` -> `IsDir`, 0 lists; **apply + reject `io` or `uncertain` (false) -> `Unknown`; no apply + reject -> `Io`**; Timeout -> `Unknown` |
| T-B4 `saf_write_modes_never_w` | 10 | NC | none | recorded modes are exactly `wt`, `wa`, `rw`; `as_str` table |
| T-B5 `saf_set_len_unsupported_caps` | P-2 | NC (host via the test constructor and the `caps` field) | none | non-`rw` or `caps.set_len` false -> `Unsupported`, length unchanged; `rw` shorter/longer exact, extension zero; `sync` ok |
| T-B6 `saf_move_into_name_compare_and_move_back` | 10 | NC | none | target holds name -> `Exists`, 0 moves; no flag -> `Unsupported`, 0; dir -> `IsDir`; Ok; `x (1).txt` -> back + rename -> `Exists`; back fails -> `Unknown`. Apply + reject -> `Unknown`; no apply + reject, `to_dir` clean -> `Io`; `CopyThenFail` -> `Unknown`; either listing fails -> `Unknown`; Timeout -> `Unknown` |
| T-B7 `saf_mutating_lost_reply_is_unknown` | 10 | NC | none | Timeout/Malformed on `createFile`/`rename`/`move`/`deleteFile` -> `Unknown`, 0 lists. **`createFile` reject `io`/`not-found`/`uncertain`/unknown string -> `Unknown`, 0 lists (r3); `refused` -> `NotFound`; `security` -> `Revoked`/`Denied`.** **`wt` reject `io`/`not-found`/`uncertain` -> `Unknown`, 0 lists (host; apply = truncate [u]); `refused` -> `NotFound`; `security` -> `Revoked`/`Denied`.** `wa`/`rw` any failure -> `Io`. A read `list` Timeout stays `Io` (S1a CG) |
| T-B9 `saf_error_map` (edited T-A9) | 7, 10 | CG (edited) | n/a | the new `errors.txt` rows decode to `Refused`, `IsDirectory`, `Uncertain` |
| T-B10 `saf_tree_err_code_write_codes` | 10 | NC: fails on base, no reachable defect (F5) | d22716f68 `tree_io.rs:66` maps `Exists`/`Unsupported` to `Io`, with no producer | `Exists`/`Changed` -> `Changed`; `Unsupported` -> `UnsupportedFs`; `Unknown` -> `Io` |
| T-B11 `saf_write_args_ascii_and_names_encoded` | 6, 10 | NC | none | args ASCII; `nameEnc == encode_component(raw)` over `names.txt`; out-of-grammar -> `NotFound`, 0 calls |
| T-B12 `saf_selftest_guard_and_script` | 10 | NC; venue: **local host `cargo test --lib --features measure`, not CI** (`rust-check.yml:82` has no features flag, INHERITED Gate 1 r2) | none | the guard and script run generic over `TreeIo` with `FakeTree`; the pass-rule rows run over the pure `verdict`. Wrong root name; `a` a file; non-prefixed entry; `b` missing -> `invalid`, 0 mutating calls; S03 before any create; every created name prefixed. **S10 answering Ok -> `ok` false; a leftover stray -> `census_equal` and `ok` false; a recorded `w` -> `ok` false**; a diag difference keeps `ok`; reply ASCII |
| T-B13 `saf_fake_tree_write_verbs` | n/a | NC | none | `FakeTree` records and injects |
| T-B14 `saf_free_bytes` | P-3 | NC | none | `free_bytes()` -> `None`, 0 calls (host); `free_bytes_at` on a scratch fd -> `Some(>0)` [u]; non-unix -> `None` |
| T-K1 (edited) | 7, 10 | NC (JVM) | none | `errors.txt` incl. the new rows; modes |
| T-K2 `deleteCheckedRefusesDirectoriesWithoutDeleting` | 10 | NC (JVM) | none | dir MIME -> `is-directory`, 0 deletes; null -> `not-found`, 0; file -> 1; **false -> `uncertain`** |
| T-K3 `changedReplyNeverThrows` | 10 | NC (JVM) | none | id; lone surrogate / throwing `idOf` -> `{unrepresentable:true}` |
| T-K4 `decodeNameInvertsEncode` | 6 | NC (JVM) | none | `names.txt`; `%G1`, `%2`, invalid UTF-8 -> `refused` |
| T-K5 `flagSupportsMoveIsTheAndroidConstant` | 10 | CG (JVM), passes before and after | n/a | 256 |
| T-K6 `afterCallTagsEveryPostCallFailureUncertain` | 10 | NC (JVM) | none | IOException, ISE, IAE, FNFE, RuntimeException, Error -> `uncertain`; SecurityException -> `security`; `null` -> `uncertain`; a value passes; `refuseUnless(false)` -> `refused` |
| T-A18/T-A19 + S1a read rows | 11 | CG, before and after | n/a | unchanged |
| DX | | DX | | D-8 (selftest), P-3 and P-8 on device |

## Mutants to kill

- Scratch copies only (r3).
- Venue: Rust on the Windows host, `cargo test --lib` (selftest mutants with `--features measure`); JVM via Gradle `:app:testUniversalDebugUnitTest` in a scratch copy.
- Every mutant has a host row.
- Optional unix confirmation: the orchestrator first runs `wsl -d Ubuntu -- bash -lc 'command -v cargo'`. If cargo is absent, it records "unix rows: CI test evidence only" and installs nothing without asking.

| Id | Breaks | Must fail |
|---|---|---|
| M22 / M23 | create compare skipped / stray not deleted | T-B1 (success-path rows, incl. NFD and directory) |
| M24 / M77 | failed rename back definite / back result not compared | T-B2 |
| M25 / M70 | Rust dir refusal removed / `expect_len` ignored | T-B3 |
| M26 | MIME check removed in `deleteChecked` | T-K2 |
| M27 | `Replace` -> `"w"`; `"w"` allowed | T-B4; T-K1 |
| M55 / M67 / M68 / M79 | move compare skipped / precheck removed / flag ignored / no rename back | T-B6 |
| M65 | Timeout/Malformed after a change -> `Io` | T-B7, T-B1 |
| M66 | `afterCall` treats `null` as success | T-K6 |
| M69 | `set_len` on non-`rw` or `caps.set_len` false | T-B5 (host, `caps` field) |
| M71 | id used without the parent/leaf check | T-B1 |
| M72 | `changedReply` rethrows | T-K3 |
| M73 | raw name / lenient `decodeName` | T-B11; T-K4 |
| M74 | no cleanup when the open fails after the create | T-B1 (host row) |
| M75 | root-name guard removed | T-B12 |
| M76 | `tree_err_code` `Exists` -> `Io` | T-B10 |
| M78 | `kotlin_kind` lacks `is-directory` | T-B9, T-B3 |
| **M80** | **F1: a Kotlin rejection after a mutating call mapped straight to its kind** | T-B1 post-call rows ((iii): `io` -> `Io`), T-B2, T-B3, T-B6 after-change rows |
| **M81** | **F6: stray delete aimed at the requested name** | T-B1 (URI, 0-byte survivor) |
| ~~M82~~ | retired in r3: the create fold it targeted no longer exists | n/a |
| M83 | move check skips the `to_dir` listing | T-B6 `CopyThenFail` |
| M84 | `wt` failure state-checked or mapped to `Io` | T-B7 `wt` rows |
| M85 | F3: `{id}` == from triggers a rename back | T-B2 |
| M86 | failed confirm listing -> `Io` | T-B2/T-B6 listing rows (create no longer lists) |
| M87 | `refused` decoded as `Io` | T-B9; T-B7 `wt refused` and `createFile refused` |
| M88 | `afterCall` passes a non-Security throwable with its own kind | T-K6 |
| M89 | selftest `ok` ignores a step or census mismatch | T-B12 (pure `verdict`) |
| M90 | guard accepts `a` as a file or non-prefixed entries | T-B12 |
| M91 | `free_bytes()` makes a provider call | T-B14 |
| **M92** | **r3/N1: create answers a definite code after a post-call failure**: the create rejection is given a listing state check (any predicate), or is mapped to its kind | T-B1 (iii) and (i)/(ii) (the mutant gives `Io`; a listing mutant also fails "0 lists"); T-B7 `createFile` reject rows |
| M93 | `kotlin_kind` lacks `uncertain` (N2: behaviourally equivalent on the settle and read paths) | T-B9 decode table |

## Risks and trade-offs

- **Cost of option (b):** a create the provider refused after the call, having changed nothing, now answers `Unknown` instead of a definite `Io`. Examples: a `createNewFile` failure on a full disk, or a variant the provider did not suffix (INF). S3 keeps `Unknown` entries pending (`tree_err_code`). A full disk usually surfaces later, at `write_all` on a held fd, where `Io` stays definite (INF).
- **The state check:** it costs one `list` (two for move), on the rename, move and delete failure paths only. A provider-refused real collision answers `Io`/`Unknown` for rename, and `Unknown` for create, not `Exists`. externalstorage suffixes instead (INHERITED).
- **Rust-side refusal** (Gate 1 r2, non-blocking, INHERITED): `checked_uri` (`wire.rs:136`) can refuse a URI before any call. On create, that now answers `Unknown`. This is conservative, and unreachable for URIs built by `document_uri`.
- **A normalizing provider:** if a provider returned a normalized leaf for our own exact create, every such create would answer `Exists` after deleting its own 0-byte document. That is conservative and loses no data. S09 (expected Ok for `é日本😀`) detects it on the device.
- **N5, move `to_dir` leg:** this leg compares the exact name. A copy-then-fail move onto a case or normalization variant would leave a suffixed copy under a definite `Io`. That is unreachable in scope: the only admitted authority is externalstorage (OBS `refuse.rs:91-93`), which moves with a single rename and throws before the change (INHERITED Gate 1 r2; load-bearing for this note only). A future provider would need move's failure path to follow create (`Never`). The rule is kept, per the brief.
- **No create precheck:** a crash between the create and the stray delete leaves an empty stray (r3 limitation).
- **Single-threaded Kotlin worker:** after a Timeout, later verbs queue. `Unknown` makes no follow-up call.
- **Known limitations, caused only by an external actor:**
  - the `deleteChecked` TOCTOU: a file swapped for a directory between the MIME query and `deleteDocument` would be deleted recursively, and SAF has no atomic alternative;
  - create-on-open for `wa`/`rw`.
- `free_bytes` works only after an open. `Sink::free_bytes()` on SAF stays `None` until S3 maps it.
- **Android compile:** a local `cargo check --target aarch64-linux-android --features measure`. The Kotlin is first compiled by CI.

### Device rows and stop rules

The rows run on the Note 9 pool with synthetic data only, never on the Fold 7, using a measure build. Setup: create `/sdcard/RisuSafSelftest/{a,b}` via adb, then pick it.

- P-7, if still owed, runs first, under r3's plan-level stop.
- P-2/P-4 were MEASURED and passed (F4). S12 and S14 confirm the Rust route (`adopt_fd`, `File::set_len`).
  - If S12 fails: plan-level stop for S1b and S3, and the maintainer is asked (MC-13151).
  - If S14 fails (including no zero fill): no stop. Set `SAF_SET_LEN=false` before merge, adjust T-B5 and tell #410.
- **D-8 gates the merge: it passes only when the reply's `ok` is true** (every non-diag step matches, the census is equal and no `w` was recorded). Any mismatch blocks the merge as an implementation finding.
- **Plan-level stop subset** (these also block, and a fresh designer takes over):
  1. a collision answered Ok, or a ` (n)` stray after any step;
  2. `a`/`b` missing or changed;
  3. a special name reaching another file, or differing bytes;
  4. a `w` mode recorded;
  5. an unexplained `Unknown`.
  - (2) and (3) are also reported as a data-loss/security incident.
- P-3 (S23) and P-8 (S24) are diagnostic. If S23 gives `None`, set `SAF_FREE_BYTES=false`.

## Finding dispositions

Round 2 (`gate1-s1b-r2.md`):

- **N1 ADDRESSED (option (b), as the brief and the verdict's Simpler path direct):**
  - Create's rejection uses `StateCheck::Never`, so its predicate no longer depends on name equality; there is no predicate.
  - A directory collision is caught on the success path through the byte compare of the returned leaf, and on the failure path through `Unknown`.
  - T-B1 gains rows (i), (ii) and (iii), adapted so that (iii) expects `Unknown`, plus the NFD and directory success-path rows. T-B7 gains `createFile` rows.
  - M92 is killed by row (i)/(iii). I-13 is reworded, and I-19 added.
- **N2 ADDRESSED:** listed as M93, killed by T-B9. The "equivalent, not listed" line is removed.
- **N3 ADDRESSED:** the non-unix adoption failure is `Malformed` (OBS `plugin.rs:247-251`) and takes the `Unknown`, no-cleanup leg. It is unreachable on Android. "fd adoption" is dropped from the cleanup leg.
- **N4 ADDRESSED:** the script is generic over `TreeIo`, and the verdict is the pure `verdict` function. The venue is local host with `--features measure`, not CI.
- **N5 ADDRESSED (as a note):** unreachable in scope (see Risks). The move rule is unchanged by the brief.
- **N6 ADDRESSED:** the `caps` field on `AndroidTreeIo`, with a test constructor override.
- **N7 ADDRESSED:** precondition creates are named and covered by the pass rule. The step rows are unchanged.
- **Non-blocking items:** the `security`-after-call INF tag is kept, and S3 is told under Open items. The Rust-side refusal is in Risks.

Round 1 (carried, closed per Gate 1 r2's closure table): F1-F6 and OI-1 to OI-3 ADDRESSED as in r2. F1's create leg is now `Never` (r3).

## Premises

- **REOPENED this round (OBS, d22716f68):**
  - `plugin.rs:239-251`: `adopt_fd` is `Ok` on unix and `Malformed` off unix.
  - `wire.rs:46-68`: `to_tree_err` maps Timeout/Malformed -> `Io`; `kotlin_kind` knows only `security`/`not-found`, and anything else is `Io`.
  - `refuse.rs:84-93`: externalstorage is the only authority.
  - `SafTreeOps.kt:88-105`: `require` for the mode and URI shape.
  - `SafTreePolicy.kt:32-38`: `kindFor` maps IAE -> `not-found`, and anything else -> `io`.
- **REOPENED in r2, still cited:**
  - `SafTreePolicy.kt:27-47`; `tree_io.rs:14-69, 117-148`; `errors.txt` (7 rows); `free_space.rs:9-32`; `lib.rs:19`;
  - the `Sink::free_bytes` callers (grep);
  - `git status` (`MainActivity.java` +97, the only change) and `git ls-files Agents/Tools/saf-spike` (5);
  - `run1/result.md:13-28`.
- **REOPENED in r1, still cited:** `plugin.rs:54, 77-99, 229-231, 259-262, 365-369`; `SafTreePolicy.kt:109-150`; `SafTreePlugin.kt:25-27`; `lib.rs:1141-1142`; `ci-gate.md:31`.
- **MEASURED (supplied, read in r2):**
  - P-2: `rw` ftruncate 100 -> 40 -> 160 gave fstat and provider sizes of 40 and 160.
  - P-4: `wt` + 37 B + fsync gave 37, and the content matched; a zero-byte `wt` gave 0.
  - Both ran on the Note 9, tree `home:saf1b-probe`, with Java `Os.*` on a detached fd. Zero fill was not checked.
- **INHERITED FROM SIZING:** the detachFd route; N-5..N-8, W-1..W-3, R-9..R-11; the SZ §5 #410 mapping.
- **INHERITED (Gate 1 r2):**
  - externalstorage throws before the change on move and rename. Since r3 this is load-bearing only for the N5 note.
  - `rust-check.yml:82` has no `--features measure`.
  - `checked_uri` refuses before any call.
- **RETIRED in r3:** the r2 premise that a Rust `to_lowercase`/`to_uppercase` fold covers the volume's name equality (N-6 ASCII-only). No decision depends on the volume's equality any more.
- **INF:**
  - Permission enforcement precedes the change (the `security` exemption).
  - The externalstorage create returns the path id of the document it made, with the stored name in our spelling plus any suffix.
  - `createNewFile` false -> a provider throw.
  - `parseMode` adds `MODE_CREATE` for `wa`/`rw`.
  - The roots URI is denied under `MANAGE_DOCUMENTS`.
  - `fstatvfs` works on a SAF fd.
  - The flag value 256.
  - The `detachFd` close listener.
  - Android 11+ casefold/NFD equality (Gate 1 r2's premise; r3 no longer needs it).
- **UNMEASURED:** P-3, P-8, D-8 and zero fill.

## Open items

- No product question, and no MC entry proposed (Kind: none). The `Io` -> `Unknown` change for a refused create follows the verdict's option (b) and existing pending-entry handling, and settles no new product behaviour. Review routing: opus-reviewer (durability and commit order, I-13). Gate 1 r2 said a targeted re-check of the create predicate and its rows suffices.
- **For S3 (not this ticket):**
  - `Sink::free_bytes()` on SAF needs an open first, or returns `None`.
  - `RootRevoked`/`Unverifiable` from a mutating verb mean "not applied" under the `security` rule (INF).
  - A create `Unknown` must keep the entry pending.
- Artifacts: this file only, `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/plan-s1b-r3.md`. No repository writes and no git operations. Reads: the two input files, plus the greps and reads listed under REOPENED this round.
