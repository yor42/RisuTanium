# S1b Gate 1 verdicts (three rounds)

Round 1: [REJECT] (F1, F2). Round 2: [REJECT] (N1). Round 3: [EDITORIAL], plan may go to implementation. The plan they gate is S1B_PLAN.md (r3).

---

[REJECT]

# Gate 1 review: #1920 S1b plan delta (SAF TreeIo write half)

Reviewer: opus-reviewer (fresh, independent of the designer). Dispatch saf1b-g1, continued as saf1b-g1b (scope and deliverable unchanged per the coordinator's correction).
Reviewed: `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/plan-s1b.md` (26329 bytes) against the worktree `C:/Projects/RisuAI/.claude/worktrees/saf1b` at HEAD `d22716f682b5a2c5057a58ae1830f8983ad87120`. The worktree has one uncommitted change, `Agents/Tools/saf-spike/src/dev/risu/safspike/MainActivity.java` (+97 lines, the P-2/P-4 harness phases). The resolved Tauri crate is 2.12.7 (`src-tauri/Cargo.lock:4627-4628`), read from the cargo registry.
Critical contract: durability and commit order (I-13). Everything below is a source read or reasoning. I executed no tests. I treat the coordinator's P-2/P-4 device results as supplied evidence and read their result file myself.

## Summary

- **One blocking defect (F1).** The delta closes the Timeout/Malformed hole (C1), but it still trusts every Kotlin rejection of a mutating verb as a definite "not done". That trust is unsafe in three cases:
  - Kotlin collapses every unclassified Throwable into `io`, and the shared fixture pins `RuntimeException` and `OutOfMemoryError` as `io`.
  - The plan turns `createDocument` returning `null` and `deleteDocument` returning `false` into `io`. Both are client wrappers that swallowed an exception at an unknown point.
  - A `wt` open that fails after the provider's open has run has already truncated the file.

  In each case Rust answers a definite `Io` or `NotFound` while the file may have been created, renamed, moved, deleted or truncated. That is the brief's failure scenario "a lost reply is reported as not-done while the change happened". It also feeds S3's MC-13151 replace flow, where a definite `Io` from `open_replace` tells S3 the file is untouched.
- **One verification gap (F2).** D-8 is called the merge gate, but it has no pass criterion beyond five stop conditions. A selftest whose plain creates all answer `Exists`, for example, would merge.
- The compare-and-undo logic for create, rename and move holds up against the source, with one defensive hole that is unreachable in scope (F3, editorial).
- The OBS citations I sampled are accurate.
- C9 is wrong. The harness exists, and P-2 and P-4 have now passed on the Note 9 (F4, editorial, with consequences).
- OI-1 (a), OI-2 and OI-3 are all accepted.

## Findings

### F1. SUBSTANTIVE: Kotlin rejections of mutating verbs are trusted as definite, but some arrive after the change

- **Classification:** defect.
- **Follow-up class:** blocks-merge (data integrity: I-13 breach). Plan-level: yes (plan "Error mapping" and the `create_exact`, `open_write`, `rename_exact`, `move_into` and `delete_file` rows; Kotlin verb table; I-13 amended).
- **Governing contract:** I-13 as amended by the delta itself: "A create, rename, move or delete either completes, answers a definite code with nothing changed (or only what it removed again), or answers `Unknown`." Also r3 I-13: "never reported as … not-applied while the file sits elsewhere" (PLAN.md:502).
- **Evidence:**
  - `SafTreePolicy.kt:32-39` `kindFor`: `IllegalStateException -> io`, `IOException -> io`, `else -> io`.
  - `SafTreePolicy.kt:109-115` `complete`: every Throwable from the task becomes `settler.reject(kindFor(error))`.
  - `errors.txt` pins `java.lang.RuntimeException io Io` and `java.lang.OutOfMemoryError io Io`.
  - `wire.rs:62-67` `kotlin_kind`: any unknown message is `Io`.
  - `tree_io.rs:50-56` `map_kotlin_error`: `Io` and `IllegalState` give `TreeErr::Io`, and `IllegalArgument` and `FileNotFound` give `NotFound`.
  - Plan rows:
    - create: "`createFile` errors: … io -> `Io`".
    - rename: "Kotlin kinds -> mapped (definite, r4 `IllegalStateException` rule)".
    - delete: "io -> `Io`", and the Kotlin `deleteFile` "rejects … `io` (delete returned false)".
    - Kotlin `createFile`: "null -> ISE (`io`)".
    - `open_write`: only "Timeout/Malformed: `wt` -> `Unknown`".
- **What the accepted r4 rule covers, and what it does not.** The r4 rule (PLAN.md:46-48) covers the provider's own `IllegalStateException`s thrown before or instead of the change: "Already exists", "Failed to move" and "Failed to rename", per AOSP cites read at Gate 1 r2. It does not cover:
  - (a) a Throwable of any other class, or one raised after the change. Examples are the provider's post-change bookkeeping in the same method (doc-id change notifications, the MediaStore update; INF, AOSP not re-read here) and a Kotlin-side throw after the provider call returned, such as `detachFd`.
  - (b) the client wrappers' swallowed-exception returns. C2 already rules that a `null` from rename or move is not definite, but the plan does not apply the same reasoning to `createDocument`'s `null` or `deleteDocument`'s `false`.
  - (c) the API 29 source on the Note 9. The r2 cites were API 37.

  The gates rule applies: prior approval never suppresses a data-integrity failure the record does not name (MC-12900).
- **Reachable states and predicted outcomes:**
  1. `rename_exact(x -> y)`. The provider renames on disk, then something after the rename throws: post-rename bookkeeping, or a RuntimeException across the binder. Kotlin rejects `io`, so Rust answers `Io`. S3's journal records the rename as not applied while the file is at `y`.
  2. `create_exact(dir, "dup.dat")` with `dup.dat` present. The provider creates `dup (1).dat`, and the wrapper then returns `null` (swallowed exception) or a post-create step throws. Rust answers `Io` with no listing, and the suffixed stray stays silently. That is the brief's first failure scenario.
  3. `open_replace` (`wt`). The provider's open has already applied O_TRUNC, and then a throw follows: `detachFd`, the descriptor wrapping, or `openFileDescriptor` returning null. Kotlin rejects `io`, so Rust answers a definite `Io`. In S3's MC-13151 flow (PLAN.md:453: pre-image -> `open_replace` -> write -> sync -> re-stat -> Undo on mismatch), a definite `Io` from `open_replace` lets S3 skip the re-stat and Undo offer for a file that is now empty.
  4. `delete_file`. `deleteDocument` deletes the file, then returns `false` from a swallowed post-delete exception, or a post-delete step throws. Rust answers `Io`, and the file is gone.
- **Expected outcome:** each case answers `Unknown`, or answers a definite code only when a state check proves nothing changed.
- **Smallest fix:** extend the confirm listing the plan already designs for `{id:null}` to every Kotlin rejection of `createFile`, `rename`, `move`, `deleteFile` and every `wt` open. Exempt only refusals raised before the provider call: Kotlin's `require` shape or argument checks, the `decodeName` IAE, and DocumentsProvider's permission enforcement (`security`).
  - **rename / move / delete:** list the source directory (one call, only on error). If the exact source name and id are present, answer the mapped code. Otherwise, or if the listing fails, answer `Unknown`.
  - **create:** answer `Unknown` unless the listing shows no entry whose name equals `name` under a conservative case fold. On a case-insensitive volume, a case variant makes the provider suffix the new file, so a check on the exact name alone could miss a stray.
  - **`wt`:** answer `Unknown` for any failure after the provider call was issued.
  - **Kotlin:** `createFile`'s `null` and `deleteFile`'s `false` reply as "not definite", for example `{unknown:true}` or `{id:null}`, never as `io`.
- **Closure condition:**
  - The fake provider gains an "apply the change, then reject with kind K" injection, plus a `null`/`false` after-change injection.
  - New rows in T-B1, T-B2, T-B3, T-B6 and a `wt` row in T-B7 assert `Unknown` for each verb and kind. Their "rejected with nothing changed" counterparts keep the definite code.
  - A new mutant ("a Kotlin rejection after a mutating call mapped straight to its kind") is killed by them.
  - I-13's wording in the delta then holds as written.

### F2. SUBSTANTIVE: D-8 is the merge gate but has no pass criterion

- **Classification:** verification-gap.
- **Follow-up class:** fix-in-this-PR (plan text). Plan-level: yes ("Device rows and stop rules", D-8; "`saf_selftest`" Script).
- **Governing contract:** the device row decides merge ("D-8 (gates merge)"), and acceptance scenario 10 lists the primitive outcomes.
- **Evidence:**
  - The plan's D-8 lists five stop conditions: a collision answered Ok, a suffixed stray, `a`/`b` changed, a special-character name reaching a different file or differing bytes, a `w` mode, and "an unexplained `Unknown`".
  - The script records some outcomes without an expected value ("a case collision (outcome recorded)").
  - The reply carries per-step `ok` but no expected-outcome table.
- **Reachable state:** a measure build where every plain create of `p-50%.txt` answers `Exists`, with the stray deleted, or every rename of a fresh name answers `Io`. None of the five conditions fires, so the merge gate as written is met with a broken primitive.
- **Smallest fix:**
  - Give each script step an expected outcome. Mark the case collision as diagnostic, with either `Ok` or `Exists` accepted but recorded.
  - State that D-8 passes only when every non-diagnostic step matches its expected outcome, and when a fixture census taken after cleanup (names, kinds and sizes of the root, `a` and `b`) equals the census before the run.
  - Keep the five conditions as the plan-level stop subset.
- **Closure condition:** the plan names the expected-outcome table and the pass rule, and T-B12 asserts that the reply's overall `ok` is false when any step mismatches.

### F3. EDITORIAL: guard the rename compare against a returned leaf equal to `from`

- The rename row treats "another sibling leaf L" as a suffix and renames L back to `from`.
- If a provider returns the source's own id (L == `from`), the plan renames the document onto its own name. On a suffixing provider, that renames it to `from (1)` and answers `Unknown`. INF from recalled AOSP: the client `renameDocument` wrapper hands back the request URI when the provider reports an unchanged id. The plan's C2 assumes a `null` instead, which is also INF.
- This is unreachable in scope:
  - the authority is externalstorage-only (`refuse.rs:91-93`);
  - `from == to` is refused with zero calls;
  - externalstorage's rename always yields a new id for a different name.
- Smallest fix: treat L == `from` as "unchanged" and run the confirm listing (source present -> `Io`, else `Unknown`), with no rename call. Add one T-B2 row.
- Likewise, say explicitly that a failed confirm listing answers `Unknown`.

### F4. EDITORIAL: C9 is wrong, and P-2 and P-4 are now measured

- The harness exists:
  - `git ls-files Agents/Tools/saf-spike` lists 5 tracked files (from 889e46f24).
  - The worktree has an uncommitted P-2/P-4 phase change in `MainActivity.java`, where `case "p2"` and `case "p4"` are at lines 251-252.
  - It has no P-3 or P-8 phase (grep: only `p2` and `p4`).
- Supplied evidence (`run1/result.md`, read by me):
  - The run was on a Note 9, on the externalstorage tree `home:saf1b-probe`, using `Os.ftruncate` and `Os.write` on a detached fd.
  - **P-2:** `rw` ftruncate to 40 gave fstat=40 and provider=40; to 160 gave fstat=160 and provider=160.
  - **P-4:** a `wt` open, a 37-byte write and an fsync gave size=37, and the read-back matched (contentMatch=true). A zero-byte `wt` open gave size 0.
  - Zero fill on extension was not checked.
- Consequences for the delta:
  - (a) `SAF_SET_LEN = true` now rests on measured evidence, and r3's "Depends: P-2" is met.
  - (b) P-4's plan-level stop was evaluated and did not fire. The selftest's P-4 and P-2 steps become route confirmations through Rust's `adopt_fd` and `File::set_len`, not first measurements. Keep them in D-8, including zero fill.
  - (c) P-3 and P-8 stay UNMEASURED.
  - (d) The Premises and Summary need correcting: move P-2 and P-4 to MEASURED with the result path, delete C9's claim, and remove "because the probe harness does not exist".
  - (e) The dirty harness file sits in the S1b worktree, outside the delta's Expected files. The S1b commit must name its disposition, either a separate commit or kept out, so that it is not swept in or lost.

### F5. EDITORIAL: test-class labels and where the mutant evidence runs

- **T-B10 is labelled RR, but no pre-fix defect is reachable.** At d22716f68, nothing produces `TreeErr::Exists`, `Unsupported` or `Unknown`: the only occurrence is the mapping arm at `tree_io.rs:66`, and the variants carry `#[allow(dead_code)]`. The test does fail on the base (`Code::Changed` and `UnsupportedFs` exist at `folder_fs/mod.rs:69,72`, and `Code` derives `PartialEq`), but that failure is against a placeholder. Relabel it NC, or "fails on base, no reachable defect". Its RR evidence would need the single test transplanted into a base scratch copy anyway, because `tests_write.rs` references new symbols.
- **M69 and M74 are killed only by `[u]` rows, which do not run on the Windows host.** The open-fails-after-create row needs no fd (the open fails), so it can be host-runnable and kill M74 on Windows. For M69 and the fd success rows, name the unix venue for mutant runs. WSL "Ubuntu" exists on the host (`wsl -l -q`); whether it has cargo is unverified. `rust-check` CI is evidence for the tests, not for mutants.

### F6. EDITORIAL: small gaps in the TOCTOU wording and the stray-delete test

- `deleteChecked` queries the MIME, then calls `deleteDocument`. A file swapped for a directory by another actor between those two calls would be deleted recursively. SAF has no atomic alternative. Record this as a one-line known limitation; it is an external actor only.
- T-B1's "stray deleted by a rebuilt URI" should assert two things:
  - the recorded delete URI is the suffixed leaf;
  - a pre-existing **0-byte** `dup.dat` survives. `Some(0)` protects only non-empty originals.

  Name the mutant "stray delete aimed at the requested name".

## Answers to the brief's checks

1. **OBS citations sampled, all accurate:**
   - `wire.rs:49-54`: `Timeout | Malformed -> TreeErr::Io`.
   - `plugin.rs:54`: `CALL_WAIT` = 30 s.
   - `plugin.rs:77-99`: `bounded`. Timeout gives `CallError::Timeout`; Disconnected gives `Malformed`.
   - `SafTreePolicy.kt:109-150`: `complete` and `Settler`.
   - `tree_io.rs:66`: `Exists`/`Unsupported`/`Unknown`/`Io` give `Code::Io`.
   - `folder_fs/mod.rs:56-93`: `Changed` and `UnsupportedFs` present, no `Exists` code.
   - `write.rs:334, 466, 527, 529`: desktop answers `Changed`/`UnsupportedFs`.
   - `plugin.rs:259-262` and `365-369`.
   - `SafTreePlugin.kt:25-27`: single-thread worker.
   - `lib.rs:1141-1142`.
   - `Cargo.toml:73`: `measure = []`.

   Additional check on Tauri 2.12.7 `mobile.rs:332-358, 513-516`: `run_mobile_plugin` returns errors only through the response channel. A JNI failure arrives as a string error, which fails `ErrorResponse` deserialization, gives `CannotDeserializeResponse`, then `Malformed`, then `Unknown` under the plan. That is conservative and fine. The `_ => Kotlin(Io)` arm of `map_invoke_error` (`plugin.rs:547`) is unreachable from `run_mobile_plugin` on Android.
2. **I-13 per verb:**
   - Timeout and Malformed are correct in the delta.
   - Definite Kotlin kinds are not (F1).
   - No mutating verb issues a provider call on a directory:
     - `open_write`, `rename_exact`, `move_into` and `delete_file` all refuse a directory row with zero mutating calls;
     - the create stray clean-up goes through `delete_file(.., Some(0))`;
     - the back steps act on the just-moved file, rebuilt from a validated leaf;
     - the selftest's raw `deleteFile` on `a` is deliberate (OI-1).
   - The only residual is the external-actor TOCTOU (F6).
3. **Compare and undo:**
   - Create: a mismatch leads to a delete of the stray through a URI rebuilt from the validated leaf, and the original name is never touched (`Some(0)`).
   - Rename: a mismatch leads to a single rename back, and any non-exact result gives `Unknown`. There is no loop.
   - Move: a mismatch leads to a move back, then a rename back, and any non-exact result gives `Unknown`. There is no loop.
   - `FLAG_SUPPORTS_MOVE` and the exact-name precheck make zero move calls.
   - URIs are rebuilt only through `uri::document_uri` from grammar-valid segments. The grammar excludes the FAT-invalid characters (`grammar.rs:48-52`), so the provider's FAT sanitising cannot produce a mismatched leaf.
   - The root-level id shape (`primary:x`, not `primary:/x`) does not arise, because volume roots are refused (`refuse.rs:98-100`).
   - Only F3 is a gap, and it is unreachable.
4. **Mutants:**
   - M22, M23, M24, M25 (through the zero-call assertion), M26 (through T-K2), M27, M55, M65, M66, M67 (the fake's "Already exists" gives `Io`, not `Exists`, plus the zero-call assertion), M68, M70, M71, M72, M73, M75, M76, M77, M78 and M79 are each killed by the named test as designed.
   - M69 and M74 need a unix venue (F5).
   - No RR claim is circular. T-B10's RR label is an overclaim (F5).
   - F1 adds one mutant.
5. **Selftest (OI-1):**
   - The page supplies only `canon`. The names and bytes are fixed by the script, and the prefix comes from `uuid` v4 (`Cargo.toml:27`).
   - Deletion is limited to this run's prefixed names through `delete_file`, which refuses directories. The one raw directory delete targets the fixture's `a`.
   - The gate needs `check(canon)` (honoured row plus R+W grant, `authority.rs:234-250`), the exact root name, and `a` and `b`.
   - No path lets a page supply a name or bytes, or delete outside the fixture. Hardening is listed under the non-blocking improvements below.
6. **Stop rules:**
   - The P-4 and P-2 rules are sound, and both have now been evaluated as passed at harness level (F4).
   - D-8 lacks a pass criterion (F2).
7. **C9:** wrong. Its consequences are listed under F4.

## Open items OI-1 to OI-3

- **OI-1: ACCEPTED, option (a).** Option (b) would add a directory verb that I-7 cannot clean up, and S1b does not need one. Recommended guard hardening, non-blocking:
  - require `a` and `b` to be listed as directories, not just as names;
  - require the root to hold nothing but `a`, `b` and names matching `^[0-9a-f]{16}-`, so that a real folder named `RisuSafSelftest` does not qualify;
  - run the raw `deleteFile`-on-`a` probe first, while `a` holds no run files.
- **OI-2: ACCEPTED.** Use `TreeErr::Changed`, mapped to `Code::Changed`. An `expect_len` mismatch is a changed file, not a name collision, and desktop parity holds.
- **OI-3: ACCEPTED.** `IsDir` with zero calls for directory sources of `rename_exact` and `move_into`. S3 moves files only (PLAN.md:82), and the result has the smaller blast radius.

## Rebuttals from a previous round

None. This is the first Gate 1 round on the S1b delta.

## Simpler path (advisory, MC-777)

- **Mutating errors.** The per-kind definiteness rules are the source of F1. These are the r4 ISE rule, the `{id:null}` confirm, `changedReply` and the `wt`-only Timeout rule, and each needs its own AOSP premise. One uniform rule would remove that whole class of reasoning: after any non-success of a mutating provider call, other than a refusal raised before the call, a state check decides between a definite code and `Unknown`. The check is one listing, or `Unknown` outright for `wt`. It costs one `list` on error paths only, and the AOSP premises stop being load-bearing.
- **`free_bytes`.** A roots query on the externalstorage authority probably needs `MANAGE_DOCUMENTS`, so it is likely to answer `None` on every device (INF). An `fstatvfs` on a descriptor the plan already holds (`f_bavail * f_frsize`) gives the same value with no provider call. This is advisory only, since `None` is already handled.
- Otherwise none found. The compare-and-undo complexity comes from SAF having no no-replace primitive, and the plan's mechanism is already the minimal one.

## Non-blocking improvements

- For move's `{id:null}` and error confirm, also list `to_dir` for the exact name. A copy-then-fail provider would otherwise leave a silent duplicate. Externalstorage moves with a single `renameTo`, so this is defensive only.
- Have `free_bytes` call no `err_for` on `security`. It is "never an error", so it should not cost a `persisted` round trip.

## Maintainer questions

None.

## Evidence (all reads; no execution of tests or builds)

- `git rev-parse HEAD` in the worktree: d22716f682b5a2c5057a58ae1830f8983ad87120.
- `git status --short`: one modified file, `Agents/Tools/saf-spike/src/dev/risu/safspike/MainActivity.java`.
- `git ls-files Agents/Tools/saf-spike`: 5 files.
- Files read:
  - `src-tauri/src/saf_tree/{tree_io.rs, wire.rs, plugin.rs, uri.rs}` (whole);
  - `refuse.rs:80-109`, `authority.rs:220-259`;
  - `folder_fs/grammar.rs` (whole), `folder_fs/mod.rs` (Code enum, OsMark), `folder_fs/write.rs` (cited lines);
  - `lib.rs:1120-1144`, `Cargo.toml:27, 70-76`;
  - Kotlin `SafTreePolicy.kt`, `SafTreeOps.kt`, `SafTreePlugin.kt` (whole), `errors.txt`;
  - `PLAN.md:36-105` and grep hits (46, 82, 98, 300, 345, 450-467, 502);
  - `S1A_ADVISOR.md:60-119`;
  - `Agents/Findings-2026-12-20-1920-s1a-d4b-d4c.md:55-62`;
  - `docs/workflow/ci-gate.md:27-31`;
  - `rust-check.yml` grep (Linux `cargo test --lib --locked`, no `measure` feature);
  - Tauri 2.12.7 `src/plugin/mobile.rs:39-55, 330-358, 455-520`;
  - `run1/result.md`.
- Commands: `wsl -l -q` lists Ubuntu and docker-desktop.
- AOSP behaviour cited in F1 and F3 (post-change bookkeeping, wrapper return values) is INF from memory and was not re-read. F1 does not depend on it: the `else -> io` collapse and the plan's own null-to-`io` and false-to-`io` mappings are source-verified, and they are enough for the defect.

## Artifacts

- This file only: `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/gate1-s1b.md`.
- No repository writes, and no git, index or build operations.

---

[REJECT]

# Gate 1 round 2: #1920 S1b plan delta r2 (SAF TreeIo write half)

Reviewer: opus-reviewer, fresh and independent (not the round 1 reviewer, designer or implementer). Dispatch saf1b-g1r2.
Reviewed: `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/plan-s1b-r2.md` against worktree `C:/Projects/RisuAI/.claude/worktrees/saf1b`, HEAD `d22716f682b5a2c5057a58ae1830f8983ad87120`. The worktree has one dirty file: `Agents/Tools/saf-spike/src/dev/risu/safspike/MainActivity.java` (+97/-0).
Critical contract: durability and commit order, I-13 (amended in the delta), acceptance scenario 10 ("a collision is never silent and leaves no stray").
Method: source reads and reasoning only. I ran no tests or builds. AOSP and Linux kernel behaviour is cited from memory and labelled INF.

## Summary

- **Round 1's closure conditions are met as written** for F1 through F6 and OI-1 to OI-3 (see the table below).
- **One new SUBSTANTIVE defect (N1).** The create state check models the file system's name equality with Rust's `to_lowercase`/`to_uppercase`. Android 11+ emulated storage folds names with Unicode normalization plus full case folding (INF). Two names the plan sees as different can therefore collide on the volume, and the check also doesn't say that a colliding directory counts. In that case the create's failure path answers a definite `Io` while a suffixed stray sits in the folder. That is the brief's "state check answers a definite code wrongly (case-fold listing)" case, and it breaks acceptance scenario 10.
- The smallest fix is a few lines of plan text plus two T-B1 rows and one mutant. The mechanism (`settle_mutation`, `afterCall`/`refuseUnless`, per-verb state checks) holds up and should stay.
- Everything else is EDITORIAL (N2 to N7).
- **May the plan go to implementation?** Not as written. Once N1's create predicate is amended (either option below) with its rows and mutant, it may. A targeted re-check of that one predicate and its rows is enough; nothing else in the plan needs re-review.

## Round 1 closure check

| R1 finding | Closure condition | Met? | Evidence in the plan |
|---|---|---|---|
| F1 uniform rule | One rule after any non-success of a mutating call, with pre-call refusals exempt | Yes | §2 `settle_mutation` (plan:55-62). Refusals exempt: `refused`, `is-directory`, `security`. Everything else, including an unknown string, goes through the check (plan:64). |
| F1 per verb | create, rename, move, delete, `wt`/`wa`/`rw` | Yes, with N1 inside create's predicate | State-check table (plan:68-74). `wt` = `Never` (plan:74). `wa`/`rw` -> `Io` because neither truncates (plan:76). |
| F1 Kotlin null/false never `io` | Kotlin side | Yes | `afterCall`: `null` -> `Uncertain`, `deleteDocument` `false` adapted to `null` (plan:49). I-17 (plan:164). T-K2 false -> `uncertain`, T-K6 (plan:192, 196). |
| F1 fake after-change injections | Test fixtures | Yes | `apply: bool` on every injection, plus `CopyThenFail` and listing failure (plan:157). |
| F1 new rows | T-B1, T-B2, T-B3, T-B6, `wt` in T-B7 | Yes | plan:178-184 |
| F1 new mutant | One mutant | Yes | M80 (plan:222), plus M82-M88 |
| F1 I-13 wording | Wording true | True only once N1 is fixed | plan:162 |
| F2 | Expected-outcome table, pass rule, census, T-B12 asserts `ok` false | Yes | S01-S26 (plan:116-140). Pass rule (plan:142). Census S02 = S26. T-B12 "S10 answering Ok -> `ok` false", stray, `w` (plan:188). M89. Five conditions kept as a stop subset (plan:252). |
| F3 | `{id}` == from: confirm listing, no rename; a failed confirm listing -> `Unknown` | Yes | plan:86, T-B2 row (plan:179), M85, M86 |
| F4 | C9 deleted; P-2/P-4 MEASURED; harness disposition | Yes | plan:11, 147, 155, 251, 269. Checked against `run1/result.md:13-28` (P2 40/40 and 160/160; P4 37, content match, zero-byte 0). Zero fill is checked in S14. |
| F5 | T-B10 NC; M74 and M69 host-killed; venue | Yes, see N4 for T-B12's venue | plan:186, 202, 214, 218 |
| F6 | TOCTOU limitation; T-B1 URI plus 0-byte survivor; mutant | Yes | plan:242, 178, M81 |
| OI-1/2/3 | Applied | Yes | Guard hardening S01/S03/M90; `Changed`; `IsDir` |

## Findings

### N1. SUBSTANTIVE: the create state check can answer a definite `Io` while a suffixed stray exists

- **Classification:** defect. **Follow-up class:** fix-in-this-PR (plan text plus test rows). **Plan-level:** yes (§2 state-check table, `create_exact` row; I-13; T-B1; mutants).
- **Governing contract:** I-13 as amended: "answers a definite code when … a state check read after the call returned shows nothing changed". Acceptance scenario 10: "a collision is never silent and leaves no stray". The plan's own claim at plan:64 is "never a wrong definite code".
- **What the plan relies on.** The `create_exact` check is: unchanged when `list(dir)` has no entry equal to `name` under `to_lowercase` or `to_uppercase`, "a case variant makes the provider suffix" (plan:70).
  - That holds only if Rust's fold is at least as broad as the volume's own name equality.
  - The measured evidence covers ASCII only: N-6 `Case.dat`/`case.dat` (`Agents/Findings-2026-12-16-saf-tree-spike.md:77`), on the Note 9 (Android 10, sdcardfs).
- **Reachable state (INF on the kernel side, OBS on the name domain):**
  - Names reach S1b in NFC and may be non-ASCII. OBS: `folder_fs/grammar.rs:5-6` says "Paths arrive already normalized (NFC …)", and `valid_segment` (`grammar.rs:54-69`) admits non-ASCII. The selftest's S09 uses `é日本😀`.
  - On Android 11+ emulated storage, the lower file system's casefold lookup compares names by `utf8_strncasecmp`. That function uses the NFDICF form: canonical decomposition plus full case folding (INF, Linux `fs/unicode`, not re-read). An NFD `Café.json` and an NFC `Café.json` are therefore the same name to `File.exists()`, and so is `ẞ.dat` vs `ss.dat`. Rust's `to_lowercase`/`to_uppercase` treat both pairs as different.
  - A folder synced from macOS holds NFD names, so the collision is realistic on the maintainer's daily-phone class (Android 11+).
- **The sequence:**
  1. The user's folder holds NFD `Café.json` (or a directory named `Café.json`; see "Directory collision" below).
  2. S3 calls `create_exact(dir, "Café.json")` with the NFC name.
  3. The provider's unique-name builder sees the name as taken and creates the stray `Café (1).json`, in our spelling (stored as given). Then the call fails after the change: a post-create throw, a wrapper `null`, or a binder death surfaced as a RuntimeException. Kotlin answers `uncertain`.
  4. `settle_mutation` lists `dir`. No entry equals NFC `Café.json` under `to_lowercase`/`to_uppercase`, so `unchanged() = true` and the answer is `Io`.
- **Observed outcome (predicted):** a definite `Io` ("nothing changed"), with the stray `Café (1).json` left silently in the user's folder. On the success path the returned-id compare would have caught this (plan:82). Only the failure path is unsound.
- **Directory collision (same finding).** plan:66 defines "present" as "exact name, kind File", but the create row (plan:70) says only "entry". The provider also suffixes a file create next to a **directory** of the same name: N-5 measured the directory case, the suffix rule is the same, and it is INF for the file-beside-directory direction. If the implementer applies the plan:66 definition, a colliding directory gives the same wrong `Io`.
- **Smallest fix, either of these:**
  - **(a) Stop modelling the fold.** The applied create either created `name` itself or a suffixed stray, and either way it is stored in **our own spelling**. So: unchanged = no entry of **any kind** whose name equals `name` (keep the fold if you like, it only adds conservatism), **and** no entry whose name is exactly a provider suffix form of our spelling. The forms are `<stem> (<digits>)<.ext>` and `<name> (<digits>)`. INF from recalled AOSP `FileUtils.buildUniqueFile`/`splitFileName`: with `application/octet-stream`, a known extension such as `.txt` makes the whole display name the base (`x.txt (1)`), and an unmapped one such as `.dat` splits it (`dup (1).dat`, N-5). Accept both forms. A pre-existing user file of that shape then answers `Unknown`, which is conservative.
  - **(b) Simpler:** give `create_exact`'s rejection `StateCheck::Never`, as for `wt`. Any post-call non-success of `createFile` then answers `Unknown`, at the cost of the definite `Io` for a provider-refused create (for example a full disk). S3 already keeps `Unknown` entries pending.
- **Closure condition:**
  - The create predicate no longer depends on Rust reproducing the volume's name equality, and it counts entries of any kind.
  - T-B1 gains these rows:
    - (i) the listing holds NFD `Cafe\u{301}.dat`; the fake applies the stray `Café (1).dat` (NFC) and rejects `uncertain` -> `Unknown`;
    - (ii) the listing holds a directory `dup.dat`; the fake applies `dup (1).dat` and rejects -> `Unknown`;
    - (iii) the matching "nothing applied" counterparts keep their codes under option (a): an NFD variant with no stray -> `Io`.
  - A new mutant ("create check ignores the suffix forms", or for (b) "create rejection state-checked") is killed by row (i).
  - I-13 then holds as worded. The move `to_dir` check gets the same treatment, or is noted (N5).

### N2. EDITORIAL: the "equivalent" claim for `kotlin_kind` lacking `uncertain` contradicts T-B9

- plan:235 calls the mutant equivalent. That is true on the settle path, where an unknown string also takes the check, and on the read path, where `Uncertain` maps to `Io` like an unknown string.
- T-B9 (plan:185), however, asserts that the new `errors.txt` row decodes to `Uncertain`, so T-B9 kills this mutant. OBS: the fixture's column 3 is the Rust `KotlinKind` (`errors.txt:3-7`), read by `tests_plugin.rs:34`.
- Say "behaviourally equivalent; killed by T-B9's decode table", or list it.

### N3. EDITORIAL: create's "fd adoption" leg is `Malformed` in code

- plan:82 sends "any other open failure (a kind, or fd adoption)" to the cleanup.
- `adopt_fd` reports a non-unix adoption failure as `CallError::Malformed` (`plugin.rs:247-251`). That takes plan:82's own "open Timeout/Malformed -> `Unknown`, no cleanup" leg.
- Unreachable on Android (unix). State which leg applies, or drop "fd adoption".

### N4. EDITORIAL: T-B12's venue

- `rust-check.yml:82` runs `cargo test --lib --locked` with no `--features measure`, so T-B12 never runs in CI.
- On the Windows host, `adopt_fd` fails, so the script's write steps cannot run through `AndroidTreeIo` over the fake transport.
- State that T-B12's pass-rule rows (S10 answering Ok, a leftover stray, a recorded `w`) run over a pure pass-rule function, or over a script generic over `TreeIo` with `FakeTree`. Name the venue as local host, `--features measure`, not CI. Otherwise M89 has no host kill, contrary to plan:174 and plan:202.

### N5. EDITORIAL: the move `to_dir` check has N1's shape

- plan:72 checks that `to_dir` lacks the exact `name`. A copy-then-fail move onto a normalization or case variant in `to_dir` would leave a suffixed copy under a definite `Io`.
- This is unreachable on externalstorage: it moves with a single rename and throws "Already exists" before the change (INHERITED, plan:271). It is defensive only, so it is editorial here.
- Apply N1's rule to `to_dir`, or note that it is unreachable in scope.

### N6. EDITORIAL: T-B5 "caps false" needs a seam

- `SAF_SET_LEN = true` is a constant (plan:39), so the "caps false -> `Unsupported`" half of T-B5 and M69 has nothing to vary.
- Name the seam: caps held on `AndroidTreeIo`, or `set_len` checks a caps argument.

### N7. EDITORIAL: selftest preconditions not written

- S12's `p-z.dat`, S16's `p-r1` and S19's `p-m.dat` (in `a`) must be created first. The table implies this but does not state it.
- Name these creates (each expected `Ok`) so that the "every non-diag step" pass rule covers them.

## Checks of the brief's NEW-defect list

- **Case-fold listing:** N1.
- **Listing failure:** any listing failure gives `Unknown` (plan:64, M86, rows in T-B1, T-B2 and T-B6). Correct.
- **File swapped between the call and the listing:** only an external actor can do this; I-13 names external-actor races as known limitations (plan:162). The Kotlin worker is single-threaded (`SafTreePlugin.kt:25-27`, r1 OBS), and a Timeout makes no follow-up call (plan:241). No in-process interleaving was found.
- **Provider call on a directory:**
  - `open_write`, `rename_exact`, `move_into` and `delete_file` refuse a directory row with 0 calls.
  - The stray and cleanup deletes go through `delete_file`, which runs `row_of` and the `IsDir` check.
  - The rename-back and move-back act on the document the same call just moved.
  - The selftest's S03 directory delete is deliberate (OI-1).
  - A returned leaf containing `/` passes `valid_segment` (`grammar.rs:48-52` does not forbid `/`), but `uri::document_uri` refuses it (`uri.rs:61`). That gives `NotFound`, then `Unknown`, so it is safe.
- **Stray left silently:** N1, and N5 (defensive only).
- **Infinite or double rename-back:**
  - Rename makes one back attempt; any answer other than `<dir>/<from>` is `Unknown` (plan:86).
  - `{id}` == from gives a listing and no rename (F3).
  - Move makes one move-back and one rename-back (plan:87).
  - No loop.
- **Page-supplied name or byte in the selftest:**
  - The only input is canon (plan:111).
  - Names are fixed or `uuid`-prefixed, and bytes are fixed.
  - Cleanup deletes only listed names carrying this run's 16-hex prefix, through `delete_file`, which refuses directories.
  - None found.
- **Tests that cannot fail on their named mutant:** each was sampled against its row, and all are killable:
  - M80: the apply+reject rows expect `Unknown`; the mutant gives `Io` or `NotFound`.
  - M82: `DUP.DAT`; M83: `CopyThenFail`.
  - M84: the "0 lists" assertion; M85: "0 further renames".
  - M86: the listing-failure rows; M87: T-B9 and `wt refused` -> `NotFound` (the mutant gives `Unknown`).
  - M88: IAE and FNFE -> `uncertain`; M89/M90: T-B12 (see N4 on venue); M91: 0 calls.
  - Exceptions: the M69 "caps false" half (N6), and N2's misclassified equivalence.
- **OBS sample (decision-relevant), all accurate:**
  - `wire.rs:49-54`: Timeout/Malformed -> `Io`.
  - `SafTreePolicy.kt:32-39`: `kindFor`, `else -> io`.
  - `errors.txt`: 7 rows.
  - `tree_io.rs:118-124`: `Entry` carries no id.
  - `tree_io.rs:66`: `Exists`/`Unsupported`/`Unknown` -> `Io`.
  - `free_space.rs:13`: `free_bytes(frsize,bsize,bavail)`.
  - `lib.rs:19`: `mod free_space`.
  - `lib.rs:1141-1142`: the `cfg(all(feature="measure", target_os="android"))` handler.
  - `refuse.rs:91-93`: externalstorage only.
  - The leaf-id shape: `plugin.rs:282` builds `<treeDocId>/<segments>`.
  - `Sink::free_bytes` callers: only `tests_sink.rs:795` (declaration at `sink.rs:472`, implementation at `sink_desktop.rs:529`).
  - `ci-gate.md:31`.
  - `git ls-files Agents/Tools/saf-spike` = 5; `MainActivity.java` 97/0.
  - `libc` is a `cfg(unix)` dependency (`Cargo.toml:65-66`), so `fstatvfs` needs no `Cargo.toml` change, as plan:157 says.

## Simpler path (advisory, MC-777)

- The rejection comes from one place where Rust models the provider's name equality: the create predicate.
- Option (b) of N1 (create = `StateCheck::Never`, as for `wt`) removes that modelling entirely, for the cost of one rare definite `Io`. It is the simpler mechanism.
- The rest of the design is the minimal one: one settle helper, Kotlin pre-call refusals, and listings only on error paths.
- No rewrite is indicated. This is the second consecutive rejection. Reconsidering the mechanism gives no reason to change it; only the predicate needs fixing.

## Non-blocking improvements

- **`security` after the call.** The `security` exemption (plan:57) is the one definite code after a provider call that rests on INF: permission enforcement precedes the change. Recalled AOSP `DocumentsProvider.callUnchecked` enforces before the change, and the post-change `revokeDocumentPermission` targets the provider's own authority, so no SecurityException is expected after the change. Keep the INF tag. Tell S3 that `RootRevoked`/`Unverifiable` from a mutating verb mean "not applied" under this rule.
- **Rust-side refusal.** A refusal from Rust's own `checked_uri` (`wire.rs:136-142`, `Kotlin(IllegalArgument)` with no call) takes the state check. A `wt` open then answers `Unknown`. This is harmless and unreachable for URIs built by `document_uri`. A distinct pre-call variant would make it exact.

## Maintainer questions

None.

## Rebuttals from the previous round

None offered; the designer marked F1 to F6 ADDRESSED. The closure table above records each one as met. N1 is a new defect in the predicate round 1 itself suggested ("conservative case fold"), not a rebuttal dispute.

## Evidence (reads only)

- `git rev-parse HEAD`: d22716f682b5a2c5057a58ae1830f8983ad87120.
- `git status --short`: only `MainActivity.java` (M). `git diff --numstat` on it: 97/0. `git ls-files Agents/Tools/saf-spike`: 5.
- Files read:
  - `src-tauri/src/saf_tree/{tree_io.rs, wire.rs, plugin.rs, uri.rs}` (whole) and `refuse.rs:80-109`;
  - `folder_fs/grammar.rs` (whole); `free_space.rs` (grep); `lib.rs:19, 1130-1145`; `Cargo.toml` (grep);
  - Kotlin `SafTreePolicy.kt` and `SafTreeOps.kt` (whole); `errors.txt`;
  - `rust-check.yml` (grep); `ci-gate.md:27-31`;
  - `PLAN.md:445-469` and grep hits (31, 98, 342-353, 502); `S1A_ADVISOR.md:64-83`;
  - `SIZING.md` grep (47, 93, 98); `Findings-2026-12-16-saf-tree-spike.md` grep (N-5..N-9);
  - `run1/result.md`; round 1 verdict `gate1-s1b.md`.
- INF, not re-read:
  - Linux `utf8_strncasecmp`/NFDICF;
  - Android 11+ emulated-storage casefolding;
  - AOSP `FileUtils.buildUniqueFile`/`splitFileName` suffix forms;
  - `DocumentsProvider.callUnchecked` enforcement order.

  N1 rests on the first two. If emulated storage on the target devices does not normalize, N1 narrows to its directory-collision half and the full-fold cases (`ẞ`). Either fix still closes it.

## Artifacts

- This file only: `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/gate1-s1b-r2.md`. No repository writes, and no git, index or build operations.

---

[EDITORIAL]

# Gate 1 round 3: #1920 S1b plan delta r3, targeted re-check of N1

Reviewer: opus-reviewer. Fresh and independent: not the round 1 or round 2 reviewer, and not the designer or implementer. Dispatch saf1b-g1r3.
Reviewed: `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/plan-s1b-r3.md`, compared with `plan-s1b-r2.md`, and checked against worktree `C:/Projects/RisuAI/.claude/worktrees/saf1b` at d22716f68 (read only).
Critical contract: durability and commit order. That covers I-13 as amended and acceptance scenario 10: "a collision is never silent and leaves no stray".
Method: I read the source and reasoned it through. I ran no tests, builds or mutants. AOSP provider behaviour is recalled from memory and labelled INF.

## Summary

- **N1 is closed.** r3 takes option (b). Any post-call non-success of `createFile` now answers `Unknown` with 0 listings. A collision is decided only on the success path, by comparing bytes of the returned leaf. I traced every create exit (below). I found no path where a definite answer coexists with a stray or a changed file. That includes NFD, case-fold and directory collisions and an open that fails after the create.
- **r3 changed nothing else in the rename, move, delete or open rules.** The diff touches only the N1 fix and the text answers to N2-N7. The selftest steps and the pass rule are unchanged.
- **Four EDITORIAL findings (E1-E4)**, all wording or test-fixture precision. None of them changes a decision.
- **May the plan go to implementation? Yes.** The editorials can be fixed in the plan text, or by the implementer and test writer as stated; no further Gate 1 round is needed.

## (1) The create path, end to end

Source checked: `plugin.rs:272-289` (`row_of` lists the parent and matches `row.name == name && row.id == expected`, byte-exact). `grammar.rs:48-69` (`valid_segment` forbids `\ < > : " | ? *`, control characters and 0x7F, a trailing dot or space, and segments over 255 bytes). `plugin.rs:239-251` (`adopt_fd`). `wire.rs:136-142` (`checked_uri`). `SafTreePlugin.kt:25` (single-thread worker). `SafTreePolicy.kt:127` (bounded verbs end at Rust's `CALL_WAIT`).

| Exit | r3 answer | Can a stray or change coexist with a definite answer? |
|---|---|---|
| Rust pre-call: out-of-grammar name or unbuildable URI | `NotFound`, 0 calls | No. No call was made. |
| Rust `checked_uri` refusal (`Kotlin(IllegalArgument)`, no call) | Takes the settle path as kind `not-found`, then `Never`, so `Unknown` | Not definite (conservative). The plan's Risks section names this. |
| Kotlin `refused` (`refuseUnless` before `createDocument`) | `NotFound` | No. A `Refused` thrown inside `afterCall` is wrapped as `Uncertain`, so it becomes `Unknown`. A missed `refuseUnless` (a leftover `require` that throws IAE, kind `not-found`) also becomes `Unknown`. Fail-safe. |
| `security` | `Revoked`/`Denied` | Rests on INF (enforcement comes before the change). Accepted as non-blocking in r2 and still tagged INF. Not reopened. |
| `is-directory` on create | `IsDir` | Unreachable: only `deleteChecked` raises it, and inside `afterCall` everything except `SecurityException` becomes `Uncertain`. |
| Timeout or Malformed | `Unknown` | Not definite. |
| Any other post-call kind (`io`, `not-found`, `uncertain`, unknown string, `null`) | `Never`, so `Unknown`, 0 listings | Not definite, whatever the volume's name equality. This is the N1 fix. |
| Success, `{id}` = `<dir>/<L>`, `L != name` (bytes) | `delete_file(dir, L, Some(0))` with the URI built from `L`. Ok gives `Exists`; anything else gives `Unknown` | See the paragraph after this table. |
| Success, invalid id, other parent, or `{unrepresentable:true}` | `Unknown`, no further call | Not definite. |
| Success, `{id}` = `<dir>/<name>`, then `wt` open Ok | `Ok(WFile)` | Not applicable: the file is the one this call created (externalstorage `createNewFile` is exclusive; INF, F6 accepted). |
| Success, exact match, open Timeout or Malformed (including the non-unix `adopt_fd` `Malformed`) | `Unknown`, no cleanup | Not definite. |
| Success, exact match, open rejected with a Kotlin kind | `delete_file(dir, name, Some(0))`. Ok gives `Io`; anything else gives `Unknown` | See the open-after-create paragraph below. |

**The `L != name` case.**

- Externalstorage's `buildUniqueFile` uses `File.exists()`, which applies the volume's own equality. So the document returned as `L` is always newly created.
  - On a folding volume, a case or NFD variant, or a directory of that name, makes the provider suffix the new file.
  - On a non-folding volume, an NFD variant is a real distinct create, so `L == name` and the answer is `Ok`, which is correct.
- `buildValidFatFilename` is the identity for grammar-valid names, because the grammar already forbids FAT-invalid characters. An over-long name is refused before the call (255 bytes).
- The delete reaches `L` through `row_of`. That needs the exact name `L` and the exact id, and `expect_len = Some(0)`. The user's original (file or directory) therefore cannot be the target. An `IsDir`, `Changed` or `NotFound` result gives `Unknown`.
- `Exists` is answered only after the stray is gone. That matches I-13's "returned id compared ... shows what changed and what it removed again".

**Open-after-create.**

- `L == name` proves the document is the one this call made, and a `wt` open of a 0-byte file cannot lose data.
- The `Some(0)` delete then removes our own document, so `Io` correctly means "nothing changed, net".
- If that delete is rejected, `delete_file`'s own settle either lists the file as still present (giving `Io` from `delete_file`) or answers `Unknown`. Either way create answers `Unknown`.
- The single worker thread means a follow-up call cannot overtake a provider call that is still running.

**Result:** no remaining path answers a definite code while a stray or a changed file exists. The residual empty stray after a crash between the create and the stray delete is r3's existing named limitation.

## (2) Diff from r2 to r3

r3 restructures most paragraphs into bullet lists (CRLF to LF, 280 to 434 lines). I compared the two section by section.

- **Unchanged in substance:**
  - The `settle_mutation` table; only the `Never` comment gains "(create_exact, wt open)".
  - The rename, move and delete state checks; move only gains a pointer to the N5 note.
  - The `wa`/`rw` rules.
  - The §3 rows for `open_write`, `rename_exact`, `move_into` and `delete_file`.
  - The §4 Kotlin verb table and the `errors.txt` rows.
  - Selftest steps S01-S26 and the pass rule.
  - T-B2, T-B3, T-B4, T-B6, T-B9, T-B10, T-B11, T-B13, T-B14 and T-K1 to T-K6.
  - The stop rules.
- **Changed for N1:**
  - The Changes section and Summary bullet.
  - The create row in the state-check table (`Never`).
  - The create row in §3 (settles with `Never`).
  - The new "Where a create stray can arise" section.
  - I-13, the new I-19 and the acceptance bullets.
  - T-B1 (fold rows replaced; success-path NFD and directory rows added; post-call rows changed to `Unknown` with 0 lists).
  - The T-B7 `createFile` rows; M82 retired; M92 added; M86 and M87 kill rows re-pointed.
  - Risks, Premises and C11.
- **Changed for the editorials, as allowed:**
  - N6: the `caps` field, `self.caps().set_len`, T-B5 and M69.
  - N3: the create open leg.
  - N4: module compiled under `measure` on the host, the script generic over `TreeIo`, a pure `verdict`, and the T-B12 venue.
  - N7: the precondition creates.
  - N2: M93.
  - N5: a Risks note.
  - The §2 note that today's `require` checks give `not-found`.
  - The `fake_provider` equality wording.
- **Stale text describing the removed listing:** none. A grep for fold, `DUP.DAT`, lowercase, "case variant" and "check listing" finds only retirement notes (lines 7, 326, 414, 424), with one wording slip (E3).
- **Mutant kills:**
  - **M92:** the "mapped to kind" mutant gives `Io` on row (iii), which expects `Unknown`. A listing mutant with any predicate fails the "0 lists" assertion on rows (i) to (iii), and gives `Io` on (iii). Killed.
  - **M80:** killed by (iii) and the other verbs' after-change rows.
  - **M87:** the `createFile refused` row expects `NotFound`. The mutant decodes `refused` as an `io` kind, then `Never` gives `Unknown`. Killed.
  - **M86:** a shared settle `Err(_) -> Io` is killed by the T-B2 and T-B6 listing-failure rows.
  - **M22, M23, M81:** killed by the success-path rows (delete URI, 0-byte survivor).
  - **M93:** killed by the T-B9 decode table.

## Findings

### E1. EDITORIAL: the "create and `wt` always `Unknown`" wording contradicts create's own open-failure leg

- The following say that a failed create or `wt` open always answers `Unknown`:
  - plan:20, "For create and `wt` there is no check: the answer is `Unknown` outright";
  - plan:250, I-13 "A create or `wt` open whose call failed after it was issued always answers `Unknown`";
  - plan:266, "Create and `wt` always answer `Unknown`".
- But inside `create_exact`, a `wt` open that fails after the call leads to a `Some(0)` delete and then `Io` (plan:126; the T-B1 row "Open rejected after match -> ... `Io`").
- That `Io` is sound: the document was our own new 0-byte file and has been removed again. But an implementer reading I-13 literally could route create's internal open through `Never`.
- T-B1 catches that, so the conflict is loud, not silent.
- Fix: say "a `createFile` call, or an `open_write(wt)`, that failed after it was issued ...". Name the create-internal open as a returned-id case of the second clause.

### E2. EDITORIAL: the fake cannot produce two T-B1 NFD rows as worded

- The fake's equality is "exact or case-insensitive" with no normalization (plan:234, 239). And `row_of` needs an entry with exactly the name `L` and the id `<dir>/<L>` (`plugin.rs:283-288`).
- **The success-path row** ("`Café (1).dat` beside an NFD `Cafe\u{301}.dat` (`ReturnId`)" -> `Exists`):
  - `ReturnId(s)` must also create a 0-byte entry `s`.
  - Otherwise the stray delete gets `NotFound`, then `Unknown`, and the row fails for the wrong reason. It fails loudly, not silently.
- **Row (i)** ("apply the NFC stray `Café (1).dat`, reject `uncertain`"):
  - An exact-equality fake that applies the create makes `Café.dat`, not `Café (1).dat`.
  - The assertion (`Unknown`, 0 lists, 0 deletes) does not depend on what was applied, so the kills are unaffected.
- Fix: state that `ReturnId(s)` with `apply` materialises `s`, or that a row may seed the stray directly.

### E3. EDITORIAL: "No decision depends on the volume's equality any more" overstates

- plan:414 says this. The move `to_dir` leg still compares an exact name under a definite `Io`, as I-19 (plan:255) and the N5 risk (plan:345) themselves say.
- Fix: add "except move's `to_dir` leg (N5)".

### E4. EDITORIAL: S03 does not fit a script generic over `TreeIo`

- S03 issues the raw Kotlin `deleteFile` verb on directory `a`. That is not a `TreeIo` method.
- T-B12 runs the script "generic over `TreeIo` with `FakeTree`" and asserts "S03 before any create".
- Fix: name the seam, for example a raw-verb closure or a trait extension that the counting wrapper records. Otherwise the S03 ordering row has nothing to run on the host.

## Simpler path (advisory, MC-777)

- None found beyond r3 itself. Option (b) removes the only place where Rust modelled the volume's name equality on create.
- One possible simplification was considered: dropping the remaining exact-name check on move's `to_dir` leg as well. It would reach providers that admission already refuses (`refuse.rs:91-93`), so it is not needed now. The N5 note records the trigger.

## Maintainer questions

None.

## Non-blocking improvements

None beyond E1-E4.

## Rebuttals from the previous round

- None offered. The designer took N1 option (b), which the round 2 verdict offered.
- N2, N3, N4, N6 and N7 were answered as round 2 asked. N5 was answered as "note that it is unreachable in scope", which round 2 also allowed.

## Evidence (reads only, no execution)

- Plan files: r3 (whole), r2 (whole), the round 2 verdict `gate1-s1b-r2.md` (whole).
- `file` and `wc -l`: r2 280 lines (CRLF/LF), r3 434 lines (LF). `diff | wc -l` = 456 because of the restructuring, so I compared the two section by section by reading.
- Source at worktree `saf1b`, d22716f68:
  - `src-tauri/src/saf_tree/plugin.rs:239-252` (`adopt_fd`), `plugin.rs:254-289` (`new`, `row_of`);
  - `src-tauri/src/saf_tree/wire.rs:136-142` (`checked_uri`);
  - `src-tauri/src/folder_fs/grammar.rs:1-69`;
  - a grep of `SafTreePlugin.kt` and `SafTreePolicy.kt` for the worker and `CALL_WAIT` (`SafTreePlugin.kt:25`, `SafTreePolicy.kt:109, 127-128`).
- INF, not re-read:
  - the AOSP `FileSystemProvider.createDocument` sequence: `buildValidFatFilename`, `buildUniqueFile` with `File.exists()`, then `createNewFile` with a false result throwing ISE;
  - `DocumentsProvider.callUnchecked` enforcing permissions before the create.
- Not done: tests, builds, mutants, device runs.

## Artifacts

- This file only: `C:/Users/yor42/AppData/Local/Temp/risu-b715/saf1b/gate1-s1b-r3.md`. No repository writes, and no git, index or build operations.
