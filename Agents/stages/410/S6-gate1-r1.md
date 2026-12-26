[REJECT]

# Gate 1 round 1 of PLAN-S6 (#2586, #2908)

Snapshot: branch claude/sync6 at 5d45c6e31, the four untracked stage files present, no code change. Everything below is static reading of source, DESIGN, rulings and the resolved crate source. **No test, build or mutant was run.** One node one-liner ran (F3). Paths: sync/ = src/ts/drive/sync/, rs/ = src-tauri/src/sync_folder/, D = Agents/stages/410/DESIGN.md.

## Summary

The architecture holds: Rust walks and decides alone, one session flag, R over the roots still present, move instead of delete, fresh reads. The #2908 mechanism is right. I found no sequence in which the sweep deletes a pack that a **present, fully readable** root names.

Six SUBSTANTIVE findings:

| # | Finding | Classification | Follow-up class |
|---|---|---|---|
| F1 | Packs age while a present root's tree object is absent, so they are deleted in the same Sync that prunes that root, with no 7 days | defect | blocks-merge |
| F2 | The `missing` gate also stops unused whole packs. With a full folder that has no way out, which is the case MC-16623 was ruled for | defect | fix-in-this-PR |
| F3 | The Rust walk cannot parse a valid tree body that holds a lone surrogate. The gate then closes for ever, on this PC's own verified root | defect | fix-in-this-PR |
| F4 | The new record contents break the 512 KiB reserve of a pending pull, and a `bad` location refused at the cap counts as good | defect | fix-in-this-PR |
| F5 | A root that is newer by `max` does not stop a sweep or clean-up when it arrives after the page's last look. Check and repair has no stop rules at all | defect | fix-in-this-PR |
| F6 | Two delete/begin rules have no test, and a wrong implementation passes all listed ones | verification-gap | fix-in-this-PR |

F1 and F2 have one cause: the plan does not separate "R is not fully known" from "a known leaf is missing". One small change to the `Mark` type closes both (see Simpler path).

Four EDITORIAL findings follow. No new Maintainer question; the plan's two open ones are not counted.

## Findings

### F1. SUBSTANTIVE, defect, blocks-merge: ages count while the tree of a present root is incomplete

- **Contract:** MC-12979 item 10 and MC-16623 ("unused by any sync, seen in 2 syncs, at least 7 days old"); the plan's AC3 ("its exclusive packs go after 7 days and 2 syncs"), S6-I4, and its safety table ("the pack starts to age only when no root names it").
- **Where:** Part 2 defines `unreadable` as "a tree object **with** a location that does not open or parse" and `missing` as a named oid with no location. Part 3 counts a sighting unless there is a "damaged root, blocked dir, vanished file or unreadable tree object". A tree object with **no** location (its pack is absent, late, lone, short, or has a damaged index) is only `missing`. It does not stop the count, although everything below it is unknown and so not in `live`.
- **State:** PC B publishes root W on top of the shared base. W and its leaf pack P reach A; the pack T with W's manifest or shards does not (out-of-order client, upload cut off, or T's index damaged on A).
- **Sequence:**
  1. A's Syncs on day 0 and day 1 stop at the missing objects. Each one passes `recover`, so P gets 2 sightings.
  2. On day 8 the user picks Keep mine on A (item 18). The new root supersedes W, verify passes, the sweep runs.
  3. Retention deletes W under rule (b) with W' = head. The gate opens, because no present root is incomplete any more.
  4. P is ripe and is deleted in the same call.
