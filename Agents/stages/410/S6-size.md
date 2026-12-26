STATUS: COMPLETE (read-only sizing). Several DESIGN premises for S6 are refuted or need qualifying; escalation requested for four design points.

# S6 sizing and mechanism packet (#2586, #2908)

Base: claude/sync6 at 5d45c6e31, clean. Read-only. No builds or tests ran. All behaviour below is traced from source, not executed.
Paths: sync/ = src/ts/drive/sync/, rs/ = src-tauri/src/sync_folder/.

## Summary

- S6 is much larger than DESIGN says (~1,400-1,800 lines). S5 was estimated at ~1,500-1,950 and landed at about 4,200 production and 13,500 test/fake lines.
- Nothing S6 needs for deleting exists yet: `gc` and `runSeq` are never written, partial pairs and strays never leave the view, and there is no full-location verify.
- #2908 is confirmed by trace. Removing the damaged `.rti` does unblock it, with two qualifications (section 5).
- The largest new risks: (a) pull-pending packs and held-side copies are not covered by the DESIGN keep rules, (b) a blocked or vanished `snapshots/` gives an empty or partial root set silently, (c) a root that only the page judges damaged would stop retention forever.

## Refuted or qualified DESIGN premises

1. REFUTED. "Size ~1,400-1,800" (D 9 row S6). See section 11.
2. REFUTED. "Slot cap 8; cleanup lists the oldest extras" (D 2.3, 3, G-o, section 6). `MAX_SLOTS` is 256 and past it none is read (rs/slots.rs:31-32, 350). Old slots are pruned automatically after a password change (MC-14745/14747, rs/slots.rs:599+). Consequence: drop slot extras from cleanup scope.
3. REFUTED. "Device-local index cache under sync-cache/" (D 2.1, 2.5). The cache is in memory, process-wide (`SessionState.cache`, rs/session.rs:374, 397; `ViewCache`, rs/view.rs:266-293). Only the capability deny names sync-cache. See premise 4.
4. QUALIFIED. "A damaged `.rti` is damaged in every view". An index already cached as complete is served while both sizes match (rs/view.rs:368-372), so same-size damage is invisible until app restart, while `verify_run` re-reads it and fails (rs/push.rs:1545-1557). Consequence: cleanup listing, GC and any #2908 begin-skip must not trust the cached classification.
5. REFUTED. "Partial pairs are deferred by the T rule and a lone index with an oid in R is named" (D 6, G-q). The view drops `Absent` and `Invisible` (rs/view.rs:377), a lone `.rti` is not even read (rs/pack.rs:242-248), and a size mismatch is `Absent` (rs/pack.rs:276). Lone `.rtp`, lone `.rti`, mismatches, temps of others and strays are not in `ViewData`; only `short_indexes`, `listed_packs` and counts are. Consequence: the view (or a new command) must expose them.
6. QUALIFIED. "Damaged means authentication fails or truncated" (D 2.3). Roots: truncated or zero-byte IS damaged. Indexes: truncated or zero-byte is `Short`, never damaged, never in `seen` (rs/pack.rs:249-262; rs/view.rs:260-264). A permanently truncated index is therefore never offered under "damaged" and `short_indexes` never ages.
7. REFUTED. "A damaged root becomes offerable after T and 2 sightings" for every damaged root. Rust counts only `RootState::Damaged` (rs/view.rs:259-264). A root that opens but whose body the page rejects is classified damaged in TS (sync/syncView.ts:96-99) with `sightings` null, so `unreadableOf` calls it arriving forever (sync/syncCases.ts:85-92). Under D 6 it would stop retention and GC permanently with no in-app clear (breaks P2).
8. QUALIFIED. "`bad` pruning" is already done: every adopted view prunes packs whose `.rtp` left the listing (rs/view.rs:454-456). But a location is never removed from `bad` when it later reads well: `BadSet` has `add` and `prune` only (rs/view.rs:83-127). `tried_order` just sorts bad ones last (rs/view.rs:559-562).
9. QUALIFIED. "Low space" already has a push hook (sync/syncPush.ts:105, 1186-1191), but no dep supplies `freeSpace` (grep: only those lines), so it never fires.
10. CONFIRMED absent: own temps and stages are already cleaned every recovering run (rs/push.rs run_recover, ~1730-1734; rs/base.rs:1318-1331; rs/stage.rs:315+). "Others' temps by T" has no ageing yet.

## 1. What exists

