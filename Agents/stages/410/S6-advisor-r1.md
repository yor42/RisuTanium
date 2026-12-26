PROCEED WITH NAMED CHANGES: keep the Rust walk by shape and the one strict gate; change when a ripe entry may be acted on (C1), the set-aside folder name (C2), what counts as "arriving" (C3) and how an authenticated root with a rejected body is classed (C4); record the gate's real reason as an invariant (C5); and make a real-client check a condition for S7 wiring automatic deletes (C6).

# Senior-advisor challenge of PLAN-S6 r1 (#2586, #2908, #410 stage S6)

## Summary

- The foundation is right. I found no reason to go back to the page's walk, and a much smaller S6 is not open under the rulings (MC-16620 rejected "only in the confirmed clean-up").
- The shape premise holds in the current encoders (read, not run): every walked position is a Ref tuple whose element 0 is the canonical 52-character text, bucket rows and root members are plain oid strings.
- The plan is sound for what this PC can see. The losses that remain come from three places the plan does not treat: **time** (the 7 days run on the deleting PC's clock while it is switched off, and the acting session supplies its own second sighting), **classification** (a healthy root of a later build is called damaged and offered for the move aside) and **transport** (a dot-folder that MEGA may not send).
- The strict gate is not only simpler, it is required: Rust has no table, so it cannot know whether a missing object is a tree object. The plan gives another reason, which is wrong for whole packs. This must be written down, or a later "relax it for packs" becomes a delete bug.
- Three maintainer questions follow from the named changes (C1, C2, C7); two are already in the plan as open items and I recommend a different answer for one of them. None blocks stage 1a.
- Blocking caveat: nothing here was executed. Client behaviour (MEGA, Dropbox, Drive, Syncthing) is general knowledge, UNCERTAIN, and decides C2.

Scope read: PLAN-S6.md (whole), S6-size.md (whole), Agents/mc/sync6.md (whole), MC-12979 items 1 to 19, DESIGN.md sections 0, 2 to 2.5, 6, 6.1, 8, and the source lines cited below at 5d45c6e31 (worktree clean except the four untracked stage files). Not read: the Gate 1 report (independent on purpose), S6-ambig.md, the test files. No test, build or probe ran.

## ROOT CAUSE

Every delete is decided from one PC's local copy of a folder that third-party tools replicate with unknown delay and unknown rules. The plan makes the visible part sound (Rust reads everything itself, fresh, and stops on any doubt). What is left over is not a flaw in the walk but three assumptions:

1. **"7 days and 2 sightings" proves that this PC looked for 7 days.** It does not. `ripe` is `sightings >= 2 && now - firstSeen >= GRACE_MS` (PLAN Part 3), the sighting is counted at the start of a Sync and the sweep runs at the end of the same Sync (Part 4). So a PC that saw a pack unused once, was switched off for two weeks and then syncs before its sync app has caught up, deletes on a view that is two weeks old. The clean-up is weaker still: it adds no sighting (Part 6), so two Syncs on one day followed by an absence make everything ripe for a clean-up opened right after the return.
2. **"Damaged" means damaged.** For a root whose envelope authenticates and whose body this build rejects, it does not (see MISSED INSIGHT 3).
3. **A dot-folder travels.** Unknown for the first ruled tool (item 13: MEGA).

## MISSED INSIGHT

1. **The gate must be strict because the walk has no table.** `missing` is "a named oid with no location" (Part 2). Rust learns an object's kind from its index entry, so for a missing oid the kind is unknown: it may be a parent whose children `live` then lacks. Only the root's fixed positions are known by place. Hence any `missing` makes `live` possibly incomplete, and every delete of a whole pack must stop. The plan's reason ("simpler; keeps every spare copy while a synced file has none", Part 4) is wrong for whole packs: a complete pack with no oid in `live` holds no named oid at all, so it can never be the spare copy. The correct reason is not in the plan, the invariants or the mutant list.
2. **Which stops carry soundness and which are detectors.** `damaged-root`, `incomplete`, `missing`, `vanished`, `blocked`, `no-head`, `newer` carry soundness. `damaged-index` and `arriving` do not: an index that cannot be read hides objects, and if a present root names one of them it is `missing` anyway. Those two rows are in-flight detectors ("something is still coming"). That allows tuning them without touching safety: widen `arriving` (C3), and stop treating an old damaged index as a stop for ever (C8).
3. **An authenticated root with a rejected body is never transit damage.** The envelope is AEAD-checked with the folder key, so the bytes are what some build of this app wrote. `classifyRoot` applies its shape rules before its `max` rules (src/ts/drive/sync/snapshotRoot.ts:205-248, then 250-260); only `rts` comes first (198-204). A later build that keeps `rts` 1 and adds, for example, a new omitted reason or kind is "An omitted count is malformed" (240-245), and a different bucket count is "The bucket lists are malformed" (230-233). Under S5 that is a label. Under S6 it closes the gate, and after 7 days the older PC offers to move the updated PC's newest healthy sync aside. Part 1 item 4 copies exactly these rules into Rust.
4. **The grace period is consumed by the deleting PC's own absence.** Item 10 names "a laptop offline longer than 7 days whose next sync references swept objects". The plan's rule also fires when the *sweeping* PC was the one that was away. Reachable sequence (INFERRED from Parts 3 and 4, the dedupe rule at src-tauri/src/sync_folder/view.rs:477-488 and the page's closure over every ok root at src/ts/drive/sync/syncView.ts:243-268): day 0, B pushes and retention prunes r0; a second Sync that day first sees pack P unused; A, whose view still held r0, pushes rA, which names P's objects (they were in R, so not uploaded again); B is closed before rA arrives. Day 14, B is opened, edited and synced before its sync app has delivered rA: second sighting, verified push, gate open, P deleted. rA then arrives with a gap.
5. **The backstop is narrower than the safety table says.** `repairOwnTip` repairs the closure of this PC's base root only from what the current build still holds (src/ts/drive/sync/syncPush.ts:1484-1512); the rest is "gone". It runs for `unchanged` and optionally before a pull, not before a question (src/ts/drive/sync/syncRun.ts:591-614). So "that PC's next Sync uploads them again" is true while that PC is unchanged, and for a PC that has edited since only its new root is whole. Real loss needs the writer to be wiped or retired, which is exactly the "move to a new PC" use.
6. **S6 has no caller in the app** (PLAN "Out": the app's caller is S7). No user's folder is touched until S7. The real-client evidence the plan lists as UNCERTAIN can therefore come before the first real delete, at no cost to S6.
7. **Tree objects are content-addressed**, so a memo `oid -> (ids, Ref ids)` kept for the process is sound for children for ever. The plan's fallback for a slow DIAG-4 ("walk only when the listing changed since the last age", Risks) is a cache keyed by names and sizes, the class that produced #2908 (view.rs:355, 367-371).

## RECOMMENDED STRATEGY

### Answers to the five questions

**1. Foundation.** Keep it. The page's walk with guards cannot see a missed child (S6-size.md section 8), and a port of the table doubles a table whose drift deletes data. Verified premise: all `WALK_TABLE` rows are `mode: 'ref'` (src/ts/storage/store2/format/refsOf.ts:41-80; the three `key` rows are the commit's, excluded at rtb/rows.ts:20-21); a portable Ref is `[id32ToText(oid), len, crc]` (src/ts/drive/sync/portable.ts:130-133, 208); bucket rows are `[key, oidText, size]` (buckets.ts:139-146); root members are oid text (snapshotRoot.ts:223-237). The Rust walk descends further than the page (the page reads only the manifest's six parent paths, pullTree.ts:24-31), which is the safe direction.
A much smaller S6 is not available: MC-16620 rejected "only in the confirmed clean-up", and items 6 and 10 rule automatic deletion.
A delete in two steps through a holding folder is the one alternative with real merit: it would make this build's own mistakes and every "not visible" row recoverable for some days by any PC. I do not recommend it for S6: space is not freed (the purpose of GC, and AC6 needs real deletes), it adds a restore path that races with another PC's second step, about 600 to 900 lines (INFERRED), and its worth depends on how each client sends a move, which is unknown. Decide it with the evidence of C6. Until then keep every unlink of a pack behind one function so the step can be added in one place.
What I would regret in a year: automatic deletes switched on with no real-client evidence; a "not complete" report that nobody can attribute to GC or to the sync app (C9); the grace period eaten by absence (C1); an old build moving a new build's sync aside (C4).

**2. Losses still possible, ranked by likelihood times harm.**

| # | Loss | Likelihood | Harm | Small change |
|---|---|---|---|---|
| 1 | The move aside into a dot-folder is a delete for every other PC if the client does not send dot names; undo then works only on the PC that moved, and its copy never reaches the cloud | every use on MEGA, if MEGA skips dot names (UNCERTAIN) | medium: the ruled undo is not what the user was told | C2 |
| 2 | An older build calls an updated PC's healthy root damaged, stops cleaning, then offers to move it aside | grows with every root-shape addition made without a higher `rts` | medium: the newest sync leaves the folder for everyone, and repeats | C4 |
| 3 | The sweeping PC was away; it deletes on a stale view at its return (insight 4). Same shape: clean-up opened right after a return; a clock that was wrong at first sight | low per user, certain across thousands | usually repaired by the writer; lost when the writer is wiped or has edited | C1 |
| 4 | A push whose upload takes more than 7 days: packs arrive ahead of their root and the first ones are deleted under the uploader | low (large library, slow or part-time uplink) | one more upload; total loss of that PC's own objects if it is wiped after "upload finished" | C3, C6 |
| 5 | A mistake in this build's own walk or gate | unknown | high, and not attributable today | C5, C9, N1 |

Looked at and found covered: a folder shown half empty (packs gone gives `missing`; `snapshots/` gone gives `no-head`; other roots hidden needs two sightings 7 days apart, and C1 adds a third view); a delete the client brings back (a returned pack ages anew, a returned root is named and deleted again); two PCs sweeping at once; dedupe against unrooted packs (not possible: `in_r` or own pending only, view.rs:481-484); an update of one PC where the other is an S5 build (it never deletes; no release holds the folder).

**3. One strict gate.** Yes, and it must stay (insight 1). It does not by itself leave a folder growing for ever: `missing` on a lineage root clears after two pushes, and on a tip it coincides with a Sync that asks anyway. Growth for ever comes from the stops that need a hand: a damaged root, a damaged index (about 650 indexes against a handful of roots, so the likelier of the two, INFERRED from DESIGN 2.1's file counts), a PC that never publishes, and one corner with no way out in the app: a full folder plus any `missing`, where the clean-up may free nothing and a repair cannot upload. C8 removes the damaged-index case; the corner belongs in the accepted limitations with its wording for S7.

**4. Size.** The delete lifecycle cannot shrink much under four fixed rulings; most of the 7,400 lines are tests, and those are the value. What can move:
- Check and repair (stage 1d native part and 2c, about 2,300 lines, 31 %) shares nothing with the delete contract. Give it its own PR without the plan's "if 1b outgrows" condition. No ruling is touched; it is sequencing. The gate keeps its other ways out meanwhile.
- Strays in the clean-up are a design item (DESIGN 6), not one of MC-16620 to MC-16623; their name rules are fuzzy and free little. Deferring them is a scope cut and therefore the maintainer's ("Not in this ticket, build later").
- Must not be cut: the Rust walk and `incomplete`/`missing` stops; fresh index reads for every delete decision (S6-I5); S6-I4; S6-I6 for #2908; the pins for pull-pending packs and held targets; apply computing its own list; S6-PRESENT; the vector that binds `WALK_TABLE` to the Rust walk; `vanished`, `blocked`, `no-head`.

**5. Cheapest decisive check.** N1 below: a TypeScript-only differential of the shape rule against the page's own closures, before any line of `mark.rs`.

### Named changes

| Id | What | Why | Cost | Maintainer |
|---|---|---|---|---|
| C1 | An entry (in `gc` and in `seen`) may be acted on only when an **earlier** session already saw it at least T old, and that sighting is at least a settle time back (24 h suggested). One more field per entry (`ripeAt`), inside the free maps. Applies to the sweep and the clean-up | Insight 4; the clean-up after a return; a wrong clock at first sight. The view that deletes is then never the first view after an absence | about 30 lines, changes S6-AGE, S6-GC, S6-CLEAN, AC1, AC4, AC6 and D6 | **Yes.** It is stricter than the quoted "7 days and 2 syncs" (MC-16620, MC-16623, item 10): deletion comes one Sync later. If declined, add insight 4 to the safety table as its own row; item 10 does not cover it |
| C2 | Recommend the name without a dot (`risutanium-set-aside`) in open question 2, the reverse of the plan's recommendation | It works whether or not a client sends dot names; the dot version changes meaning per client. Verified: the name is ignored by every build (src-tauri/src/sync_folder/sink.rs:373-393; only names starting with `risutanium-sync` count as marker copies, sink.rs:20, 392) | none | **Yes** (already the plan's question 2; "hidden" is in MC-16621's text) |
| C3 | `arriving` covers every half pair and other device's temp that is neither ripe nor pinned, not only a short index | Insight 2 and loss 4: during a long upload small indexes usually precede their packs, which is cheap evidence that something is in flight. Self-clearing, since a ripe half does not stop | about 10 lines, one row in S6-GATE and S6-HALVES | No (stricter, transient) |
| C4 | A root that authenticates and whose body is rejected gets its own class in the view, the gate result and the clean-up item (`why`), and is not labelled "still arriving". State as an invariant with a frozen vector: a build that writes a root an S6 build rejects by body must raise `rts` | Insight 3. S7 can then say "written by another version; update this PC first" before it offers the move | about 20 lines, one vector | No for the field; the wording is S7's |
| C5 | New invariant and mutant: "a missing named oid may be a tree object, so `live` is unknown and no whole pack is deleted". Correct the reason in Part 4 | Insight 1. Mutant: the gate ignores `missing` for complete packs; test: a missing shard parent whose leaf's pack is ripe stays | text and one test row | No |
| C6 | Write into the stage handoff: S7 wires automatic object deletes only after a real-client row (N2) has passed for MEGA and one other ruled tool. DESIGN 2.4 calls that row optional | Insight 6; every UNCERTAIN premise of the safety table rests on it | none in S6 | Yes at S7 (account and device) |
| C7 | Optional. Each root carries a delete-rules number in `max`; the Rust gate stops retention and object deletes with a "newer rules" result when a present root's number is above its own | Today the only way a fixed build can stop an old build's deletes is a higher `rts`, which also stops its Sync. This lever cannot be added to builds already shipped. Extra members of `max` are tolerated (snapshotRoot.ts:226-229) | about 25 lines, vectors | **Yes** (persisted format) |
| C8 | Recommended. A damaged index stops the gate only while it is not ripe in `seen`; afterwards it is only listed for the clean-up. The same rule the plan gives a short index (G-G7) | Insight 2; the likeliest cause of silent growth | about 10 lines; amends G-e | Inform: MC-16621's question said it stops all automatic clean-up |
| C9 | Recommended. A device-local, capped log of every pack, half and root this PC deleted or moved (name, sizes, ages, time, head) | Loss 5: a later "not complete" can be attributed | about 40 lines | Yes, one line (new device-local file) |
| C10 | Check and repair in its own PR, unconditionally | Question 4 | none | No |

## NEXT INVESTIGATION

- **N1, shape differential (hours; first commit of stage 1b; through the vitest queue).** A test-only TypeScript function applies the plan's rule (every canonical 52-character string in a kind 2 body into `live`, element 0 of a `[text, number, number, ...]` tuple into `named`, element 1 of bucket rows into both) to the trees the page's encoders build, for the all-rows tree of the fixture rule and for the trees the existing push tests already build, and compares with `readView`'s closures.
  - `live` contains every closure and `named` equals the children: Decision 1 stands; write `mark.rs`.
  - `live` misses an oid: STOP Decision 1; the alternatives are a table port or the page's closure as a veto on top of Rust's.
  - only `named` differs: the gate's `missing` must use `live`, and the false-positive argument of Part 2 needs a new answer.
- **N2, real-client probe (maintainer's account, synthetic folder, before S7 wiring).** Four observations per tool: is a dot-folder sent; is a move inside the folder sent as a move; in which order do a root and its packs arrive from one burst; does a delete made while the client was paused go out after files that depend on it came in.
  - any ruled tool skips dot names: C2 is mandatory.
  - roots reliably arrive before packs: loss 4 is covered by `missing`; if packs first, C3 carries it.
  - the paused delete goes out: confirms insight 4 and the need for C1.
- **N3, only if C1 is disputed.** A two-replica schedule table (paper or a scratch model outside the repository): replicas A and B, a carrier that delays and reorders, the plan's retention, ageing and gate. Question: is a pack that a root in transit names deleted in a schedule where only the *sweeping* PC was away? Yes: C1 or a new safety-table row. No: my sequence in insight 4 is wrong somewhere and C1 falls.

## DO NOT

- Do not relax `missing` for whole packs, now or after complaints about growth. Without a table it is the only thing that keeps `live` trustworthy (insight 1).
- Do not speed the walk up by skipping it when the listing is unchanged. Memoise by oid (insight 7).
- Do not let the acting session's own sighting complete the count, and do not let a clean-up act on ages no Sync has confirmed after an absence.
- Do not offer the move aside for an authenticated root with a rejected body under the words for a damaged file.
- Do not build the two-step delete in S6, and do not rule it out: decide with N2's evidence.
- Do not let the page's closure enable a delete. As a veto it would be allowed, but it is not needed if N1 passes.
- Do not wire automatic object deletes in S7 on synthetic rows alone.

## UNCERTAINTY

- MEGA and dot names: general knowledge that its default exclusions have included names beginning with a dot; not verified here. N2 decides.
- How each client sends a move, and the arrival order inside a burst: unknown; N2.
- Insight 4 is traced from the plan's text and the cited source, not run; N3 decides if disputed. The 24 h of C1 is a suggestion, not a measurement.
- The claim that `damaged-index` and `arriving` carry no soundness rests on `missing` covering every named oid; it holds only together with C5.
- A user-controlled text that is a canonical id inside a Ref-shaped tuple of a parent body would close the gate with no way out. I did not check whether any parent body can hold such data (plugin storage keys and workspace file names are the candidates). Likelihood looks negligible; the Gate 1 reviewer or N1 can settle it.
- Sizes of the changes are estimates. I did not read the Gate 1 report, so overlaps with it are possible.
