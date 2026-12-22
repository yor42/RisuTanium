[REJECT]

# Gate 1 r1: PLAN-S3 (#410 stage S3, issue #2582: sync folder snapshot build and push)

Reviewer: opus-reviewer, fresh instance, read-only. Dispatch: sync3-gate1-r1. Date: 2026-12-22.

## Summary

The plan is well located in the S2 code. Its durability skeleton matches DESIGN 4.7-4.10: pending before the first pack, `.rtp` then `.rti` per pair, the table and `pending.baseState` before the root, verify, then advance. All seven S2 leftovers have a home. Rust never sees the password, and folder-format code stays on `SyncSink`.

The plan still cannot go to implementation, for nine SUBSTANTIVE findings:

- **S1. Test and mutant coverage.** The plan reuses DESIGN's S3 test ids and mutant numbers with different meanings. As a result, the rules closed in DESIGN Gate 1 rounds 3-4 have no killing test in this plan: the 0.4 push `base.state` rule (M79, M81), the C1 sentinel (M98), the portable-manifest rule (M8), side oids in `state` (M30), dedupe ignoring `bad` (M66), and the index-cache rule (M70).
- **S2. Verify threshold.** The verify rule keys the 256 MiB threshold to the closure, not to the envelopes this run wrote. On a real library, a small push would almost never decrypt its own new envelopes.
- **S3. Table and restore signal.** The table shortcut and the restore signal, both listed in DESIGN row S3, are silently dropped. The table is still written but nothing reads it.
- **S4. `verifyFailed` lifetime.** `pending.verifyFailed` is overwritten by the next `push_begin`.
- **S5. Session ownership.** The session struct cannot do what the plan says on reload: it zeroizes keys an in-flight call still uses, and `revoked` sits behind the session mutex.
- **S6. Push preconditions.** No rule stops a push that is not a fast-forward, and no rule stops on a newer root or index (I12).
- **S7. MC-14970 (ruled today).** The damaged-unit omission is not planned.
- **S8. Binding.** The plan contradicts itself, and the PLAN-S2 obligation, on whether `Bound` writes the record.
- **S9. Who walks the tree.** It is unclear which side walks tree objects (Rust `reach` or the TS walk).

Each finding below has a closure condition. Most close in the plan text with no mechanism change. Ten EDITORIAL items follow.

## Snapshot checked

- Worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, branch `claude/sync3`, HEAD `263c540fe5ffc40cac152ba6ea797b408d87c9b8`.
- `git status --short`: `A Agents/mc/sync3.md`, `A Agents/stages/410/PLAN-S3.md`. No application-code changes.
- Inputs read:
  - PLAN-S3.md, whole.
  - DESIGN.md sections 0-4 (lines 94-327), 7, 8, 9 (lines 461-483), Expected files, Invariants, Acceptance, Required tests S1-S3 (lines 556-610), Mutants (lines 684-790), Risks, Rewrite alternative, Open items with "Obligations carried to stages", Gate 1 conditions closed (lines 926-939).
  - S2_HANDOFF.md, whole.
  - PLAN-S2.md lines 215-258: obligations and the M-g move.
  - Agents/mc/sync3.md: MC-14970 and MC-14971.
- Source read (decision-critical files opened with Read or targeted line reads, not trusted from the plan):
  - sync_folder: `record.rs`, `pack.rs`, `ids.rs`, `keys.rs`, `envelope.rs` (symbols), `slots.rs` lines 590-703, `sink.rs` (trait, ids, `put_file`), `sink_desktop.rs` (`create_exclusive`, `path_of`).
  - Shell and registration: `desktop_shell.rs` lines 620-660, `lib.rs` lines 965-985 and 1140-1165, `rtb_native.rs` lines 1160-1200, 1290-1330 and 1355-1380, `asset_batch.rs` guard functions.
  - TS: `syncKeys.ts` lines 330-507, `objectIds.ts`, `recoveryPick.ts` lines 530-585, `rtb/rows.ts`, `rtb/restoreBuild.ts` lines 1-60 and its symbols, `sideStores.ts` lines 86-250, `entryNames.ts:34`, `busyActions.ts`, `autoGc.ts` lines 90-110, `maintenance.ts` lines 85-158, `schema.ts:235`, `versions.ts:54`, `globalApi.svelte.ts:378-396`, `capabilities/desktop.json` lines 69-84.
- Nothing was executed beyond reads and git status; this is a plan gate, and no code exists yet. Every claim below is **traced from source** (reasoning over the files named) unless it is marked INFERRED.

## Changed critical contracts (named)

