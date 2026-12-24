STATUS: COMPLETE (sizing and mechanism packet for #2585, base 34f043794; source read only, no builds or tests run)

# Summary

- No combined Sync run exists. Push, pull and pull recovery are three separate entries, and only the dev sandbox calls them (READ devSyncSandbox.ts:109-133; grep for `pushSnapshot|pullRun|pullRecover` outside `src/ts/drive/sync` returned 0 hits).
- S5 is not TypeScript-only. The Rust record machine cannot write several transitions DESIGN requires as one write (section 3).
- Rule (b'), choice validity, the asks, the diff list and most classification are TypeScript only.
- Estimate: about 1,900-2,900 production lines, about 7,000-10,000 total. The design row says 1,500-1,950.
- Two separately mergeable PRs exist. The Rust record/native half is safe first.

Paths: `sync/` = `src/ts/drive/sync/`, `rs/` = `src-tauri/src/sync_folder/`. D = `Agents/stages/410/DESIGN.md`. READ = source opened; INFERRED = reasoned from it.

# Refuted or qualified premises

1. "Choices are written into `pending` before their first effect" (D 5.1.1) has no writer for pull pending. `begin_pull` hard-codes `choice: None` (READ rs/base.rs:~505-525) and `BeginBody` is `deny_unknown_fields {snapId,target,pre}` (READ rs/pull.rs:104-110).
2. An invalid push choice cannot be "dropped". `pending` is cleared only by push `advance`, `advance_pull` and `drop_pull` (READ rs/base.rs:776, 657, 670; grep of `pending = `). While it stands, pull answers `needs-choice` (rs/base.rs:478) and push answers `needs-choice` (sync/syncPush.ts:412).
3. A landed (or committing) pull pending can only end by `pull_advance`. `drop_pull` refuses `committing` (rs/base.rs:665-672), and every push begin refuses a pull pending, with or without a choice (rs/push.rs:1285-1287). So mixed-state Keep mine has no path today.
4. MC-14972's way out ("the join dialog's recorded choice replaces the file") has no path. Every record writer goes through `BaseLog::parsed` / `stop_stale`, which answer `base-damaged` (rs/push.rs:1000-1010; rs/pull.rs:67-85). A Rust change is needed.
5. A second marker beside a good one is invisible above `sink.rs`. See section 8.
6. "Damaged root offered for cleanup, stops GC": there is no GC or cleanup yet. S5 can only classify and label (D:482 puts the rest in S6).
7. "Re-entering at push step 8" is not a machine entry. It is only possible as `push_begin` then `push_prepare`, and `push_begin` clears `baseState` (rs/base.rs:441-462). See section 5.

# 1. Case classification C1-C6 and the one Sync run

| Exists (READ) | Missing | Change |
|---|---|---|
| `tipsOf`, `ignoredRoots`, `publishCheck` (sync/tips.ts:29-70), rule (a) over ids | - | - |
| `divergenceCase` (sync/syncPush.ts:343-362): `join`, `multiple` (C6), `base-gone`, `ahead` (C3), `rollback` (C4), `unrelated` (C5) | C1 and C2 are not names (they pass `publishCheck`). C5 does not split "base in t.supersedes" (M75). `base-gone` (0 tips with a base) is not a D case | TS |
| Recovery of push pending inside `pushInSession` (sync/syncPush.ts:254-274, 384-396); own-tip repair `repairOwnTip` run only for `unchanged` in `finishPush` (:1285-1299, :1339); pull recovery `pullRecover` (sync/pullRecovery.ts:58) | One run over one session and view: recovery, own-tip check (pull-only runs too, D 4.13, W7), classify, pull or push. `pullRun` refuses `order` over a present push pending (sync/baseRecord.ts:318-319) | TS |
| L is `build.state === base.state` after a full `buildLocal` (sync/syncPush.ts:429-431) | `divergenceCase` runs before any build, so today's stop cannot say whether L is true. C3/C5 need L | TS |
| `pullBeginRefusal` / `begin_pull` accept any ok root | No tips or lineage check on the pull target; the classifier must own it | TS |

Entry points each own their busy entry, flush and session (`pushSnapshot` :279, `runPull` syncPull.ts:244); a combined run must call the inner functions (`pushInSession`, `pullPrepare` + `pullCommitRun`, `pullRecover`).

# 2. Rule (b') and supersedes

- TS builds `supersedes = [verifyFailed, ...parentRoot.supersedes].slice(0, 256)` (READ sync/syncPush.ts:1211). No losing tips, no loser lineage. Lineage is `[base, ...base.lineage]` capped 256 (:1212). `parentRoot` comes only from the base root if ok in view (:1105).
- Rust checks supersedes in one place: `publish_root` refuses `order` unless it contains every `verifyFailed` id (READ rs/push.rs:390). `advance` removes superseded ids from `verifyFailed` (rs/base.rs:775). `preconditions` reads supersedes only for tips (rs/push.rs:1310). There is no Rust check of rule (b').
- Missing: the (b') builder with the D 0.6 cap order. TS only.
- INFERRED risk: D 0.6's cap order (new entries first, inherited last) does not mention `verifyFailed`. If verify-failed ids fall past 256, `publish_root` refuses `order`.

# 3. Recorded choices and the writes that must be single

Where `choice` can be written and read today (READ):
- Write: only `push_begin(token, snapId, choice?)` (rs/push.rs:1117-1137; sync/syncNative.ts:304,810). Opaque `Value`, no shape check. No TS caller passes it (syncPush.ts:1070).
- Preserved: `add_pack`, `prepare`, `add_replacing`, `commit_pull`, `uncommit_pull`, `land_pull` edit in place. Lost: `begin_push` without it, `drop_pull`, both advances.
- Read: `preconditions` (rs/push.rs:1319-1322), `pull_refusal` (rs/base.rs:478), TS stops (syncPush.ts:412-413; baseRecord.ts:315-316). `base_read` returns the whole pending. `run_recover` ignores `choice` and pull pendings (rs/push.rs:1625-1635). `PendingSummary.choice` is untyped JSON.
- No validity function (D 5.1.1 (i)/(ii)) exists anywhere (TS to add). `recover` answers `absent` for a root-absent push with choice and TS acts only on `present` (syncPush.ts:258), so nothing resumes it.

| Required single write | Rust command today? |
|---|---|
| Theirs: pull pending **with** `choice` (5.1.2 step 2) | NO. `begin_pull` writes None |
| Resume of a not-landed pull that carries `choice` (O-S5-1) | NO. `pullRecovery.ts:112-116` does `pullDrop`, `pullPrepare`, `pullBegin`: two writes, choice lost between |
| Base advance of a landed pull that leaves push pending S with `choice`, `baseState` (step 7) | NO. `advance_pull` sets `pending = None` (rs/base.rs:657). Advance then begin = two writes; a crash between leaves base=t with losers still tips, so a second dialog (mutant M57) |
| Not-committing pull pending ended and push pending with `choice` begun (item 18, D 0.7, S4a obligation E4; inherit packs, delete stage, set `flushOwed` per O-S5-2) | NO (`pull-pending`) |
| Landed pending to Keep mine (mixed ask) | NO (refusal 3 above) |
| Neutral ask (`committing && !landed`) to Keep mine | NOT atomic: `pull_uncommit`, `pull_drop`, `push_begin` = three writes |
| Push choice replaced by push choice (Mine over Mine; fresh S2 after failed verify, step 9) | YES. `begin_push` overwrites in one write and carries packs. But it clears `baseState`, table gen |
| Push choice replaced by pull (Use theirs) | NO (`needs-choice`) |
| Push choice dropped as invalid | NO command |
| Damaged record replaced by a join choice (MC-14972) | NO |
| Push pending `tableDelta` + `baseState` (D 4.8) | YES. `commit_prepare` (rs/base.rs, `push_prepare`) |

A new command needs: Rust record op, `session.rs` code if any, `lib.rs` `generate_handler`, `syncNative.ts` wrapper, `syncSession.ts` `COMMANDS` map (compile error otherwise), fake, shared vectors (S4a PR1 rule).

"Use <device>'s" on the mixed ask: `LandedContext.expectOf` exists for it and has no user (READ sync/pullCommit.ts:655, 745). The mixed return carries item names only, not current values (pullRecovery.ts:233-234).

`pullRecover` consults `targetValid` only on the `!committing` branch (pullRecovery.ts:110); the `committing` and `landed` branches ignore any choice.

# 4. Publishing over a parent that is not the single tip

| Flow | TS refusal today | Rust refusal today | With a `choice` |
|---|---|---|---|
| Mine (C3/C5/C6) | `publishCheck` at syncPush.ts:408, `not-fast-forward` | preconditions rs/push.rs:1307-1317 | Rust returns Ok right after newer and pull-pending (:1288) |
| Rollback Publish (C4, parent=base) | same, `rollback` | same | same |
| Join Publish (base null) | same, `join` (any non-ignored root, damaged included) | rs/push.rs:1298-1302 | same |

- Rust needs no change for these: `with_choice` relaxes fast-forward and the choice-pending check, not newer and not pull pending. Rust does not validate the choice.
- TS needs a second publish entry: skip `publishCheck` and precondition 4 for a validated choice, pass `choice` to `pushBegin`, build parent/lineage/supersedes per flow.
- Trap (READ syncPush.ts:431): with no pending and `state === base.state` the run returns `unchanged` before anything publishes. A Publish or Keep mine with no L must bypass it. The choice is only recorded inside `publishBuild`, after that test.

# 5. Root-only publish S (D 5.1.2 step 8)

Machine order (READ rs/push.rs:105-120): `Begin` then optional Put, `Prepare`, `Publish`, `Verify`, `Advance`. `Prepare` is legal straight from `Begun` (no packs needed). `publish_root` needs: no open pack, matching snapId and folderId, supersedes containing `verifyFailed` (:377-401). `verify` needs the closure oids from the page. `advance` needs tableGen, tableCheck, baseState (rs/base.rs:757-761). Only a `present` recover enters at `Published` (`resume_published`, rs/push.rs:340).

- A fresh session is `Idle`; `Prepare` from `Idle` is `order`. So S must call `push_begin` again, which clears `baseState`. `prepare(None)` then fails `order`.
- Possible with existing commands (INFERRED, not run): `push_begin(S, choice)`, `push_prepare(current base table bytes, baseState = base.state)`, `push_publish_root`, `push_verify(t's closure)`, `push_advance`. It works because step 7 makes `base.state == baseStateAfter`. It departs from C2's wording ("keeps the recorded value"; `prepare(None)`), so the designer must choose: page re-passes the value, or Rust keeps/adds an entry.
- Page side: no flush or build is needed. The S body is t's root with new snapId, `parent = t`, `lineage = [t, ...t.lineage]` capped, (b') supersedes, new device/writer/times (TS to write; `publishBuild` always builds).
- Gates: `pushSnapshot` and `runPull` return `restart` when `pageHoldsLandedPull()` (syncPush.ts:281, syncPull.ts:248). `pushInSession` has no such check, and Rust knows nothing of it. `pushSnapshot` must not be used (its `flush` would wait on the closed `dbWriteLock`).
- Blocker (READ sync/pullCommit.ts:883-886): `landedPhase` calls `pullAdvance` then immediately `finishLanded` (reload). Same-page S publish needs a seam between them (TS), and step 7 needs the Rust command.
- Root present after crash: existing recovery verifies and adopts it (syncPush.ts:254-274). Root absent: nothing publishes it today.

# 6. The asks

| Ask | What the code gives today (READ) | What a caller needs to act |
|---|---|---|
| Item 11 restore | `stopped needs-choice/restore` (syncPush.ts:438-439) after a build | An input saying "confirmed Publish" that skips the signal and records `choice`; TS. Without the record the signal refires after a crash |
| Item 15 table | `needs-choice/table` (:435-437), only when state differs | Same as item 11 |
| Item 16 rollback | `not-fast-forward/rollback` (:358-359, 409) | Publish entry of section 4; TS |
| Join | `not-fast-forward/join` from push; `pullRun(snapId)` accepts base null | Replace: pull with `choice` (Rust). Publish: section 4 (TS) |
| `base-damaged` | push :378, pull `pullBeginRefusal`, recovery :72 all stop; file kept | Rust replace command (premise 4). The page cannot read the old base or table |
| Neutral ask | `{kind:'ask', ask:'neutral', items:[]}` (pullRecovery.ts:146), record unchanged | Use theirs: `pull_uncommit` then the r2 path (O-S5-1). Keep mine: atomic command. Cancel: nothing |
| Mixed ask | `{kind:'ask', ask:'mixed', items}` (:234), nothing written | Use theirs: `landedPhase` with `expectOf` + the current values (TS). Keep mine: atomic command + W2. Cancel: nothing (ask repeats) |
| G-s offer | stop `replace-failed`/`io` with `offer:'keep-mine'` after `failed >= 2` (:249-251) | Same Keep mine action |
| Item 18 | pull stop `missing`/`damaged` with `device, createdAt, count` (syncPull.ts `stopOfFinding` :341-352); no offer flag; no pending if stopped in step 1, not-committing pending if step 3 | Keep mine = Mine entry of section 4; over a step-3 pending, the atomic drop+begin |

The MC-15342 key stop (`damaged`/`key`) is also a `damaged` stop. UNCERTAIN whether item 18 is offered there; D 5.2.3 names missing and damaged objects (PLAN-S4a B7 says item 18 is the way out for one key case).

Page holding a landed hold: a Sync that needs a build asks for restart first (D:373). `markLandedPage` is set only in `pullCommitRun` (pullCommit.ts:614, 619); recovery on a fresh page holds nothing.

# 7. Damaged and still-arriving roots

- Exists (READ): Rust `SeenMap {firstSeen, sightings}` for `rts:` and `rti:` keys, one sighting per run, persisted unless the view is newer (rs/view.rs:127-190, rs/session.rs:249-264). TS keeps damaged roots out of tips and publish checks, with `reason` and `sightings` (sync/syncView.ts `classify`).
- Missing: the reply carries `sightings` only, not `firstSeen` (rs/view.rs `reply_of` ~975-1010), so "first seen less than T ago" cannot be computed by the page. Small Rust change (field or computed flag) plus TS label. T = 7 days (D 6).
- "Named by name and time": a damaged root has no readable body and the listing holds name and size only (rs/sink.rs:293-300). No file time exists. firstSeen is the only time available (INFERRED).
- S6, not S5: cleanup offer, stopping retention and GC (none exists).
- Fake always answers `sightings: null` and `damagedIndexes: []` (sync/tests/syncNativeFake.ts:698-705).

# 8. Twice-initialized detection (G-b)

- `list` puts top-level names starting `risutanium-sync` (not the exact marker) in `Listing.marker_copies` (READ rs/sink.rs:19-20, 378-392).
- `read_marker` uses it only when the exact marker is absent (`Absent{copies}`, rs/slots.rs:153-163). `MarkerState::Ok` carries no copies; `slots_list` reports `copies` only for `Absent` (:440). `session_open` matches `Ok` and ignores copies (rs/session.rs:475-480). `build_view` never reads them. `holds_sync_data` (rs/slots.rs:408) is the only other reader.
- So with a good marker plus a sync-client conflict copy, nothing in TS or any command reply sees it. Needs Rust (report or refuse at session open or view) plus a TS stop.
- A different folderId in the single marker already stops `folder-changed` (rs/session.rs:476-477).
- A conflict copy named without that prefix would be missed (client naming UNCERTAIN).

# 9. Diff list (characters and chats by logical id and name)

- Target side: `walkTarget` reads all parents (manifest, shards, module index/buckets) but keeps only `{oid, role}` (sync/pullTree.ts:66-90). `readObjects` on the manifest and shard oids gives them again. The view walk reads them too and discards bodies (syncView.ts `parseNode`).
- Local side: `buildPortable(...).sources` holds every portable parent frame including the manifest (sync/portable.ts:45-49), so local and target shards compare by oid directly.
- Names without leaves: `ShardEntry.{chaId,name,type}`, `chats[].{cid,core,chunks,alt}` (READ store2/format/types.ts:84-118); `ModuleEntry.{id,name}`. A differing character or chat is detected from parent refs alone.
- Chat names are not in the shard: they are in the chat core leaf (`splitChat` puts `chatCoreFields(chat)` there, store2/codec/chat.ts:190; that `name` is among them is INFERRED). One leaf read per listed chat on each side that has it.
- Cost (INFERRED): manifest plus shards per root, plus one small leaf per differing chat (batchable through `readObjects`), plus one local build, which the L test needs anyway. For C6, once per tip.
- Utility conversations and workspaces are separate units; whether "chats" includes them is a product/plan question (A-3 non-character copy is S7).
- No code computes any of this today. TS only.

# 10. O-S5-2: Keep mine over a landed pending (W2)

- W2 is inline at sync/pullCommit.ts:860-871. Its helpers `flushFailures` (:785-793) and `unflushedOf` (:445-454) are private; `pullWriteSet` is exported and pure. `flushFailures` takes a `LandedContext` but uses only `session` and `deps.readInlayBody`, so it can be lifted out. TS only.
- If W2 fails for ever: in-run it stops `replace-failed` cause `flush`, counts N20 in recovery, and offers Keep mine after two. If Keep mine must itself pass W2, the offer loops: no exit (D:122-124).
- New hazard (READ :453; INFERRED effect): any answer other than `flushed` is a failure, and N24 answers `absent` for a missing key. In a mixed state a replacing asset or inlay the user deleted holds neither version, so it triggers the ask, and W2 over `pending.replacing` would then fail permanently on a healthy disk. S5's plan must state how `absent` is treated. The chromemory tree-prefix case is UNCERTAIN.
- Options (not a design): skip absent; W2 only over items at target; accept a named no-exit; let Keep mine proceed with a notice.

# 11. Pull pending over the record cap

- Cap: `BASE_READ_CAP` 8 MiB for the whole record (rs/base.rs:66), plus `PULL_LIST_CAP` 2^20 entries (:71). About 38k replacing entries (PLAN-S4a.md:286-291).
- Returns `io` at `pull_begin` with nothing written (from `BaseStore::write`), or `io` at `pull_add_replacing` (rs/base.rs:547-549 / write), leaving a pull pending that lacks that item; TS surfaces `{code:'io'}` with no ref (syncPull.ts `append` passes the native error through).
- S5 decides the ask: nothing exists. A pending left by the N4 case can be resumed by recovery, which drops and re-pulls and hits the same cap again (INFERRED loop).
- A choice adds up to 256 ids to the record (about 8 KB).

# 12. Test seams

- `sync/tests/syncNativeFake.ts` (2,047 lines): `FakeSyncNative` has `crashAt`, `failAt` (per-command allow-list at :403+), `plantRoot`, `plantObject`, `setBase`, `restart`, `failVerify`, `failSyncs`, `damaged`, `newerIndex`.
- Does NOT model: `pushBegin` preconditions 2 and 4 (no `not-fast-forward`, no `needs-choice`; :1179-1196), `publish_root`'s verifyFailed/folderId checks (:1394-1405), `sightings`/`firstSeen`, damaged indexes, marker copies, any `choice` on `pullBegin` (:889), packs/locations/retention. It does model recover parking at `published` (:797-820) and advance adopting root lineage (:1440-1465). Every S5 row that relies on a Rust refusal needs the fake extended and a shared vector.
- `syncVectors.json` (2,589 lines): `rust.{s4a,s4b,...}`, `ts.{s3,s4a,...}`; Rust consumer rs/tests_vectors.rs (1,523). Read it with utf-8. No S5 family.
- `devSyncSandbox.ts`: dev+Tauri only; `roots`, `pull`, `recover` (with `targetValid: () => true`), `push`. No Sync entry, no ask answering. D4 (PC row) is owed to S5 per PLAN-S4b.md:454.
- Known local failure: `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` fails on this Windows host (handoff, not re-run).

# Size estimate

Basis: merged stages by `git log --numstat` (prod / test / fake+vectors): S4b about 2,350 / 5,350 / 1,920 = 9,600 against a design row of 1,350-1,650; S4a about 4,000 / 6,800 / 1,630; S3 about 8,000 / 8,000 / 1,630. So tests run 1-2.3x production and fake/vectors 0.2-0.8x. Per-part numbers are judgement from the sizes of comparable functions, not measurements.

| Part | Rust prod | TS prod |
|---|---|---|
| Combined Sync run (1) | 0 | 300-450 |
| Classification and results (1) | 0 | 100-200 |
| (b') and publish entry (2, 4) | 0 | 150-250 |
| Record transitions and choice validity (3) | 300-500 | 180-270 |
| Theirs on C6 and S publish (5) | 0-60 | 150-250 |
| Asks incl. item 18, neutral, mixed (6) | with row 4 | 250-400 |
| Damaged-record replace (6) | 60-100 | 20-40 |
| Damaged/arriving label (7) | 20-40 | 30-60 |
| Second marker (8) | 30-60 | 15-30 |
| Diff list (9) | 0 | 200-300 |
| W2 lift and cap ask (10, 11) | 0 | 50-100 |
| Total production | 410-760 | 1,450-2,350 |

Production about 1,900-2,900 (mid 2,400). Tests about 4,000-5,500. Fake and vectors about 1,000-1,800. Total about 7,000-10,000 lines.

# Proposed split

Two separately mergeable PRs exist (whether to split is the maintainer's/orchestrator's call; S4a and S4b were ruled one PR with several commits, MC-15341, MC-15736).

1. **S5-a, safe first:** Rust record transitions (section 3), damaged-record replace, marker-copy report, `firstSeen` in the view reply, wrappers, `COMMANDS`, fake, `rust.s5` vectors. Nothing calls them; existing behaviour and record bytes can stay unchanged. About 3,000-4,000 lines. Note the commands are registered in the Tauri handler, so they exist in release builds, though no UI calls them.
2. **S5-b:** TS classification, Sync run, (b'), publish entry, choice validity and resume, S publish, asks, diff list, W2 lift. About 4,500-6,000 lines; may itself need two commits (push-side Mine/Publish/classification; then pull-side Theirs/C6/neutral/mixed/item 18).

Nothing user-reachable changes until S7 for either (no production caller, READ).

# Load-bearing risks

- Step 7 and C2: any two-write substitute reopens the second dialog (M57) or the baseState recompute (M99).
- New record writers must keep `Pending::valid` (pull pending rejects unknown members, rs/base.rs:~335) and MC-350's rule that unreadable data is kept.
- `landedPhase`'s unconditional reload (section 5).
- W2 `absent` (section 10).
- Existing recovery silently discards a choice on `!committing` resume (O-S5-1).

# Uncertain

- Chat name field inside the chat core leaf (read `chatCoreFields` in store2/codec/chat.ts).
- N24 answer for an absent vector tree prefix (rs/pull.rs:844-880).
- Sync-client conflict-copy naming for the marker.
- Item 18 at the key stop.
- I did not read: tests bodies, `tests_push.rs`/`tests_pull.rs`, PLAN-S4a/S4b beyond grep hits and the cited lines, S3_HANDOFF invariants beyond its E-items.

No escalation requested. No scratch artifacts besides this report.