| Item | State | Evidence |
|---|---|---|
| `seen` | written for damaged roots and `.rti`; `{firstSeen, sightings}` | rs/view.rs:129-198 |
| sighting counted | at the first view of a session only (`counted`) | rs/view.rs:450-461 |
| made durable | `persist_view_state` edits the in-memory record only when `bad`/`seen` differ; written at the next record write or session close. A second sighting differs, so a run that changes nothing does persist it | rs/session.rs:249-264, 342-354, 544-567 |
| not persisted | newer view (session.rs:250); close with `discard` (declined, newer, set-up-twice: sync/syncRun.ts, `syncRun`); record missing with nothing to record; crash before close | |
| clock guard | none: a future `firstSeen` is kept | rs/view.rs:175-190 |
| `gc` | field only; `Map`, never written | rs/base.rs:499, 527; grep `\.gc\b` = 0 writers |
| `runSeq` | NEVER incremented; declared and defaulted 0 only | rs/base.rs:500, 528 (grep `run_seq` non-test: 2 hits) |
| `bad` | persisted, pruned by view | above |
| own temps | deleted in `run_recover` over a parsed record | rs/base.rs:1318-1331 |
| stages, tables | deleted in `run_recover` | rs/push.rs ~1730-1734 |
| `StrayRef` | produced by `classify`, dropped by `build_view`; only marker copies are counted | rs/sink.rs:270-300, 340-420; rs/view.rs:360 |
| `blocked` | own dir name that is not a directory; view keeps a count | rs/sink.rs:387-392; rs/view.rs:360 |
| marker copies | any count stops every Sync `set-up-twice` | sync/syncRun.ts `look` |
| slot prune | done, automatic | rs/slots.rs:599-625 |

SyncSink deletes (rs/sink_desktop.rs:380-396, 603-611; trait rs/sink.rs:474-475):
- Both run `lstat`, then size compare, then `remove_file`. Not a file (dir, link) -> `not-file` error. Other size -> `SizeChanged`. Missing at either step -> `Absent`.
- File held open without delete share (Windows): sharing/access refusal is marked InUse (rs/folder_fs/real_windows.rs:550-551), retried on the ladder, then `Io`.
- TOCTOU: a replacement between lstat and remove is deleted whatever its size. Names are random and write-once, so this needs an outside rewrite (sync client restore).
- Online-only placeholder: `meta_of` calls a file a link only for `is_symlink` (rs/folder_fs/real_windows.rs, `meta_of`), so a cloud placeholder presumably lists with full size and deletes without download. UNCERTAIN (no real-client evidence).
- Neither delete calls `sync_dir`.
- Production callers today: own temps and slot code only.

## 2. Classification

| Input | Pack/index (`classify_pair`, rs/pack.rs:234-278) | Root (`open_root`, rs/view.rs:302-331) | Meaning |
|---|---|---|---|
| lone `.rtp` | Invisible (dropped) | n/a | partial |
| lone `.rti` | Absent (not read) | n/a | partial |
| zero-byte / shorter than header | index: Short | Damaged (`parse_header` Short maps to Damaged, view.rs:294-299) | index: arriving; root: damaged |
| shorter than header says | Short | Damaged "length" | same split |
| longer than header says | Damaged "length" | Damaged "length" | damaged |
| auth / id check fails | Damaged | Damaged | damaged |
| later version | Newer | Newer | newer: stops all writes |
| `.rti` ok, `.rtp` size != packLen | Absent (dropped) | n/a | partial/arriving, unreported |
| NotFound mid-read | Absent | dropped silently (`Ok(None)`) | silence |
| PastEof (file shrank) | index: any read error other than NotFound returns `Err` -> run `io` | Damaged "length" | |
| other I/O (sharing violation, offline, failed hydration) | `Err` -> `build_view` answers `io` (view.rs:373) | `Err` -> `io` (view.rs:393) | cannot read now: the whole run stops |
| name fails pattern, wrong shard, non-UTF-8, dir/link | stray | stray | ignored |
| own dir name is a file | blocked | blocked: zero roots listed | see below |
| own dir missing | empty list, no error (rs/sink_desktop.rs:463-481, `list_dir`) | same | silence |

Pack envelopes (only when something reads them): auth failure or PastEof -> location into `bad`; NotFound -> skipped; other error -> `io` (rs/view.rs:588-618; rs/push.rs:1570-1598).

