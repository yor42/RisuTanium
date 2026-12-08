# #1545 Steps 2 and 3: plan and sizing (design only, no application code)

Revision r4 (Gate 1 r4 [EDITORIAL], editorial items E21 to E24 applied), 2026-12-09. `Refs #1545`. Base `origin/main` `8a842082e`. Tier 2, critical contract **durability-commit-order** (and persisted write lifecycle): the order and scope of the syncs that make a store2 unit durable before a commit key names it. Persisted format unchanged (same unit bytes, keys and framing; MC-350 forward migration does not apply).

Inputs: issue #1545; [Findings 1489](../../Findings-2026-12-07-1489-putunit-split.md); [Findings 1545 device](../../Findings-2026-12-08-1545-device.md); [Findings import-commit tail](../../Findings-2026-12-07-import-commit-tail.md); [Step 1 handoff](../1545/STAGE_HANDOFF.md); [mc/1545.md](../../mc/1545.md), [mc/1545-device.md](../../mc/1545-device.md); MC-8530 to MC-8533 in [mc/fix-1154.md](../../mc/fix-1154.md); MC-350, MC-011, MC-329, MC-7895; this design's decisions in [mc/1545-s23.md](../../mc/1545-s23.md) (MC-9760 to MC-9763).

Gate record: sizing packet (investigator), r0 → Gate 1 `opus-reviewer` r0 **[REJECT]** (S1 evidence chain does not reach Rust; S2 Step 3 loss window misframed; E1 to E5) and `senior-advisor` **PROCEED WITH CHANGES** (error window avoidable; candidate H; explicit request field; gain denominator). The maintainer was re-asked with the corrected facts (MC-9761, superseding MC-9760). r1 folded those in. Gate 1 r1 (fresh `opus-reviewer`) **[REJECT]** on plan text only: N1 (the A8 rule could drop H), N2 (S misses the discarded `->sync_fs` result) and N3 (no parent-sync failure test), plus E6 to E10. The second rejection prompted a reconsideration of the mechanism: both reviewers found it sound, and the defects are in the decision rule, S's condition and one test gap, so the mechanism is kept. r2 folded those in. Gate 1 r2 (fresh `opus-reviewer`) **[REJECT]**, again only on candidate S: S1, pages `syncfs` leaves dirty escape a wait-only read; S2, an A8 edge. That was the third consecutive substantive rejection, so a `senior-advisor` escalation followed: **PROCEED WITH CHANGES**. Its finding: no after-the-fact per-file check after `syncfs` can report every error class on upstream v4.9 ext4 (class 3, Section 2.4). S therefore becomes a measure-only ceiling like P, and A8 is reduced to the per-file-fsync arms against Step 2. This is within MC-9761: S is still measured, it is not closed, and the decision's own condition ("keeps every write error reported") excludes it as specified. r3 folded this in. Gate 1 r3 (fresh `opus-reviewer`) **[REJECT]** on one test gap: N1, Hc's gathering of worker results sits below the test seam. It also raised editorial items E15 to E20. The escalation obtained after r2 covers this streak: the r3 finding is a seam gap in the Hc arm that the escalation itself added, and the reviewer specified its fix. r4 folds that in. The disposition table is in Section 11. Reports are session scratch under `%TEMP%\risu-b715\1545-s23\` (not committed).

## 0. Summary and recommendation

- **Step 2 (one directory fsync per batch, per-file fsync kept): ship, for every batch caller.** A final unit name never holds unflushed bytes, every error stays reported, and no committed state changes. The only new crash states are unreferenced orphans of an attempt that never committed: more lost renames per crash, which the temp sweep, the marker prompt and GC already handle. Bound: removes 24.8 to 27.4 s of the 88 to 98 s inside the uploader on the Note 9 (Section 3); the ext4 journal model predicts close to the bound (about 2.2 to 2.5 ms per put).
- **Step 3 (batched file commit): only a variant that keeps one checked fsync per file can ship from this plan (MC-9761); a Note 9 bake-off decides whether one gains.** The shippable arms are:
  - **H**: unflushed temps held open, writeback kicked on each (result checked), then per-file fsync, renames, one directory fsync. No `syncfs`, no API gate. It works for every caller, saves included. Platforms without the kick run Step 2.
  - **Hc**: H with the per-file fsyncs issued concurrently, so ext4 and the block layer can merge commits and flushes.

  Plain `syncfs` (**P**) and `syncfs` with per-file error reads (**S**) are measured as ceilings only. No after-the-fact per-file check can report every error `syncfs` can swallow on kernel 4.9 (Section 2.4), so neither ships from this plan. S is not closed: if its ceiling clears the bar over the winner, the maintainer is asked after the bake-off whether to open a separately gated design ticket for it. If neither H nor Hc beats Step 2 by a useful margin (Section 7, A8), stop at Step 2.
- **Prerequisite:** extend the replay crash harness to the batch path. It proves the **page protocol and recovery** cope with the new orphan states, a gap that already exists for merged Step 1. The **native step order** is proven in Rust against a shared step-trace fixture that the TypeScript disk model replays (Section 6).
- **Proportion.** An import of the 18k-entry fixture now takes roughly 230 to 250 s from picker to reload (inferred across two phones). Step 2 is at most about 10 % of that, and Step 3 at most about 16 % more, for an operation that runs about once per install.

