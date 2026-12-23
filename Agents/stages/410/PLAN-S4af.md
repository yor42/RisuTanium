STATUS: PLAN READY

# PLAN-S4af r2: one batch over #2778, #2779, #2780, #2781 (#410 S4a follow-ups)

Designer r2, 2026-12-23, revising r1 after Gate 1 r1 [REJECT] (`gate1-r1.md`).
- Worktree `C:\Projects\RisuAI\.claude\worktrees\sync4af` at d0b2c0119, read-only.
- Rulings: MC-15630, MC-15631, MC-15632 (`Agents/mc/sync4af.md`) and MC-15340..15348.
- Tier 2, with critical contracts: stage lifecycle and GC (A4), the stage's durability order (A2), and the pull's pre-write stop.
- Not self-reviewed.

## Summary

- One PR closing all four issues, in two code commits and records, about 760 added lines.
  - Commit A holds Rust, the regenerated vectors and the TS lockstep (FolderModel and the vector consumer), so it is green on its own (E5).
  - Commit B holds the fold and the remaining TS rows.
- #2778 (MC-15630): when the key is missing, the probe walks the key's ancestors with `symlink_metadata`, and calls `fs::metadata` only at a link.
  - A file or a dangling link on the path, or an unlisted link at the key, answers `cannot-hold`.
  - `NotFound` and `NotADirectory` continue upward (S1).
- #2779 (MC-15631): `keyRules.ts` and its Rust mirrors do not change. On Windows, the probe answers `cannot-hold` where `std::path::absolute` (GetFullPathNameW) turns the key path or an ancestor into a `\\.\` device path.
- #2779 fold (MC-15632): `foldKey` = `normalize('NFD').toLowerCase().normalize('NFC')`, then `ς`→`σ`. It closes the combining-mark class (S2) and final sigma. No Rust mirror of the fold exists.
- #2780: A2 flushes the snap directory's three ancestors once per `stage_objects` request. A4 lets `run_recover` reclaim other folders' stages through each folder's own record and the N9 rule. The empty folder directory is removed only over a Missing or Ok record.
- #2781: killing rows, a TS empty-family row, an MA110 arm, and doc amendments.

## Requirements and scope

In scope: the bullets of the four issues, with the three rulings above.

Out of scope:
- S4b's restaging of a stage that is missing after a crash (proposed scope cut, Open items).
- Win10 device behaviour (UNCERTAIN, no host).
- macOS/APFS fold behaviour (UNCERTAIN).
- Inlay keys (residue 5).
- A live link at a key. It is listed and replaced as today (E3; reading in Open items).

There is no UI work, no `en.ts` key, no persisted-format change and no new command.

## Approach and stages

### Commit A (Coder A: Rust plus TS lockstep; Gate 2 by opus-reviewer)

**A1, the probe (`pull.rs`: `probe_of`, `probe_asset_keys`; N11 doc updated).** `probe_of` takes the asset base (`env.base`, the app data directory) and the key path, and answers per key.

