[REJECT]

# Gate 1 round 2 of PLAN-S6 r2 (#2586, #2908)

Snapshot: branch claude/sync6 at 5d45c6e31, plan sha256 522bf57d4239..., only the seven untracked stage and MC files present. Static reading of source, plan, DESIGN and rulings. **No test, build, mutant or script was run.** "Predicted" below means reasoned from the plan text and source. Paths: sync/ = src/ts/drive/sync/, rs/ = src-tauri/src/sync_folder/, D = Agents/stages/410/DESIGN.md.

## Summary

r2 is a real improvement. All six r1 findings are closed, the walk by byte scan is sound, the arbitration between F2 and C5 is right, and #2908 holds on every path I traced. I found no sequence that deletes a pack which a present, readable root names.

Two SUBSTANTIVE findings, both about **when evidence for an age may be used**. Both are small to fix (one more time per record or entry; one clause).

| # | Finding | Classification | Follow-up class |
|---|---|---|---|
| G1 | A pack already ripe before a long absence is deleted by the first Sync after it. AC15 fails by the plan's own rule, and the safety table says otherwise | defect | blocks-merge |
| G2 | Packs age, and become ripe, while a sync with higher delete rules is present, so they can go at once when that sync leaves the view | defect | fix-in-this-PR |

Seven EDITORIAL findings follow; the coder brief can carry them. No Maintainer question is needed if G1 is fixed. If the team prefers to accept G1 as a limitation, that is the maintainer's choice, because MC-16625 states the opposite outcome.

This is the second substantive rejection. The mechanism itself (Rust walks, `known`, due at the start) should stay.

## Findings

### G1. SUBSTANTIVE, defect, blocks-merge (failed acceptance row): the first Sync after an absence deletes what was ripe before it

- **Contract:** MC-16625. The question was "a PC that was off for two weeks and syncs before its sync app has caught up could delete data that another PC's newer sync needs"; the ruled outcome is "This closes the gap after a long absence, unless the sync app is still behind a day later". Plan AC15: "This PC was off for two weeks and syncs before its sync app: nothing is deleted." S6-WAIT: "two weeks away: the first Sync deletes nothing".
- **Input / state:** an entry whose `ripeAt` was set before the absence. That is an ordinary state. It exists for the 24 hours after every finding, and for as long as this PC's Syncs only pull or find nothing to do, because only a publishing Sync sweeps (Part 4 precondition).
- **Sequence** (PCs A and B, one folder):
  1. Day 0: A publishes and prunes root r0. Pack P is now named by no root in A's view. The next Sync records `firstSeen`.
  2. Day 7: A syncs with a fully caught-up view. `ripeAt` = day 7. Nothing is deleted. A is switched off.
  3. Day 10: B, whose copy of the folder still shows r0, publishes rB. Its dedupe counts P's objects as present, because r0 names them (rs/view.rs `need`, `in_r` with a good location). They are not uploaded.
  4. Day 21: A is switched on, edited and synced before its sync app has delivered rB. `count()` rule 3: `ripeAt` was there before this count and is 14 days old, so P is **due**. The push is verified. The sweep takes a new view, rB is not in it, the gate is open, P is deleted.
  5. rB arrives later and points at deleted packs, on every PC.