Can an arriving/locked/offline file be classed damaged?
- Locked or offline: no, it stops the run with `io` (the OS error maps to Io, rs/sink.rs:110-118). One locked file in the folder blocks every Sync; that is existing behaviour.
- Arriving: a ROOT written in place by a sync tool is "damaged" while short (the 2.3 "still arriving" label covers it for 7 days AND 2 runs). An index is not. A pack shorter than packLen is absent, not damaged.
- Online-only that serves short or zero content instead of erroring would be damaged (root) or `bad` (envelope). UNCERTAIN.

`build_view` turning NotFound into silence matters for S6: a root renamed by a sync client between `list` and read leaves R and the damaged check. Absence never makes a tip deletable (fewer names means more tips), but it can make packs look dead. The same holds for a `blocked` or missing `snapshots/`. Consequence: GC must require `blocked == 0`, the head root present in the view as ok, and should be told when any listed root or index vanished mid-read (not reported today). T plus 2 sightings is otherwise the only cover.

## 3. Who computes R, and the closure walk

- TS only: `readView` -> `Walker`/`closureOf` (sync/syncView.ts:164-280). Every `look()` in syncRun, plus push, pull, recovery and superseding, walks the tree objects of every ok root (manifest and parents kind 2, buckets 6, omitted list 7). Rust has no tree walk; `parse_root_body` reads only snapId, folderId, lineage, supersedes, manifest.oid (rs/push.rs:1296-1344).
- Missing/damaged tree object: oid into `failed`, `view.bad`, `incomplete = true`, that root's closure is partial (syncView.ts:208-236, 251-280). `bad` entries are also added in Rust by `read_objects`.
- After a push: `outcome.closure` is the new root's closure (sync/syncPush.ts, `publishBuild`), and `view` is the pre-publish one. After S: the S closure is the target's (sync/syncSupersede.ts:85). After adoption: `view.closures.get(snap)` (sync/syncPush.ts:323). In a page with a landed hold: `readView` is read-only and already runs there (`supersedeLanded` -> `viewOf`), so the walk is available.
- Fresh view after publish: Rust already has one; `verify_run` builds it and `run_view.adopt` stores it (rs/push.rs:1521, 1640-1645). TS needs a new `readView` to get per-root closures that include the new root and anything that arrived; a second view counts no sighting.
- "This run verified": Rust = push machine `mark_verified` then `advance` (rs/push.rs:1648-1655, 1684). It is a phase, and `repair_begin` overwrites it (rs/push.rs:446-458; `repair_end` -> Idle), so S6 needs its own session flag. TS = none as a value; only the control flow of `finishPush` (syncPush.ts:1430-1441), `recoverPending` (323-330, which returns `reread` for pass and fail alike) and `publishSuperseding`.

## 4. Where retention and GC attach

| Run kind | Path | Verified push in run? |
|---|---|---|
| pushed / resolved | `Run.publish` -> `finishPush` -> verify, advance | yes |
| adopted | `recoverPending` -> verify, advance; then tables run | yes (no flag today) |
| S, later run | `settleOwed` -> `publishSuperseding` -> tables(null) | yes |
| S, landed run | `afterAdvance` -> `supersedeLanded`, under the landed hold, before reload | yes |
| repaired | `repairOwnTip`: packs only, no root | no |
| unchanged | `repairOwnTip` only | no |
| pulled | `pullCommitRun` | no |
| verify-failed, stopped, ask | | no |

- Attach once, at the end of `Run.rows()` (after the whole table walk, before `withWriteBack`/close), gated on a Rust session flag. Attaching inside `finishPush` would miss adoption and S. The landed S path runs inside `afterAdvance`; an error from GC there would be swallowed into `pending` (supersedeLanded catch), so keep GC out of it and let the outer point handle it.
- `pushSnapshot` (sandbox `push`) is a second entry that also reaches `finishPush`.
- Can unchanged/pull-only runs give a second sighting? Under DESIGN ("after a verified push in this run"), no. A PC that only pulls never sweeps. A PC that pushes every few weeks does reach the sweep: candidates recorded at push N, swept at the first push at least 7 days later (2 sightings = 2 pushes). Cost is a lag of one push, not starvation. A pull-only PC creates few dead packs (repairs, abandoned pushes) and another pushing PC ages them itself, since `gc` is per PC.
- Design choice (not decided here): recording sightings in unchanged/pulled runs while deleting only after a verified push would not breach I4a/I4b, but needs a complete view and R in those runs.

## 5. #2908 trace

Setup: pending push holds packs P; P's `.rti` fails authentication (only that or over-long; truncation gives Short and does not trigger this).