- **Expected:** P first becomes unused in step 3 and then has 7 days and 2 Syncs.
- **Predicted:** no grace at all. If B has an unfinished push that dedupes against W (B's base), its new root arrives pointing at deleted packs. A third PC cannot pull it, and if B is retired its data is gone. The unreadable-root case got exactly this protection ("ages removed"); the absent-tree case, which is the commoner one, did not.
- **Scope:** every pack below an absent tree object; also the clean-up, which uses the same ages. The plan's own PC row D15 (a root whose pack was deleted by hand) hits it.
- **Evidence:** PLAN-S6 Part 2 last bullet, Part 3 table and "When R is not fully known". rs/view.rs:363-377 (no location for a lone, short, mismatched or damaged pair). Descent needs the kind from the index entry, so an absent object cannot even be recognised as a tree.
- **Closure condition:** no complete pack gains or keeps an age in a run in which any present root has a named object that is absent and could be a tree object. A test shows it: root present, tree pack absent, leaf pack present for 8 days and 2 sessions, then the root is superseded and pruned; the leaf pack survives that sweep and goes only 7 days and 2 sessions later. A mutant that tests only `unreadable` must fail it.

### F2. SUBSTANTIVE, defect, fix-in-this-PR: a missing leaf blocks the clean-up of unused packs, and a full folder cannot get out

- **Contract:** MC-16623 (clean-up offers unused packs because a full folder can never publish; the listed conditions are unused, 2 syncs, 7 days). D 0.2 P2 and the plan's R10 (every stop has a way out in the app). MC-16620 demands "nothing missing" for **half files** only.
- **State:** the folder's cloud quota is full. B's small root W got through, one of its asset packs did not. This is the likely result of a full quota, not an odd one.
- **Observed in the plan:** the gate row `missing` counts leaves, assets and sides, and Part 6 lists `pack` only with "object gate open". So clean-up offers no unused pack. Every way out in that row (the writer's next Sync, Check and repair, two more pushes, Keep mine) must upload. None can, because the folder is full.
- **Expected:** the ripe unused packs are offered.
- **The stated reason does not hold.** The plan says one gate "keeps every spare copy while a synced file has none". A candidate pack is one with **no** oid in `live`, and `live` contains every named oid of a read tree. When all trees were read, such a pack cannot hold a copy of a missing named object. The strict rule buys nothing for whole packs.
- **Scope:** clean-up with a full folder; also the automatic sweep, which one retired writer's missing image stops until that root leaves.
- **Evidence:** PLAN-S6 Part 4 gate table and the paragraph after it, Part 6 table row `pack`, "Design choices that are not rulings". sync/syncPush.ts `finishPush` (nothing advances without a verified upload).
- **Closure condition:** with every tree object of every present root read, a missing object that is known to be a leaf does not stop unused whole packs, automatic or in the clean-up; half files still stop (MC-16620). Tests: (a) full folder, one missing asset, one ripe unused pack: offered and deleted, the half file kept and the gap named; (b) an absent object that may be a tree object still stops whole packs. Note for the fix: an oid named by a bucket row, by `side`, or by a kind 2 body that is not a manifest is a leaf; an absent oid named by a manifest must be taken as a possible tree (sync/syncView.ts `MANIFEST_PARENT_PATHS`).

### F3. SUBSTANTIVE, defect, fix-in-this-PR: a valid tree body with a lone surrogate is "unreadable" for Rust, permanently

- **Contract:** S6-I3 (Rust's `live` contains everything the page's walk reaches); P2/R10.
- **Input:** a character name, creator, tag, module name or description, workspace file path or plugin storage key that contains a lone UTF-16 surrogate, for example a name that a script or an imported card cut in the middle of an emoji. These strings sit in kind 2 bodies.
- **Expected:** the page accepts such a body, so the Rust walk must too.
- **Predicted:** store2 writes it on purpose as an escape: sync folder bodies use `encodeCanonicalJson`, whose header says "lone surrogates are escaped". `JSON.parse` accepts `"a\ud83d"`; serde_json refuses it. The whole shard then counts as an unreadable tree object. As a result:
  - the gate answers `incomplete` for ever;
  - Part 3 removes all ages of whole packs at every Sync;
  - rule (b) never trusts another device's superseder that carries it.

  The next push writes the same body again, so none of the listed ways out ("as `missing`") clears it, and the result blames a sync that is whole.
- **Evidence:** src/ts/storage/store2/format/canonicalJson.ts:1-14 and `writeValue`. src/ts/storage/store2/format/schema.ts, `readShardEntry` (`str` takes any string). src/ts/storage/store2/codec/split.ts:905 area (`name: stringOr(owner.name, '')`, no cleaning; only `creatorNotes` is cut safely, coldCharacter.ts:61-72). serde_json 1.0.157, the version in src-tauri/Cargo.lock: src/read.rs `parse_str` calls `parse_str_bytes(.., validate = true, ..)`, and `parse_unicode_escape` returns `LoneLeadingSurrogateInHexEscape` or `UnexpectedEndOfHexEscape`. Executed: node encodes `{name: "a😀".slice(0,2)}` as `{"name":"a\ud83d"}` and parses it back.
- **Scope:** `mark.rs` for kinds 2 and 6.
- **Closure condition:** the walk yields the same children as the page for a tree whose names, module texts, workspace paths and plugin keys contain a lone high surrogate, a lone low one, and one followed by another escape. The `ts.s6.tree` vector carries them and fails with a strict serde_json string parse.

### F4. SUBSTANTIVE, defect, fix-in-this-PR: the new record contents have no safe bound

**(a) The pull's reserve.**
- **Contract:** `PULL_RECORD_LIMIT` admits a pull that leaves "512 KiB under Rust's record cap of 8 MiB, left for the rest of the record" (sync/syncPull.ts:168-169, 606). A record above the cap is refused with `io` at every write (rs/base.rs:1134-1141).
- **State:** S6 lets `gc` hold 8,192 entries (about 0.9 MB at about 110 bytes each, INFERRED) and `bad` 50,000 locations (about 2.75 MB), and allows Check and repair while a pull is pending.
- **Expected:** S6's own bookkeeping never makes a pending pull unwritable.
- **Predicted:** a landed pull with some 26,000 replacing items (about 5.4 MB, MC-16039 item 4 allows about 38,000) plus a Check over a badly damaged folder goes over 8 MiB. From then on every record write fails, `pull_advance` included. The ages alone do the same to a pull near the limit, and `recover` puts them back in memory before the pull's own writes in every session. The user has a half-applied sync and only `io`.

**(b) A refused `bad` location.**
- **Contract:** the gate counts only locations "not known bad"; MC-16620 "if anything is missing, no half file is deleted"; D 4 step 6 (an object this PC found damaged is uploaded again by its next push).
- **State:** more than 50,000 damaged envelopes, roughly 70 asset packs of 64 MiB with small images.
- **Observed in the plan:** "A refused location costs a failed read later, nothing else." That is false. `need`, the closure check of `verify_run` and the new `missing` all ask `good_location`, which is true for a location that is not in `bad` (rs/view.rs:471-488; rs/push.rs, last lines of `verify_run`). So an object just found damaged is deduped by the next push, passes its closure check and passes the delete gate.
- **Expected:** a known damaged location is never treated as good because a list was full.

- **Scope:** `BadSet::add`, `gc.rs`, Check, and every record write while a pull is pending.
- **Closure condition:** (a) a test with a pending pull at `PULL_RECORD_LIMIT` and full S6 bookkeeping writes every later record step; dropping or limiting ages and `bad` for that write is fine, since both only delay. (b) At the cap, the final lists of Check are still complete, and the delete gate does not open on a refused location; `need` stays right or the state is reported as a stop. S6-BADCAP asserts gate and `need`, not only reads.

### F5. SUBSTANTIVE, defect, fix-in-this-PR: "newer" is not fully checked where S6 writes and deletes

- **Contract:** I12 and G-a: a build that meets a higher version anywhere, root `max` included, writes and deletes nothing. D 5.1.2, obligation on S4b/S5: a page with a landed hold runs only root-only publishes and recovery writes; work that needs a build asks for a restart first.
- **(a) `max`.** Part 1 item 4 leaves the `max` rules to the page, because "every flow stops on them before it calls a delete command".
  - State: a root of a newer build (`rts: 1`, higher `max`) arrives **after** the page's last look. Between that look and the sweep lies the whole upload and verify, hours for a large push. Between the clean-up's look and `clean_apply` lies an open confirm dialog.
  - Expected: stop `newer`. Predicted: Rust's new view treats the root as ok, takes its `supersedes` as a delete reason, and deletes. The frame check in the walk does not see a new unit type or side version. The same window exists for a second marker (G-b): `ViewData.marker_copies` is not in the gate table.
- **(b) Check and repair.** Part 6 says that `syncClean.ts` stops `restart` in a page with a landed pull, on newer and on marker copies, and how it uses the busy entry. Part 7 says none of this for `syncCheck.ts`, which makes a build, writes packs and writes `bad`. S6-CHECK-PENDING covers a pull, a choice and no base, but not a landed page, newer or marker copies. `repair_begin` in Rust knows `rts` only (rs/push.rs `stop_newer`).
- **Evidence:** rs/push.rs `parse_root_body`, `stop_newer`; rs/view.rs:250-257; sync/snapshotRoot.ts `classifyRoot`, the four `newer` returns on `max`; sync/syncRun.ts `look` and `syncRun`.
- **Scope:** sweep, clean list and apply, Check and repair.
- **Closure condition:** each new command that deletes, moves or writes to the folder stops on a root above this build by any member of `max`, and on a marker copy, judged from the view of that call; a test adds such a root after the page's look and before the sweep, and before the apply. The plan states Check's entry stops (landed page, newer, marker copies, discard on close), with a test for each.

### F6. SUBSTANTIVE, verification-gap, fix-in-this-PR: rules without a test that can fail

- **Contract:** gates.md and review-change: each rule of a changed critical contract needs a test that fails when it is broken.
- **(a) Clean-up counts every present root.** Part 6: "evaluated without retention, so every present root counts, also one the next publish would delete". No row tests it. An implementation that reuses the sweep and takes R over the kept roots passes S6-CLEAN, S6-CLEAN-APPLY and G-C1 to G-C4. It then offers packs that a still present, pullable root needs. S6-PRESENT covers only the sweep.
- **(b) The begin over a pull.** Part 5 item 2 claims the filter for "an `over` and a push that replaces a pull", and item 1 claims eviction for "either kind". A pull inherits a push's packs (rs/base.rs `begin_pull_over`) and `begin_push` takes them back (rs/base.rs `begin_push`). All S6-OWN rows start from a pending push. A filter or an eviction limited to `kind == "push"` passes them all.
- **Expected / observed:** a failing row per rule / none.
- **Scope:** S6-CLEAN, S6-OWN-*.
- **Closure condition:** two rows with a mutant each: four lineage roots present and a ripe pack only the fourth names is not listed; a pending pull that carries a pack with a damaged index (cold and warm cache), then Keep mine over it, publishes in that run.

### E1. EDITORIAL, known-limitation: S6-INFLIGHT cannot kill M28

M28 is "own-tip closure check skipped". That check is `repairOwnTip` in sync/syncPush.ts. A Rust row that asks `need` never runs it. S3-OWNTIP kills M28 (D:739). Move M28 out of the PR 1 row or add a page row.

### E2. EDITORIAL, known-limitation: the undo limit also covers a moved index

Question 1 and the risk list speak of packs "that only this unreadable sync named". When an **index** is moved aside, its own `.rtp` becomes a half file and is deleted after 7 days and 2 Syncs. Moving the index back later then restores nothing. Say so in question 1, because its answer sets the text of the confirm.

### E3. EDITORIAL, known-limitation: S6-I8 is too wide

"Clean-up and Check and repair change no base". `repair_end` with a rotted leaf replaces the base's table generation and check (rs/base.rs `set_base_table`, `commit_repair_table`). Say "no base root or state, no pending, no choice".

### E4. EDITORIAL, known-limitation: "starts to age only when no root names it" is what this PC saw, not a fact

A pack seen dead on day 0 (another PC's push before its root), named on day 1, and unused again on day 29 is ripe at once on a PC that did not sync in between. The entry was never removed, because no Sync here saw the pack live. A record restored from an old copy does the same. MC-16623's words are met and own-tip repair covers it. Name it in the risk list.

## Answers to the brief's eleven points

1. **Walk.** Encoders opened: `buildPortable`, `buildBuckets`, `buildOmitted`, `encodeRoot`, `REFS_TABLE`/`WALK_TABLE`, frame constants. Every walked position is a `[tail, bytes, crc, ...]` tuple; the only key-mode rows belong to the commit key, which is not shipped; `legacyKeep` is removed. All parents are kind 2, so descending by kind is complete. Bucket rows carry the oid at element 1. The omitted list holds no oid. I found no user-controlled `[text, number, number]` array in a parent body, so `named` is not closed by a non-reference. Broken only by F3.
2. **Gates.** `newer`, `io`, `blocked`, `vanished`, `no-head`, `damaged-root`, `damaged-index` and `arriving` have the ways out stated. `incomplete` has none under F3, and `missing` has none in a full folder (F2). A damaged index that a pending pull still names stays excluded only until that pull resolves.
3. **Retention.** Present instead of absent ancestors keeps the same or more, consistent with item 6. Tips use the page's rule. `supersedes` is inherited and rule (b') adds the loser's own list (sync/syncPush.ts `publishBuild`, sync/syncCases.ts `supersedingSet`), so deleting a superseder does not revive what it named, except beyond the 256 cap (accepted in DESIGN). This PC's own verify-failed roots are named by the head (Rust refuses a root that leaves one out) and go in the first sweep. A root that arrives between view and unlink is safe within item 10.
4. **Ages.** `recover` runs after the first view in every Sync with a usable record. Two sightings minutes apart still need 7 days and a third look at delete time. `edit_base` makes ages durable with the next write; loss only delays. Removal while a root is unreadable is right, but too narrow (F1).
5. **Pins.** Both pending kinds, held targets and this session's packs are right; `pending_packs` is correctly not reused (rs/session.rs:267-279). A page with a landed pull never sweeps, and `syncRun` answers `restart` afterwards. Check is not covered (F5b).
6. **#2908.** Confirmed. `need` for the first phase runs **before** the begin (sync/syncPush.ts `publishBuild`), so "the begin judges by the run's view" is needed, and G-O3 fails S6-OWN-MID. A dropped pack had no location in that view, so its objects are uploaded and verify's closure check looks for other locations. A present own root fails verify once, is recorded, and the same run begins again without the pack. A recorded Keep mine takes the same path. Nothing is deleted.
7. **Move aside.** `classify` ignores top-level dot names before anything else (rs/sink.rs `classify`), so an S5 build does too. `is_component` accepts the folder name. The no-replace, link and plain steps match rs/sink_desktop.rs `publish_strong` and `publish`. The crash points are right. The exclusions (base, pending, target, choice, own pending packs) are complete.
8. **Clean-up.** Apply is the intersection with a new list, so it cannot exceed what was shown. The stray rule holds for names with an id; see the improvement on names without one.
9. **Check.** "Repaired" only after `leaf_head` opened the whole object is right. Clearing `bad` after a full open is safe. Memory is one chunk. Cap: F4. Entry rules: F5b.
10. **Tests.** The base behaviour claimed for S6-OWN-PLAIN, -CHOICE, -WARM, S6-BODY and S6-SEEN-CLOCK matches source (rs/push.rs `verify_run`, `Pair::Damaged` arm; rs/view.rs:175-190, 260-264, 355-372). Gaps: F1, F3, F4, F5, F6, E1. S6-OWN-TS proves the page's path over a fake that must be taught the rule; the plan says so.
11. **Stages.** 1a stands alone. 1b changes the live path only in `recover`. 1c and 1d have no caller. File lists and sizes are credible against S5.

## Rebuttals

First round, none.

## Maintainer questions

None new.

## Non-blocking improvements (advisory)

- **Strays without an id.** While the gate reports `missing`, hold these too, and match ids without regard to case. A client that shortens or upper-cases a name would otherwise get the only copy offered as "no id". Cost: a few files stay listed as held.
- **`.rti` that cannot be deleted.** State that the `.rtp` is then left alone. Cost: none.
- **A pack that vanishes during the walk.** Treat it as `vanished` (ages stay), not `unreadable` (all ages removed); otherwise another PC's sweep resets this PC's ages. Cost: one more arm.

## Simpler path (advisory)

- **One notion for "R is known".** Let `Mark` answer `known: bool` (every present root read, every tree object read, no absent object that could be a tree) and `missing_leaves`. Whole packs need `known`, for their age and for their delete. Half files need `known` and no missing leaf. That is less text than the present table and closes F1 and F2 together.
- **Scan instead of parse.** Canonical JSON has no whitespace, and an oid is plain ASCII, so it is never escaped. `live` can be every `"<52 characters>"` token in the bytes, and `named` every `["<52 characters>",<digits>,<digits>` prefix. A quote inside user text is always escaped, so text cannot imitate the second form. This has no string decoder that can refuse a body (F3). The object is already authenticated, so its shape need not be proved again.
- The subsystem's structure is not the cause of this rejection; no rewrite is suggested.

## Evidence and artifacts

- Read in the worktree: PLAN-S6, S6-size, S6-ambig, Agents/mc/sync5.md and sync6.md, MC-12972, MC-12973, MC-12979, DESIGN sections 0, 2, 4, 5.1.2, 6, 6.1, invariants, S6 tests and mutants; issues #2586 and #2908.
- Source: rs/view.rs whole; rs/pack.rs 150-330; rs/session.rs 200-600; rs/push.rs 100-150, 280-620, 1000-1880; rs/base.rs 320-700, 740-790, 860-1331; rs/sink.rs 60-499; rs/sink_desktop.rs 120-625; sync/ syncRun, syncView, snapshotRoot, tips, portable, buckets, syncSupersede, devSyncSandbox whole; syncPush, syncCases, heldSides, syncPull, pullCommit, pullRecovery in part; store2 `rows.ts`, `refsOf.ts`, `versions.ts`, `canonicalJson.ts`, parts of `schema.ts` and `split.ts`.
- Dependency: serde_json 1.0.157 `src/read.rs`, version from src-tauri/Cargo.lock.
- Executed: one node one-liner (F3), git and gh reads. The serde_json refusal is read from its source, not run.
- Not checked: real sync-client behaviour, Windows move calls, timing of the walk (DIAG-4).
- Artifacts: this file only.