1. Device check (Windows only). If the key path, or any ancestor strictly below `env.base`, maps under `std::path::absolute` to a path that starts with `\\.\`, answer `PROBE_CANNOT`.
   - The pure seam `is_device_form(&OsStr) -> bool` is compiled on every host.
   - Running this first means `nul` never reaches `symlink_metadata`, which gives os 1, an Uncategorized error.
2. Leaf: `symlink_metadata(key)`.
   - Ok(dir): FOLDER.
   - Ok(symlink): CANNOT. A live link is listed and never probed, so this reaches only an unlisted (dangling) link (E3).
   - Ok(other): FILE.
   - Err: classified by the pure `leaf_answer_of(io::ErrorKind)`.
     - `InvalidFilename`: CANNOT.
     - `NotFound` or `NotADirectory`: go to step 3.
     - Anything else: `Io` for the request.
3. Ancestor walk (the Gate 1 "Simpler path", adopted). It runs nearest first over every ancestor of the key path up to, but not including, `env.base`. So `<base>/assets` itself is checked (E6a). Each ancestor gets `symlink_metadata`:
   - Ok(dir): ABSENT.
   - Ok(symlink): `fs::metadata` (follows the link). Ok(dir) answers ABSENT. Ok(other) answers CANNOT. `NotFound` or `NotADirectory` (a dangling link) answers CANNOT. Any other error is `Io` (E6b).
   - Ok(other, not a link, not a dir): CANNOT.
   - `NotFound` or `NotADirectory`: continue upward (S1).
   - `InvalidFilename`: CANNOT.
   - Any other error: `Io` for the request (E6b; today's rule for an unknown failure).
   - Reaching `env.base`: ABSENT.

   Ancestor verdicts are memoised per request (a HashMap keyed by path), so the extra cost is one call per distinct parent per request.

**A2, the stage's ancestors (`stage.rs` new `ensure_stage_dir`; called by `pull.rs` `run_stage_objects` before `stage_all`).**
- `ops.create_dir_all(snap_dir)`; an error is `Io`.
- Then `ops.sync_dir` on `folder_stage_dir`, `local/sync-stage` and `local`, in that order. Errors are ignored, as `publish` ignores them.
- The snap directory itself is flushed by `publish` after each rename (stage.rs:250), which is unchanged.

**A4, reclaim (`stage.rs` new `cleanup_other_stages(ops, local, bound) -> usize`; called in `push.rs` `run_recover` right after the bound folder's `cleanup_stages`, so after `stop_newer` and the phase check).**
- List `local/sync-stage`.
- Skip the bound id, any name that is not an `Id26`, and any entry whose `DirEntry::file_type()` (which does not follow links) is not a dir.
- For each remaining id:
  - `state = BaseStore::new(local, &id).read(ops)`;
  - run `cleanup_stages(local, &id, &state)`, which keeps the snap a pull pending names;
  - only if `state` is Missing or Ok, run `fs::remove_dir(folder_stage_dir)`. This is non-recursive and succeeds only when the directory is empty (E2).
- `RecoverReply` and `stagesRemoved` are unchanged.

**Vectors.**
- `tests_vectors.rs` renames the folderCases case "a written file is a file and its descendants are absent" (about :889) to "... its descendants cannot be held".
- It renames the `probe_replies` case "folder, folder, file, absent, absent" (about :839) to "... absent, cannot-hold".
- Regenerate with `SYNC_VECTORS_WRITE=1`. For `assets/f.png/x.png` the answer becomes 3, and `reply` becomes `0202010003`.
- No device or link case goes into the shared vectors, because both depend on the host.

**TS lockstep, in this same commit (E5).**
- `syncNativeFake.ts` `FolderModel.probe`: a key whose proper prefix (at a `/`) is a file key answers `cannot-hold`. This is the Rust ancestor rule for the cases the model represents.
- `syncVectors.test.ts`:
  - the folderCases code map gains `'cannot-hold': 3` (about :1058);
  - the probe test title and its expectation (about :1026 and :1030) gain `'cannot-hold'` as the fifth answer;
  - T6: `family` moves to a module function `replyFamily(replies, name)`, with its new row.
- `syncNativePull.test.ts:477`: the expectation for `assets/f.png/x.png` changes from `'absent'` to `'cannot-hold'`. The title gains "or under a file".

Commit A is green when `cargo test --lib --locked sync_folder` passes on Windows and on Linux CI, and `vitest run src/ts/drive/sync` passes.

**Rows for #2781 that live on the Rust side:** T1, K5, and the Rust arm of T5.

### Commit B (Coder B: TS; Gate 2 routine unless the orchestrator folds it into A's)

- `pullClasses.ts` `foldKey`: `key.normalize('NFD').toLowerCase().normalize('NFC').replaceAll('\u03C2', '\u03C3')`. Its doc changes to cite MC-15632.
- Rows R2, R2b, R2c, R2d and R3 go in `pullClasses.test.ts`.
- T3, T4 and the TS arm of T5 go in `syncNativePull.test.ts`.
- K8 and T7 go in `syncPullRows.test.ts`. T7 also removes "mutant MA110" from the BIGPARENT title until the X7 arm is added, and then keeps it.

### Stage C (records; session or record-clerk)

Append "S4af amendments" to `PLAN-S4a.md`. Its text is in Open items.

## Expected files

| Owner | Files (rows) |
|---|---|
| Coder A | `src-tauri/src/sync_folder/pull.rs`, `stage.rs`, `push.rs` (production). `tests_pull.rs` (K1 and its edit of `s4a_probe_answers_folder_file_and_absent_per_key_in_request_order`, K2, K3, K4, K5, K6, D1, D2, T1, T5-Rust). `tests_stage.rs` (RecOps logs the `sync_dir` path). `tests_push.rs` (D3, D4). `tests_vectors.rs` (two case names, about :839 and :889). `src/ts/drive/sync/tests/syncVectors.json` (regenerated rust section only). `src/ts/drive/sync/tests/syncNativeFake.ts` (FolderModel). `syncVectors.test.ts` (about :1026, :1030, :1058; T6). `syncNativePull.test.ts:471-477` |
| Coder B | `src/ts/drive/sync/pullClasses.ts`, `tests/pullClasses.test.ts`, `tests/syncNativePull.test.ts` (T3, T4, T5-TS), `tests/syncPullRows.test.ts` (K8, T7, BIGPARENT title) |
| Records | `Agents/stages/410/PLAN-S4a.md` (appended), `Agents/mc/sync4af.md` (the session writes it, per MC-15633 if adopted) |

Coders A and B write one after the other (one app-code writer per checkout). These are not touched:
- `keyRules.ts` and its Rust mirrors (`durable_write::key_violation`, `asset_batch::addressable_violation`, `chunked_io`);
- `assetKeyParity.*`, `folder_fs/*`, capabilities (`sync-stage*` is already denied, tauriCapabilities.test.ts:224-225) and COMMANDS.

No guard scans these source files' text. No strings are added, so localeParity does not apply.

## Invariants and compatibility

- I1: no key rule changes (MC-15631). Every stored key stays addressable and creatable as today, and upstream `.bin`/`.rtb` restore and push are unaffected (MC-175, MC-223, MC-350).
- I2: every new stop happens at step 1.6a, before `pull_begin`, and writes nothing.
  - It replaces a guaranteed later failure: a path through a file (183/3), or `nul` (a whole-request `io` today).
  - The exception is an unlisted dangling link at the key. Today's write replaces it, and MC-15630 rules that it stops.
  - A live link (listed) and a link to a real folder as an ancestor behave as today.
- I3: let F be the MC-15632 fold and W the MC-15345 fold. On the Gate 1 sample (2.28M keys) and the r2 sample (4.76M keys), every pair that W joins, F also joins. This is sampled, not proven. F additionally joins final sigma and case pairs before a combining mark. More stops can occur; no stop is lost on the samples.
- I4: A4 deletes only:
  - a child `local/sync-stage/<Id26>/<dir>` that N9 would delete under that folder's own record;
  - an empty `local/sync-stage/<Id26>` whose record is Missing or Ok.

  It never touches the bound folder outside N9, never follows a link and never deletes a file. One bound folder, busy pick/forget during a run and the single instance mean that no other live pull exists. A forgotten folder's kept pull pending keeps its snap, so a re-pick resumes.
- I5: A2 changes only the flush order. A failed flush never fails the request.
- I6: `cfg(windows)` rows run only on the session's Windows host; PR CI runs Rust on Linux only. The session reports the local Windows run. K1 (deep arm included) has no `cfg` gate, so it runs on both.
- MC-8040 was weighed: the new stops close defects (a pull pending that blocks pushes, silent overwrite on NTFS).

## Acceptance scenarios

- S1: a target key under a file on this PC stops before `pull_begin`, naming the key with reason `store`. This holds at any depth under the file, on Linux and on Windows.
- S2: a key under a dangling link, or an unlisted (dangling) link at the key, stops in the same way. A key under a link to a real folder proceeds. A live link at the key is listed and replaced as today.
- S3: a key whose parent folders are simply missing (`<base>/assets` included) proceeds.
- S4: on Windows, a key this host maps to a device (`assets/nul`, `assets/nul/x.png`) stops by name instead of a whole-request `io`.
- S5: `assets/aΣ` against `assets/aσ`, and `assets/J\u030C.png` against `assets/j\u030C.png`, stop as `fold`. Every pair that W joined still stops.
- S6 (E7): before `stage_all` stages a request's first object, the snap directory exists and its three ancestors (folder directory, `sync-stage`, local) have been flushed. The snap directory is flushed by `publish` after each rename.
- S7: at run start, other folders' stages go per their own record. The kept pending snap, the contents of unparsable or newer records, empty folder directories under such records, stray entries and links all stay.
- S8: each listed #2781 survivor is killed by a named row, and the doc labels match the rows.

## Required tests

All reproducers are DESIGNED, NOT DEMONSTRATED. The pre-fix base is d0b2c0119.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| K1 `s4af_probe_a_key_under_a_file_cannot_be_held` (no `cfg`), plus the edit of `s4a_probe_answers_..._request_order` (5th answer ABSENT becomes CANNOT) | S1, S3 | regression reproducer | Linux and Windows: `assets/f.png/x.png` and `assets/f.png/y/z.png` give ABSENT (ENOTDIR or os 3), not CANNOT. The `assets/n/m.png`, `assets/d/x.png` and missing-`assets` (fresh base) arms give ABSENT before and after | real files in Scratch |
| K2 dangling-link ancestor: `cfg(unix)` symlink; `cfg(windows)` `symlink_dir`, which prints and returns if the link cannot be made (diagnostic on such a host) | S2 | reproducer | ABSENT, not CANNOT | real links |
| K3 rename of `s4a_probe_never_follows_a_link_so_a_link_to_a_folder_is_a_file` to `..._a_link_at_the_key_cannot_be_held`: links to a folder, a file and nothing; K2 pattern on Windows | S2 | reproducer at probe level | FILE, not CANNOT | real links |
| K4 a link to a real folder as an ancestor stays ABSENT: K2 pattern on unix and Windows (E1) | S2 | compatibility guard (passes before and after) | none | real link |
| K5 `leaf_answer_of` table: PermissionDenied is Io; InvalidFilename is CANNOT; NotFound and NotADirectory walk | ENAMETOOLONG-d | guard on a new seam | n/a | pure |
| K6 `cfg(windows)`: `assets/nul`, `assets/NUL`, `assets/nul/x.png` give CANNOT and `assets/x.png` gives ABSENT in one request. `is_device_form` table on every host | S4 | reproducer (Windows) | `Err(Io)` for the request (os 1) | Scratch, NTFS |
| K7 vectors: the regenerated cases, consumed by the commit-A consumer through the new FolderModel | S1 | lockstep guard | under the old FolderModel or the old code map, `assets/f.png/x.png` gives 0 against 3 | Rust producer (MC-329) |
| K7b `syncNativePull.test.ts:477` edit (fake answers `cannot-hold` under a file) | S1 | guard | the old model gives `'absent'` | fake |
| K8 `S4af-UNDERFILE` (syncPullRows): a listed local `assets/a` with target `assets/a/b.png` gives the target the reasons `['store','folder']`; an unlisted cannot-hold key stops before `pullBegin` with nothing written | S1 | guard | existing rows that assert `['folder']` for this shape change, and the coder lists each one | fake |
| R2 `foldKey('assets/aΣ') === foldKey('assets/aσ')`; key-set pair is `fold`; `assets/aΣ/b.png` against local `assets/aσ` is `folder` | S5 | reproducer | the base gives `aς` against `aσ`, so there is no entry | pure |
| R2c `assets/J\u030C.png` against `assets/j\u030C.png` is `fold`, and the same holds for `assets/W\u030A.png` against `assets/w\u030A.png` | S5 (S2 finding) | reproducer | under W, `J\u030C` folds to `j\u030C` and `j\u030C` folds to U+01F0, so there is no entry | pure |
| R2b superset guard: Pic/pic, NFC `café` against NFD `cafe\u0301`, `aΣ` against `aς`, `aΣ.png` against `aσ.png`, and precomposed U+01F0 against decomposed `j\u030C`: each pair is still `fold` | I3 | compatibility guard (passes before and after) | none | pure |
| R2d exact output: `foldKey('assets/E\u0301.png') === 'assets/\u00E9.png'` and `foldKey('assets/a\u03A3') === 'assets/a\u03C3'` | I3 | guard (pins the ruled form) | the first passes on the base; the second fails on the base | pure |
| R3 `probeKeyViolation('assets/con.png','windows')` and `('assets/nul','windows')` are null | I1 | compatibility guard (passes before and after) | none | pure |
| D1 `run_stage_objects` with a RecOps that logs the `sync_dir` path: folder directory, `sync-stage`, local, in that order, before the first `create:temp` | S6 | reproducer | there is no parent flush | RecOps (extended) |
| D2 a failing parent `sync_dir` still stages | I5 | guard (vacuous on the base) | none | RecOps fault |
| D3 `s4af_recover_reclaims_stages_of_folders_this_pc_no_longer_binds` | S7 | reproducer | nothing outside the bound folder goes | Records come from the real `BaseStore::write` (MC-329). Folders: g has no record (s1 and s2 go, then `g/`); h has a pull pending naming p (p stays, q goes, `h/` stays); i is damaged (everything stays); j is `v:2` with s1 (stays); j2 is `v:2` with an empty folder directory, which stays (E2); `sync-stage/notes.txt` and `sync-stage/not-an-id/` stay; the bound folder follows N9; `sync-stage/<id26>` as a link to an outside directory holding a child dir: the link, its target and the child stay (K2 pattern on Windows, E1) |
| D4 a newer view at `run_recover` deletes no other folder's stage | I4 | guard (passes on the base) | none | as D3 |
| T1 `stage_all` with `revoked` true before the second range: `SessionGone`, no read of range 2 recorded | MA19-j | guard | passes | MemSink, two packs |
| T3 `decodeStageRead([1,0xff])` and `([2,0])` are internal | MA21-g | guard | passes | pure |
| T4 a locate length of 2^53 throws; 2^53-1 reads | MA21-i | guard | passes | pure |
| T5 multibyte keys: 4,096 UTF-8 bytes admitted and 4,097 refused (TS `probeKeyViolation`; Rust `parse_probe_keys`) | MA82-c | guard | passes | pure |
| T6 `replyFamily` throws on an empty family and on a missing one | consumer guard | guard | n/a | synthetic |
| T7 BIGPARENT X7 arm: a kind-2 characterCore at a big-parent position gives `damaged`/`invalid` | MA110 | guard | passes; MA110 gives `prepared` | fake |

## Mutants to kill

Each mutant breaks one rule; the named row must fail.

| Mutant | Rule broken | Row that must fail |
|---|---|---|
| M1 | walk removed | K1 |
| M2 | ancestor link not resolved (the link answers CANNOT) | K4 |
| M3 | dangling ancestor link treated as dir | K2 |
| M4 | leaf link answers FILE | K3 |
| M5 | walk stops with ABSENT at the first missing ancestor | K1 deep arm |
| M6 | `NotADirectory` in the walk is `Io` (the S1 shape) | K1 deep arm on Linux |
| M6b | walk stops before `<base>/assets` | K1 arm with `assets` a file |
| M7 | device check removed | K6 |
| M8 | device check on the leaf only | K6 `nul/x.png` |
| M9 | other error kinds are CANNOT | K5 |
| M10 | FolderModel ancestor rule removed | K7, K7b |
| M11 | `ς`→`σ` removed | R2, R2d |
| M12 | trailing NFC removed together with NFD (back to W, then σ) | R2c |
| M13 | trailing NFC removed, NFD kept | R2d first arm |
| M14 | device stems added to `tauriCreatableViolation` | R3 |
| M15a-c | each parent flush removed | D1 |
| M16 | a parent flush error propagated | D2 |
| M17 | `cleanup_other_stages` call removed | D3 |
| M18 | `keep` set to None for other folders | D3 h/p |
| M19 | cleaning over Damaged or Newer | D3 i/j |
| M20 | `remove_dir` regardless of the record state | D3 j2 (E2) |
| M21 | non-Id26 or file entries deleted | D3 stray |
| M22 | `remove_dir_all` on the folder directory | D3 h/p |
| M23 | other-folder cleanup runs before `stop_newer` | D4 |
| M24 | entry type read through `fs::metadata` (follows links) | D3 link arm (E1) |
| MA19-j | survivor | T1 |
| ENAMETOOLONG-d | survivor | K5 |
| MA21-g | survivor | T3 |
| MA21-i | survivor | T4 |
| MA82-c (TS and Rust) | survivor | T5 |
| non-empty expect removed | `family` guard | T6 |
| MA110 | survivor | T7 |

Argued equivalent (executed, not proven). The mutant report states each one.
- MN1: the leading `normalize('NFD')` replaced by `normalize('NFC')`.
- MN2: the leading `normalize('NFD')` removed.

Over 4,762,304 sampled keys (every code point in two positions; BMP × 20 marks × 2 tails; node 24.19 with Unicode 17; scratch `nfdvariants.mjs`), both mutants give output identical to F. The joins come from the trailing NFC after lowercasing; the leading NFD is redundant on the sample. The ruled formula is kept as written.

A further mutant is equivalent by reasoning: skipping the bound-id check in `cleanup_other_stages` makes it read the same record and apply N9.

Mutants run on a scratch mirror. The `cfg(windows)` arms run on the Windows host; the Linux-only arms (K1's ENOTDIR path, M6) need a Linux run, in WSL or in CI on a mutant branch, and the session names which.

## Risks and trade-offs

- MC-15630 adds a stop that is new in substance only for an unlisted dangling link at the key. The way out is to remove the link (or use item 18).
- Win10's device mapping is UNCERTAIN, because no Win10 host was available. One over-stop corner is a known limitation: on Windows, a `nul` segment in a full path over MAX_PATH would be written today through the verbatim `\\?\` form, and now stops instead (Gate 1 advisory).
- F was checked on one NTFS volume (C:, Windows 11 26300). Other volumes' upcase tables, exFAT, SMB and APFS are UNCERTAIN. JS-only joins (410 single-code-point pairs) are over-stops, as MC-15343 rules.
- K8: a target key under a listed local file carries both `store` and `folder`. The stop is unchanged; S7's reason text should expect it (Gate 1 advisory; not filtered here).
- A2 flushes three directories per request. `write_durable` flushes only the ancestors it created (Gate 1 advisory). The cost is small, so the plan keeps the simpler rule.
- A4 is new GC of device-local data, so Gate 2 for commit A goes to opus-reviewer. A link at `local/sync-stage` itself is followed by `read_dir`, as N9 already does (pre-existing; the plan does not design for corrupted app data, MC-011).
- Size: about 760 lines.

## Finding dispositions

| Finding | Disposition |
|---|---|
| S1 | ADDRESSED. Step 3 uses `symlink_metadata` per ancestor; `NotFound` and `NotADirectory` continue upward. Every other error is stated: `InvalidFilename` is CANNOT, anything else is `Io` (E6b), and `fs::metadata` at a link is spelled out. K1's deep arm has no `cfg` gate, so it is asserted on Linux (CI) and on Windows (session). Mutant M6 added. |
| S2 | ADDRESSED per MC-15632, applied to P3, S5, I3, R2, R2b, R2c, R2d, the mutants and records (d). The combining-mark reproducer is R2c; the superset guard R2b gains a decomposed/precomposed pair. NFD-step mutants: M12 and M13 are killed; MN1 and MN2 are argued equivalent on 4.76M keys (executed). No Rust mirror: Grep of `src-tauri/src/sync_folder` for `to_lowercase`, `normalize(`, `nfc(`, `nfd(` and `unicode_normalization` gives 0 matches, and the only TS `normalize('NF` in `src/ts/drive/sync` is pullClasses.ts:66. |
| E1 | ADDRESSED. K4 and the D3 link arm use the K2 pattern; mutant M24 added. |
| E2 | ADDRESSED. `remove_dir` runs only over Missing or Ok; D3 arm j2 and mutant M20 added. |
| E3 | ADDRESSED. S2, I2, Risks and records are reworded. A reading of MC-15630's text is in Open items. |
| E4 | ADDRESSED in Expected files. |
| E5 | ADDRESSED. The TS lockstep moves into commit A, and commit A's green condition is stated. |
| E6 | ADDRESSED. (a) The walk checks `<base>/assets`, and mutant M6b is added. (b) Errors are stated. |
| E7 | ADDRESSED. S6 is reworded. |
| Advisories | K8 reasons: kept, noted in Risks. The MAX_PATH `nul` corner: recorded as a known limitation. A2 flush count: kept, with the reason. Simpler-path walk: adopted. |

## Premises

- P1 REOPENED (executed in r1, scratch p1): on Windows, a path through a file gives NotFound os 3, the same as a missing parent; `create_dir_all` under a file gives 183. Linux ENOTDIR is std `NotADirectory` (Gate 1, from std source; reasoning, not executed).
- P2 REOPENED (executed, p1/p2): on Win11 26300 only `nul`, `nul ` and `nul.` map to `\\.\`; `nul` metadata gives os 1.
- P3 REOPENED and corrected. The single-code-point NTFS scan (2,351 pairs) found no NTFS join that W misses. Gate 1 found NTFS joins of base-letter-plus-mark pairs that W misses (95 ordered pairs). F misses none of them (Gate 1, executed; INHERITED FROM GATE 1). Final sigma: NTFS joins Σ with σ, but not ς with σ (out3.jsonl). F over-stops on ς/σ, which is intended.
- P4 REOPENED (p2): links at the key are replaced by `fs::rename` (the asset write path, durable_write.rs:267-268), so a live link stays as today.
- P5 REOPENED (p4): flushing a directory works on Windows at every stage level.
- P6 REOPENED: `cleanup_stages`, `BaseStore::read`, single binding and forget-keeps-records (stage.rs:301-319, base.rs:599-690, record.rs:366-386, tests_session.rs:194-214).
- P7 REOPENED (Grep): no source-scan guard reads the touched files; there is no Rust fold mirror.
- P8 INHERITED FROM SIZING: MC-15340..15348; residues 1, 4 and 5 stay limitations; the S4b obligations.
- P9 REOPENED (executed, nfdvariants.mjs): on the sample, the NFD-step mutants equal F.

## Open items

- No new product question.
- MC-15630 wording reading, for the orchestrator (Kind unchanged). The ruling says "or the key itself is a link". Only an unlisted link reaches the probe; a live link at a key is a listed local key, which the pull replaces as today (E3). The recommendation is that the session's MC record says "a link at the key that this PC's store does not list". If the maintainer meant live links too, that needs a listing-side check, which this plan does not design.
- Proposed S4b obligation, `### MC-15633 — #2584 S4b: a stage file missing after a crash is restaged, not an io stop` (Kind: scope cut; follow-up #2584). Adopt it only if the orchestrator agrees; A2 narrows the case but does not remove it.
- Batch shape: one PR (MC-14550) with commits A then B. Commit A's Gate 2 goes to opus-reviewer.
- No device rows. The Windows PC rows are `cfg(windows)` unit rows on the session host.
- Records text, Stage C, appended to PLAN-S4a.md as "S4af amendments":
  - (a) Layout: the decision cases keep roots inline, and MC-15348's target is met at 704 lines.
  - (b) S4-RANGE: the exact 1 MiB edge is pinned by the shared planner rows `s4_range_*`; the staging row sits near the edge by design.
  - (c) The MA110 attribution moves to the T7 X7 arm.
  - (d) Residues 2 and 7 are closed (MC-15630, MC-15631). Residue 3 is closed for unlisted links, and a live link is replaced as before. Residue 6 is closed for every pair the NTFS scans found: single code points, final sigma, and base letter plus combining mark (MC-15632). Other volumes and macOS stay UNCERTAIN.
- Location survey: none.

Artifacts (scratch, outside every repository):
- `%TEMP%\sync4af\probe\` holds the r1 files plus `nfdvariants.mjs` (new in r2).
- This report is `%TEMP%\sync4af\PLAN-S4af-r2.md`.
- r1 (`PLAN-S4af.md`) and the gate's files were left untouched.