## 1. Today's sequence (Step 1, merged)

Per unit, inside `put_store2_units_core` and `write_durable_with`, serially, before the next unit starts:

1. present check `is_file(target)`; if the target exists or the check errors, the batch stops;
2. `create_dir_all`, recording the directories it creates;
3. temp `risu-write-<16 hex>.tmp` in the target's directory: create_new, write_all, `sync_all` (file fsync);
4. `rename(temp, target)`;
5. `sync_dir(directory)`; on failure, `flushed = false`;
6. `sync_dir(parent)` for each directory this call created.

The loop stops at the first unit that is not `Written(true)`. The page (`unitUploader.sendBatch`) stops on any outcome that is not written with `flushed === true`.

`commit.ts` order for every batch caller:
1. marker CAS (fresh `stagingId`, prefix `store2/g-<id>-`);
2. queued unit batches;
3. barrier `flush()`;
4. `checkStreamedUnits`;
5. tail batches;
6. `flush()`;
7. manifest alone through `putUnit` (per-unit path; `flushed === false` abandons);
8. `casCommit`: an atomic replace of the commit key (temp, fsync, rename, directory fsync, under the gate).

Units become named by a commit key only at that `casCommit`.

Unit keys are flat in `store2/` today (one rename directory per batch). The native key check also accepts nested keys such as `store2/sub/u1`, so the routine must handle several directories.

Callers of the batch path: the streamed `.bin` import (`importStream.ts`, label `import`), `bulk()` (storeImport, importTree, rtbRestoreHold, and **the save loop** when a save has more than 59 new units, label defaulting to `bulk`), and `.rtb` restore `commitHeld` (label `import`; only its marker says `restore`). All of them end with the manifest put and `casCommit`.

Not batched: `commitOrdinary` (59 units or fewer), firstLife, recoveryPick, the manifest put, top-level keys, and the Node server store, which shares no code.

Platforms: the batch command runs on Android and on desktop Tauri (Windows, macOS, Linux). `syncfs` is reachable only through `dlsym` on Android API 28+, and only `ImportOps` overrides `open_fs_commit`. `RealOps` returns `None`. The Note 9's `/data` is ext4 (recorded for phone 2, `Findings-2026-12-02-phone-rows-1204.md`, `noauto_da_alloc`; phone 1 to be recorded on the device row).

## 2. Crash-window analysis

**C** = the `casCommit` that names the new manifest. A unit is **sound** if its final name exists and holds exactly its framed bytes.

### 2.1 Invariants that carry the contract (unchanged by both steps)

- **D1.** No commit key is written durable naming a unit that is not sound and durable. In every variant this holds because:
  - (a) a batch replies only after the syncs it owes have returned;
  - (b) the page stops on anything but written-and-flushed (`unitUploader.ts`);
  - (c) the manifest is put only after every batch resolved (`commit.ts` barrier and tail flush);
  - (d) `casCommit` runs only after the manifest put did not report unflushed.

  The steps change only what happens inside (a).
- **D2.** Before C, a crashed attempt's units are named by no commit key. A **staged manifest** of that attempt names them only if it reached disk, and it is put only after every batch replied flushed. Recovery may then offer it as a candidate (`recovery.ts` `recoveryCandidates` excludes only the *standing* prefix). `installPick` re-validates every unit's length and CRC against its referrer (`recoveryPick.ts`). Keys are minted fresh per attempt (80 random bits), so no later attempt's present check or `has` can find a crashed attempt's leftovers. No path resumes a crashed prefix: `commitHeld`'s held state is in-memory and re-checks owner and prefix, `.rtb` install clears its held marker on any non-landed end, and the boot clear is a clear, never a resume (Gate 1 F2, traced).

### 2.2 Step 1 baseline after a power loss or kill

| Moment of crash | On disk under the prefix | Committed state |
|---|---|---|
| during unit k of a batch | units before k sound; unit k a temp (any length) or a final name with fsynced bytes whose rename may be lost | prior |
| between batches | an in-order prefix of sound units | prior |
| after the manifest put, before C | all units and the staged manifest sound (a recovery candidate after a marker clear) | prior |
| during C | commit key old or new (atomic rename; `reflushTopLevel` re-flushes it at boot) | prior or new, both sound |