1. Next run, plain pending push: `begin_push` carries `prior.packs` unfiltered (rs/base.rs:568-576).
2. Dedupe: the damaged index yields no locations, so `need` answers true and the objects are uploaded again (rs/view.rs:477-488).
3. `verify_run` classifies every pack of `pending_packs` fresh; `Pair::Damaged` sets `ok = false` (rs/push.rs:1545-1557, 1619) although the closure is satisfied elsewhere.
4. `run_verify_with` records the root in `verifyFailed`, answers `verify-failed`; base does not move. Permanent: the next begin carries P again.
5. Side effect: each such Sync has already published a root. Each lists the earlier failed ones in `supersedes` (`rootSupersedes(verifyFailed, ...)`), so other PCs see one tip, but root files accumulate and retention never runs on this PC.
6. Recorded Keep mine/Publish: `tables` resumes `publishChoice` before any question or pull (sync/syncRun.ts `tables`, the `judged.act === 'resume'` arm) and stops at verify. If the choice needs asking instead, the answer publishes and fails the same way.
7. Recovery of a present root: `resume_published(snap, packs)` verifies the same list and fails.
8. Unaffected: S (advance_pull writes `packs: []`, rs/base.rs:866-887). A landed pull ends it for the same reason.

After the `.rti` is removed: `classify_pair(rtp, none)` = Invisible, ignored by verify (rs/push.rs:1553-1555), and the next Sync publishes, plain or recorded choice. The lone `.rtp` stays in `pending.packs` until advance, so GC/partial cleanup must not be blocked by it afterwards and must not need it gone first. Clean-up while a choice stands changes no record, so the choice resumes.

Qualifications for the acceptance row:
- DESIGN offers a damaged index only after 7 days AND 2 sightings. #2908's "after the confirm the next Sync publishes" then holds only after that wait; a week of failing Syncs adding roots. "Still arriving" has no real meaning for a pack this PC itself published and synced. Whether own pending packs are exempt is a design decision.
- Offer list must come from a fresh classification (premise 4).

Alternative named in the issue (begin skips packs whose index reads damaged): trace shows it is safe for dedupe (they give no locations anyway) and clears the verify at once, with no wait and no delete. But the begin only has the cached view (premise 4); it would need a fresh `classify_pair` per pending pack. A third option is for `verify_run` to not fail on a Damaged pack and rely on the closure check; it changes the verify contract. No recommendation is binding here.

## 6. Check and repair (D 6.1)

Reusable:
- `repair_begin`/`repair_end`, `put_objects`, `obj_open/write/close`, `put_assets`, the `Sealer` (repair mode names no pack in pending, rs/push.rs:556-561).
- `buildLocal` + `holdableOf` (sync/syncPush.ts:1451-1477): every object this PC holds by table or hash, incl. assets, inlays, leaves, tree objects, buckets, omitted list, sides. Keyed by oid, so it works for roots of other devices wherever content is equal. A rotted leaf leaves the table (`rotted`).
- `locate`, `need`, `view`.
- `verified_head` (rs/view.rs:806-841): streams one envelope chunk by chunk and checks the oid. The right primitive for a full check, bounded memory.

Missing:
- Every location of every oid: `read_objects` and `leaf_head` stop at the first good one; `read_object` loads the whole entry in memory (rs/pack.rs:193-209); `read_objects` refuses above 64 MiB; `verify_chunks` samples and skips the oid check (rs/push.rs:1466-1488). Needs a new command: verify a batch of oids at all locations.
- Clearing a `bad` entry that now reads well (premise 8).
- Whole-folder progress and cancel: none. Natural shape is page-driven batches (progress per batch, cancel between batches or by session revoke).
- "Re-check the new location": new packs are not in the run view until another `view`.
- "Damaged files belong to <device>'s sync": map oid -> roots from TS closures.
- Scale: ~39 GB is read and decrypted once, plus `buildLocal` hashing on this PC (which already runs every Sync). `bad` lives in the base record, capped at 8 MiB (rs/base.rs `BASE_READ_CAP`); at roughly 55 bytes an entry, a mass-damaged folder beyond ~150k entries would make record writes fail `io`. INFERRED, needs a cap rule.
- G-q and "missing" (not only damaged) objects: Check should report missing too.

## 7. The record