- **Expected:** nothing is deleted at step 4 (AC15). The sync app is behind only once, not "still behind a day later".
- **Predicted:** P is deleted by the first Sync after the absence.
- **The plan does not disclose this.** The safety table row "The same, after this PC was away" says "Still open if the sync app is behind in **both**". It is open when the app is behind only in the deleting Sync. The risk list names a different case: a finding made on a stale view, then a second absence. Here the finding was made on a correct view.
- **Why it happened:** the sentence of the ruling "only if an earlier Sync ... had already found it" is met, so its letter was implemented. It is a necessary condition; the stated outcome needs one more. The advisor's C1 has the same gap: its reason "the view that deletes is then never the first view after an absence" does not follow from its rule.
- **Scope:** the sweep; also the clean-up opened right after the return, which reads the same `ripeAt` from the record (Part 3, Part 6) and offers P. MC-16625 names the clean-up explicitly. S6-WAIT may pass or fail depending on whether its fixture made the pack ripe before the two weeks, so it does not reliably find this.
- **Consequence if lost:** as in the plan's own row: B uploads again only what it still holds. If B was edited, wiped or retired since, that sync stays incomplete.
- **Evidence:** PLAN-S6 Part 3 rules 1 to 3 and the paragraph on `due`; Part 6 table; AC15; S6-WAIT; safety table; Risks, second bullet. Agents/mc/sync6.md MC-16625. rs/view.rs:477-492 (`need`). sync/syncRun.ts `rows` (recover right after the first view).
- **Closure condition:** no file is deleted, or offered for deletion, in the first session after an absence, whatever was found before it. A shape that does it: keep the time of the last counting Sync (one per record, inside the free `gc` map, or per entry). When a count comes more than a fixed gap (GRACE is a natural value) after the last one, a ripe entry takes `ripeAt = now` instead of becoming due. The clean-up treats a last count older than the gap as "nothing to free yet". This only delays. Say in the plan how a PC that always syncs more rarely than the gap frees space (two Syncs, at least a day apart and within the gap). Tests: the pack is ripe at day 7, no Sync until day 21, a publishing Sync on day 21 deletes nothing and the clean-up offers nothing; a Sync at day 22 deletes it if it is still unused. A mutant "a ripe entry survives an absence" must fail. AC15, the safety row, the DESIGN text for section 6 and row M15 follow. The same rule for `seen` (moves).

### G2. SUBSTANTIVE, defect, fix-in-this-PR: ages count while higher delete rules are in force

- **Contract:** S6-I11 (the number is raised exactly when "an older build could delete what it needs", for example a reference in a spelling the scan does not know), S6-I2, MC-16627, and the principle F1 established: no age while R is not known.
- **State:** a root N with `max.deleteRules: 2` is present. It needs pack P through a reference that this build cannot see. To this build P looks unused.
- **Observed in the plan:** Part 9 stops the deletes and moves only. Neither Part 2's list for `known` nor Part 3 names the number. Sync goes on normally, so P gets `firstSeen` and `ripeAt` while N is present.
- **Sequence:** the updated PCs settle a competition so that N and its line are superseded and deleted, and the new root (also number 2) reaches this PC later than the deletes. In that window no present root carries the higher number. This PC publishes, the gate is open, P is due and goes in that call.
- **Expected:** P's 7 days start when the last sync with higher rules has left, as for an unreadable or incomplete sync.
- **Predicted:** no waiting time at all. It is F1 again, with "a sync I may not judge" in place of "a tree I could not read".
- **Likelihood:** low, since it needs a later build that uses the lever, a supersession and delivery out of order. I still call it a defect because this build's rule cannot be corrected after it ships, which is the reason the lever exists.
- **Scope:** ages of whole packs, and by the same reasoning half files, temps and strays, in `recover`; the sweep and the clean-up that use them.
- **Evidence:** PLAN-S6 Part 2 "`known` is false when", Part 3 "`known` false", Part 9 table, S6-RULES (asserts stops only).
- **Closure condition:** no whole pack gains or keeps an age, and nothing is due, in a Sync in which a present root's number is higher or malformed. State whether half files, temps, strays and `seen` do the same (simplest: count nothing and drop `gc`). S6-RULES gets one row: 8 days under a higher number, then that root leaves: nothing is due. One mutant.

### E1. EDITORIAL, known-limitation: the way out of `clock` is wrong when another PC's clock is ahead

`newest_ms()` is the highest `createdAt` of the present roots. That is the writer's own clock (sync/syncPush.ts `publishBuild`, `createdAt: startedAt`; sync/syncSupersede.ts). If another PC's clock is ahead, or this PC's own clock was ahead and has been corrected, "set the clock" is no way out. The real ones are: wait; two or three more pushes (retention has no `clock` stop, so the root leaves); Keep mine over it. Correct the row, let the reply name that sync's device and time, and add to the risks that a full folder plus such a sync frees nothing until the time has passed, because the clean-up list is then empty.