| Contract | What S3 makes persistent or ordered | Where the findings bite |
|---|---|---|
| Persisted folder format | Root body (`rts:1` JSON), object kinds 1-8, bucket body, `omittedList`, inlay plaintext, portable parent frames, state digest domain 0x04 | S1 (M8, M30), S7, E6 (sentinel) |
| Persisted device format | Base record `sync-base-<folderId>.json` v1 and table files `sync-base-<folderId>-<gen>.table` | S3, S4, E6 (table keep rule, temp prefix) |
| Durability and commit order | pending → packs (`.rtp`, then `.rti`) → per-pair append → table plus `pending.baseState` → root → `sync_dir` → verify → advance | S2, S4, S6 |
| Crash adoption | pending root present → re-verify → adopt with `pending.baseState`; absent → resume with `pending.packs` | S1 (CRASH a-d), S4 |
| Security: key handling | K_id‖K_enc raw body into Rust, session token, reload wipe | S5 |

## Findings

### S1. SUBSTANTIVE: DESIGN S3 test rows and mutants are renumbered and repurposed, so core S3 rules have no killing test

- **Classification and follow-up:** verification-gap; fix-in-this-PR, closed in the plan text.
- **Governing contract:** DESIGN "Required tests" S3 (lines 587-609) and "Mutants to kill" (lines 688-788). The brief requires every S3 row and every S3 mutant in DESIGN to map to a concrete test. Gate 1 conditions C1 and C5 (lines 932, 936) and rules 0.3 and 0.4 (lines 150-176) are the content those rows protect.
- **Observed: the mutant numbers.** PLAN-S3 "Mutants to kill" (plan lines 290-315) reuses DESIGN numbers for different rules. Each row below gives the plan's meaning first, then DESIGN's.
  - M7, M8: plan "determinism"; DESIGN M7 = root before the last pair, M8 = the portable manifest keeps `seq`/`createdAt`.
  - M9: plan "delta rewrites unchanged units"; DESIGN = a table hit trusted without the Ref check.
  - M10: plan "own-tip skipped"; DESIGN = `ui-prefs`/`plugin-permissions` pushed.
  - M27, M28: plan "order"; DESIGN = dedupe outside R, own-tip skipped.
  - M30: plan "record before table"; DESIGN = `state` omits side oids.
  - M41: plan "over-target object shares a pack"; DESIGN = pair accepted without the exact size check.
  - M48: plan "cache ignores size"; DESIGN = restore signal fires from table misses alone.
  - M52: plan "max/req dropped"; DESIGN = `.rti` before `.rtp` synced.
  - M64, M66: plan "device-local read", "unreadable counted as empty"; DESIGN = hash-while-sealing only for hash-named assets, dedupe ignores `bad`.
  - M69, M70: plan "hash check skipped"; DESIGN = verify samples under 256 MiB, cache kept when only `.rti` left.
  - M79: plan "sampled verify"; DESIGN = after a push `base.state` = the live digest.
  - M80: plan "re-seal loop"; DESIGN = retention gated on `omitted`.
  - M81: plan "resume discards pending packs"; DESIGN = permanent omissions not added back into `pending.baseState`.
  - M98: plan "dedupe outside R"; DESIGN = a carried unreadable side not added back at the sentinel.
- **Observed: the test rows.** Plan rows that share a DESIGN id but test something else, or only part of it:
  - S3-DET: DESIGN tests "two profiles, one restored from the other's `.rtb`, equal `state`". The plan uses one store and the vectors.
  - S3-TABLE: DESIGN tests "table hit with mismatched Ref rehashed; missing table same `state`". The plan tests "table staged before record".
  - S3-SIDE: DESIGN tests "a side-only change changes `state` and is pushed". The plan tests "jsonl and sentinel".
  - S3-SIZE: DESIGN tests "a short `.rtp` pair not used for dedupe or verify". The plan uses the pure planner.
  - S3-CACHE: DESIGN tests "cache ignored when its `.rti` left the listing". The plan tests "keyed by size".
  - S3-RESTORESIG: DESIGN tests "real `.rtb` restore fires the signal". The plan tests "push leaves the signal unchanged".
  - S3-OMITLOOP: DESIGN tests "next Sync with no edit pushes nothing", plus the C1 throwing-side row. The plan tests "no re-seal loop".
  - S3-DEDUPE-R: the plan drops the `bad` half.
  - S3-OWNTIP: the plan drops the damaged tree object and the "gone" report.
  - S3-CARRY: the plan drops "next Sync pushes V1" and B's no-push half.
  - S3-CRASH (a)-(d): DESIGN's four semantic cases (adopt; adopt then fast-forward; verify-failed never adopted and superseded; permanent omission adopted, then no push) became "4 durable points".