Recovery: boot sweeps `risu-write-*.tmp` by name (native, `app_fs.rs`). After a restart the standing marker is foreign, so boot asks wait or clear (Tauri has no owner probe). Clearing sets `staging: null` and deletes nothing. Tauri GC (not the Node server's aged mode) then removes unmarked units outside the committed closure and any standing prefix in the same pass. GC never removes a unit in the committed closure.

### 2.3 Step 2

Per batch: for each unit, present check, temp write with **file fsync**, rename. After the loop, whether it ran to the end or stopped, **one** `sync_dir` per distinct directory that received a rename, then the parent sync for each newly created directory. Only then the reply.

| Moment of crash | On disk under the prefix | New versus Step 1? |
|---|---|---|
| during the rename loop or before the batch's directory fsyncs return | any subset of this batch's renames may be lost; a lost rename leaves its temp with fsynced bytes; a present final name is sound | **yes**: up to 63 lost renames (was at most 1). On ext4 the real set is an in-order prefix and on f2fs all or none per batch; the model's "any subset" is a safe superset |
| after the reply | as Step 1 | no |

- Torn final names: impossible (the file fsync precedes the rename).
- Reader: no committed state names these units (D1).
- Recovery and GC: lost renames are temps, swept by name; final-named orphans are collected after the marker clear as today.
- Error reporting is unchanged. A file fsync error fails the unit. A directory fsync error makes every unit renamed into that directory `Written(false)`, so the page stops and the attempt is abandoned.

No new state for committed data. Acceptable without a product decision.

### 2.4 Step 3 arms

Every arm writes the batch's temps without a per-file fsync first. Before its data commit point, a crash leaves **torn temps** (zero length or partial); these are swept by name and visible to no reader. After the commit point the states are Step 2's. Every arm renames only after its data commit and syncs the directory once after the renames (order B), so a final name never holds uncommitted bytes.

| Arm | Data commit point | Every write error reported? | Status |
|---|---|---|---|
| **H**: temps held open, writeback kicked (`sync_file_range` write flag, **result checked**), then `fsync` per file | each file's fsync | yes, on every kernel. The checked kick reports what the write pass hit; each fsync reports its file's writeback error, the commit and its own cache flush | shippable; every caller |
| **Hc**: H with the per-file fsyncs issued concurrently (a few worker threads) | each file's fsync | yes (as H) | shippable; every caller |
| **P**: plain `syncfs` on unflushed, closed temps | `syncfs` | **no** on kernels before 5.8: data writeback errors stay on the mapping and nothing returns them, and `__sync_filesystem` discards the `->sync_fs` result (journal commit and cache-flush errors) | measure only, `#[cfg(feature = "measure")]` |
| **S**: temps held open, `syncfs`, then a per-file error read, then renames | `syncfs` | **no**, see below | measure only, `#[cfg(feature = "measure")]` |

**Why S cannot ship from this plan** (Gate 1 r1 N2 and r2 S1, `senior-advisor` escalation). On upstream v4.9 ext4, `syncfs` loses errors in several classes. A per-file read after it can recover only some of them:
- the discarded `->sync_fs` result;
- pages `syncfs` leaves dirty (it ignores the writeback return and does not revisit re-queued inodes), which a wait-only read never sees;
- **class 3**: a fatal block-allocation failure during `syncfs`'s write pass discards the pages without setting the mapping's error flag, so every later per-file read returns 0.

H reports class 3 only through its checked kick, because that kick is the write pass. A ship gate built from a list of kernel facts would not be closed: a tree identical to upstream would pass a list that is still incomplete. S stays in the bake-off as a ceiling. Any shippable design of it is a later ticket with its own Gate 1 and kernel evidence. Its starting list is in the escalation report (`advisor-esc-result.md`, N3).

**Why hidden errors matter** (corrected framing, MC-9761). A writeback error leaves the good bytes in the page cache, so reads succeed until eviction, often the next reboot or the first use of a non-resident entity. Later saves carry the unit's Ref forward, so every later generation names the damaged unit. Repairing by re-import needs the source file still present, and it replaces the whole profile, losing everything done since. "Earlier" offers only the pre-import state, and only while it stays in `retained` (`RETAINED_MAX = 20`, admission at least 5 minutes apart). This differs from MC-8531's per-asset byte-compare repair.

Notes:
- H and Hc write back none of the other apps' dirty data. P and S flush everything dirty on `/data` while the store2 mutex is held, so an idle-phone row is their best case.
- The kick is resolved at run time (`dlsym` or the raw system call), because bionic's API-24 stubs may lack it. The release `.so` must keep no undefined dynamic import of it. If the symbol does not resolve, or the call returns `ENOSYS` or `EPERM` (for example under a seccomp policy), the current batch continues without kicks (Section 4.3), and later batches run the Step 2 routine. Any other kick error fails the unit, because it is the only report of class 3.
### 2.5 Platforms

| Platform | Step 2 | Step 3 |
|---|---|---|
| Android API 28+ (Note 9 kernel 4.9, ext4) | yes | H or Hc per bake-off |
| Android API 24 to 27 | yes | H or Hc if the kick resolves and works, else Step 2 |
| Desktop Linux | yes | H or Hc (the kick exists in glibc), else Step 2 |
| macOS, Windows | yes (directory flush durability unverified there, the same as today's per-unit call) | Step 2 |

## 3. Gain bound (measured numbers; soft, MC-7895)

Step 1 ON arm, Note 9 phone 1, `m2-mix18k.bin`, streamed build, 9,887 puts in 157 calls (about 63 units each). Inside the uploader: 88,352 / 88,398 / 98,134 ms. Per-run stage totals: `dirSync` 25,222 / 25,255 / 27,859 ms; `sync` (the `sync_all` call only; the open is timed in `create`) 39,141 / 38,795 / 43,570 ms.

| Variant | Removes at most (runs 2 / 4 / 6) | Mean | Floor inside the uploader at the mean |
|---|---|---|---|
| Step 2 (`dirSync` x 62/63) | 24.8 / 24.9 / 27.4 s | 25.7 s | about 65.9 s |
| Step 2 + 3 (plus all of `sync`) | 64.0 / 63.6 / 71.0 s, minus the candidate's own commit cost | 66.2 s | about 25.4 s plus that cost |

- Step 2 on ext4: the directory fsync is its own journal commit with its own cache flush. Removing it removes a whole commit per unit. What moves into the next file fsync is one or two journal blocks. Expected saving: about 2.2 to 2.5 ms per put. Well under 2 ms would mean the model is wrong (advisor N2).
- Step 3's real gain depends on the cost of a bare cache flush on the Note 9's UFS (H) and on how well concurrent fsyncs merge (Hc). Source cannot settle either, so the bake-off measures them. P and S bound what any `syncfs` design could add.
- Tail: 346 units in 51 calls, about 7 per call. Step 2 saves about 6/7 of the tail's `dirSync`, and Step 3 amortises its commit over about 7 units there.
- After both steps, the uploader floor (invoke about 1.1 ms plus 0.9 to 1.4 ms of other native work per put, about 23 s) is below the build's own JavaScript side.

## 4. Mechanism (for the implementation tickets)

### 4.1 Step 2 (T2)

- A new batch routine in `store2_put_batch.rs`, generic over `FileOps`. It does not change `write_durable_with` or the `FileOps` defaults, which `write_key_durable`, the asset batch and the native import share.
- Per unit: present check, `create_dir_all` (collect the directories it creates), `create_synced` temp, rename. On failure: remove the temp, record `Failed`, stop; later units are `Skipped`.
- After the loop: `sync_dir` once per distinct directory that received a rename, then `sync_dir(parent)` for each created directory. A failed directory sync makes every unit renamed into that directory `Written(false)`. A failed parent sync of a created directory makes every unit renamed at or below that directory `Written(false)`. Later units stay `Skipped`. The reply is sent only after all syncs return.
- The page and the wire reply are unchanged. `flushed === true` still means durable.
- Measurement: the measure build runs **the same routine** with the timed ops (`PutOps` and call counters: file syncs, directory syncs and commits per call), as `write_durable_with` runs today. It is not a copied twin, so "a timed write cannot skip them" stays true.
- The module doc, tests r1, r2 and r11 (and r3, r4, r5 and r12 where they list per-unit steps) and `store2PutBatchCases.json` change with it.

### 4.2 Bake-off arms (in T2's measure build, never in a release build)

The measure build also carries arms H, Hc, P and S, selected by a measure-only knob, all using the same routine with the variant's ops. One device session answers both T2's prediction and the Step 3 choice (Section 7, A7 and A8). All arms and the knob are `#[cfg(feature = "measure")]` (page side: measure-only code). T2 extends the release-absence string check (Findings 1545 device, "Release absence") with a marker per arm, so a release `.so` provably carries no P or S arm. S is measured as specified in Section 2.4; its error handling does not need production quality, because it cannot ship. Hc may be skipped if a first run shows H and P within about 1 ms per put, since concurrent fsyncs could not gain then (escalation N2).

### 4.3 Step 3 (T3: the winner is H or Hc, or neither)

- **If H or Hc wins:** no page-side mode and no wire change. Every batch caller uses it. The routine holds the temp descriptors of one batch (at most 64; the page caps a call at 64 units or 1 MiB), kicks writeback on each (result checked), fsyncs each (Hc: concurrently), closes them, renames them and syncs the directories once.
  - Before each rename the present check runs again. This is fail-closed hygiene: the window is wider than in Step 1, and keys are fresh.
  - **Hc executor.** It is generic over the per-file sync step: `sync_concurrently<T: Sync>(items: &[T], per_file: impl Fn(&T) -> io::Result<()> + Sync) -> Vec<io::Result<()>>`, with the held `File` as the item. It is built on `std::thread::scope` with `Builder::spawn_scoped`; a spawn error is mapped to a failed result, so the temps are removed in the same call. Every worker joins before it returns, and it returns **one result per item in input order**; a result list whose length differs from the input fails the batch. It is reached through a set-level `FileOps` operation. `RealOps` implements it as `sync_concurrently(items, File::sync_all)`: the per-file step is exactly that primitive and nothing else. `Faulty` records the one set step, then calls the same `sync_concurrently` with a step that fails at the chosen index. Renames are issued only after `sync_concurrently` returns. Every per-path result is checked: one error fails the batch before any rename. A journal abort reaches only the fsyncs that actually wait, which worker that is depends on timing, so no result may be dropped.
  - **Kick `ENOSYS` or `EPERM`.** The current batch skips its remaining kicks and continues with the per-file fsyncs (its temps are already written without a flush, so it cannot switch to Step 2). Later batches use the Step 2 routine. Both traces are fixture cases. On Android the app seccomp filter is believed (recalled, not traced) to trap a disallowed system call with `SIGSYS` rather than returning `EPERM`, so only the `dlsym` route, or the correct raw number per ABI, protects there.
- **Outcome lists:**
  - In both lists, **unit k is the lowest index whose result is an error**; under Hc several fsyncs can fail together.
  - a failure at unit k **before any rename**: a write, kick or fsync error, or the first present check giving `Exists` or an error. Every pending unit, including the earlier ones (all still unrenamed temps), is reported with unit k's cause, and all temps are removed. Earlier units and units after k (written or not) get `Failed` carrying unit k's message. Unit k gets `Exists` or `Failed` as found. The page's first-outcome scan therefore carries unit k's message into the abandoned result. Its class becomes `Store2UnknownOutcomeError` rather than `Store2OverwriteRefusedError` (`tauri.ts` maps outcome 0); no commit-path caller tests that class, so this is accepted.
  - a failure at unit k **during the renames**: the second present check gives `Exists` or an error, or the rename fails. Units before k are renamed and keep the outcome the directory sync gives them (as Step 2). Unit k gets `Exists` or `Failed`. The rest get `Failed` with "not renamed". Unit k's temp and all later temps are removed.
- **If neither wins:** T3 is closed with the bake-off findings, and Step 2 stands. The findings state the margins of P and S over the result.
- Not carried in this plan: a request field, a caller-scope question, forwarder tests, the move of the `syncfs` ops. They belong to the ticket that would design S, if one is ever opened. MC-9762 item 3 stays as a dormant rule for that case.
## 5. Invariants

- **I1 (D1).** A committed state never names a unit whose final name was not made durable with its full bytes by a sync that returned success **and reported every error on the running kernel**.
- **I2.** A final unit name never holds bytes that no completed and error-reporting sync covered.
- **I3.** A batch replies only after every sync it owes has returned. `Written(true)` is never reported for a unit whose file, directory or commit sync failed or did not run.
- **I4.** A sync failure stops the attempt through today's abandoned or upload-failed result: marker cleared, prior data unchanged, existing error wording.
- **I5.** A crashed attempt's leftovers are `risu-write-*.tmp` files (torn before the data commit point), sound final-named units, and possibly a sound staged manifest under that attempt's prefix. Recovery installs a staged manifest only after re-validating every unit. GC removes the rest after the marker clear.
- **I6.** The manifest put, top-level keys, `commitOrdinary`, firstLife and recoveryPick keep the single-file durable write. No arm that ships from this plan omits the per-file fsync or uses `sync_file_range` as the step that makes data safe; the kick is a hint whose result is checked.
- **I7.** Where the kick does not resolve, or returns `ENOSYS` or `EPERM`, the current batch continues without kicks (Section 4.3), and later batches run the Step 2 routine. Both traces are fixture fallback cases. If the raw system call route is used on a 32-bit ARM ABI, the call is `sync_file_range2`, with a different argument order.
- **I8.** Never overwrite: a present target refuses before any write of that unit and again before its rename when the rename is deferred.

## 6. Required tests

### 6.1 Native order: Rust, the evidence for I2 and I3

On the `Faulty` / recording `FileOps` seam in `store2_put_batch.rs`:

| ID | Test |
|---|---|
| R-S2a | The step trace for n units equals the shared fixture's `perFile` steps: `[is_file, create_synced, rename] x n`, then one `sync_dir` per distinct rename directory, then the parent sync when `store2/` was created. Every `sync_dir` is recorded before the core returns. |
| (trace format) | The recorded trace and the fixture's `steps` carry each step's target path (the directory for `sync_dir`, the temp or target for file ops). R-CS coverage semantics: a kick covers nothing; an fsync covers that file's data; `sync_dir` covers the entries of that directory. For Hc the seam records the set of concurrent file syncs as one step, so the trace stays deterministic. |
| R-S2b | A directory sync fails: every unit renamed into that directory is `Written(false)`, later units are `Skipped`, and there is one outcome per unit. |
| R-S2c | Unit k's write fails: units before k are renamed, the directory sync still runs before the reply, unit k is `Failed`, the rest `Skipped`, unit k's temp is removed. |
| R-S2d | An existing target: `Exists`, nothing written for it, stop. |
| R-S2e | Two units in two different `store2/` subdirectories: exactly one `sync_dir` per distinct directory, matched by path. |
| R-S2f | Parent sync of a created directory (`store2/` on a fresh install, or `store2/sub/`) fails: every unit at or below it is `Written(false)`, later units are `Skipped`, and the sync is recorded before return. |
| R-CS | **Crash-state enumeration:** for every prefix of the recorded trace, treat every unsynced step as possibly lost. No final name exists without a covering sync of its data, and no reply is possible before the owed syncs. Runs for `perFile` and for the T3 winner's trace. |
| R-S3h (T3, if Hc) | `sync_concurrently` with a per-file step that fails only at the last index, and separately only at a middle index: the result list has that error at that index; the batch reports the Section 4.3 before-rename outcome list, no rename is recorded, and no final name exists on disk. |
| R-S3* (T3, winner H or Hc) | The trace equals the fixture's steps. Each failure case (write, kick, fsync, first present check, second present check, rename) has its outcome list and temp removal as in Section 4.3. The two kick fallbacks (kick unresolved; `ENOSYS` or `EPERM` mid-batch) are successes: the trace equals the fixture's fallback trace, and every unit is `Written(true)`. |

**Shared step-trace fixture:** `store2PutBatchCases.json` gains a `steps` list per mode and fault case. Rust asserts its traces equal it (`r10` style), and the TypeScript disk model replays its sync points from the same list. The modelled durability points are then provably the shipped ones. `rust-check.yml` triggers only on `src-tauri/**`, while the fixture lives under `src/ts/storage/tests/`. T1 adds the fixture path to that workflow's `paths`, so a fixture-only edit re-runs the Rust assertions.

### 6.2 Page protocol and recovery: the replay harness (T1)

In `src/ts/storage/tests/store2/replay/`, `tauriSemanticStore.ts` gains a `writeUnitBatch`, so the rig's backend offers `putUnits`. The model:
- tracks, per unit, **data durable** and **name durable**, plus temp files, all driven by the shared fixture's sync points;
- has a seeded `restart(drop)` that drops any subset of the not-yet-durable names and data (a dropped name leaves the temp; dropped data leaves a zero-length or half-length file);
- models the native boot temp sweep.

The scheduler crashes at every step boundary of a batch, between the batches and the manifest, and between the manifest and C.

Checker rule **I-B1**: after any restart,
- `judgeTree` of the committed state reports no missing or damaged unit;
- any recovery candidate it offers judges clean;
- after a marker clear and a Tauri GC pass, no file of the abandoned prefix (other than a picked candidate's) and no temp remains, while every unit of the committed closure does.

Fixtures come from the real producers (MC-329): a synthetic `.bin` through `commitStreamed`, a save-loop bulk commit with more than 59 new units, and a `.rtb` `commitHeld`. The corpus has one JSON case per row of Sections 2.2 to 2.4, including the E1 case: crash after the manifest put and before C, marker clear, candidate judges clean.

**Harness-sensitivity diagnostic** (T1's entry criterion; not a regression reproducer, since Steps 2 and 3 fix no defect): a deliberately broken model must make I-B1 fail. One broken model replies before its directory sync; another commits the manifest before the barrier. The Step 1 and Step 2 traces must pass.

T1's claim is limited to the page protocol and recovery. The native order is proven by Section 6.1.

### 6.3 TypeScript

- `backendConformance.ts` "batched unit puts": add the case "a directory sync failure reports every affected unit unflushed; the attempt abandons with the marker cleared".

### 6.4 Mutants (MC-329 item 3; scratch only, via a load hook, never by swapping repository files)

| ID | Mutation | Must fail |
|---|---|---|
| M-S2-1 | drop the per-batch directory sync | R-S2a, R-CS |
| M-S2-2 | reply (return from the core) before the directory sync | R-S2a (sync recorded before return), R-CS |
| M-S2-3 | ignore a directory sync failure | R-S2b (the TS conformance case is a page-side guard, not a killer of this Rust mutant) |
| M-S2-4 | sync only the first distinct directory | R-S2e |
| M-S2-5 | drop the new-directory parent sync | R-S2a |
| M-S2-8 | ignore a parent-sync failure | R-S2f |
| M-S2-6 | no stop after a failed unit | R-S2c |
| M-S2-7 | measure path bypasses the shared routine | a measure-feature test asserting the same trace; it runs as a session run (`cargo test --lib --features measure`) recorded in the hand-back, because CI runs `cargo test --lib` without features |
| M-P1 | page: barrier flush removed | replay I-B1 |
| M-P2 | page: manifest put before the tail flush | replay I-B1 |
| M-P3 | page: `casCommit` despite an unflushed manifest | replay I-B1 |
| M-Hc-1 | the Hc executor keeps only the first worker's result (or only the first error) | R-S3h |
| M-Hc-2 | renames before every worker has returned | impossible by construction with `std::thread::scope` (stated, not listed as a test) |
| M-S3-* (T3) | rename before the fsyncs; kick result ignored; fsync result ignored; temps not removed on failure; second present check removed; `ENOSYS` fallback skips file syncs; a P or S arm reachable without the measure feature | the matching R-S3* case, R-CS, the release-absence check |

## 7. Acceptance scenarios

| ID | Scenario | Evidence |
|---|---|---|
| A1 | Import of `m2-mix18k.bin` commits; unit count 10,234 as in Step 1 | device row: home screen after reload, native counts |
| A2 | A crash at every step boundary leaves a committed state, and any recovery candidate, that judges clean | R-CS and replay I-B1 |
| A3 | Boot after such a crash: temps swept, marker prompt, clear, GC removes the abandoned prefix | replay I-B1 |
| A4 | A directory sync failure (Step 2), or any kick or fsync failure (T3), abandons the import: marker cleared, prior data unchanged, existing error wording | Rust and conformance tests |
| A5 | Platform fallback per Section 2.5; the release `libalib.so` has no undefined dynamic import of `sync_file_range` or `sync_file_range2` (`dlsym` or raw system call only), so the app loads on API 24 to 27 | R-S3 fallback cases, `readelf --dyn-syms` on the release `.so` |
| A6 | Step 2 on the device: per-call counts show one directory sync per batch and one file sync per unit; Step 2's saving against the 2.2 to 2.5 ms prediction is recorded (soft) | T2 device row (Note 9 phone 1, measure build, OFF and ON alternating, n=3, thermal gate as MC-9700, `uname -r` and the `/data` mount line recorded) |
| A7 | Bake-off, same session: synthetic units into a scratch directory on `/data`, about 150 batches of 64 units of about 15 KB, with call counts. Arms: Step 2, H, Hc, P, S, and a loaded arm (P or S while the app writes a large unrelated file). Records the longest batch commit per arm | Findings file |
| A8 | Decision rule (soft, MC-7895). Let W be the faster of H and Hc; a tie within noise goes to H. Ship W for every batch caller if it beats Step 2 by more than about 1 ms per put. Otherwise stop at Step 2. P and S are ceilings and never ship from this plan. The findings state S's margin over the result. If that margin exceeds about 1 ms per put, the maintainer is asked whether to open a separately gated design ticket for a `syncfs`-based variant | T3 decision record |

## 8. Maintainer decisions

- **MC-9760** (first ask): "Imports/restores only". The question overstated the repair ("a re-import repairs it, matching MC-8531"); Gate 1 S2 and the advisor found it misframed. **Superseded by MC-9761.**
- **MC-9761** (re-asked with the corrected facts in Section 2.4): **"Bake-off; never accept window (Recommended)"**. H and S are measured on the Note 9 first. Ship whichever keeps every write error reported and actually gains; if neither does, stop at Step 2. A hidden-error variant is never shipped.
- **Premise correction** (MC-9763): the question described S as "`syncfs` plus a cheap per-file error check" with "every error still reported". The escalation found that no after-the-fact per-file check reports every error class on kernel 4.9 (Section 2.4). The decision's own condition therefore excludes S as specified. S is still measured and not closed. Removing S from the measure build, closing it for good, or shipping anything without one fsync per file would need a fresh maintainer question.

## 9. Risks

- **R1** (settled by Gate 1): no path resumes a crashed prefix. Recovery reads staged manifests, but only after validating them (D2).
- **R2** (settled): import and restore commits push the replaced `current` to the front of `retained`, so "earlier" offers the pre-import state for up to 20 admissions spaced at least 5 minutes apart, never the imported content.
- **R3.** `syncfs` latency includes other apps' dirty data. This affects only the P and S ceiling arms; the loaded arm records it for a possible future S ticket.
- **R4.** If Step 2 saves well under 2 ms per put, the journal model is wrong; re-derive before T3.
- **R5.** Windows and macOS directory-flush durability is unverified. Step 2 neither improves nor worsens it.
- **R6** (settled): the age grace applies only to the Node server's aged GC; Tauri GC collects in the pass after the marker clear.
- **R7.** Temp sweep against a held batch: the native sweep removes old `risu-write-*.tmp` files after a cutoff (`app_fs.rs`). H and Hc hold up to 64 temps for a whole batch. A swept temp fails the rename, which is fail-closed. The device row compares the cutoff with the longest batch.
- **R8.** Does anything of ours hold unflushed data while store2 batches run, for example the native asset copy's unflushed temps (MC-8532)? If so, every `syncfs` flushes it too. This matters only for the P and S ceilings and a future S ticket; T2 records the import's phase order from the phase ring.
- **R9.** Hc's gain is unknown: block-layer and f2fs flush merging are from recall, and thread start-up cost on the Note 9 may eat part of the gain. H and Hc rely only on the long-standing fsync contract, so nothing shippable depends on Samsung's kernel tree. The bake-off decides on ext4 and kernel 4.9 only; the gain on f2fs devices is unmeasured.

## 10. Proposed implementation tickets (for lane A)

1. **T1: batch-path replay harness and shared step-trace fixture** (test-only; Sections 6.1 fixture and 6.2, with the sensitivity diagnostic). It closes Step 1's existing harness gap. Route: Sonnet `test-warrior`; Gate 2 `opus-reviewer`, because it becomes evidence for a critical contract. It can run in parallel with T2's native work only if the fixture format is agreed first; otherwise run T1 first.
2. **T2: Step 2 plus the bake-off measure arms** (shared routine with timed ops and counts, R-S2a to R-S2f, R-CS, mutants M-S2-* and M-P*, and device rows A6 and A7 on Note 9 phone 1). Route: Sonnet coder; Gate 2 `opus-reviewer`. Depends on T1 for the replay evidence.
3. **T3: ship the bake-off winner** (H or Hc for every caller per A8), or close the ticket with the findings. It records its own MC entry and, per A8, may ask the maintainer about an S design ticket. Gate 2 `opus-reviewer`. Depends on T2's device findings.
4. Not proposed here: batching the firstLife and recoveryPick put loops (Step 1 leftovers); an in-flight overlap of batches (conflicts with MC-9470); a desktop `syncfs` twin; packing units into fewer files (a format change with a migration).

## 11. Gate 1 r0 and advisor dispositions

| Finding | Disposition |
|---|---|
| G1 S1: harness and mutant kills do not reach Rust; no shared step fixture; M-S2-4 unkillable | Accepted: Section 6.1 (R-S2a to R-S2e, R-CS, shared `steps` fixture); mutants re-mapped to Rust killers; replay kills only page mutants (M-P*); Section 6.2 relabelled as a sensitivity diagnostic |
| G1 S2: Step 3 window misframed | Accepted: Section 2.4 rewritten; maintainer re-asked; MC-9761 supersedes MC-9760 |
| G1 E1: D2 and I5 wrong about recovery candidates | Accepted: D2 and I5 restated; corpus case added |
| G1 E2: temp model missing; R6 settled | Accepted: temp and boot-sweep model in T1; R6 settled |
| G1 E3: mode dropped by forwarders; label selector | Accepted in r1, with the advisor's stronger form; superseded in r3 (S measure-only, no request field) |
| G1 E4: Step 3 spec gaps | Superseded in r3 for the S parts (S measure-only); the write-failure and A5 parts stand. r1 disposition was: Section 4.3 (write failure before the commit, `open_fs_commit` error or `None`, ops owner, fd on `store2/`, A5 symbol check) |
| G1 E5: measurement wording, arithmetic, tail, twin | Accepted: Section 3 ranges; `sync` is `sync_all` only; tail at about 7 per call; shared routine with timed ops instead of a twin |
| G1 Simpler path (concurrent fsyncs; fsync after syncfs) | Folded into the bake-off as H (writeback kick plus per-file fsync) and S (with a wait-only error read instead of an fsync, which on ext4 would send a cache flush each) |
| Advisor: error window avoidable; candidates H and S | Accepted: Sections 2.4, 4.3, A7, A8 |
| Advisor: Step 2 gain hedge points the wrong way | Accepted: prediction 2.2 to 2.5 ms per put (Section 3, A6, R4) |
| Advisor: gain denominator, proportion | Accepted: Section 0 proportion line |
| Advisor: idle-phone `syncfs` bound | Accepted: loaded arm (A7), R3 |
| Advisor N3, N4 | R8, R7 |
| Advisor: T1 is not native evidence | Accepted: Sections 6.1 and 6.2 |
| G1 r1 N1: A8 drops H when S is better but ineligible | Accepted in r2; superseded in r3 by the simplified A8 |
| G1 r1 N2: S misses the discarded `->sync_fs` result | Superseded in r3 (S measure-only). r2 disposition was: S adds one `fsync` of a held temp after the error reads, and its condition now has three kernel facts (Section 2.4, A8, R9, MC-9762 item 5); the P row names both gaps |
| G1 r1 N3: no parent-sync failure test | Accepted: Section 4.1 semantics, R-S2f, M-S2-8 |
| G1 r1 E6: outcome lists | Accepted: every pending unit reports `Failed` with the cause (Section 4.3; S parts dropped in r3) |
| G1 r1 E7: trace granularity | Accepted: path-carrying trace and R-CS coverage semantics (Section 6.1) |
| G1 r1 E8: killers outside CI | Accepted: M-S2-3 killer is R-S2b; M-S2-7 is a session run; T1 adds the fixture path to `rust-check.yml` |
| G1 r1 E9: H without the kick | Accepted: the fallback runs the Step 2 routine; I7; `sync_file_range2` note |
| G1 r1 E10: S scope, P exclusion | Accepted: measure arms behind `cfg(feature = "measure")` with release-absence markers; the S caller-scope question was dropped in r3 (it belongs to a future S ticket) |
| G1 r2 S1: pages `syncfs` leaves dirty escape the wait-only read | Superseded by the escalation: S becomes a measure-only ceiling. Fix (a) (write-and-wait per file) was rejected because class 3 stays open (Section 2.4) |
| G1 r2 S2: A8 edge for an eligible S | Moot: A8 is reduced to the faster of H and Hc against Step 2 |
| G1 r2 E11: fact (3) mechanism | Moot: S's three-fact condition is deleted |
| G1 r2 E12: outcome lists for the present checks | Accepted: Section 4.3 outcome lists before and during the renames |
| G1 r2 E13: kick `ENOSYS`/`EPERM` | Accepted: those errnos select the Step 2 routine; any other kick error fails the unit (Section 2.4 notes, I7) |
| G1 r2 E14: "every platform" | Accepted: Section 0 says platforms without the kick run Step 2 |
| Escalation (three rejections): S measure-only, Hc arm, simplified A8, MC-9761 boundary | Accepted: Sections 0, 2.4, 4.2, 4.3, A7, A8, 8; MC-9763 |
| G1 r3 N1: Hc result gathering below the seam | Accepted: generic `sync_concurrently` with one result per path, R-S3h, M-Hc-1, M-Hc-2 by construction (Section 4.3, 6.1, 6.4) |
| G1 r3 E15: stale STAGE_HANDOFF | Accepted: handoff refreshed to r4; the premise correction goes into the PR body |
| G1 r3 E16: stale cross-references | Accepted: MC-9763 cited; r1 E3 and N2 rows marked superseded |
| G1 r3 E17: ENOSYS timing | Accepted: Section 4.3, fixture case, SIGSYS note |
| G1 r3 E18: outcome-list residues | Accepted: error-class mapping accepted in one line; unit k's temp removed |
| G1 r3 E19: A5 wording | Accepted |
| G1 r3 E20: R-S2f in T2 | Accepted |
| G1 r4 E21 to E24 (EDITORIAL) | Applied: the `sync_concurrently` item type, seam wiring, length check and spawn error; "unit k" is the lowest failing index; the fallback is worded one way; R-S3h checks the disk; handoff note on SIGSYS |