### E2. EDITORIAL, known-limitation: clearing `bad` must be limited to what was checked

Part 7 item 2 keeps only entries "whose oid is in `live`"; item 3 says the pack's part of `bad` "becomes exactly what failed". Read literally, a known bad place whose oid no present root names is forgotten unread. For a pack of this PC's own unfinished push that place then counts as good again (`need`, second arm, rs/view.rs:483). The verify opens it only if at most 256 MiB is pending, else a sample of 64 (rs/push.rs `verify_run`). Say: only entries checked in this run are replaced; also check every entry already in `bad` and, of a wholly bad pack, all entries. Extend S6-CHECK-RS by one bad place that is not live.

### E3. EDITORIAL, known-limitation: "Text cannot imitate one" (N1, caveat a)

See Part C. Correct the sentence, the claim that a workspace's `ws` "holds no `[text, number, number]` array today", and add the limitation to the risks.

### E4. EDITORIAL, known-limitation: `ts.s6.tree` needs two trees (N1, caveat b)

See Part C. The fixture rule and the vector section say "one tree".

### E5. EDITORIAL, known-limitation: two places where the state of an entry is not said

- A key that is no candidate now but is not "gone, live again or pinned" either: a complete pack whose index becomes damaged. Say that every key which is no candidate loses its entry.
- `vanished` and a swallowed `io`: say that `due` is empty then, as for the clock guard. Part 3 says it only for the clock.

### E6. EDITORIAL, known-limitation: the shape of `seen`

Part 3 gives `seen` `{firstSeen, ripeAt?, sizes}` plus `sightings`. The DESIGN text for row M14 has no `sizes`. One of the two is wrong; without `sizes` rule 1 cannot notice a changed damaged file.

### E7. EDITORIAL, known-limitation: rules without a row that can fail

Add to the test list: (a) `vanished` leaves the ages unchanged (S6-MARK-FAIL checks the mark only); (b) the clean list, not only the sweep, stops on `clock` and on `record`; (c) the gate stays open when a kind 2 body holds an id text that is no reference and has no location (G-M2 is killed on the token sets only).

## Part A: closure of round 1

| Id | Result | Checked against |
|---|---|---|
| F1 | **Closed.** An absent object outside a bucket item or `side` makes `known` false, whole packs lose their ages, `due` is fixed before retention. In the r1 sequence P is not in `due` when W is pruned | Parts 2, 3; S6-LATE-TREE; G-A10 |
| F2 | **Closed**, in the narrow form | Parts 2, 4; S6-LEAFGAP; see Part B item 1 |
| F3 | **Closed.** No decoder that can refuse. Root bodies stay parsed, and a root serde_json refuses cannot be published (rs/push.rs `publish_root` calls `parse_root_body`) | Part 2; G-M5 |
| F4 (a) | **Closed.** `BaseStore::write` is the one writer (rs/base.rs) | Part 3; S6-RECCAP |
| F4 (b) | **Closed.** No add is refused; the bound holds. E2 is a new wording gap in the clearing | Part 7; S6-BADFULL |
| F5 (a) | **Closed.** `max` in Rust, all stops judged from each call's own view | Parts 1, 4, 6; S6-LATE-NEWER |
| F5 (b) | **Closed.** Entry stops, second look before `repair_begin`, discard on close | Part 7; S6-CHECK-STOPS |
| F6 (a), (b) | **Closed** | S6-CLEAN-ALLROOTS, S6-OWN-PULL, G-C7, G-O6, G-O7 |
| E1 to E4 of r1, 3 improvements | **Closed** | S6-OWNTIP, Part 6 "Undo", S6-I8, risks, Part 4 |
| C1 | **Closed with a new defect: G1.** The rule was taken over as proposed, and the proposal does not reach its own aim | Part 3 |
| C2 | Closed (`classify` drops unknown top-level names; the marker prefix is `risutanium-sync`, rs/sink.rs) | Part 6 |
| C3 | Closed in part; rebuttal accepted, see below | Part 4 |
| C4 | Closed: `why`, label, frozen shape, `max` first | Parts 1, 9 |
| C5 | Closed: S6-I4, and the reason in Part 4 is now correct | Part 2 |
| C6 | Closed as an obligation text for S7 | DESIGN amendments |
| C7 | **Closed with a new defect: G2** | Part 9 |
| C8, C9, C10 | Closed | Parts 4, 10; Stages |