- Top level `BaseFile` is `deny_unknown_fields` (rs/base.rs:488-514); so are `BaseInfo`, `HeldSide`, pull sub-objects. `gc`, `seen`, `bad` are free `Map`s: an S5 build reads any filled `gc` and keeps the bytes' content. `runSeq` is u64.
- Consequence: put all S6 state inside `gc`/`seen`/`bad`/`runSeq`. A new top-level member makes an S5 build read the record as damaged.
- No release holds sync_folder (`git tag --contains` the commit adding rs/mod.rs: empty; handoff says the same). MC-350 is therefore not engaged by the record; an Android build does not have the folder yet.
- TS mirror: `base_read` sends base, pending, verifyFailed, flushOwed, heldSides, mark, not gc/seen/bad (rs/push.rs run_base_read ~1780-1815). If Rust owns gc, baseRecord.ts needs no change. `pending.packs` is already sent (baseRecord.ts:35, 266).
- syncNativeFake mirrors `seen` and `bad` (tests/syncNativeFake.ts:215-216, 515, 841-885) and must mirror new commands; syncVectors needs new reply bodies and, if gc bytes are fixed by vectors, record cases.

## 8. New commands and trust

Likely (names illustrative): `sync_folder_sweep` (retention + GC after verify, returns a report incl. dead bytes), `sync_folder_clean_list`, `sync_folder_clean_delete`, `sync_folder_check_objects`. Per command: Rust fn, `lib.rs` handler list (rs commands at lib.rs:1164-1210), `syncNative.ts` wrapper and type, `syncSession.ts` COMMANDS map (35-38), fake, vectors. No capability entry: app commands have none today (capabilities hold only path denies).

Where a page-supplied list would be trusted by a Rust delete: the reachable set R. Any sweep command that takes "live oids" or "closures" from the page deletes whatever the page omitted (a partial `incomplete` closure, a stale pre-publish view, a bug in `refsOfWith` path list `MANIFEST_PARENT_PATHS`).

Rust can check alone: newer (`stop_newer`), a verify passed in this session, record pending/heldSides/base/verifyFailed, root states and lineage/supersedes links, damaged and short indexes, blocked, candidate age and sightings and sizes, pack membership from index entries, exact-name deletes; and from the root body, `assets[]`, `inlays[]`, `side{}`, `manifest.oid`, `omitted.list` are all direct oids (parse is new but plain JSON).
Rust cannot today: expand manifest -> parents -> leaves, or bucket -> items. Frames use codec 0 (store2/format/versions.ts:16), so a Rust walk is feasible but duplicates `WALK_TABLE`.
Cheaper guard if the walk stays in TS (option, not a decision): page sends per kept root the list of its tree oids and leaves; Rust requires an entry for every kept ok root it sees, requires each root's direct oids to be present in it, and refuses on any root it has no entry for. This catches a stale view but not a missed child.
"Superseder is verified = closure complete" for another device's root is a walk result and has the same trust point.

## 9. What must stay, and whether the deleting PC can see it

| Need | Marker | Visible to deleting PC? | Note |
|---|---|---|---|
| kept roots' closures (head+2, tips) | roots in folder | yes, if arrived | R |
| another PC's in-flight push packs (no root) | its `pending.packs` | NO | T + 2 sightings only |
| another PC deduping against a root about to be pruned | none | NO | T; then that PC's own-tip repair |
| another PC's pending pull: target root, tree/leaf packs | its `pending` | NO | retention may delete the root; MC-16037 writes from the stage; before the stage it fails `missing` |
| another PC's base root (behind) | its `base` | NO | deleted root -> C5 pull with notice/ask; its `repairOwnTip` returns nothing with no closure |
| another PC's recorded choice (kept, supersedes) | its `pending.choice` | NO | `kept` gone -> choice dropped, asked again |
| another PC's held side target | its `heldSides` | NO | copy may then be gone |
| this PC's pending push packs and root | `pending` | yes | DESIGN excludes packs |
| this PC's PULL-pending packs | `pending.packs` with kind pull (rs/base.rs:659-665) | yes | `session.pending_packs` filters `kind == "push"` (rs/session.rs:267-279): do not reuse it for GC |
| this PC's pending pull target | `pending.snapId`, `target` | yes | relevant to cleanup/check, not to sweep after verify |
| this PC's held side target | `heldSides[id].target` | yes | the copy may live only in a pack NO root names (sync/heldSides.ts:163-233: folder, then stage, then any pack). DESIGN's candidate rule would sweep it. Add targets to the live set |
| this PC's `verifyFailed` roots | `verifyFailed` | yes | ignored for this PC's tips, seen as roots by others |
| stage of a pull | local disk | n/a | not in the folder |
| new repair packs of this run (no root) | nowhere | yes only by memory | they hold oids in R, so live; a repair pack whose oid is not in R becomes a candidate (fine) |