- **Unmapped DESIGN S3 mutants:** M8, M9, M30, M41 (view level), M48, M66, M70, M79, M81 and M98. M52 is unnamed (probably covered by S2 and S3-ORDER).
- **Concrete failure no planned test catches (M81, M98 class).** The plan computes a hash-named asset's oid from its name without a read (plan lines 148-149). Take a hash-named asset whose bytes disagree with its name: it is omitted as `unreadable`.
  1. Suppose the implementer puts that item into `pending.baseState` at the oid of its actual bytes, while the next run's local digest uses the name-derived oid.
  2. Then `localState != base.state` on every run.
  3. Every Sync publishes a new root forever: the push loop item 19 and C1 exist to stop.
  
  Under DESIGN, S3-OMITLOOP and M81 catch this. In the plan, S3-OMITLOOP tests a different thing and M81 means "resume discards packs".
- **Second example (M8).** A portable manifest that keeps `seq` is deterministic for repeated builds of one store, so the plan's S3-DET (same input twice) passes under DESIGN M8. Only DESIGN's restored-profile comparison, or a no-change re-commit, kills it.
- **Affected scope:** every 0.3 and 0.4 rule the DESIGN Gate 1 rounds converged on, and the S3 to S4 hand-off (S4-EQ relies on S3's `state`).
- **Closure condition:** the mutant table either uses DESIGN's numbers with DESIGN's meanings, or gives new ids (for example M-s3g onward) to the plan's own mutants and adds a mapping column. Every DESIGN S3 row and S3 mutant then maps to a concrete test with its fixture, or is explicitly deferred with the stage and reason. Retention and GC halves of S3-OMITLOOP and M80 may defer to S6, saying so. The table-dependent rows depend on S3.

### S2. SUBSTANTIVE: verify picks full decryption by closure plaintext, not by the bytes this run wrote

- **Classification and follow-up:** defect; fix-in-this-PR.
- **Governing contract:** DESIGN 4.9 (line 319) says: decrypt **every new envelope of this run** when the run wrote at most 256 MiB of envelopes, otherwise about 64 new leaf/side/asset envelopes. Every index and tree object of this run is decrypted, and every closure oid gets an exact-size check. Also X26 (line 821, "full verify of small runs") and M69.
- **Observed:** plan line 176-178 reads: "full decrypt when **closure plaintext** is at or below 256 MiB, else about 64 sampled objects plus every tree object".
- **Reachable state:** the maintainer's library (about 39 GB of assets, DESIGN 7). A one-message push writes one leaf pack and one tree pack (A3). The closure is about 39 GB, so the plan samples about 64 objects out of about 450k closure oids, nearly all of them reused.
  - Suppose a lying flush (USB stick, X26) leaves the new leaf envelope size-correct but damaged.
  - Verify most likely never decrypts it, passes, and advances base.
  - The damage then surfaces only at another PC's pull (G-i), or at Check and repair.
- **Second cost:** sampling old reused objects hydrates whole old packs on online-only cloud clients (DESIGN 2.4). That can be up to 64 x 64 MiB on every push.
- **Closure condition:** the plan states DESIGN 4.9 verbatim: the threshold counts envelopes written by this run; the sample is drawn from this run's new envelopes; every index and tree object of this run is decrypted; and every closure oid gets an exact-size location check. S3-VERIFYALL gains a fixture with a large pre-existing closure, a small run, and a flipped byte in the run's new leaf envelope.

### S3. SUBSTANTIVE: the table shortcut and the restore signal (DESIGN row S3) are dropped silently; the table is written with no reader

- **Classification and follow-up:** defect; fix-in-this-PR, either a plan addition or a recorded DESIGN amendment.
- **Governing contract:** DESIGN row S3 (line 478) lists "restore signal". DESIGN 1 (lines 219-220) and G1 M3 (line 106) define the table as the hashing shortcut and the source of the restore signal. Rows S3-TABLE and S3-RESTORESIG, and mutants M9 and M48, test them. X9 and X12 (lines 804, 807) depend on them.
- **Observed:**
  - The plan's portable walk copies every leaf frame (plan line 77). No step looks a unit up in the table.
  - No command returns the table, or a lookup on it, to TS. The command list is at plan lines 138-145; `push_prepare` takes "table bytes" in one direction only.
  - The plan never computes the restore signal, and repurposes both test ids.
  - It still persists `tableGen`, `tableCheck` and a table file. That is a persisted format with no consumer, which S7 would freeze.
- **Failure scenarios:**
  - (a) After a `.rtb` restore while bound (A12, `restoreBuild.ts` re-mints every key), S5 has no signal to ask item 11 from. S3's push code, which S5 builds on, publishes without one.
  - (b) Without the shortcut, every Sync reads and SHA-256-hashes in TS every store2 leaf of the library (`objectIds.ts` uses synchronous noble `sha256`). That is a per-run cost DESIGN meant to avoid. Its size is unmeasured, but on a 500+ character library it is not "frame copying" (plan line 325).
- **Note:** DESIGN "Rewrite alternative" (line 879) allows "drop the base table" as an S3 option **if DIAG shows the table does not pay**. Dropping it is legitimate, but only as a recorded amendment that also re-homes the restore signal.
- **Closure condition, either of:**
  - (i) The plan builds the table hit path (Ref length and CRC check, then rehash on a miss, plus a TS-reachable lookup) and the restore signal per DESIGN 1, with S3-TABLE, S3-RESTORESIG, M9 and M48 as DESIGN defines them.
  - (ii) The plan records a DESIGN amendment that drops the table. The amendment names a replacement restore-signal marker (for example the set of unit keys of the last pushed tree), names its test and mutant, and removes `tableGen`, `tableCheck` and the table file from the persisted record.

### S4. SUBSTANTIVE: `pending.verifyFailed` does not survive the superseding push's `push_begin`

- **Classification and follow-up:** defect; fix-in-this-PR.
- **Governing contract:** G1 M6 (line 109): the lifetime of `pending.verifyFailed` is "until the superseding push's base advance". Also I16 and G-g (line 136).
- **Observed:**
  - `push_begin` "writes `pending {snapId, packs: [], root: null}`" (plan line 170).
  - The only rule for the failed state is in memory ("Failed sticky until the next push_begin", plan line 124).
  - Tips exclude "this PC's own verify-failed roots" (plan line 91), but nothing persistent names them once a new pending replaces the old.
- **Failure scenario:**
  1. Verify fails for r1, because a leaf envelope is damaged while the root authenticates. `pending.verifyFailed` is recorded.
  2. The next run calls `push_begin(r2)`, which replaces pending.
  3. The app crashes before r2's root.
  4. On the following run, r1 is an ok root that no lineage or supersedes names, so it is a tip that is not base.
  5. This PC no longer remembers to exclude or supersede r1. A later S5 classification would treat r1 as another tip and offer to pull it, then stop at G-i.
- **Closure condition:** the base record carries the verify-failed snapIds outside the per-push fields, or `push_begin` copies them forward. They are cleared only at the advance of a root that supersedes them. S3-CRASH(c) adds a crash inside the superseding push, before its root.

### S5. SUBSTANTIVE: the session struct cannot meet the reload contract as written

- **Classification and follow-up:** defect; fix-in-this-PR, in plan text.
- **Governing contract:** A-b5 (reload wipes keys, the next call answers `session-gone`), S1 advisory A2 (carried from S1), MC-698 (best-effort wipe), and the lock order rule "the session mutex is never held while taking the record lock" (plan line 221).
- **Observed: the plan's description.** The session is `Session { ..., keys: SyncKeys, run: OwnedRun, revoked: AtomicBool, sink, at }`, held in `SyncState` as `Mutex<Option<Session>>` (plan lines 116-119). `revoke_on_reload` "marks revoked, zeroizes keys; an in-flight call aborts at its next object boundary; the run lock is released when the last in-flight call exits" (plan lines 134-136).
- **Observed: the source.**
  - `SyncKeys::clear` takes `&mut self` (`keys.rs:99-102`), so zeroizing while a call holds the keys needs exclusive access.
  - `revoked` lives inside the mutex, so reaching it means locking the mutex.
- **The two readings and their failures:**
  - **(a) A call holds the mutex for its duration** (for example `put_assets` sealing a 2 GiB asset). Then `on_page_load` blocks until that call ends. The callback runs on the shell's event-loop thread for WebView2 (INFERRED, not traced into wry), so the window freezes. A queued `session_open` from the reloaded page also waits.
  - **(b) Calls take the session out.** That is the precedent's pattern: `rtb_native.rs` leaves `SlotState::Busy { token, mark }` while the job runs and marks it from boot (lines 1160-1195). Under that pattern the keys are not zeroized at revoke but when the in-flight call exits. There is also no "last of several in-flight calls": a concurrent second call would find `Busy`.
  
  The plan describes neither, so the implementer must invent the concurrency contract of a key holder.
- **Closure condition:** the plan names the pattern, and (b) is recommended. It states:
  - an atomic or `Arc` mark outside the session;
  - one session call at a time, with a concurrent call answering `busy` and TS never issuing parallel session calls (no `Promise.all` over session commands);
  - keys zeroized at revoke when idle, else at the in-flight call's exit;
  - the run lock released at that point.
  
  S3-RELOAD gains a reload during an in-flight streamed call: that call ends `session-gone`, the keys probe as zero, `running()` is false, and the next call answers `session-gone`.

### S6. SUBSTANTIVE: no push precondition for "not a fast-forward" or for "newer anywhere"

- **Classification and follow-up:** defect; fix-in-this-PR.
- **Governing contract:**
  - DESIGN 4.3 (line 309): "Push proceeds when L and the single tip is the base, or after a choice". Choices are S5.
  - I12 and A13 (lines 510, 538): "a build meeting a higher version anywhere (… root `rts`, root `max` …) writes and deletes nothing".
  - G-a (line 130).
- **Observed:** the plan's view computes tips by rule (a) (plan line 162), but no step says what the push does when the tips are not exactly {base}, or when base is null and roots exist (a join, S5). Preflight checks only the base record's `v` for `newer` (plan line 163). Nothing stops on a newer root, a `Pair::Newer` index or a newer envelope found by the view.
- **Failure scenarios:**
  - (a) PC-B published t1 on top of b0. This PC (base b0, L true) publishes r with parent b0, giving two tips. On its next run its base is r, the tips are {r, t1} and the push repeats, so divergence grows on every Sync.
  - (b) A root with `rts:2` is present. The S3 push still writes packs and a root, which breaks I12.
- **Affected scope:** S3 code is reachable only through the test seam until S7 (DESIGN 9). The push leg is the base S5 builds on, so the precondition belongs to this stage.
- **Closure condition:** S3 publishes only when:
  - base is null and no ok, damaged or newer root exists (first push to an empty folder); or
  - the ok tips, minus this PC's own verify-failed roots, are exactly {base}.
  
  Otherwise it stops with a static code (for example `not-fast-forward` or `join`) before any write. Any newer root, index or envelope found by the view stops with `newer` before any write. Add test rows for both, with mutants.

### S7. SUBSTANTIVE: MC-14970 (damaged store2 unit, ruled today) is not planned

- **Classification and follow-up:** verification-gap; fix-in-this-PR.
- **Governing contract:** MC-14970 (`Kind: product ruling`). A damaged unit at an `OMITTABLE_ROWS` position (`rows.ts:28-47`: O3 plus `CONVERSATION_ROWS`) is left out and named `unreadable`; any other damaged unit stops the push with `store-damaged`. Also DESIGN 0.5 (`omittedList`) and 0.4.
- **Observed:** the plan still lists this as open Q1 (plan line 353). It does not say:
  - how a damaged unit is detected by a walk that "never decodes a leaf body" (plan line 76). The candidates are a frame length and CRC mismatch against the parent Ref, `decodeFrame` failure, or a read error.
  - how the parent's portable frame is rebuilt without the omitted Ref. `withReplacedRefs` throws "No replacement exists" for a missing child (`recoveryPick.ts:577-580`). The `.rtb` restore uses `withoutOmitted`, which is module-private (`restoreBuild.ts:161`), and also removes the whole conversation entry for `CONVERSATION_ROWS` (`restoreBuild.ts:22-23`). Store2 sources carry "No grant" (plan line 210).
  - what the `omittedList` entry's kind and ref are.
  - how the omission enters `pending.baseState` under 0.4.
  - which test and mutant pin the rule.
- **Failure scenario:** a walk that copies leaf bytes verbatim without the Ref check publishes a bit-rotted chat chunk as content. A puller's store then fails on its CRC, instead of the unit being named and left out as the ruling says.
- **Closure condition:** the plan states:
  - the detection rule;
  - the parent rewrite, with an exported helper (needing a grant) or a sync-local copy with a parity test against `withoutOmitted`;
  - the conversation-entry removal;
  - the `omittedList` shape for units;
  - the 0.4 treatment (the manifest oid already reflects the omission, so the omission is stable and causes no push loop: say so);
  - the `store-damaged` stop;
  - a test row (one O3 and one conversation unit omitted, one non-omittable unit stops) with mutants for "omit anywhere" and "stop on O3".

### S8. SUBSTANTIVE: the binding rule contradicts its own mutant and the PLAN-S2 obligation

- **Classification and follow-up:** defect; fix-in-this-PR, small.
- **Governing contract:** PLAN-S2 obligations (PLAN-S2.md line 235): one `rmw` deciding `bound`, `newlyBound` or `folderChanged`, "**writing only `newlyBound`**", refusing on a changed `at`, keys installed after it.
- **Observed:** plan line 131 says "same folderId -> Bound (**update pick on a re-pick**; base kept)", which is a write on Bound. Plan line 309 makes "binding writes on Bound or FolderChanged" the mutant M-g that S3-BIND must kill. A test that kills M-g fails the plan's own Bound behaviour, and the reverse holds too.
- **Further gap:** the plan does not say whether `session_open` installs keys and mints a token before it answers `folderChanged`. The obligation says keys install after the binding decide.
- **Closure condition:** pick one rule and align R2, M-g, S3-BIND and the obligation text. If a re-pick refreshes `pick`, say why the obligation changes. State that `folderChanged` refuses before `SyncKeys::from_raw` and before any token, and that the raw body is still wiped (`from_raw` zeroizes on every path, `keys.rs:81-86`).

### S9. SUBSTANTIVE: unclear which side walks tree objects for R, own-tip, adoption and the verify closure

- **Classification and follow-up:** defect, an internal contradiction in a load-bearing split; fix-in-this-PR.
- **Governing contract:** DESIGN 4.3, 4.6, 4.9, 4.12 and 4.13 all rest on one closure definition. I15 and I3 (exact-size closure check before advance).
- **Observed:**
  - `view.rs` computes "R (closure of tips and base)" and there is a `reach(token) -> R oids` command (plan lines 120-121, 142).
  - `read_objects` exists for TS to walk trees (plan line 141), and the adoption walk is done by TS (plan line 183).
  - Portable parents are store2 canonical-JSON frames, so walking them needs the `REFS_TABLE` row semantics (`rows.ts:20-21`). No Rust module in the plan parses them, and the size estimate has none.
  - If Rust walks, a second `REFS_TABLE` lives in Rust with no parity test. Two walkers that disagree make R, or the verify closure, miss oids, and then verify can pass on an incomplete closure.
- **Closure condition:** name one walker. TS is recommended: it walks through `read_objects` and hands Rust the oid sets for `need`, verify and own-tip. If Rust walks, add its parser, a parity vector against `WALK_TABLE`, and the lines to the estimate. Also record the deviation that R is narrowed to the closure of tips and base, where DESIGN 4.3 uses all ok roots. That is safe for dedupe (more uploads only), but say so.

### E1. EDITORIAL: MC numbering and kinds

- `Agents/mc/sync3.md` already uses MC-14970 (the damaged-unit rule, the plan's Q1) and MC-14971 (forget keeps base files, the plan's Q2).
- The plan's proposed MC-14970..14976 collide with these, and its "MC-14974 = Q1 answer" and "MC-14975 = Q2 answer" are now MC-14970 and MC-14971.
- Object kinds, single-buffer sealing and the base-record split are design choices. They are not maintainer decisions, so `Kind: product ruling` (records.md:77, "the maintainer decided") misstates their authority. Record them as DESIGN amendments in the plan or handoff. Use an MC entry only where the maintainer is actually asked.

### E2. EDITORIAL: invariant citations

Plan line 214-215 cites "I1 (write-once), I3 (pending before first pack), I5 (commit point …)". DESIGN's own numbering is different: I1 = no absolute path to the page, I2 = write-once, I3 = `.rti` after `.rtp` / root last / base after verify, and I5 = wrong password before any write. Renumber the citations, or name the rules in words.

### E3. EDITORIAL: paths

- The vectors live at `src/ts/drive/sync/tests/syncVectors.json`, not `src/ts/drive/sync/syncVectors.json` (plan lines 108, 201, 206). The `rust-check.yml` path lists name the tests path (S2_HANDOFF).
- TS tests live under `src/ts/drive/sync/tests/` (S2 precedent; DESIGN Expected files), not co-located.

### E4. EDITORIAL: S3-CXTIDY is not a feasible regression reproducer

- The bug is real: `create_exclusive` returns from `self.path_of(...)?` without `remove_quietly` (`sink_desktop.rs:543`).
- It is unreachable, though:
  - `path_of` fails only when `is_component` fails (`sink_desktop.rs:276-285`).
  - Every `ObjName` component comes from `Id26`, `Tag8` or `Shard2`, which are validated and have private fields (`sink.rs:120-171`), or from fixed names.
  - `ensure_dir` has already checked the directory components and cleans up on error.
- So no test reaches the pre-fix failure without a test-only fault seam, and the plan's "base 263c540fe: a stray temp is listed" cannot be observed as written.
- Reclassify the row as a guard with a named seam, or as a code tidy with no reproducer claim; M-s3d then needs the same seam. S3-FKWIPE is a valid reproducer: `options.rng` hands the test the FK, and an `initCommit` rejection, or an `aead` that throws in `verifySlot`, leaves the FK non-zero at base (`syncKeys.ts:493-506`).

### E5. EDITORIAL: the size estimate is likely low, and the reason for one PR is factually wrong

- The plan's 5,200-6,600 lines is about 2x DESIGN's 2,550-3,300 row. S2 came in at about 2x **its own plan's** estimate, and about 4x its DESIGN row (6,900 against 1,500-1,900 in DESIGN; S2_HANDOFF items 7 and "Size").
- Adding S1, S3 and S7 (table and signal, or the replacement marker; the MC-14970 parent rewrite; the restored DESIGN rows) makes 9,000-12,000 lines the realistic range (INFERRED).
- The plan argues that a separate S3a ticket "would freeze the S3a formats with no push to prove them" (plan line 67). S2_HANDOFF says the opposite: "the v1 bytes freeze at S7's merge … S3-S6 may amend an S2 layout in place by regenerating `syncVectors.json`".
- The two-commit split is coherent (S3a is pure, S3b orchestrates), but nothing forces one PR. Consider S3a as its own PR to keep the Gate 2 diff reviewable. This is advisory and does not block.

### E6. EDITORIAL: under-specified details the implementer would otherwise invent

- **Table-file cleanup:** say which tables survive session open. Keep the files named by `base.tableGen` and by `pending.tableGen`. Otherwise a cleanup that runs before adoption deletes the staged table, and the adopted base points to a missing table, which gives a spurious item 15 ask.
- **Temp prefix:** the base record's temp names must fall under the `sync-base-*` deny glob (`desktop.json:73-76`).
- **`root: null`:** the field in pending is never defined.
- **Sentinel:** the unreadable-side sentinel's 32-byte value should be pinned in a vector.
- **Element positions:** parent Ref elements 1-2 must be the child's **portable** length and CRC (DESIGN 1, line 210). The plan mentions only the tail.
- **Own temps:** DESIGN 4.12 deletes `tmp/<deviceTag>-*` at recovery. The plan omits it.
- **`Pair::Short`:** treat it as "still arriving" (PLAN-S2 obligation, line 236).
- **Own-tip check:** it runs even when L is false and no root is written (DESIGN 4.13 "every run"). A-b2 says "no pack", which conflicts.
- **Index cache:** the device-local `sync-cache` of DESIGN 2.1 is replaced by an in-memory cache keyed by (packId, size). If that is intended, state the deviation.
- **Asset and inlay keys:** they come from the store2 referenced set (`referencedSet.ts`), not a directory listing.
- **Free space:** it is G-p, a warning with no stop (DESIGN line 145). The planned bytes are known only after build and dedupe (steps 5-6), so preflight at step 4 cannot know them. State what `no-space` means.

### E7. EDITORIAL, known-limitation line: partial reads of `chromemory-vectors`

`readSideStore` for `vectors` skips a failing folder, or a record over the cap, with only a `console.warn` (`sideStores.ts:173-205`). It returns neither `unreadable` nor a throw. A sync side body can therefore carry a partial cache, and a pull then replaces the puller's section with it. The section is a rebuildable cache and the `.rtb` export has the same behaviour, so a one-line known limitation is enough. The plan's "Unreadable = …" (plan lines 96-97) should not suggest the sentinel covers it.

### E8. EDITORIAL: Gate 1 confirmations the plan asked for

- **Survey item 3 / Open item 1 (no preflight confirm in push):** agreed. `connection-keys` is device-local (`sideStores.ts:102`, `staging` kind, never read), and scheduled replies live outside the database. The MC-3074/3076 seam stays an Android concern (DESIGN 9 "Android SAF reuse").
- **P20 / Open item 2:** agreed. `BusyKind` is a plain union (`busyActions.ts:25-28`), and a search for `Record<BusyKind` across `src` found 0 matches. Adding `'sync'` needs no map entry.
  - Non-blocking: busy entries other than `backupLoad` get a 2 h in-flight token (`busyActions.ts:70,145-147`), and DIAG-1's first push may run longer. The token is a keep-alive backstop and does not affect `isBusy()`, so on desktop this is advisory only.
- **Side above 2 GiB = `too-large`:** agreed. `OBJ_LEN_CAP = 1 << 31` (`envelope.rs:40`) is the object cap on every sink. It is permanent under 0.4, at the local oid. No maintainer question is needed.
- **P15 (busy stops sweeps):** confirmed. `autoGc.ts:100` has `shouldStop: () => facts.isBusy() …`; `maintenance.ts:96` and `:151` do the same for the asset and inlay sweeps.

### E9. EDITORIAL: TS key lifetime

The plan wipes `fk` after the handoff, but TS derives `K_id` (and `K_enc` for the body) through `deriveSyncKeys` (`syncKeys.ts:32-36`) and keeps `K_id` for oids during the build. State: `wipeSyncKeys` on `K_enc` right after `session_open`, and on `K_id` in the push's `finally` (best effort, MC-698).

### E10. EDITORIAL: redundant Rust `state_digest`

Rust never computes a local state, because `base.state` is the value TS supplies in `pending.baseState`. A Rust `state_digest` mirror adds a parity surface with no caller. Drop it, or name its caller.

## Checks the brief asked for

| Check | Result |
|---|---|
| Every DESIGN S3 row maps to a concrete test | **No.** 11 of 20 rows changed meaning or lost halves (S1) |
| Every DESIGN S3 mutant maps | **No.** M8, M9, M30, M41 (view), M48, M66, M70, M79, M81 and M98 are unmapped; the plan's numbers collide (S1) |
| S2 leftovers 1-7 covered | L1 (run lock), L2 (R2), L3 (T2), L4 (FK wipe) and L5 (`create_exclusive`) are covered; L5's reproducer claim is infeasible (E4). The plan relabels handoff item 6 (S7 copy) and item 7 (size signal) as L6 (session, binding, reload) and L7 (vectors). The real item 6 is S7's and needs nothing here. Item 7 is only partly answered (E5). The PLAN-S2 S3 obligations (`from_raw` session, reload wipe, `short` as arriving, 2-4 GiB, `sync-base` on forget, re-seal of abandoned returns) are covered except `short` (E6), and the binding obligation conflicts (S8) |
| Two-commit split coherent | Yes as a split. The reason for one PR is factually wrong (E5) |
| Size estimate realistic | Likely low (E5) |
| No format code reaches `std::fs` | Holds in the plan. Folder writes go through `SyncSink`. The base record, table and asset reads are app-data device state, which DESIGN 2.5 places outside the folder format. Asset reads go through `guarded_asset_path` (`asset_batch.rs:141`) |
| Rust never sees the password | Holds. `session_open` takes K_id‖K_enc as the raw body (`keys.rs:50-86`, `from_raw` wipes the caller's copy); Argon2id and the FK unwrap stay in TS (`syncKeys.ts:338-378`). The FK never crosses |
| Durability order (pending, `.rtp`, `.rti`, root, `sync_dir`, verify, base) | Matches DESIGN 4.7-4.10. `PackWriter::finish` already orders `.rtp` `sync_all`, publish, `sync_dir_soft`, then `.rti` `put_file` (`pack.rs:425-449`; `put_file` at `sink.rs:489-499`). Gaps are S2 (verify), S4 (`verifyFailed`) and E6 (table cleanup) |
| Crash adoption | Root present gives re-verify and adopt with `pending.baseState` (correct per I16). Root absent gives resume with packs (correct). Gaps are S4 and S1 (CRASH a-d semantics) |

## Premises re-checked

| Premise | Result |
|---|---|
| P1 | Confirmed: `with_bound_sink` takes no run lock (`slots.rs:632-649`; the plan's 620-703 covers the command block) |
| P2 | Confirmed: `pick.rs:245-246` checks `running()`; `record.rs:276-277` `rmw` refuses pick and forget while `run_held` |
| P3 | Confirmed: `RunGuard<'a>` borrows `&'a SyncState` (`record.rs:234-242, 374-381`) |
| P4, P5 | Confirmed: `add_object` takes a whole buffer (`pack.rs:375-415`); `Sealer::finish` returns `SealErr::Mismatch` (`envelope.rs:490-499`) |
| P6 | Confirmed: `ids.rs:5` says "0x04 is reserved" |
| P7 | Confirmed: `recoveryPick.ts:566-585` carries `tuple.slice(3)`; it throws for a missing replacement (relevant to S7) |
| P9 | Confirmed: `sideStores.ts:208-242`, `RtbSideReadError` at `:109-119`. Note the silent vectors path (E7) |
| P11 | Confirmed: `asset_batch.rs:108, 141` |
| P12 | Confirmed: `desktop_shell.rs:636-642`; `lib.rs:974` |
| P13, P14 | Confirmed: `syncKeys.ts:482-506` and `:338-378` |
| P15, P16, P20 | Confirmed (E8; `schema.ts:235-238`, `versions.ts:54`) |
| Hash-named asset naming | Confirmed SHA-256 hex of the bytes (`globalApi.svelte.ts:386`), so an oid from the name is valid |
| `MAX_OBJECT_KIND = 8` (kinds 1-8) | Confirmed: `envelope.rs:44` |
| P8, P10, P17 | Not reopened. Lines were spot-checked only: `sideLines.ts:189`, `exportShell.ts:197`, `inlayBackupExport.ts:257` |

## Rebuttals from the previous round

None. This is round 1.

## Maintainer questions

None new. MC-14970 and MC-14971 answer the plan's Q1 and Q2, and the side-over-2 GiB confirmation needs no ask (E8).

## Simpler path (advisory, MC-777)

- **One walker, in TS.** Most of S9 and part of S5 come from splitting tree knowledge across two languages. If TS owns every walk (build, R, own-tip, adoption closure), Rust becomes a sealed-object store with locations, `need`, write and verify-by-oid-list. Then no `REFS_TABLE` lives in Rust, and only one closure definition exists.
- **Replace the full unit table, if DIAG agrees.** If DIAG shows the leaf-hash cost is acceptable, a compact marker (the set of unit keys of the last pushed tree) gives the restore signal without a 10+ MB table file, `tableGen` or `tableCheck`, or the table-file lifecycle (S3, part of E6). DESIGN already allows this option.
- **Ship S3a as its own PR.** The format freeze is at S7 (E5).

None of these removes the need for S1, S2, S4, S6 or S7, which are rules, not structure.

## Non-blocking improvements

- Bucket entries carry `size`. For hash-named assets that means a `stat` of about 450k files on every Sync, even when dedupe skips them all. Consider whether size belongs in the bucket at all. Content is already bound by the oid, so size is display only. It could also come from the previous bucket for an unchanged key.
- Add a "forget, then re-pick the same folder, keeps base" row for MC-14971. It costs little and pins the ruling.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\sync3-g1\gate1-r1.md` (this file). No other files written. No repository writes, no git index operations, no code run beyond reads.