**Rebuttals.** C3 for a lone `.rtp`: **ACCEPTED**. `PackWriter::finish` publishes the `.rtp` before it seals and puts the `.rti` (rs/pack.rs), and `finish_open` names the pack only after both (rs/push.rs), so a failed push does leave an unnamed lone `.rtp`. F2's wider leaf set: **ACCEPTED** (the narrow form is right).

## Part B: what I tried to break

1. **Position proof and `known`: sound.**
   - Bucket rows are `[key, oidText, size]` and nothing else (sync/buckets.ts `rowsOf`; `parseBucketBody` demands the exact bytes). Assets are raw bytes, an inlay is its meta and body, a side is record lines: none holds an object reference. Object ids bind the kind (sync/objectIds.ts `oidOf`), so an asset id is never also the id of a tree object.
   - A row of another shape gives `live` but is no bucket item, and I11 binds the later build.
   - A whole candidate pack cannot hold an absent named object, since every named oid is in `live`. An object whose only place is in `bad` keeps its pack for the same reason. A damaged index that could hide it stops while `gaps` is not empty.
   - An absent bucket, omitted list, manifest or child of a parent unit makes `known` false. A side that could not be read is not in the root's `side` map as the zero sentinel (sync/syncPush.ts `publishBuild`), so it opens no permanent gap.
   - Local store2 names contain a hyphen (`s-`, `u-`, `g-`; store2 `format/keys.ts`) and cannot match the 52-character token.
   - **Arbitration:** right. Relaxing for bucket items and `side` costs nothing in safety; using today's `MANIFEST_PARENT_PATHS` would rest on a table that a later build may extend without a new `rts`.
2. **Ages.** `recover` runs once per run, right after the first view (sync/syncRun.ts `rows`, sync/syncPush.ts `recoverPending`), also before a question or a pull. The 30-hour session, a file that comes back with other sizes, times in the future and a clock below the newest root all delay only. The failures are G1 and G2. An old record brought back is G1's sibling and is mostly covered by the same fix.
3. **#2908: holds.** `need` runs before the begin on the same view; the begin drops exactly what gave no location there; verify classifies only what pending still names. Traced: plain, recorded choice, `over` a pull, the second begin after a rebuild (`publishAs`), a present root (verify fails once, and the next look classifies the pack as damaged again because a damaged index is never cached), S (packs are empty, rs/base.rs `advance_pull`). Crash before the write: the old pending stands and the same begin is repeated. After it: the new pending lacks the pack. The closure check uses the locations of a new view, in which the dropped pack has none, so no adopted root rests on it.
4. **Stops.** Order and ways out are right except `clock` (E1) and the one state of E3. An S5 build has no delete of roots or packs and accepts the new `max` member (sync/snapshotRoot.ts, the `max` check looks at four members only).
5. **Move aside, apply, strays, log: right.** Apply is an intersection with a new list. Moves need a second read. The log's name matches no parser of `sync-base-*` (`base_file_name`, `table_gen_of` need another suffix, rs/base.rs) and the page is denied it (src-tauri/capabilities/desktop.json). The wholly-bad rule errs only toward uploading and keeping; reads still try such a pack last (rs/view.rs `tried_order`).
6. **Tests.** The base behaviour named for the RR rows matches source: `Pair::Damaged` sets `ok = false`; the cache serves equal sizes; `SeenMap::update` keeps a future time; `parse_root_body` reads no `max`; `classifyRoot` judges the shape before `max`; `unreadableOf` answers arriving for null sightings. I found no RR row that is green on the base. S6-OWN-TS and S6-CHECK prove the page's path over a fake; the Rust rows carry the rules. Missing rows: G1, G2, E2, E7.
7. **Stages.** PR 1 stands alone. Its live effects are the begin filter, `max` in the existing stops, ages in `recover`, the number in new roots and the record write; no delete has a caller. The bound of `bad` comes only with PR 2, which is acceptable because Check, the one mass source of entries, comes with it. 2,410 / 5,400 lines are credible against S5's measured size. The DESIGN text lands with PR 2; let PR 1's handoff say that sections 0.2 and 6 are amended by the plan until then.