## 10. devSyncSandbox.ts

- Today: roots, pull, recover, push, sync (sync/devSyncSandbox.ts:32-40, 104-145). Dev build + Tauri only; a test pins that nothing imports it (tests/syncPull.test.ts:227-242).
- Needs: `cleanList(password)`, `cleanDelete(password, ids)` and `check(password, onProgress?)` (D14); sweep report visible in the `sync` result (D6, D15).
- T knob: if Rust enforces T (it should, for deletes), a TS constant cannot shorten it. Options: a debug-build-only argument or env read in Rust, or aging `firstSeen` by editing the record between runs (no code). `ARRIVING_MS` also exists in TS (sync/syncCases.ts:40-41): two places hold 7 days.
- D14 needs a full app restart or a same-run cache awareness (premise 4) only for index bytes; flipped pack bytes are read fresh.

## 11. Size and split

Calibration (`git diff --shortstat base...head -- src src-tauri`, tests = tests dirs and test files):
- #2907: 6,540 inserted, 5,535 test -> ~1,000 production.
- #2953: 11,165 inserted, 7,999 test -> ~3,170 production.

Estimate (INFERRED):

| Part | Production | Tests, fake, vectors |
|---|---|---|
| view extension (partials, strays, vanished, fresh damaged list) | 150-250 | 300-500 |
| retention planner + unlink | 200-300 | 500-800 |
| GC: candidates, T, sightings, clock, live set, order, dead space | 300-450 | 800-1,300 |
| cleanup list/delete + TS-damaged seen fix | 200-300 | 400-700 |
| #2908 row | 0-60 | 150-300 |
| full-location check command + bad clearing | 200-300 | 400-700 |
| TS orchestration: sweep attach, closures hand-over, check and repair | 350-500 | 900-1,600 |
| syncNative/session wrappers, fake, vectors | 150-250 | 600-1,200 |
| sandbox | 40-80 | - |
| Total | ~1,600-2,500 | ~4,000-7,000 |

One PR is the larger risk. Suggested seam (opinion):
- PR 1, native delete lifecycle: view extension, retention, GC, cleanup commands, pure Rust tests, wrappers, fake and vectors; no production caller (as S5 PR 1).
- PR 2, TS: attach point, closures hand-over, cleanup and Check and repair flows, the full-location check command if preferred with its caller, #2908 acceptance row, sandbox, D6/D14/D15.
- Alternative seam: retention+GC+cleanup (closes #2908) first, Check and repair second; Check and repair shares little with deletion and needs no delete review.
One Gate 1 for both, a Gate 2 each.

## Blast radius

- Delete callers today: `grep delete_if_size|delete_stray_if_size` non-test: own temps (rs/base.rs), slot init/prune (rs/slots.rs); `delete_stray_if_size` has no production caller. S6 adds the first root and pack deletes.
- Record write paths touched: `persist_view_state`, `edit_base`, close. Every sync command session.
- TS callers of `readView` (4 files outside syncView: syncPush, syncRun, syncPull, pullRecovery, syncSupersede, sandbox): a changed view reply shape reaches all of them and the fake.
- `.bin`/`.rtb`/store2: not touched.

## Load-bearing risks

- I4b rests on a page-computed R (section 8).
- Held-side copies and pull-pending packs outside the DESIGN exclusion (section 9).
- Silent partial root listing (section 2).
- Page-only damaged root stops retention forever (premise 7).
- Cached index classification (premise 4).

## Uncertain

- Sync-client placeholder and in-place-write behaviour (MEGA, Dropbox, Drive, SMB): what would settle it is the D13 real-client row, or an lstat/read probe on a synthetic online-only file (needs maintainer's account approval).
- #2908 unblocking is traced, not run: settled by the acceptance test.
- Record size under mass damage: not measured.

## Request escalation / decisions needed before the plan is fixed

1. Who computes R for a delete: port the walk to Rust, or keep TS with Rust guards. Critical delete contract; advisor challenge advised before implementation.
2. #2908: cleanup-after-T only, own-pending exemption from T, or begin-skip.
3. Whether sightings are recorded in unchanged/pulled runs (section 4).
4. How a page-rejected root and a permanently short index get a way out (premises 6, 7).