## Part C: the two N1 caveats

- **(a) Unknown fields of a workspace.** The proposal is right: accept as a documented limitation. store2 `codec/split.ts` `normalizeWorkspaces` copies them (`omitFields(plain, ['files'])`, `omitFields(file, ['text'])`). The value must be an array that starts with a canonical 52-character id and two numbers, so it does not arise by accident, it can only stop deletes, and `live` misses nothing. Telling workspace records apart needs the second table that Decision 1 avoids. Correct text: "Text cannot imitate one. An array in an unknown field of a workspace or workspace file can."
  - **Does the user have a way to know?** Partly. `incomplete` and `gaps` name the sync, its device and time. But the listed ways out fail, since every push writes the field again, and the message would send the user to a device that cannot help. That breaks "every stop has a way out" for this one state, so the limitation must say so. The clean-up offers no packs or half files then; moves aside still work.
  - A cheap improvement: for this PC's own base root the page's walk has the true closure. If it is complete while Rust reports a gap in that root, S7 can say "data in a workspace looks like a file reference" instead of "incomplete".
- **(b)** `ts.s6.tree` becomes two trees, one per module layout, whose filled rows together are all of `WALK_TABLE`. The TS test asserts the union. Right as proposed (E4). N1's result that `live` misses nothing lets stage 1b start on Part 2.

## Maintainer questions

None if G1 is fixed. If not: "After a long absence the first Sync may delete data that was found unused before the absence. Accept?"

## Non-blocking improvements (advisory)

- **Do not count while this PC's own last sync is not in the folder** (`no-head` at `recover`). A folder that the sync app downloads anew may show packs before roots, so everything ages. A publish on day 8 would then delete other PCs' packs. The ruling accepts it ("still behind"), but here the PC can see that the folder is behind. Cost: one condition; delay only.
- **Name the starvation in the risks.** Every Sync that meets another PC's late tree pack drops the ages of all whole packs. In a busy folder with several PCs the 8 clean days may take long. Delay only.

## Simpler path (advisory)

- G1 and G2 both ask "may this Sync's evidence be used". One function, `may_count(view, record, now)`, could answer it: not newer, number not higher, clock guard, nothing vanished, own base present, and the time since the last count. `known` would stay for whole packs only. That replaces conditions now spread over Parts 2, 3 and 9 and makes the next such case one line.
- The structure of the subsystem is not the cause of this rejection. No rewrite is suggested.

## Evidence and artifacts

- Read whole: PLAN-S6 r2, S6-gate1-r1, S6-advisor-r1, S6-N1, S6-size, S6-ambig, Agents/mc/sync5.md and sync6.md, issues #2586 and #2908. In part: MC-12979 (item 10), DESIGN 0.2, 6, 6.1, S6 tests.
- Source: rs/view.rs 1-600 and 985-1060; rs/pack.rs 150-519; rs/push.rs 230-620 and 1215-1880; rs/base.rs 300-960 and 1040-1331; rs/session.rs 180-640; rs/sink.rs 1-130 and 255-499; sync/ snapshotRoot, syncView, tips, buckets, portable, syncSides, syncSupersede, objectIds, heldSides whole; syncRun 140-896; syncPush 285-345 and 1120-1531; syncCases 36-100; inlayPlain in part; store2 canonicalJson, refsOf, `rtb/rows.ts` whole, `codec/split.ts` and `format/keys.ts` in part.
- Executed: git, gh and text searches only.
- Not checked: real sync clients, Windows move calls (accepted from r1), walk timing (DIAG-4), N1's run (its report was read, not repeated).
- Artifacts: this file only.
