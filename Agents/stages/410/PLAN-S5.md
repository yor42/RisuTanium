STATUS: PLAN READY

# Plan r4: #2585, #410 stage S5 (sync folder cases and choices)

Base: origin/main fe7c041d2, no application code changed; its sync, Rust and store2 sources are identical to 34f043794, on which r3 was written. Static source reading, one diagnostic run on the TypeScript fake (r3) and one on the real tip rule (r4), both in Premises. No build, planned test or mutant was run. Every test below is **DESIGNED, NOT DEMONSTRATED**.

## Summary

- One entry, `syncRun`, joins recovery, push and pull. It classifies by one ordered decision table, acts without a question only where nothing unpublished can be lost, and otherwise returns a typed ask. **An answer runs the same path again, its own pull attempt included, and is acted on when that run arrives at the same ask.**
- **Two begins replace a pending in one durable write** (`over` on `push_begin` and `pull_begin`). Two new record commands (`choice_drop`, `held_side`) and five small extensions cover the rest. A general "replace pending" command was weighed and rejected.
- **A restore is recognised by store2's own commit-key stamp** (`replaced`), compared with one `mark` in the record, also when nothing is pending. It replaces three separate tests of r1a. No store2, `.rtb` or `.bin` change.
- A landed pull that carries a superseding choice advances the base and leaves the push of S pending in the same write; S is published before the reload from t's root and the recorded table, with no flush, build or live digest. **This PC's data goes up without a question only when no warning holds**, a first push included.
- MC-16030 needs one new record member, `heldSides`: a store known to be half written stands for the whole copy it should hold until it is whole again, so it can never spread. A store that changed since is asked about (MC-16039 item 1).
- Two PRs (MC-16038): PR 1 = Rust, wrappers, fake, vectors, no caller; PR 2 = three TypeScript commits. Estimate about 12,900 lines, above the sizing range (7,000 to 10,000); basis in Risks.
- Revision after Gate 1 round 3, under the senior-advisor's direction: H1 and E1 to E5 are ADDRESSED. "Finish that sync" now only completes the recorded pull; every ask lists every current sync; what an answer replaces is bound to what its ask shows, with a generated test. No product question is open; two readings are named in "Open items".

## Changes from r3

A minimal delta. Everything not listed here is r3's text, byte for byte.

| Item | Places changed |
|---|---|
| 1. `finish` completes the recorded pull (finding H1) | MC-16031 row of the ruling table; Table R, sentence below it; new effect E5; sweep C, one row; 2a rule "After a pull that broke", step 1; 2b item 2 (two table cells, a new paragraph, the paragraph on a broken `use t` or `finish`) and item 3 (one clause); AC12; S5-FINISH; MS75, MS80 |
| 2. Every ask carries every current tip | "Warnings" (`ownUnreadable`, a new paragraph); 2a interface (`tips`, `own`, `target`, `TipChoice`), "Shown only", new paragraph "What every ask shows", `warnings.ownUnreadable`; S5-ROLLBACK; new S5-ASK-LIST; MS76, MS77; S7 obligation in "Records" |
| 3. S5-I9 and its test | Invariants; `syncCases.ts` in 2a; new paragraph "The choice an answer records"; new S5-SHOWN; MS75, MS76 |
| 4. The fourth question | "The sweep": introduction, two columns in part A, the text and the copy table below it |
| 5. N29 writes no packs for S | Row N29 in "The hard points" and in stage 1; the DS34 to DS38 sentence; S5N-ADVANCES; MS74 |
| 6. A damaged index of an own handed-on pack | One named limit; row G-t in "Records"; one decision row; issue text in "Open items" |
| E1 | D9; the `interrupted` paragraph; comment of `interrupted` in the interface; 2a step 5; 2b item 3, later run, steps 1 and 3; S5-THEIRS2, S5-S-REPAIR; MS79 |
| E2 | S5-I1 |
| E3 | "Records", 5.1.2 step 7 |
| E4 | "Warnings", last paragraph on a first sync; the named limit on a first push |
| E5 | S5-KEEPMINE (iii) |
| `pullPrepare` reports whether it began | 2a, "After a pull that broke" step 1 and the options paragraph; 2b item 2; S5-FINISH (vi); MS78 |
| Bookkeeping | Title, base line, "Summary", this section, stage test and mutant lists, estimates and triggers, named limits, proposed decisions, "Finding dispositions", "Premises", "Open items" |

**Beyond the advisor's text**, found by my own pass and needed for it: the member `own` (an answer can supersede this PC's own last sync while its root is *gone*, which `ownUnreadable` does not say); the member `target` with `settles` (which syncs a recorded choice already decided); and a separate check on `finish` in S5-SHOWN, because S5-I9 alone does not catch H1 once every tip is listed.

## Requirements and scope

**In:** DESIGN sections 5.1, 5.1.1, 5.1.2, 5.2.3 (item 18), 5.3 step 9, 0.6 and 7 (join) as amended by MC-16030 to MC-16037 and MC-16039; items 11, 15, 16, 17, 18 of MC-12979; MC-14972 (a damaged record is replaced by the user's choice); recovery and the own-tip check before a pull (obligation W7 of PLAN-S4a); O-S5-1, O-S5-2, E4; set-up-twice detection; damaged and still-arriving labels; the diff list; the pull that outgrows the record.

**Out:** screens, copy, `en.ts`, locales, the page caller (S7); retention, GC, cleanup, Check and repair (S6); #2798, #2806, #2855; `.bin`, `.rtb`, the store2 format, the store2 commit API; `ci.yml`; protected files.

**What each amended rule means here**

| Ruling | Rule in this plan |
|---|---|
| MC-16030 | Section "Held stores" (commit 2b) |
| MC-16031, with its confirmation | Table R rows R2, R7, R9; ask `restored-pull`; effect E5; `tips` on every ask |
| MC-16032 | Table D row D9; Table T rows T1 and T4; `warnings` on every ask |
| MC-16033 | Table T rows T7b, T9, T10a; ask `own-unreadable` |
| MC-16034 | Effect E1; "After a pull that broke" (2a) |
| MC-16035 | Table T rows T3, T10b, T10c |
| MC-16036 | Ask `empty-publish` (commit 2c) |
| MC-16037 | Effect E2 step 1; effect E3 |
| MC-16039 item 1 | "Held stores" (2b item 4): ask `held-store`, `stores` on every ask |
| MC-16039 item 2 | Effect E1b; asks `restored-pull` and `neutral` |
| MC-16039 item 3 | Effect E3 |
| MC-16039 item 4 | Stop `record-full`, ask `broken-sync` (2a, "Item 18") |

## Approach and stages

### The hard points, settled

**H1. Record transitions.** Pending is created in only two places today, `begin_push` and `begin_pull`. Every atomic transition DESIGN asks for is "create this pending while consuming that one", so both begins gain an `over` member that names the pending being consumed (compare and set). Alternatives:

| Option | States and write shapes | Verdict |
|---|---|---|
| **`over` on the two begins** (chosen) | no new pending shape; pack hand-on, `flushOwed`, cleared table members and stage deletion stay Rust rules, written once | Fewest shapes |
| General `record_replace(expected, next)` | one command, but the page then builds whole records. Pack hand-on, `flushOwed`, "a base is never a verify-failed root" and the pull-member shape rule would move to TypeScript, where the fake would have to re-prove each | Rejected: it trades three branches for an open-ended write |
| One command per case (Keep mine over pull, Theirs over push, resume) | five or more commands that differ in one precondition | Rejected |

| Id | Command | Preconditions, in order | Refusal | Record before | Record after (one durable write) |
|---|---|---|---|---|---|
| N25 | `push_begin {snapId, choice?, over?, held?, mark?}` with `over: {kind:'pull', snapId, phase}`; `phase` is `pending`, `committing` or `landed` | body shape, `over` without `choice` included; newer; pending is that pull in that phase | `bad-request`; `newer`; `order` | `pending:{kind:'pull', snapId:T, packs:P, ...}` | `pending:{kind:'push', snapId:N, packs:P, startedAt, choice}`, `flushOwed:true`, `heldSides` = `held` when given; `pending.mark` = `mark` when given; stage T is deleted after the write |
| N25 without `over` | as today | as today: a pull pending is `pull-pending` | unchanged | unchanged | unchanged, plus `heldSides` and `pending.mark` when given |
| N26 | `pull_begin {snapId, target, pre, choice?, over?, held?}` with `over` a pull as above, or `{kind:'push', snapId}` | body shape; newer; pending matches `over`; for a push, its root is not in the view unless verify-failed | `bad-request`; `newer`; `order`; `order` | a pull pending T, or a push pending S with or without `choice` | a fresh pull pending for `snapId` with the prior packs and `choice`; `flushOwed:true` when a pull was replaced; `heldSides` when given; when the replaced push had a `choice` and the record has no `mark`, that push's `pending.mark` becomes it. The old stage is deleted after the write **only if its snapId differs** |
| N26 without `over` | as today | as today (`pull-pending`, `needs-choice`, `order`) | unchanged | unchanged | unchanged plus `choice` |
| N27 | `choice_drop` | newer/damaged/io; a push pending with a `choice` | as today; `order` | `pending:{kind:'push', snapId, packs, choice}` | the same without `choice`; `pending.mark` becomes the record's `mark` when it has none |
| N28 | `pull_landed {mark?}` | as N18; `mark` is a token | as N18; `bad-request` | `committing:true, landed:false` | `landed:true`; the top-level `mark` = `mark`, removed when none is given. A pull already landed writes nothing |
| N29 | `pull_advance` (same wire body) | as N21; `choice.snapId`, when not null, is an id that is neither the new base nor verify-failed | as N21; `internal` | landed pull T with `choice:{..., snapId:S}` | `base` = T; `pending:{kind:'push', snapId:S, packs:[], startedAt, choice}`: S writes a root only, so the packs the pull had inherited end here, as with every landed pull (DESIGN 5.1.2 step 7). With no `choice` or a null `choice.snapId`: `pending:null` as today. In both cases `flushOwed` clears and every `heldSides` entry whose id is a `side` in `replacing` is removed |
| N30 | `held_side {id, entry}`; `entry` is `{target, at}` or null; `at` is an oid, `unreadable` or null | newer/damaged/io; a record exists; no pull pending | as today; `order`; `order` | `heldSides` any | that one entry set or removed; removing an absent entry writes nothing |
| N31 | `over:'damaged'` on N25 (with `choice`) and N26 | the record is damaged (not newer, not unreadable) | `newer`; `io`; `order` when it is not damaged | an unparsable file | the bytes are first copied to `sync-base-<folder>-damaged-<n>.json` (exclusive create, first free `n`, flushed); then a fresh record (no base) with the new pending replaces the file. A failed copy is `io` and changes nothing |

Further extensions: `base` gains an optional `supersedes` (at most 256 ids, an empty list is written as an absent member), stored by `push_advance` from the verified root and by `pull_advance` from a new optional `supersedes` of the `pull_committing` body, and `push_advance` copies `pending.mark`, when present, into the top-level `mark` (N32); `view` answers `firstSeen` beside `sightings` for roots and indexes, and `markerCopies` (a count) (N33); `pull_flush` is allowed while `heldSides` is not empty, not only under a pull pending (N34); `hash_assets` is allowed in phase `Failed` (N35); `base_read` answers `heldSides` and `mark` when present.

**N35: allowed, not a stop.** A failed verify leaves the machine in `Failed`, and three paths build again in the same run: T1 or T4 after D8, the resume of D9 after D8, and the repair before S2. The hash pass reads assets and writes nothing, and the next begin (or repair) resets the machine, so there is nothing for the phase to protect. A stop instead would end the first Sync after a failed check with `order` on every PC that has a literal-named asset, which AC24 forbids.

`choice` stays opaque to Rust except `choice.snapId` at N29. `push_begin` over a push pending with a `choice` stays as it is.

**H2. Restore detection.** Every tree-replacing write in store2 (`.rtb` and `.bin` import, an in-app restore point, a recovery install, and the pull's own commit) stamps the commit key's `replaced` field with its own `seq` and random `epoch`; ordinary saves carry the stamp unchanged. That is the durable marker P1 asks for. `replacedStamp` is already exported. The page reads it through one helper:

`storeMarkOf(read) -> { mark, stampSeq, seq }`: `mark` is `none` without a stamp, otherwise the first 32 hex digits of SHA-256 over the stamp text; `stampSeq` is null without a stamp, and `NaN` counts as unreadable.

**Two tests, and no others.**

| Test | Used when | Compared with | Answer |
|---|---|---|---|
| the recorded mark | nothing is pending; a landed pull; a push pending with a `choice` | the record's `mark`; for the push, its own `pending.mark` | `same` when equal, otherwise `replaced` |
| the pull window | a pull that has not landed | `pre.baseSeq` (already recorded at the decision) | `same` when `seq >= baseSeq` and (`stampSeq` null or `<= baseSeq`); `replaced` when `stampSeq > baseSeq`; `unsure` when `seq < baseSeq` or the stamp has no number |

The second test must stay: while a pull is committing, its own commit may already have moved the stamp, and no value recorded before the commit can name that stamp.

A pull's own commit has `seq` `baseSeq+1` (ordinary) or `baseSeq+2` (bulk: a marker write, then the final one), because any save in between is refused as `saved`. So the five situations separate as: landed = stamp in that window and the target's manifest; landed plus edits = the same stamp, another manifest; restore to pre-pull content = `replaced` with the pre manifest; restore to other content = `replaced`; restore while not committing = `stampSeq > baseSeq`. One pair cannot be told apart while the record says `committing` and not `landed`: "landed, then edited" and "never landed, restored as the very first store write". Row R8 asks in that window and says a restore is possible.

**What `mark` means.** The stamp of the last tree-replacing write that this PC's sync has accounted for: its own landing, or data that a push has published. It is top-level, not inside `base`: a landed pull accounts for its own stamp before the base advances, a join has no base yet, and a landed pull that another effect replaces never becomes the base at all. Inside `base`, that pull's own commit would then be reported as a restore.

**Every write of `base`, and its mark.** Each value is recorded before the effect it describes (P1), so a restore made after the reading always leaves another stamp in the store than in the record.

| Step | Value recorded | Read when | A restore made after that |
|---|---|---|---|
| `push_begin` (plain or choice) | `pending.mark` | before the classification's build; compared again after the build that is published | is not in the push. After the advance the store's stamp is not `mark`: the next Sync names it |
| push advance in the same run | `mark` = `pending.mark` | - (copied) | the same |
| adoption of a root after a crash (D8) | the same copy | - | the same: Table T, later in the adopting run, names it |
| `pull_landed` in the run of the commit | the stamp of the key this pull's own commit wrote (`outcome.value`) | from the commit's result, not from the store | R9 before the base advance, the next Sync after it |
| `pull_landed` in a later run (R6) | the stamp of the very read that R6 judged | that read | the same |
| pull advance | nothing: `mark` already is the landing's | - | the same |
| S after a landed pull | nothing: S's pending has no mark, and its advance leaves `mark` as it is | - | is named by the classification after S. S names t's tree, that is the store as it landed; recording the stamp of the day would account for a restore nobody was asked about |
| a replaced damaged record | the new record has no `mark`; its first advance or landing sets it, by the rows above | as above | as above |
| own-tip repair | nothing: it changes the base's table only | - | - |

A run reads the mark before it builds and judges. `publishAs` reads it again after each of its builds, a rebuild included, and before that build's begin; when it is not the one the question or the row was judged on, the run stops `moved` and writes no root (2a). So data that was replaced at any moment between the classification and the end of the build is never published under an older decision.

**After the question.** *Publish* (or Keep mine) records the present stamp as `pending.mark`, and the advance makes it `mark`: the next Sync does not ask again, and neither does a resume after a crash. If the choice turns out invalid and is dropped, `mark` did not move (a record without one takes the choice's own, N27), so a restore is still named; that is right, because nothing was published. *Cancel* writes nothing: every later Sync asks again until the person answers or this PC has nothing to publish. That is right too: item 11 of MC-12979 asks before the restored data is published, and it still has not been.

**A restore that leaves this PC equal to its base does not ask while nothing is pending.** Nothing would be published, and a pull discards nothing that is not in the folder. `mark` stays old, so the first Sync after a later edit asks once and names the restore. That is true ("since the last sync"), it happens once, and avoiding it would need one more record command. Over a plain push that is still pending something would be published, so row T4 asks at once.

**A record without `mark`** (written by S3 to S4b code; no released build has the sync folder). With nothing pending, `restoreSignal` (S3) stays as the fallback. It sees a restore that mints new unit keys (`.rtb`) and misses one that keeps some: a `.bin` import over overlapping content, and an in-app restore point. For a landed pull, `same` is `stampSeq` `baseSeq+1` or `baseSeq+2`, otherwise `replaced`. Both end at the record's first landing or push advance under S5.

**Fewer rules.** r1a had four tests with three recorded values: `pre.baseSeq`, `landedMark`, `choice.mark`, and `restoreSignal` with none. Now there are two tests, one member at the top level and one in a pending push.

**H3. Base advance, S, reload.** N29 does both record changes in one write. `landedPhase` gets one hook between `pullAdvance` and `finishLanded`; the hook publishes S; whatever it answers, `finishLanded` runs. The same function publishes S in a later run. S uses `base.state` (equal to the recorded `baseStateAfter`) and the table bytes just written.

**H4. W2 `absent`.** `landedPhase` keeps its rule. Keep mine uses its own reading of the same answers: only `failed` stops. An item the user deleted is not published, so there is nothing to make durable.

**H5. MC-16030 and MC-16039 item 1.** The rules are in 2b item 4. In short: a half-written store has an entry `{target, at}` in the record. Builds, `base.state` and roots take it at `target`, so L stays false for it and every other PC receives the whole value. A run that did not pull ends by writing the store back. If its value is neither `at` nor `target`, the person is asked.

*Smaller than r1.* Removed: the rewrite from the stage before Keep mine (r1 (a)), with its own reload rule; the sentinel as the normal form, with its place in `permanent.unreadableSides`; the special case in `baseStateAfterOf`; the crash mark written before each retry; the retry before Table T, which made an ask able to write; and the empty push that followed every successful retry in r1 (the state moved from the sentinel to the real value).

*Why the rest is needed.*
- **The record member.** Once Keep mine consumes the landed pull, nothing else says that the store is half written: `base.state` is a digest and cannot be taken apart, and the base root names only the copy it should hold. Without `at`, the next push publishes the half store, or a write-back overwrites what a restore or a plugin wrote.
- **`held` in both begins.** The begin deletes the only other evidence (`sideStarted`), so both must be one write; a crash between two writes would let the half store spread.
- **N30** removes or changes an entry when no begin follows: after a write-back, and for an answer to the store question alone. **The release in N29** is the same for a pull: without it the store the pull just wrote would look changed. **N34** lets the vector tree reach the disk before its entry goes.
- **The write-back.** MC-16030 and MC-16039 item 1 both promise it. Leaving it to the next pull would never heal the PC that publishes last.

**H6. Publish with no local change.** `publishAs` never consults the `unchanged` test. Only the ordinary push of row T4 does, with today's test: the state equals `base.state` **and no push is pending**. A plain push that is still pending is pushed again also when nothing changed, because its root may be in the folder and verify-failed, and only a new root supersedes it.

**H7. Order of checks.** Tables D, R and T below. First matching row wins; each has one outcome.

**H8. Asks and answers.** One result shape, one answer shape, in the interface section of commit 2a. An answer is matched at the end of the path that gave the ask: the answering run classifies, pulls and asks as any run does, and acts when its own ask is the same one. For that to hold on unchanged facts, **an ask is formed only from facts read after the run's last write**. What an earlier run *did* (`interrupted`, a pull that broke) is shown and never compared.

**H9. A begin over a pending.** Which pending a begin meets is never left to the effect: one function, `overOf`, reads it from the record (2a). At Table T the record can hold: nothing; a plain push whose root is absent or verify-failed; a push with a choice that D9 kept for its warning. Under Table R it holds the pull. A pull that broke in this run has been dropped before any ask of Table T.

### Table D: the run, in order

| Row | Condition | Outcome |
|---|---|---|
| D1 | this page holds a landed pull | stop `restart`, before the busy entry, the flush and the session. This also covers every answer that needs a build |
| D2 | the session does not open | `unlock`, or the stop the error maps to |
| D3 | `base_read` throws `newer` or `io` | stop with that code; `newer` closes with discard |
| D4 | the view is newer (root, index, envelope or root body) | stop `newer`, discard |
| D5 | `markerCopies > 0` | stop `set-up-twice`, discard; nothing else runs |
| D6 | the record is damaged | ask `join` with `recordDamaged`; tips as found, also when there are none. Every effect passes `over:'damaged'` |
| D7 | a pull is pending | Table R |
| D8 | a push is pending, its root is in the view and is not verify-failed | verify and adopt it (`recover`, `push_verify`, `push_advance`), read record and view again, continue at D9. A failed verify leaves it `verify-failed` and continues at D9 in the same run (N35) |
| D9 | a push is pending with a `choice` | `theirs`, valid: repair t in the folder, publish S. Published: read again, continue at D10. **Failed: the run ends, `superseding: 'pending'`** (E4). `theirs`, invalid, or t cannot be completed from here: `choice_drop`, continue at D10 without a notice. `mine`: the current store mark is not `pending.mark`, or the base table is missing or damaged (with a base set) and the choice did not note it: keep the pending, continue at D10 with that warning; otherwise valid, resume and end; otherwise `choice_drop`, continue at D10 with `interrupted`. A changed held store does not stop the resume: the root names its whole copy and the next Sync asks |
| D10 | anything else | Table T |

`recover` runs once right after D6 on every run (it also removes stale tables, temps and stages), so D8 only acts on its answer. D8 to D10 repeat at most once: after an adoption or after S.

**A choice that D9 kept for its warning stays in the record until an effect replaces it**, in that effect's one write (H9). A run that ends in an ask, a stop, `declined`, `moved` or `unchanged` leaves it as it is. It can never be resumed silently by accident: a stamp is random, so a mark that differs once differs for good, and a table that reappears makes the recorded choice valid again, which is the person's own decision. No plain push meets it: it always comes with a warning, and a warning makes the publish an ask (T1, T4).

A `theirs` push choice needs no restore test: S publishes only t's tree, never this PC's data, and the classification after S names the restore (S leaves `mark` as it is) before anything of this PC's goes up.

### Table R: a pull is pending

`r` is the H2 answer. `t` is the pending target. "Ok" means an ok root in this view that is not verify-failed.

| Row | Phase | Condition | Outcome |
|---|---|---|---|
| R1 | not committing | `r = unsure` | `pull_drop`; continue at D10 with `interrupted` |
| R2 | not committing | `r = replaced` | ask `restored-pull`; the pending stays |
| R3 | not committing | `same`, local state = `pre.state`, every held store at its `pre.sides` value, t ok, and the choice is valid (no choice: t is still the only tip) | begin the same pull again with `over` and the same choice, then commit. When it breaks: "After a pull that broke" (2a) |
| R4 | not committing | `same`, anything else | `pull_drop`; continue at D10 with `interrupted` |
| R5 | committing | `same` | not landed: `pull_uncommit`, then R1 to R4 |
| R6 | committing | `replaced` or `unsure`, local manifest = `target.manifestOid`, and `stampSeq <= baseSeq+2` | `commitDurable`; durable: `pull_landed` with the mark of the read this row judged, then R9 to R12. Not durable: stop `unconfirmed` |
| R7 | committing | `replaced` and `stampSeq > baseSeq+2` | ask `restored-pull`; the pending stays |
| R8 | committing | anything else | `unsure` with local manifest = `pre.manifestOid`: `pull_uncommit`, then R1. Otherwise ask `neutral`, `restorePossible` true when `replaced` |
| R9 | landed | `replaced` | ask `restored-pull`; the pending stays |
| R10 | landed | `same`, every replacing item is at its pre or target value (the started side and hash-named assets excepted) | finish from the stage |
| R11 | landed | `same`, some item is neither | ask `mixed` naming the items |
| R12 | landed | R10 failed; R11 is tested again first, because a failed write can leave an item at neither value; then an item has `failed >= 2` | ask `worn`: Keep mine / Cancel |

The asks `restored-pull` and `neutral` offer "finish that sync" while t is ok and did not break in this run, else one "Use" per current tip (E1b), always with Keep mine and Cancel. Finishing completes that pull and nothing else (E5).

### Table T: tips

**Own verify-failed roots are removed before anything here is judged**, whatever their state: they are no root for T1, T2 and T9, they are never listed in `unreadable`, and what they name does not hide a tip. This is `view.kept`, the rule `tips.ts` and Rust already use. `base` from the record. `own` is the state of the base root in the view: ok, damaged (which includes still arriving) or absent. Tips are the ok roots that no ok root names. For a tip t: `above` = base in `t.lineage`; `chose` = base in `t.supersedes`; `older` = t in `base.lineage` or `base.supersedes`; otherwise `unlinked`. `dirty` = L, or a held store changed since (2b item 4).

| Row | base | Tips | Outcome |
|---|---|---|---|
| T1 | none | no root at all (own verify-failed ones do not count) | **a warning: ask `publish`: Publish / Cancel.** Else a changed held store: ask `held-store`. Else first push, no question, which supersedes the failed ones |
| T2 | none | none, but damaged roots | ask `join` with no tips and `unreadable` |
| T3 | none | one or more | ask `join`, one "Use" per tip |
| T4 | set | exactly base | not L and no plain push pending: own-tip repair, `unchanged`. L, or a plain push pending: **a warning: ask `publish`**; else push. A changed held store without a warning, L or not: ask `held-store` first |
| T5 | set | one, `above` | not dirty: own-tip repair when own is ok, then pull. Dirty: ask `diverged` |
| T6 | set | one, `chose` | as T5 with notice `superseded`; ask heading `superseded` |
| T7a | set | one, `older`; own absent | ask `rollback`: Publish / Cancel. Never a pull |
| T7b | set | one, `older`; own damaged | ask `own-unreadable`: Publish / Cancel |
| T8a | set | one, `unlinked`; own absent | not dirty: pull with notice `unlinked`. Dirty: ask `unlinked` |
| T8b | set | one, `unlinked`; own damaged | ask `competing` with `ownUnreadable` |
| T9 | set | none | ask `own-unreadable`: Publish / Cancel |
| T10a | set | two or more, all `older`; own damaged | ask `own-unreadable`: Publish / Cancel |
| T10b | set | two or more, all `older`; own absent | ask `rolled-back`: one "Use" per tip, labelled older, plus Keep mine / Cancel |
| T10c | set | two or more, otherwise | ask `competing`; each tip carries its relation; `ownUnreadable` when own is damaged and no tip is `above` |

The combination "one `older` tip with own ok" cannot occur, and the classifier treats it as an internal stop: a tip in this PC's past cannot name a root made after it. One `unlinked` tip with own ok can occur, once the tip's `lineage` or `supersedes`, capped at 256 ids each, no longer names base: the root that names base need not be the tip. It behaves as T8a, with the own-tip repair before the automatic pull as in T5 (amended at Gate 2 of commit 2a). In T5 and T6 a damaged own root does not matter: a tip descends from or replaced it.

Row T7a differs from DESIGN C5 in one case: a single tip that base itself once superseded. DESIGN would pull it silently because it shares no lineage; it is older, so MC-12979 item 16 applies. This is what `base.supersedes` is for.

### Warnings

A **warning** is a fact about this PC's data or record that the next run computes again. There are four, and every ask carries them:
- `restored`: `yes` when H2 says `replaced` or D9 kept the choice for it; `possible` from R8;
- `table`: the base table is missing or damaged;
- `recordDamaged` (D6); `ownUnreadable` (T8b, T10c, and by the same test, own damaged and no tip `above`, on `restored-pull` and `neutral`).

`restored` and `table` are judged only when this PC has something to publish: L, no base, or a push still pending with a choice that D9 kept or without one. **Rule: with any warning, no run publishes this PC's data without an answer.** A warning joins the ask the tables give; where they would push, the ask is `publish`. It never opens a second dialog.

`interrupted` ("the last sync was interrupted before it changed anything") is a notice, not a warning. It says what this run did, so the next one cannot know it; it turns nothing into an ask. It is set when the run drops a pull that had not landed or a `mine` choice, never when it drops a `theirs` push choice: that pull has landed and replaced this PC's data, so the sentence would be false.

With no base, no `mark` and no choice in the record a first sync into an empty folder does not ask (DESIGN C1). A first push that was killed does hold a `pending.mark`; the plan does not compare it, because the folder is empty and nothing is superseded.

Every ask also carries `stores`: the held stores that changed since, so that MC-16039 item 1 is answered in the same dialog. Only when no other ask arises is it a question of its own (`held-store`).

Every ask also shows what an answer would replace: every current tip (`tips`), the state of this PC's own last sync (`own`), and on the four asks of Table R the interrupted sync (`target`). `options.use` is the part of `tips` that may be picked.

### The effects

**E1, Theirs(t).** Choice `{kind:'theirs', kept:t, snapId, supersedes:X, tipsAtChoice, noted:[]}`. `over` as H9 says, also when the pending is a push whose Publish choice D9 kept. `snapId` is a fresh S, and X is not empty, when there are two or more tips, when this PC's own root is damaged and t does not name it, or when E1b makes a gone target a loser; otherwise `snapId` is null and X is empty (DESIGN 5.1: one tip needs no superseding root). X is rule (b') over the other tips **and over this PC's own base** when base is neither t nor named by t, so a base root that comes back is not a tip again. When t breaks (`missing`, `damaged` or `record-full`): "After a pull that broke" (2a) returns the full list with t marked `broken` (MC-16034).

**E1a, fast-forward pull (T5, T6, T8a, not dirty).** No choice; `over` as H9 says. When it breaks, the same rule returns ask `broken-sync`: Keep mine / Cancel (ruled for `record-full`: MC-16039 item 4), or `diverged` when the pull had already added a file that a chat here names.

**E1b, Theirs(t) when the interrupted sync T has left the folder** (MC-16039 item 2). "Left" means T is not an ok root now, or this run found its files missing or damaged. E1, with `over: {kind:'pull', snapId:T, phase}` in whatever phase the record is, and with these rules:
- **T is a loser** when t names it in neither `lineage` nor `supersedes`: its id, and its recorded `lineage` and `supersedes` once the pull had reached `committing`. Before that only the id is known, and it is enough: an ancestor of T that is still a head is itself a current tip. T alone is enough for S to exist, since T may arrive again and would then compete with t.
- **The ids of T's own recorded choice are losers too**, but they alone do not make an S. Ids of L' never enter X, so t may have lost to T before.
- **Nothing of T's plan is reused.** The new pull lists, hashes and classifies against what this PC holds now. An asset or inlay that already holds T's value is `equal` or `replacing` with that value as `preOid`. One that t does not carry stays as it is and is recorded in `pre.omitted` when t names it as left out. A side that T left half written is held, so it is `replacing`; if t leaves it out it stays held. `baseSeq` and `pre.state` are today's. `flushOwed` makes the new pull flush the `equal` files that T wrote.
- A tip may be this PC's own last sync; it is offered like any other, with relation `own`.

**E2, Mine and Publish.** In order:
1. Over a landed pull: the held entries are worked out with the answer's store decisions (2b item 4; nothing is written yet), then every file of `pending.replacing` is flushed. A `failed` answer stops `flush-failed` naming the refs, before any record write and any folder write (MC-16037). Over a committing or landed pull, `commitDurable` must also be true, else stop `unconfirmed`.
2. Build from this PC's stores.
3. `push_begin` with choice `{kind:'mine', kept, snapId, supersedes:X, tipsAtChoice, noted}` and the mark the question was judged on, plus `over` and `held` when they apply. `kept` is base when the base root is ok in this view, otherwise null. `noted` lists the warnings `restored` and `table` the ask showed.
4. Packs, table, root, verify, advance as an ordinary push. `parent` is base (null without one).
5. The write-back of held stores, as at the end of every run that did not pull.

Losers for X: every current tip that is not base; for a pull pending being replaced, also its target with the recorded lineage; plus the ids of the choice being replaced.

**E3, "Use <device>'s" on `mixed`.** Finish from the local stage: `landedPhase` over the named and the unwritten items, with each inlay expected at the value it has now. The folder is not read, whether or not the root is still there. This is ruled: MC-16039 item 3, which amends DESIGN 5.3 step 9 ("re-runs the pull").

**E4, publish S.** Root S = t's root body with a new `snapId`, `parent:t`, `lineage:[t, ...t.lineage]`, `supersedes` as below, this PC's device and times. `push_begin(S, choice)` without a mark (H2), `push_prepare(table, base.state)`, root, verify over t's closure, advance. A verify-failed S is replaced by S2 with the same choice and `snapId:S2`. A failure, in the landing run or later, leaves the choice recorded and is reported as `superseding: 'pending'`; a later run then ends there, because every table row after it would ask or push over a decision that still stands. **A later run repairs first**: base is t, so own-tip repair puts back what the folder lacks of t. The pull asked the folder only for what this PC lacked, while S is verified over all of t; without the repair S could fail at every Sync and nothing of this PC would ever go up. What neither the folder nor this PC holds leaves t incomplete for good: the choice is dropped and Table T asks.

**E5, `finish` on `restored-pull` and `neutral`** (MC-16031). It completes the pull that is recorded and decides nothing else. One `pull_begin` for the same target T, `over` that pull, with `held` and one of two choices:
- **The pending has a choice:** that choice, unchanged, its `snapId` and X included. S then supersedes what the person was shown when they made it. A tip outside X stays a tip.
- **It has none:** `{kind:'theirs', kept:T, snapId:null, supersedes:[], tipsAtChoice, noted:[]}`. No S follows, and nothing is superseded.

The rules of E1 never apply here: not two or more tips, not a damaged own root, not a gone target. After the landing the base is T. Every tip outside a recorded X is as it was, one that continued T included, and the next Sync pulls it or asks about it.

*A crash before the commit* leaves this pull, not committing. R3 finishes it while its choice is valid: with the empty choice while T is the only tip, with a recorded one while every tip is T or in X. With another tip present R4 drops it, and Table T asks with the full list and `interrupted`. That is wanted: nothing was replaced, and the person sees the sync that arrived.

**`supersedes` of any new root**, first 256 of: this PC's `verifyFailed` ids (Rust requires all of them); X; the parent's inherited ids (from its root, or from `base.supersedes` when that root is not readable). X is built by rule (b'): per loser its own id, then its lineage newest first, then its `supersedes`, taking one id per loser in turn, never an id of the new root's lineage.

**Choice validity.** Every current tip is in X, is `kept`, or is in the new root's lineage; and `kept`, when not null, is ok in this view.

### The sweep

Four questions, asked of the whole plan: does the run of an answer arrive at the same ask when nothing changed; can a warning reach a publish that asks nothing; what does a crash between two durable writes leave; **does an answer decide about anything its ask does not show**. What the sweep found beyond G1 to G3 is marked **(new)**, and by the fourth question **(r4)**.

**A. Every ask, every answer: 16 of 16.** Common to all: `key` holds the case, base, tips, store mark, warnings and `stores`; an ask writes nothing, so the next run starts from the record the ask was formed from. A new ask comes back when one of these facts changed; `use`, `finish` and a `synced` decision also need the same state and held values. The last two columns answer the fourth question. Left out of them because it holds for each: `use` and `finish` discard this PC's own changes (`dirty`, `diff`, `warnings`), and `mine` publishes this PC's data. "Other tips" means every current tip except the one used, or except the base for `mine`.

| Ask (row) | Answers | How the answering run arrives there again | Other result on changed facts | Test | What each answer decides | Where the ask shows it |
|---|---|---|---|---|---|---|
| `publish` (T1, T4) | mine | D9 keeps the same choice again (marks differ for good), or the tables read the same `mark` and table | equal to its base again, nothing plain pending: `unchanged` | S5-ANSWER (h), S5-BIN, S5-CHOICE-RESTORE | `mine`: supersedes the ids of a kept choice it replaces, else nothing | `tips` (none, or this PC's base); those ids were shown when that choice was made |
| `join` (D6, T2, T3) | use, mine | tables only. A damaged record stays damaged until a begin replaces it. **(new)** After a `use` that broke behind its begin the record is readable, so the ask is formed again without `recordDamaged`, as the next run sees it | the last root left: T1 | S5-ANSWER (a), (f), S5-JOIN | `use`: supersedes the other tips. `mine`: every tip. A damaged root is superseded by neither | `tips`; `unreadable` |
| `diverged`, `superseded`, `unlinked` (T5, T6, T8a dirty) | use, mine | tables only, no pull attempt while dirty | - | S5-ANSWER (e), (f), S5-STALE | `use`: supersedes nothing. `mine`: the one tip | `tips` |
| `rollback`, `own-unreadable` (T7a, T7b, T9, T10a) | mine | tables only | own root readable again: T4 or T5 | S5-ANSWER (d), (i) | `mine`: the older tips, if any; all are this PC's own history | **(r4)** `tips`: in r3 the ask named none, so item 16's device and time were missing |
| `rolled-back`, `competing` (T10b, T8b, T10c) | use, mine | tables only; which tip broke is display | - | S5-ANSWER (b), (i) | `use`: the other tips, and this PC's own last sync where t does not name it. `mine`: the other tips | `tips`; **(r4)** `own`: r3 said it for a damaged root only, not for one that is gone |
| `broken-sync` (T5, T6, T8a not dirty) | mine | the run pulls again, breaks at the same place, forms the same ask. **(new)** A pull that breaks behind its begin may have written files that chats here already name; this PC then counts as changed, so the first run already asks `diverged` | the pull succeeds: `pulled` | S5-KEEPMINE, S5-ANSWER (c) | `mine`: the broken tip | `tips`, `broken` |
| `restored-pull` (R2, R7, R9) | finish, use, mine | record and mark only; R6 records the landing before it asks. **(new)** After `finish` found the target incomplete the ask offers `use`; the answering run alone would offer `finish`. The offer is outside `key`, and a `use` of a current tip is accepted | - | S5-ANSWER (g), S5-GONE-USE | `finish`: nothing, or what the recorded choice names (E5); **(r4)** r3 superseded the other tips, finding H1. `use`: the other tips, the interrupted sync where t does not name it, the ids of its choice, this PC's own last sync as above. `mine`: the other tips, the interrupted sync, the ids of its choice | **(r4)** `target`, with `settles` for the recorded choice; `tips`; `own` |
| `neutral` (R8) | finish, use, mine | record and manifest only | - | S5-ANSWER (j), S5-NEUTRAL | as `restored-pull` | **(r4)** as `restored-pull` |
| `mixed` (R11) | use, mine | item values only, nothing written | items at a known value again: R10 | S5-ANSWER (j), S5-MIXED | `use`: overwrites the named and the unwritten items; a recorded choice's S follows. `mine`: as `restored-pull` | `items`; **(r4)** `target` with `settles`, `tips` |
| `worn` (R12) | mine | R10 tries the write once more, fails, and `failed` is already 2 or more. **(new)** R11 is tested again after the failure, as the next run would do first | the write succeeds: `pulled` | S5-ANSWER (j) | `mine`: as `restored-pull` | `items`; **(r4)** `target`, `tips` |
| `empty-publish` (2c) | mine with `confirmedEmpty` | it carries the fingerprint of the `join` ask | - | S5-EMPTY | `mine`: every tip | `tips`, `counts` |
| `held-store` (T1, T4) | stores | record, stores and folder only | - | S5-ANSWER (k), S5-HELD-ANSWER | `stores`: which copy of each named store stays; no sync is superseded | `stores` |

What the fourth question found, all closed here: H1 itself; the four asks of Table R and the two single-older-sync asks named no tip although `mine` supersedes them; `use` supersedes this PC's own last sync also when its root has left the folder (T10b, T10c, and `use` over a gone target), which no member said; and a `finish` over a recorded choice settles the syncs that choice names, so "the others stay as they are" would be false for exactly those (`settles`). An own root that is ok but no tip needs no word: another root in the folder already names it.

**The ruled copy from the ask alone: all 16 checked, two facts missing (below).** S7 must be able to write each dialog from `SyncAsk` without another read of the folder.

| Ask | What the ruled copy names | Members |
|---|---|---|
| `publish` | a restore, or that the data may have been replaced (items 11, 15) | `warnings.restored`, `warnings.table` |
| `join` | one choice per sync with device and time (MC-16035); the interrupted note | `tips`, `options.use`, `interrupted`, `warnings` |
| `diverged` | the device; differing characters and chats (item 9) | `tips`, `diff` |
| `superseded`, `unlinked` | "<device> chose its data over this PC's last sync"; "did not connect" (C5) | `case`, `tips` |
| `rollback` | the older sync's device and time (item 16) | **(r4)** `tips` |
| `own-unreadable` | the last sync cannot be read and may still be arriving (MC-16033) | `case`, `own`, `unreadable` |
| `rolled-back`, `competing` | each sync, older ones labelled (MC-16035); own last sync unreadable or gone | `tips`, `warnings.ownUnreadable`, **(r4)** `own` |
| `broken-sync` | device, time, missing or damaged, number of files (5.2.3, MC-16039 item 4) | `broken` |
| `restored-pull` | the restore, the unfinished sync, every other current sync (MC-16031) | `case`, **(r4)** `target`, `tips` |
| `neutral` | "The last sync from <device> may not have finished"; a possible restore (5.3 step 9) | **(r4)** `target`; `warnings.restored`, `tips` |
| `mixed` | that device; the items that changed (5.3 step 9) | **(r4)** `target`; `items`, `tips` |
| `worn` | what cannot be written (G-s) | `items`, **(r4)** `target`, `tips` |
| `empty-publish` | characters and chats of the folder's sync (MC-16036) | `counts`, `tips` |
| `held-store` | the store; which copies can be had (MC-16039 item 1) | `stores` |

Two facts are not in the ask. "Recommended when this PC is empty" on `join` (DESIGN 7) S7 reads from the page's own data. And when the root of the interrupted sync has left the folder or cannot be read, nothing on this PC holds its device and time (the record keeps only its id), so `target.device` is null: a named limit, and S7 needs wording without the name.

**B. Every place that publishes without a question.**

| Place | What goes up | Warnings that can reach it | Then | Test |
|---|---|---|---|---|
| T1 | this PC's data | `restored` (a kept choice, or a `mark` left by a landing or a replaced choice); `table` cannot, there is no base | ask `publish` | S5-CHOICE-RESTORE |
| T4 with L | this PC's data | `restored`, `table` | ask `publish` | S5-BIN, S5-MAYBE |
| T4 without L over a plain push pending **(new)** | content equal to the base; but the advance would move `mark` past a restore nobody was told of | `restored`, `table` | ask `publish` | S5-MARK (h) |
| D9, resume of `mine` | this PC's data | `restored`; `table` unless noted | choice kept, the tables ask | S5-CHOICE-RESTORE, S5-CHOICE-TABLE |
| After an answer to `held-store` | this PC's data | none: with a warning the ask would have been `publish`. T4 judges again all the same | ask `publish` | S5-HELD-ANSWER |
| D8, adoption | nothing: the root is already in the folder | a later restore | named by Table T in the same run | S5-MARK (a) |
| S (landing run, D9) | t's tree | none matters | a restore is named by the run after S | S5-MARK2 (a) |
| Own-tip repair | objects the base root already names, by their hash | none matters | no root is written | S5-REPAIR |

Pulls without a question (T5, T6, T8a, R3, R10) publish nothing and run only where this PC equals its base, or its `pre.state`.

**C. A crash between two durable writes on those paths.**

| First write | Second | A crash between leaves | Next run |
|---|---|---|---|
| begin of a push without a question | root | a plain push pending | T1 or T4 again. A restore since then is named wherever the record has a base or a `mark` (named limit: a first push that never got out) |
| begin of an answered push | root | the choice with the mark it was answered on | D9 resumes; a restore since then is named |
| root | advance | the root in the folder | D8 adopts it, then the tables |
| a failed verify's record | the next begin | the root in `verifyFailed` | the same row as without the crash |
| `choice_drop` | the effect | a plain push pending. Only an invalid choice is dropped, never one with a warning | the same ask without the notice. **(new)** The record keeps the choice's mark if it had none, so a later restore is still named |
| begin of a `use` over a kept Publish choice | `pull_drop` after it broke | first a pull pending, then nothing | R3 or R4, then the tables. **(new)** The mark was handed on, so T1 and `join` still name the restore |
| `pull_drop` | the ask, or the begin of Keep mine | nothing pending | T5 pulls again, or the same ask |
| `pull_uncommit` | R1 to R4 | a pull not committing | the same rows |
| `pull_landed` (R6) | an ask or R10 | a landed pull with its mark | R9 to R12 |
| begin of `finish` over the older pull | its commit | that pull, not committing, with E5's choice | R3 finishes it; **(r4)** with another tip present R4 drops it and the tables ask with the full list. The record's `mark` did not move, so a restore is still named |
| pull advance with S pending | S's root | D9 | S; **(new)** repaired first, or dropped when t cannot be completed |
| repair of t | begin of S | new packs no record names | the repair finds them in the folder |
| copy of a damaged record | the fresh record | one more aside copy | D6 again |
| `held_side` of one store | that of the next | the first decided, the second not | asked about the second only |

---

### STAGE 1 (PR 1): the native half

*This section stands alone. You are writing record commands that nothing calls yet.*

**Goal.** Extend the device's base record and its commands so that each later user choice is one durable write. Files: `src-tauri/src/sync_folder/{base,push,pull,view,session,stage}.rs` with their `tests_*.rs`, `src-tauri/src/lib.rs` (two new commands), `src/ts/drive/sync/{syncNative,baseRecord,syncSession}.ts`, the fake `src/ts/drive/sync/tests/syncNativeFake.ts`, and `syncVectors.json` with its producers in `tests_vectors.rs` and `syncVectors.test.ts`.

**Background.** The record is `sync-base-<folderId>.json` in the app's local data directory, read and written whole through `BaseStore`. It holds `base` (the root this PC last agreed with), at most one `pending` (`kind` `push` or `pull`), `verifyFailed`, view state, and `flushOwed`. A pull pending goes `committing` false, then true, then `landed`. All structs refuse unknown members except a push pending's `rest`. A record written before this change must read the same, and re-serialise to the same bytes, because every new member is optional and skipped when absent.

**New record members** (all optional, skipped when absent):
- `heldSides`: top level, a map side id to `{target, at}`. `target` is an oid token; `at` is an oid token, the word `unreadable`, or null ("not known"). Rust gives `at` no meaning. At most 64 entries; ids follow `side_id_valid`. An empty map is written as absent.
- `base.supersedes`: at most 256 snap ids; an empty list is written as absent, so a record whose root superseded nothing keeps its bytes.
- `mark`: top level, a token: the store stamp the page last accounted for. Rust gives it no meaning.
- `pending.mark`: a token, push pendings only (a pull pending that carries it is not valid); what `push_advance` copies into `mark`.
- `pending.supersedes`: at most 256 snap ids, pull pendings only, an empty list absent; what `pull_advance` copies into `base.supersedes`.

**Commands.** Implement N25 to N35 exactly as this table says. "Body shape" failures are `bad-request` and are checked before the record is looked at, as the existing commands do. Every refusal writes nothing and deletes nothing.

| Id | Behaviour |
|---|---|
| N25 | `push_begin(token, snapId, choice?, over?, held?, mark?)`. `mark` is a token (else `bad-request`) and is stored as `pending.mark`; a begin without one stores none, whatever the replaced push held. `over` is `{kind:'pull', snapId, phase}` with `phase` one of `pending`, `committing`, `landed`; or the string `damaged`. Order: the body, `over` without `choice` included (`bad-request`); a newer record or view (`newer`, session stops writes); an unreadable record (`io`); a damaged record without `over:'damaged'` (`base-damaged`); then, for a pull `over`, the pending must be a pull with that `snapId` in exactly that phase, else `order`. One write: the push pending with the pull's packs, `flushOwed: true`, `heldSides` replaced by `held` when given. Then the replaced pull's stage directory goes (a failed delete is left for the next cleanup). Without `over`, behaviour is today's: any pull pending is `pull-pending` |
| N26 | `pull_begin` body gains `choice?`, `over?`, `held?`. `over` is a pull as above, `{kind:'push', snapId}`, or `damaged`. A push `over` whose root is in the view and is not in `verifyFailed` is `order`. One write: the new pull pending with the prior packs and `choice`; `flushOwed: true` when a pull was replaced; `heldSides` when given; the top-level `mark` = the replaced push's `pending.mark` when that push had a `choice` and the record has no `mark` (a pull that breaks and is dropped must not take the only reference to a restore with it). **The stage of the replaced pull is deleted only when its `snapId` differs from the new one**, and only after the write: with the same id the old stage stays usable until the new pending names it |
| N27 | `choice_drop(token)`: a push pending with a `choice` loses only `choice`, and its `pending.mark` becomes the top-level `mark` when the record has none. Otherwise `order` |
| N28 | `pull_landed(token, mark?)`: as today, and in the same write sets the top-level `mark` to `mark`, or removes it when none is given (the old value no longer describes a store that this pull has replaced). Already landed: `ok`, nothing written, the stored mark kept |
| N29 | `pull_advance`: wire body unchanged. After today's checks: when `pending.choice` is an object whose `snapId` is a string, it must parse as an id, differ from the new base's id and not be in `verifyFailed`, else `internal`. Then `base` is the landed target (with `pending.supersedes`), and `pending` is `{kind:'push', snapId, packs: [], startedAt (the pull's), choice}` with no table members and no `baseState`. With no `choice`, or `choice.snapId` null or absent: `pending` is null as today. Any other `choice` shape is `internal`. In both cases `flushOwed` clears, and `heldSides` loses each id that a `side` entry of `replacing` names. `mark` is left as it is, and the push pending gets none. Table file first, one record write, old table removed, stage removed: the order of today |
| N30 | `held_side(token, id, entry)`, `entry` an object or null: sets or removes one entry. No record or a pull pending: `order`. A record without a base is fine: a Keep mine on a join has none yet |
| N31 | `over:'damaged'` on N25 and N26: allowed only when the record exists, was read and does not parse (state `Damaged`); a record in any other state is `order`. The file is copied **whole, whatever its size** (a record over the 8 MiB read cap is `Damaged` too, so the bytes the reader took are not enough) to `sync-base-<folderId>-damaged-<n>.json` with an exclusive create at the first free `n` and flushed; then `BaseFile::fresh` with the new pending replaces the record. A newer record stays `newer`, an unreadable one `io`: neither is ever replaced |
| N32 | `pull_committing` body gains `supersedes?` (at most 256 ids, else `bad-request`); `pull_uncommit` clears it. `push_advance` stores the verified root's `supersedes` in `base` (first 256), and copies `pending.mark` into the top-level `mark` in the same write; without a `pending.mark` it leaves `mark` as it is. An empty `supersedes` is stored as an absent member, in both places |
| N33 | `view`: `RootReply` and `ProblemReply` gain `firstSeen` (ms, null when not in `seen`); `ViewReply` gains `markerCopies`, the number of stray copies of the marker in the folder's top level |
| N34 | `pull_flush`: also allowed when no pull is pending and `heldSides` is not empty |
| N35 | `hash_assets`: also allowed in phase `Failed`, and leaves the phase as it is. Every other row of the phase table stays. The comment on `next_phase` ("Failed answers only `Begin`") is corrected: `RepairBegin` was already allowed there |

`base_read` prints its summary by hand: add `heldSides` and `mark` when present; `base` and `pending` carry their new members through serde. `cleanup_tables` must not touch a `-damaged-<n>.json` file, and the capability deny globs already cover the name (`sync-base-*`): change no capability file.

**TypeScript wrappers.** `SyncSessionNative.pushBegin(token, snapId, choice?, over?, held?, mark?)`; `PullBeginBody` gains `choice`, `over`, `held` (encoded only when defined); `choiceDrop(token)`; `pullLanded(token, mark?)`; `PullCommitting.supersedes?`; `heldSide(token, id, entry)`; `ViewReply.markerCopies`, `firstSeen` on roots and problems. `COMMANDS` in `syncSession.ts` gains the two names. `baseRecord.ts` parses the new members with the same bounds as Rust and answers `damaged` for a malformed one; `BaseSummary.heldSides` is an empty map when absent, `BaseInfoSummary.supersedes` an empty list, `BaseSummary.mark` and `PendingSummary.mark` null. `pullBeginRefusal(read, view, over?)` and a new `pushBeginRefusal(read, view, {choice, over})` classify in Rust's order; the fake uses both, so the page and the fake share one classifier that the vectors bind.

**Seam table.** A row of a later commit may rely on nothing that is not here or in N1 to N24.

| Seam | Rust row | Shared vector | Fake extension it binds |
|---|---|---|---|
| N25 per phase, per mismatch, without `choice` | S5N-OVERPUSH | `rust.s5.decisions` DS24 to DS30 | `pushBegin` with `over`, stage delete, `flushOwed` |
| N26 over a pull (same id, other id), over a push (absent root, verify-failed root, present root) | S5N-OVERPULL | DS24 to DS33 | `pullBegin` with `over`, `choice`, kept stage |
| N27 | S5N-CHOICEDROP | DS31, DS32 | `choiceDrop` |
| N25 to N28, N32: `pending.mark` stored; `mark` set by a landing, removed by one without a mark, kept on repeat, copied by an advance, left by an advance without one, taken from a replaced or dropped choice only when the record has none | S5N-MARK | DS31, DS32, DS34, DS46, DS47 | `pushBegin`, `pullBegin`, `choiceDrop`, `pullLanded`, `pushAdvance` |
| N29 with `snapId`, null, absent, malformed; held release | S5N-ADVANCES | DS34 to DS38 | `pullAdvance` |
| N30, each refusal | S5N-HELD | DS39, DS40 | `heldSide` |
| N31 damaged, newer, unreadable, missing | S5N-DAMAGED | DS12 (extended), DS41 | `over: 'damaged'`, the aside copy as a list |
| N32 | S5N-SUPERSEDES | DS34, reply `baseRead` | `base.supersedes` |
| N33 | S5N-VIEW | `rust.s5.replies.view` | sightings, `firstSeen`, damaged indexes, `markerCopies` (none exist in the fake today) |
| N34 | S5N-HELD | `rust.s5.replies.flush` | the relaxed precondition |
| N35: hash in phase `Failed` ok; in `Prepared`, `Published`, `Verified` `order` | S5N-PHASE | DS48 | `hashAssets`: **new** phase check, today it checks none |
| `push_publish_root` refuses a root that does not supersede every verify-failed id, or names another folder or snapId | exists | `rust.s5.decisions` DS42, DS43 | **new**: today the fake accepts any body |
| `push_begin` preconditions 2 and 4 (no `choice`) | exists | DS44, DS45 | **new**: today the fake begins |
| bodies of N25, N26, N28, N30, N32 built by the page | S5N-BODIES | `ts.s5.bodies` | none |

`DS24` to `DS48` are built like `rust.s4a.decisions`: real records made by the real commands over real sealed roots, the answer, the record bytes after, the stage directories after. DS24 to DS26 are a not-committing, committing and landed pull; DS27 to DS30 their mismatches; DS31 to DS33 a push with `choice` whose root is absent, verify-failed, present (each over a record without a `mark`; DS32 once more over one with a `mark`); DS34 to DS38 the landed pull, which had inherited packs, with each `choice` shape (no after-state names a pack); DS39 and DS40 held entries; DS41 a damaged record over an empty folder; DS42 to DS45 as named; DS46 and DS47 a push advance with and without `pending.mark` over a record that has a `mark`; DS48 `hash_assets` of a literal asset after a failed verify and between publish and verify. Every existing S3 to S4b vector stays byte-identical (`frozen` included).

**Your tests:** every row of "Required tests / PR 1"; mutants MS1 to MS10, MS53, MS68, MS69, MS72 and MS74. The dispatch carries those rows with this section. Fixtures come from the real writers: real records, real sealed or encoded roots, restores made by the real importer or `restorePoint` where the row says so and else by a real commit with `label: 'import'`; never a hand-written stamp or record. Each mutant is applied alone and must turn its named row red by an assertion, not by an import or setup error.

**Commit order inside the PR:** 1a Rust with its rows and the `rust.s5` producer; 1b wrappers, classifiers, fake, `ts.s5` producer and the consumers. One Gate 2 over both.

**Do not:** add a caller, change `pullRecovery.ts`, `pullCommit.ts`, `syncPull.ts` or `syncPush.ts` beyond compile fixes, or edit a capability file. Code comments state invariants, never repository line numbers or history.

---

### STAGE 2a (PR 2, commit 1): classification, asks, Publish and Keep mine

*This section stands alone. The native commands it names exist (PR 1).*

**Goal.** `syncRun` runs every case that ends in a push, an ordinary pull or a question. A pull pending is handed to today's `pullRecover`; commit 2b replaces that.

**New files.** `src/ts/drive/sync/syncCases.ts` (pure: tips, relations, Tables D-choice and T, rule (b'), choice validity, warnings, what an ask shows, the choice an answer records); `src/ts/drive/sync/syncAsk.ts` (types, fingerprint, parser of `choice`); `src/ts/drive/sync/syncRun.ts` (the run). Changed: `syncPush.ts`, `syncPull.ts`, and in `pullCommit.ts` one call: `pullLanded` gets the mark of the commit's own result.

**Interface (S7 builds screens on it; add no copy and no `en.ts` key).**

```ts
interface SyncRunInput {
    slots; session; password; slotOptions?          // as PushInput
    deps: SyncDeps                                  // PullDeps
    answer?: SyncAnswer
}
type SyncResult =
    | { kind: 'unlock', result }
    | { kind: 'stopped', stop: SyncStop }           // code, plus device, createdAt, count, refs, items as today
    | { kind: 'declined' }                          // low space
    | { kind: 'ask', ask: SyncAsk }
    | { kind: 'done', did: SyncDid }
interface SyncDid {
    action: 'unchanged' | 'pushed' | 'pulled' | 'resolved'   // resolved: a choice was finished
    resumed: boolean                                // "finished the interrupted sync"
    notice: null | { kind: 'superseded' | 'unlinked' | 'interrupted', device: string | null }
    omitted: RootBody['omitted']['counts']          // of the root the run ended on (I24)
    omittedUnits: readonly OmittedItem[] | null     // a pull's; null = cannot be listed
    superseding: null | 'published' | 'pending'
    held: readonly { id: string, state: 'restored' | 'broken' | 'changed' }[]
    repair: RepairReport | null
}
/** Facts about this PC the next run computes again; all are in `key`, and any of them turns a publish without a question into `publish`. */
interface SyncWarnings { restored: null | 'yes' | 'possible', table: boolean, recordDamaged: boolean, ownUnreadable: boolean }
interface SyncAsk {
    case: 'publish' | 'join' | 'diverged' | 'superseded' | 'unlinked' | 'rollback' | 'rolled-back' | 'own-unreadable'
        | 'competing' | 'broken-sync' | 'restored-pull' | 'neutral' | 'mixed' | 'worn' | 'empty-publish' | 'held-store'
    options: { use: readonly TipChoice[], finish: string | null, mine: boolean }   // Cancel is always there and the default; `use` is the part of `tips` that may be picked
    tips: readonly TipChoice[]                      // every current tip, on every ask
    own: null | 'ok' | 'damaged' | 'absent'         // the root of this PC's last sync in this view; null without a base
    target: null | {                                // restored-pull, neutral, mixed, worn: the interrupted sync (commit 2b)
        snapId: string, device: string | null, createdAt: number | null   // null when its root is not an ok root of this view
        settles: readonly string[]                  // the current tips its recorded choice supersedes; [] without one
    }
    warnings: SyncWarnings
    interrupted: boolean                            // this run dropped a pull that had not landed, or a `mine` choice; a notice, never compared
    dirty: boolean
    items: readonly PullItem[]                      // mixed, worn
    stores: readonly StoreChoice[]                  // commit 2b; [] until then
    broken: null | { snapId, code, detail?, device, createdAt, count }   // shown, never compared
    unreadable: readonly { snapId, sightings, firstSeen, arriving: boolean }[]
    diff: SyncDiff | null                           // commit 2c; null until then
    counts: null                                    // commit 2c
    fingerprint: { key: string, state: string | null, held: Readonly<Record<string, string>> }   // held: {} until 2b
}
/** A half-written store that changed since. `synced` false: the whole copy can no longer be had, so only this PC's is offered. */
interface StoreChoice { id: string, synced: boolean }
type StoreAnswer = Readonly<Record<string, 'mine' | 'synced'>>   // a named store without an entry stays undecided
/** `newer`: descends from this PC's base or replaced it; `own`: the base itself; `separate`: unlinked, or no base. */
interface TipChoice { snapId; device; createdAt; relation: 'newer' | 'older' | 'own' | 'separate'; broken: null | PullStop['code'] }
type SyncAnswer = { fingerprint } & (
    | { act: 'use', snapId: string } | { act: 'finish' }
    | { act: 'mine', stores?: StoreAnswer, confirmedEmpty?: true }
    | { act: 'stores', stores: StoreAnswer })       // held-store only
```

Cancel is not an answer: the page simply does not call again, so nothing is written.

**How an answer is used.** The run goes row by row exactly as without an answer, its own pull attempt included, up to the ask it would return. Then:
- same `fingerprint.key`: it acts on the answer;
- another key: it returns the new ask;
- no ask, because the run pulled, pushed, finished something or found nothing to do: that is the result, and the answer is void.

There is no check before the run and no list of what an earlier run found. A sync that was broken is pulled again: it breaks again and the answer acts, or it has become whole and is taken. That costs one repeated walk of its tree, and nothing is replaced before it.

The act must be possible on the facts of this run: `use` names a current tip, `finish` needs its target to be an ok root. Otherwise the run returns its own ask.

`key` is the canonical JSON of the members below and of nothing else.

| Member | Computed from |
|---|---|
| the case | the tables. For the second confirm of commit 2c it is `join`: that ask hands back the fingerprint of the ask it follows |
| the base id; the sorted tip ids | record and view |
| for `restored-pull`, `neutral`, `mixed`, `worn`: the pending pull's id and phase | the record, as it stands when the ask is returned |
| the current store mark | the commit key |
| the four warnings | the record, the mark, the table's state, the view |
| `stores` (ids and `synced`) | the record, the stores, the folder and the stage |

Shown only, never in `key`: `interrupted`; which sync broke and why (`broken`); whether `finish` or `use` is offered; of `tips` all but the ids; `own`; the device, time and `settles` of `target`; the pending of a case not named above; `dirty`; `unreadable`, `arriving`, `items`, `diff`, `counts`. An edit can still change the case (`broken-sync` becomes `diverged`) or bring a warning up for the first time; then the new ask comes back, because it says something the person has not read.

**What every ask shows.** `tips` lists every current tip of `view.kept`, whatever the case and whatever may be picked, the base included; it has the same ids as `key`, so a sync that appears while the question is open brings the new ask. `own` is the state `own` of Table T. Both are filled here for all asks, those of step 3 below included. `target` is null until commit 2b. S7 names from them what an answer replaces; a boolean would not let it.

For `use` and `finish` the local state digest (`fingerprint.state`) must match too: these discard this PC's changes, and the person saw the list for that state. `mine` does not compare it (later edits are included). `fingerprint.held` belongs to commit 2b.

An answer is acted on once. What it starts ends in its result, a stop, or the ask of "After a pull that broke"; the run never goes on to push or pull something else. (One exception, 2b: the answer to `held-store` settles the store, and Table T then runs.)

**After a pull that broke.** One rule for every pull of this run, asked for or not, that stops `missing`, `damaged` or `record-full` (all of them come before `pull_committing`):
1. When the record holds a pull that this run began or resumed: `pullDrop`. A pull that broke before its begin leaves the record alone, an older pending included. Whether it began is what `pullPrepare` reports (`began` on its `stopped` result), never read off the pending's id: the pull of a `finish` (2b) has the id of the older pending it would replace.
2. Read record, view and mark again, and build again.
3. Run the tables again with that sync noted as broken in this run. The note has two effects and lives only as long as the run: T5, T6 and T8a return `broken-sync` instead of pulling it, and (2b) `restored-pull` and `neutral` offer `use` in place of `finish`. It also fills `broken`.
4. Return the ask this gives, or act on the answer that waits for this very ask (only after a pull nobody asked for). When the tables now ask nothing: stop `moved`; the next Sync does what they say.

Step 2 is needed. A pull writes the files this PC lacks before it can find a broken one behind its begin, and a chat here may already name one of them: then `build.state` is no longer `base.state` although nobody edited anything, and the next run would classify `diverged`, not `broken-sync`. A begin over a damaged record likewise leaves a readable one. An ask formed from the facts before the pull would be refused at its first answer.

The drop is made here, by `syncRun`. `pullRun`, `pullPrepare` and `pullCommitRun` keep their pending after a stop, as their tests say. The session's discard at the close (a `key` stop, `newer`) follows the run's last result, not an attempt an answer went on from.

**The run.** `withBusy('sync')`, `deps.flush()`, `withSyncSession`, then the rows below, first match wins. (The page check of D1 comes before all three.)

1. D1 a landed page: `restart`. D3 `base_read` newer or io. D4 `view.newer`: `newer` with discard. D5 `reply.markerCopies > 0`: `set-up-twice` with discard.
2. D6 a damaged record: ask `join`, `warnings.recordDamaged`, one `use` per tip, `mine` true. Every begin of the answer passes `over: 'damaged'`.
3. `recover()` once. D7 a pull pending: call `pullRecover` as it is today and map its results. `dropped` goes on to 5 with `interrupted`; a broken stop goes through "After a pull that broke". Its asks `neutral` and `mixed` are returned with `use: []`, `finish: null`, `mine: false`, and any answer to them stops `internal`: no begin may meet that pull before commit 2b, which replaces this row.
4. D8 a push pending whose root is present: `recoverPending` as today, then read record and view again. After a failed verify the run goes on in the same session; the build's `hashAssets` is allowed there (N35).
5. D9 a push pending with a `choice`. Parse it (`{kind, kept, snapId, supersedes, tipsAtChoice, noted}`; a value that does not parse is invalid). `theirs` belongs to commit 2b: until then treat it as invalid, without `interrupted`. For `mine`: if `pending.mark` is not the current store mark (or is absent), add warning `restored: 'yes'` and keep the pending; if a base is set, its table is `missing` or `damaged` and `noted` has no `table`, add warning `table` and keep it (an interrupted join has no base, and its table state `none` is no warning); else if valid, resume: `publishAs` with the recorded X and `noted` and the current mark, result `resolved`, `resumed: true`; else `choiceDrop` and `interrupted`. A kept pending is changed by nothing but the begin of an effect: a run that ends in an ask, a stop, `declined` or `unchanged` leaves it.
6. Table T (given in full below), with L from `buildLocal`.

**Store mark.** `storeMarkOf(await deps.backend.readCommit())`: classify with `classifyCommitRead`, take `replacedStamp(key)`; `mark` is `none` or the first 32 hex digits of SHA-256 of the stamp's text; `stampSeq` is the stamp's numeric `seq` or null; `seq` is the key's. Every tree-replacing write in store2 sets that stamp and ordinary saves keep it. The run reads it before the build it classifies on; that one value goes into `key`, the warnings and `plan.mark`.
- **Restored** (`restoredSince`, one function): with a `mark` in the record, base or no base, the current mark is another one; without, over a base (a record from before S5), `restoreSignal` fires over the build; without both, no. Table T's `restored` warning uses it; D9 compares `pending.mark` in the same way. **`restoreSignal` alone is not enough:** a `.bin` import reuses the unit keys of equal content, and an in-app restore point brings old keys back, so the table still has hits.
- **The mark of a push is the one the run was judged on**, read before every build of the run, and `publishAs` compares it again after each build (below). Rust copies it into the record at the advance, also when a later run adopts the root. Never give `pushBegin` a mark read at the begin: a restore in between would then count as published.
- **`pullLanded` gets the mark of the commit's own result** (`outcome.value`), so after a pull this PC's own commit is not taken for a restore.
- A restore that leaves the state equal to `base.state` with nothing pending gives no warning and no ask; the record's `mark` stays, and the first Sync after an edit asks.

**Which begin passes `over`.** `overOf(record, begin)` is the only place that decides it, for every begin of this commit and of 2b. Read the record again just before the call.

| The record | `pushBegin` | `pullBegin` |
|---|---|---|
| nothing pending | none | none |
| a push pending, with or without a `choice` | none: as today, the begin replaces it. A begin without a choice over a kept `choice` cannot occur (a kept choice always brings a warning, and that makes the publish an ask); if it is ever asked for, stop `internal` before the call | **`{kind: 'push', snapId}`**, for the answered pull and for the pull without a question. Without it both Rust and `pullBeginRefusal` answer `needs-choice` over a kept choice, every time |
| a pull pending | `{kind: 'pull', snapId, phase}` (commit 2b) | the same (commit 2b) |
| damaged | `'damaged'` | `'damaged'` |

**Table T.** Everything below reads **`view.kept`**, the roots without this PC's own verify-failed ones, whatever their state: such a root is no root for T1, T2 and T9, is not listed in `unreadable`, and does not hide a tip by naming it. `own` = the base root's state (ok, damaged, absent). Tips = ok roots minus every id some ok root names in `lineage` or `supersedes`. For a tip: `above` = base in its `lineage`; `chose` = base in its `supersedes`; `older` = it is in `base.lineage` or `base.supersedes`; else `unlinked`. `dirty` = `build.state !== base.state`.

| Row | base | Tips | Outcome |
|---|---|---|---|
| T1 | none | no root at all (`view.kept` is empty) | a warning (`restored`, from D9's kept choice or the record's `mark`): ask `publish`, `use: []`, `mine: true`. No warning: `publishAs` first push, no question; it supersedes the failed roots |
| T2 | none | none, damaged roots exist | ask `join`, `use: []`, `unreadable` filled |
| T3 | none | one or more | ask `join` |
| T4 | set | exactly base | not dirty and no plain push pending: `repairOwnTip`, `unchanged`. Dirty, or a plain push pending: no warning, push, as today; a warning, ask `publish`, `use: []`, `mine: true` |
| T5 | set | one, `above` | not dirty: `repairOwnTip` when own is ok, then pull. Dirty: ask `diverged` |
| T6 | set | one, `chose` | as T5, notice and case `superseded` |
| T7a | set | one, `older`, own absent | ask `rollback`, `use: []` |
| T7b | set | one, `older`, own damaged | ask `own-unreadable`, `use: []` |
| T8a | set | one, `unlinked`, own absent | not dirty: pull, notice `unlinked`. Dirty: ask `unlinked` |
| T8b | set | one, `unlinked`, own damaged | ask `competing`, `warnings.ownUnreadable` |
| T9 | set | none | ask `own-unreadable`, `use: []` |
| T10a | set | two or more, all `older`, own damaged | ask `own-unreadable`, `use: []` |
| T10b | set | two or more, all `older`, own absent | ask `rolled-back`, each tip `older` |
| T10c | set | two or more, otherwise | ask `competing`; `ownUnreadable` when own is damaged and no tip is `above` |

An `older` single tip with own ok is an `internal` stop; an `unlinked` one behaves as with an absent own root (amended at Gate 2 of commit 2a). The base root itself, when it is one of several tips, is listed with relation `own`. Until commit 2b, an answer `use` on a case other than `diverged`, `superseded` and `unlinked` stops `internal`. That is a rule of the run; the pure functions already cover it.

`warnings.restored` is `yes` when `restoredSince` says so or D9 kept a choice for it, and `warnings.table` is set when the base table is missing or damaged. `warnings.ownUnreadable` follows one test wherever it is given: own is damaged and no tip is `above`. Both are judged only when this PC has something to publish: dirty, no base, or a push still pending after D8 and D9. **With any warning no row publishes without an answer:** T1 and T4 are the only rows that would, and both ask `publish`. `mine` on it is the ordinary `mine` below: one begin with a choice, over whatever push is pending; X holds the ids of a choice it replaces; on T1 `kept` and `parent` are null. `unreadable[].arriving` is true until a damaged root was first seen at least 7 days ago and in at least 2 runs. A damaged root is never a tip.

**`publishAs(run, common, plan)`** in `syncPush.ts`: today's `publishBuild`, generalised. `plan = {kind:'plain', mark?}` keeps every byte of today's push in the folder; `syncRun` gives the `mark`, `pushSnapshot` gives none (no mark is recorded or compared, and its record stays as it was). `plan = {kind:'choice', choice, mark, over, held, parent, supersedes}` passes `choice`, `over`, `held` and `mark` to `pushBegin`, takes the parent and `supersedes` from the plan, and never returns `unchanged`.
- **`over` is consumed by the first successful `pushBegin`.** The build loop may start again after a leaf did not seal (`RebuildSignal`); the second `pushBegin` then runs over a push pending and must pass no `over` (it would be refused `order`) and the same `choice` with the new `snapId`.
- **`plan.mark` is the mark the question or the row was judged on.** After each build of the loop, and before that build's `pushBegin`, `storeMarkOf` is read once more; another value stops `moved`. One reading there covers a restore between the classification and the build and one during the build. In the first build nothing is written; in a rebuild the pending of the first begin stays (with its choice and the old mark), no root is written, and the next run asks through D9 or T4. So `pending.mark` is always `plan.mark`.
- `parent` = the base id, or null without a base. The parent root's entries are carried only when that root is ok in the view.
- `supersedes` = first 256 distinct ids of `[...verifyFailed, ...X, ...inherited]`; `inherited` from the parent root, or `base.supersedes` when that root is not readable.
- Losers for X: every tip that is not base, plus every id of a `choice` being replaced.

**Rule (b')** (`supersedingSet(losers, ownLineage)`): with L' = the new root's lineage and its own id, each loser gives the list `[id, ...lineage (newest first), ...supersedes]` without ids of L'. Take one id from each loser in turn until all lists are empty or 256 ids are taken.

**Choice validity** (`choiceValid`): every current tip is in `supersedes`, equals `kept`, or is in the new root's lineage (`kept` and the base lineage); and `kept`, when not null, is an ok root. For Mine, `kept` is recorded as the base id only when the base root is ok at that moment, else null, so a rollback or unreadable-root Publish does not turn invalid by its own cause.

**The choice an answer records** (`choiceFor(facts, answer)` in `syncCases.ts`) is the only place that builds a choice, its losers and X. It is pure over the record, the roots of `view.kept`, the case and the broken note, and is written here for all 16 asks, the pull pending of commit 2b included. The members `tips`, `own` and `target` come from the same facts. Two rules bind it (S5-I9):
- Every loser is one of: a tip in the ask's `tips`; the pending pull's target; an id of the recorded choice that is replaced or completed; this PC's own base, where `own` is `damaged` or `absent`, or where another ok root already names it. X adds only the losers' own lineage and `supersedes`.
- `finish` records the pending's choice unchanged, or without one a choice with a null `snapId` and an empty X. The first rule alone does not give this: with every tip listed, a `finish` that supersedes them would satisfy it.

**Item 18, and a pull too large for the record (ruled: MC-16039 item 4).** A pull of T5, T6 or T8a that breaks becomes ask `broken-sync` with `use: []`, `mine: true`, by the rule above, whatever the reason: files missing, no copy that opens, authentic bytes that are not what the format says, a key this PC cannot hold, or a record too small. Mine then begins with nothing pending, and X names the broken tip and its lineage. `record-full` is a new stop: before the low-space question and `pull_begin`, the JSON size of `pre` plus, for each replacing item, its entry and 20 bytes for the `failed` counter that a recovery may add to it after the landing (`,"failed":` and up to ten digits) must stay under 7,864,320 bytes (the record cap is 8 MiB; the 512 KiB left are for the rest of the record: lineage, choice, held stores, view state), else stop with the count and write nothing. The ask gives that count (`broken.count`).

**A pull with a person's answer (`use`) on `diverged`, `superseded`, `unlinked`.** `pullPrepare` gains `began` on its `stopped` result and an options object `{choice, over, held}` passed to `pull_begin`; choice `{kind:'theirs', kept:t, snapId:null, supersedes:[], tipsAtChoice, noted:[]}`. `over` comes from `overOf`: a Publish choice that D9 kept is still pending here when the PC was restored after it. The pull without a question passes `over` in the same way (a restore that leaves this PC equal to its base meets T5 with that choice still pending). When t breaks, the rule above returns the ask with that tip's `broken` set.

**Every pull names the state it was decided for.** `pullPrepare` builds this PC's state again, so an edit saved after the classification would otherwise be replaced although nobody was asked. Its options gain `expect: {state, held}`: for a pull without a question `state` is `base.state`, for an answered one the ask's `fingerprint.state`; `held` is empty until commit 2b. When the build of step 1.5 has another state, the pull stops `saved` before its first write. (A save after that build is already refused at the hold.)

**Status by outcome.** Each non-ok status has its own arm and test; "ok" is never the default branch.

| Source | Status | Outcome |
|---|---|---|
| `readBase` | `missing` | base null |
| | `damaged` | D6 |
| | throws `newer`, `io`, other | stop of that code; `newer` discards |
| view | `newer` | stop `newer`, discard |
| | root `damaged` | never a tip; `own` or `unreadable` |
| `classifyCommitRead` | `absent`, `damaged` | stop `store-damaged` |
| | `too-new` | stop `newer`, discard |
| table | `missing`, `damaged` | warning `table`, judged as said above |
| | table format newer | stop `newer`, discard |
| pull stop | `missing`, `damaged` (all three details), `record-full` | "After a pull that broke" |
| | `newer` | stop, discard |
| | `saved`, `changed`, `busy`, `moved`, `unstable`, `guard-declined`, `refused`, `io`, `store-damaged`, `unconfirmed`, `flush-failed`, `replace-failed`, `internal`, `session-gone`, `order` | stop unchanged; never an ask |
| push | `verify-failed` | stop; the choice stays recorded |
| | `declined` | `declined`; nothing recorded |
| | `not-fast-forward`, `needs-choice` | stop `internal` (the tables, the warnings rule and `overOf` decide these first) |
| | `folder-changed` | stop `folder-changed`: it comes from opening the session, before any table (row D2, DESIGN G-b) (amended at Gate 2 of commit 2a) |
| | the mark after a build is not `plan.mark` | stop `moved`: no begin for that build, no root |
| `pullPrepare` | `needs-choice`, `pull-pending` | stop `internal` (`overOf` names every pending) |

`pushSnapshot` and `pullRun` keep their behaviour and tests.

**Your tests:** every row of "Required tests / PR 2, commit 2a"; mutants MS11 to MS23, MS40, MS42, MS54 to MS60, MS62 to MS64, MS66, MS70, MS76, the S5-SHOWN half of MS75, the 2a half of MS24, and the DESIGN mutants listed for S5-TIPS, S5-KEEPMINE, S5-ROLLBACK, S5-UNLINKED, S5-LIN256, S5-DAMAGED, S5-VALID. The dispatch carries those rows with this section, and part A of "The sweep". Fixtures come from the real writers: real records, real sealed or encoded roots, restores made by the real importer or `restorePoint` where the row says so and else by a real commit with `label: 'import'`; never a hand-written stamp or record. Each mutant is applied alone and must turn its named row red by an assertion, not by an import or setup error.

---

### STAGE 2b (PR 2, commit 2): unfinished pulls, Theirs over several tips, held stores

*This section stands alone. `syncRun`, `syncCases.ts`, `syncAsk.ts`, `publishAs`, the `pullPrepare` options (`choice`, `over`, `held`, `expect`) and the rules "How an answer is used" and "After a pull that broke" exist from commit 2a and hold here unchanged.*

**Goal.** A pull that did not finish, a restore made meanwhile, "Use <device>'s" when several syncs compete, and a store that was only half written. Files: `pullRecovery.ts` (rewritten to the table below), `pullCommit.ts`, `syncRun.ts`, `syncPush.ts`, new `syncSupersede.ts` (S) and `heldSides.ts`.

**1. Unfinished pulls.** `pullRecover` becomes a function that classifies first and acts second. Inputs: the record, the view, the store mark (`storeMarkOf`: `mark`, `stampSeq`, `seq` of the commit key), `choiceValid`. Let `B = pre.baseSeq`. "Target ok" means an ok root of `view.kept`. `r` for a pull that is not landed: `unsure` when `seq < B` or the stamp has no numeric `seq`; `replaced` when `stampSeq > B`; else `same`. For a landed pull: `same` when the record's `mark` equals the current mark, or, in a record without `mark`, when `stampSeq` is `B+1` or `B+2`; else `replaced`.

| Row | Phase | Condition | Outcome |
|---|---|---|---|
| R1 | not committing | `unsure` | `pullDrop`; classify with `interrupted` |
| R2 | not committing | `replaced` | ask `restored-pull`; pending kept |
| R3 | not committing | `same`, local state = `pre.state`, every held store at its `pre.sides` value, target ok, choice valid (no choice: target is the only tip) | `pullPrepare` again with `over: {kind:'pull', snapId, phase:'pending'}`, the same `choice`, `expect: {state: pre.state, held: those values}`; then the commit run. When it breaks, before its begin or after: the 2a rule (the pull was resumed, so it is dropped) |
| R4 | not committing | `same`, otherwise | `pullDrop`; classify with `interrupted` |
| R5 | committing | `same` | `pullUncommit`; then R1 to R4 |
| R6 | committing | not `same`, local manifest = target manifest, `stampSeq <= B+2` | `commitDurable(undefined)`; true: `pullLanded(mark)` with the mark of the read this row judged, then R9 to R12; false: stop `unconfirmed` |
| R7 | committing | `replaced`, `stampSeq > B+2` | ask `restored-pull` |
| R8 | committing | otherwise | `unsure` and local manifest = pre manifest: `pullUncommit`, then R1. Else ask `neutral`, `warnings.restored: 'possible'` when `replaced` |
| R9 | landed | `replaced` | ask `restored-pull` |
| R10 | landed | `same`, each replacing item is at `preOid` or `targetOid` | finish from the stage (today's code) |
| R11 | landed | `same`, some item is neither | ask `mixed`, items named |
| R12 | landed | R10 failed (`replace-failed` or `io`): test R11 again over the items, a failed write can leave one at neither value; else some item has `failed >= 2` | ask `mixed`; else ask `worn`, `mine` only; else the stop, as today |

R3 replaces the drop-then-begin pair: a crash between the two used to lose the pending and its choice. The held-store condition is needed because the state takes a held store at its whole copy: a restore or plugin write to that store alone does not move it. The started side and hash-named assets stay exempt from the per-item check in R10 and R11 as today. In the first run, `pullLanded` already gets the mark of the commit's own result (2a); `pullCommitting` also passes `supersedes` of the target root.

**2. Answers on an unfinished pull.** The answering run reaches the same row again, because these rows ask before they write. `worn` is the exception: R10 comes first, so **`mine` on `worn` first tries the write once more**. If it succeeds, the pull is finished and the answer is void; if it fails, the ask is `worn` again and Keep mine acts. `phase` is the record's phase at the answer. Every begin here, and every `use` of item 3, takes `over` from `overOf` (2a): the pull over a pull pending, `{kind:'push', snapId}` over a Publish choice that was kept for its warning.

| Ask | `finish` / `use` | `mine` |
|---|---|---|
| `restored-pull` | target usable: `finish`, no `use`. `pullPrepare(target)` with `over`, the choice described below, `expect` from the ask, `held` (item 4). Target gone: no `finish`, `use` per current tip (below) | Keep mine |
| `neutral` | the same | Keep mine, after `commitDurable` answers true (else stop `unconfirmed`). The same holds for every ask over a committing or landed pull, as E2 says (settled during commit 2b, C17) |
| `mixed` | `use` always offered (ruled: MC-16039 item 3): `landedPhase` over the named items plus the unwritten ones, `expectOf` = each item's value now, `countFailures: true`; the folder is not read | Keep mine |
| `worn` | not offered | Keep mine |

**`finish` completes the recorded pull and nothing else** (MC-16031). One write replaces the old pending by
`{kind:'pull', snapId: T, target, pre, replacing: [], committing: false, landed: false, packs (the old pull's), choice}`, with `flushOwed: true` and `heldSides` = `held`. T is the old pull's own id, so its stage is kept; `pre` is read now. `choice` is
- the old pending's choice as it is, `snapId` and X included, when it has one;
- otherwise `{kind:'theirs', kept: T, snapId: null, supersedes: [], tipsAtChoice, noted: []}`.

No rule of item 3 is applied: not for two or more tips, not for a damaged own root, not for the target's successor. Without a recorded choice no S is published. With one, S supersedes its X only. In both cases the base ends on T's tree, every tip outside a recorded X is untouched, and the next Sync pulls it or asks about it. `target.settles` names the tips in a recorded X, so the ask can say which syncs are already decided.

A crash after this begin and before the commit: R3 judges the new pending. Valid (the empty choice: T is the only tip; a recorded one: every tip is T or in X) and nothing changed here: it is finished without a question. Another tip present: R4 drops it, and the tables ask with every tip, `interrupted`, and the restore when the record has a `mark`.

**The target is gone** (MC-16039 item 2) when it is not an ok root of this view (absent, damaged, still arriving, verify-failed), or when `finish` was answered in this run and the target broke before its begin. The ask is then `restored-pull` or `neutral` with `finish: null` and one `use` per current tip except the target; in the second case `broken` names the target. A damaged or arriving target is listed in `unreadable`, so Cancel can mean "wait". No ok root at all: `use` is empty, Keep mine and Cancel remain.

**The next run cannot see that `finish` had failed**: to it the target is an ok root, and its own ask would offer `finish`. That difference is outside `key`. So `use t` on these two asks is accepted whenever t is a current tip and not the target, whatever this run's own ask would offer; `finish` only while the target is an ok root.

`use t` there is `pullPrepare(t)` with:
- `over: {kind:'pull', snapId: target, phase}`: the old pending goes in the same write that records the new one, and its stage after it;
- choice `{kind:'theirs', kept:t, snapId, supersedes:X, tipsAtChoice, noted:[]}` by item 3, whose losers here include the gone target;
- `expect` from the ask, and `held` from item 4.

**Nothing of the old pull's plan is reused**: no `replacing` entry, `pre` value or staged file. `pullPrepare` lists and hashes this PC again, so an asset or inlay the old pull already replaced is classified by the value it holds now (`equal`, or `replacing` with that value as `preOid`). A ref that t does not carry keeps that value; `pre.omitted` records it when t names the ref as left out. `flushOwed` is set by the begin, so W1 also flushes the `equal` files the old pull wrote. The half-written side is held and so always `replacing` (item 4).

If `use t` or `finish` breaks, the 2a rule applies. Before the begin the old pending still stands and the same ask comes back with that sync marked `broken`. For `finish` the two pendings have one id, so only `began` tells which one stands. After the begin the new pull is dropped and Table T's ask is formed from the record read again. Nothing is carried over from the earlier ask: `restored` comes from the record's `mark`, which still is the one of the last landing or advance, so the restore is named, and named again when the answer arrives. On a join that never landed the record has no `mark`; that ask is `join`, and the restore was named by the ask the person has just answered.

**Keep mine over a pull** calls `publishAs` with `over: {kind:'pull', snapId, phase}`. X is rule (b') over every tip that is not base, plus the target with the recorded `lineage` (also when its root left the folder), plus the ids of the pull's own choice. Before that, for a **landed** pull only:
1. work out `held` with the answer's store decisions (item 4), and load the body of each held copy the folder lacks from the stage: the begin deletes the stage;
2. flush the write set of every `pending.replacing` entry with `pull_flush`, as `landedPhase` does, but **only a `failed` answer stops**; `absent` means the user deleted the item, and a deleted item is not published. On `failed`: stop `flush-failed` with the refs, before `pushBegin`. Nothing is written to the record or the folder. The same stop on every later try is the ruled behaviour (the only other way out is Forget).

**3. Theirs over several tips, and S.** Choice `{kind:'theirs', kept:t, snapId:S, supersedes:X, tipsAtChoice, noted:[]}`, `S = newSnapId()`. This item is for `use`; `finish` never takes it (item 2). S exists when there are two or more tips, when this PC's own root is damaged and t does not name it, or when the pull being replaced had another target that t does not name (its root may arrive again); otherwise `snapId` is null and X empty. Losers for X: the other tips; this PC's base (id, lineage, `supersedes` from the record) when base is neither t nor named by t; that replaced target (its id, and `pending.lineage` and `pending.supersedes` when recorded) under the same test; and the ids of the replaced pull's own choice, which never make an S by themselves. L' is `[t, ...t.lineage, S]`.

`landedPhase` gains `afterAdvance?(tableBytes)`, awaited between `pullAdvance` and `finishLanded`. When the pending carries `choice.snapId`, `pullAdvance` leaves `{push, S, choice}` pending in the same write, and the hook calls `publishSuperseding`. **Whatever the hook does, `finishLanded` runs**: a sync error becomes `superseding: 'pending'`; anything else is rethrown after `finishLanded`.

`publishSuperseding(session, deps, choice, table)`:
1. read the view; t must be an ok root of `view.kept`, else this is a failed S;
2. `snapId` = the choice's, or a fresh id when that one is in `verifyFailed` or already in the view; then `choice` is rewritten with it;
3. `pushBegin(S, choice)`, **without a mark**; `pushPrepare(table, base.state)`; `pushPublishRoot`; `pushVerify(closure of t)`; `pushAdvance`.

Root S is t's body with `snapId: S`, `parent: t`, `lineage: [t, ...t.lineage]` cut to 256, `supersedes` = first 256 of `[...verifyFailed, ...X, ...t.supersedes]`, this PC's `device`, `writer`, `createdAt`, `committedAt`. `state`, `manifest`, `max`, `assets`, `inlays`, `side`, `omitted` and `counts` are t's. **`pushPrepare` gets `base.state` from the record, never a digest computed now**: `pushBegin` clears the pending's own state, and `base.state` is the recorded post-pull value. **No `deps.flush`, no `buildLocal`, no busy wait** happens here: the page holds the landed hold and a flush would wait on it for ever. `table` is the bytes `landedPhase` just wrote; a later run takes them from `base_read`, and when that file is not `ok` it runs `buildPortable` (read only) and encodes its table. An empty table is never written: the next build would hash every unit of the store again. **S has no mark** because it publishes t's tree, that is the store as the pull landed it, and the landing already recorded that mark. Its advance leaves the record's `mark` alone. With the current mark, a restore made before a later run publishes S would count as accounted for, and the next push would publish it without a question.

**In a later run** D9 does this:
1. The choice is not valid (`choiceValid`; t must be ok): `choiceDrop`, Table T. No `interrupted`, here or in step 3: the pull has landed.
2. `repairOwnTip`: the base is t since the landing, and its closure is what S is verified over. The pull located only the objects this PC lacked, so an object this PC already held may be missing in the folder; it is put back from here. This is a build and is allowed: a later run's page holds no landed hold. When the repair wrote something, read record and view again.
3. The repair reports `gone > 0`: neither the folder nor this PC has part of t, and no S can ever pass its verify. Treat it as a choice whose `kept` is gone: `choiceDrop`, Table T.
4. `publishSuperseding`. Published: read record and view again and classify; edits made since go up as an ordinary push, or are asked about by the tables.
5. **It fails with any sync error, a failed verify included: the run ends here** with `done`, `action: 'unchanged'`, `superseding: 'pending'`. The record stays as the failure left it: the same pending, or the one of S2 when step 2 of `publishSuperseding` had begun it. No table row runs, because each would ask, push or go on over a choice that still stands. Only `newer` is a stop, with discard, as everywhere.

**4. Held stores (MC-16030, MC-16039 item 1).** Only the landed phase leaves a side store half written, and only the one `sideStarted` names. `heldSides` in the record maps a store to `{target, at}`: `target` is the oid of the whole copy it stands for, `at` the half value this PC last saw, or null when that is not known. Everything here is one function set in `heldSides.ts`.

*What a value means.* `now` is the store's oid, or `unreadable`:

| State | Test, first match | Built and published as | Write-back | Asked |
|---|---|---|---|---|
| whole | `now` = `target` | itself | none; the entry is removed | no |
| broken | `now` = `at`, or `now` is `unreadable` | `target` | only when `now` = `at` | no |
| changed | anything else (always so for a readable value under `at: null`) | `target` until answered | never without an answer | **yes** |

An unreadable store is never offered as "this PC's copy": it cannot be published. It is not overwritten either, unless it was already unreadable when the entry was written.

*The entries over a landed pull* (`heldAfter(record, values, r)`), used by Keep mine and by every pull that replaces it. Start from the record's `heldSides`. For each `side` in `replacing`: `now` = `targetOid`: no entry. The started side at neither `preOid` nor `targetOid`: `{target: targetOid, at}`, where `at` is `now` when `r` is `same` or `now` is `unreadable`, and null when `r` is `replaced`, because the restore may have written it whole. Anything else keeps its entry. In every other phase the entries are the record's own.

*Whether the whole copy can be had.* In this order: `need` says the folder has it (with `inR` from the view's closure); the pull's own stage has it (`stageLen`); `locate` finds it. Otherwise it is gone.
- Gone and **broken**: the store is built as an unreadable one, by today's rule (sentinel in the state, the parent's entry or `omitted`, named). If the copy comes back, the state moves and an ordinary push names it.
- Gone and **changed**: built the same way until answered, and asked with `synced: false`: only "this PC's copy" and Cancel. There is no other copy to offer.

*Building.* `buildLocal` takes the entries as a required argument, so no caller can forget them; `pushInSession` and `pullPrepare` pass the record's unless given others. A broken or changed store enters `sides` and `refs` at `target` with its known length and a source `held`, whose bytes are the stage's or the folder's. `publishBuild` reads the bytes it needs to seal before `pushBegin`. A read that fails is the outcome `unreadable` of today.
- `build.state`, `base.state` and the root all count `target`, so L stays false while nothing else changes, and stays false after the write-back.
- **A pull sees the real value.** `BuiltSide` also carries it; `pre.sides`, `classifySides` and `changedRefs` use it, otherwise the check under the hold would always say "changed". A held store that the target carries is always `replacing`, also at an equal value, so that `pullAdvance` releases the entry. One that the target leaves out keeps its entry; its value in `baseStateAfter` is the real one, so L is true once and the next push puts the whole copy back into the folder.

*Asking.* `stores` lists every changed store, on every ask. A changed store also makes `dirty` true, so no pull replaces it silently and T5, T6 and T8a ask. Rows T1 and T4, which would otherwise act alone, return ask `held-store` (`use: []`, `finish: null`, `mine: false`), unless a warning already makes them ask `publish`. So both moments are covered: Keep mine after a restore, where the store joins `restored-pull`; and a later Sync, where it joins any ask or stands alone.

*Answering.*

| Answer | Effect on a named store |
|---|---|
| `use`, `finish` | The question is moot for each store the pull replaces: it takes that sync's version, and `pullAdvance` removes the entry. The begin records the entries unchanged, so a pull dropped later still asks. A store that the target leaves out stays held and is asked about at a later Sync. These answers carry no store decision |
| `mine`, decision `mine` | No entry in the begin's `held`: the store is built at its real value and published |
| `mine`, decision `synced` | `{target, at: now}` in the begin's `held`: the whole copy is published, and the write-back at the end of the run writes it here |
| `mine`, no decision for it | The entry goes in unchanged: the whole copy is published, the store is not touched, and the next Sync asks. Safe in both directions, so no further check is needed |
| `stores` (ask `held-store`) | `heldSide(id, null)` or `heldSide(id, {target, at: now})` per decision, then this PC is built again and the run goes on at Table T. A store left undecided asks again |

The decisions of `mine` are part of the begin's one write; those of `stores` are durable at once. A crash after either needs no second answer: the first is an ordinary change here, the second a broken store.

`fingerprint.held` holds `now` of every held store when the ask was made. `use`, `finish` and any `synced` decision discard this PC's copy, so they compare it, and a difference returns the new ask. A decision `mine` does not compare: a later write is included. A `synced` for a store offered with `synced: false`, or a decision for a store that is not named, returns the ask unchanged. `expect.held` gives the same values to `pullPrepare`, which stops `saved` on a difference.

*Write-back* (`writeBackHeld`), once, at the end of a run that ended `unchanged`, `pushed` or `resolved` without a pull; never after an ask or a stop, so an ask writes nothing. For each entry: whole: `pullFlush` of the vector tree for `side.chromemory-vectors`, then `heldSide(id, null)`. `now` = `at` and the copy can be had: `stageObjects(newSnapId(), [target])`, `deps.flush()`, read the store once more and leave it if it moved, `applySideAction({kind:'restore'})` from that stage, read it again. At `target`: flush and `heldSide(id, null)` as above. Otherwise `heldSide(id, {target, at: value now})`. No failure here changes the run's result; `did.held` names the store `restored`, `broken` or `changed`. When a store was restored, the run ends with `deps.finishLanded(null)` so the page reloads it. The stage goes at the next `recover`.
- A crash inside the write leaves a value that is neither `at` nor `target`: the next Sync asks. That is MC-16039 item 1's case, because a restore or plugin may have written the store since.

**5. Status by outcome.**

| Source | Status | Outcome |
|---|---|---|
| `storeMarkOf` | key `absent` or `damaged` | stop `store-damaged` |
| | `too-new` | stop `newer`, discard |
| `commitDurable` | false or throws | stop `unconfirmed` |
| `pull_flush` for Keep mine | `failed` | stop `flush-failed` |
| | `absent`, `flushed` | go on |
| `pull_flush` in `landedPhase` | `absent`, `failed` | failed item, as today |
| `need`, `stageLen`, `locate` of a held copy | needed; `missing`, `damaged`; `missing`, `damaged` | ask the next one in that order; after the last, gone |
| `stageObjects` in a write-back | `missing`, `damaged` | entry kept, `broken` |
| `applySideAction` in a write-back | anything but `ok` with nothing skipped | entry kept with the value it left, `broken` |
| `pullFlush` in a write-back | `absent` | as `flushed` (an empty tree) |
| | `failed` | entry kept, `broken` |
| body read of a held copy to seal | missing, damaged, io | outcome `unreadable`: the parent's entry or `omitted`, named |
| `pushVerify` of S | `verify-failed` | `superseding: 'pending'`, in a later run its end; the next run repairs t and uses S2 |
| any step of S | sync error | the same |
| `repairOwnTip` before S | `gone > 0` | `choiceDrop`, Table T |
| | sync error | `superseding: 'pending'`, the run ends |
| `pull_begin` with `over` | `order` | stop `order` (the record moved under the run) |
| `pullPrepare` for `finish` or `use` | `missing`, `damaged`, `record-full` | the 2a rule; for `finish` before its begin, the target counts as gone |

**Your tests:** the rows of "Required tests / PR 2, commits 2b and 2c" from S5-RL1 to S5-MAP2, and the 2b arms of S5-ANSWER, S5-CHOICE-RESTORE, S5-EXPECT and S5-STALE; mutants MS25 to MS39, MS43 to MS52, MS61, MS65, MS67, MS71, MS73, MS77 to MS80, the S5-FINISH half of MS75, the 2b half of MS24, and the DESIGN mutants listed for S5-THEIRS2 and S5-MIXED. Run S5-RL1 to S5-RL4 on 34f043794 first and record the failing assertion. The dispatch carries those rows with this section, and part A of "The sweep". Fixtures come from the real writers: real records, real sealed or encoded roots, restores made by the real importer or `restorePoint` where the row says so and else by a real commit with `label: 'import'`; never a hand-written stamp or record. Each mutant is applied alone and must turn its named row red by an assertion, not by an import or setup error.

---

### STAGE 2c (PR 2, commit 3): the list, the second confirm, the sandbox

*This section stands alone.*

**The list.** (Amended at Gate 2 of commit 2c, F2: two characters are equal when their whole shard entries are, `u`, `chatPage`, `lastInteraction` and the lists derived from the core aside, so a character moved to the trash is listed.) New `src/ts/drive/sync/syncDiff.ts`, `diffOf(local, tip, base) -> SyncDiff`. A shard unit (type 3) lists its characters: `chaId`, `name`, `core`, `lore`, `scripts`, `chats[{cid, core, chunks, alt?}]`. Local shards come from the build's portable parents, a tip's and the base root's through `readObjects`. Both use object ids in place of unit keys, so equal content has equal refs. A chat's name is the field `name` of its core unit (`f.name`), read only for chats that differ.
- With the base root readable, three ways: `here`, `there`, `both` per character and per chat, plus `onlyHere`, `onlyThere`. Without it, two ways: `differs`, `onlyHere`, `onlyThere`.
- `other`: which non-character parts differ, by name only: `settings`, `modules`, `presets`, `plugins`, `pluginData`, `workspaces`, `conversations`, `assets`, `inlays`, and each side id.
- At most 500 characters and 50 chats per character are named; `total` counts all. A side that cannot be read gives `{unlisted: true}` and the ask is still returned: the list never blocks a choice.
- One diff per tip in `use`, plus the pull target of `restored-pull` and `neutral`; none for `mixed` and `worn` (their items are named).

**Second confirm (MC-16036).** Answer `mine` with no base, when this PC's portable shards hold no entry at all, hidden system characters aside (amended at Gate 2 of commit 2c, F1; the counts leave them out too): without `confirmedEmpty`, return ask `empty-publish` with `counts: [{snapId, characters, chats}]` per tip (null where the tip's shards cannot be read) and **the fingerprint of the `join` ask, unchanged**: the case `empty-publish` never enters `key`. The next answer (`mine` with `confirmedEmpty`, and the store decisions again when there were any) is therefore matched against the `join` ask the front half forms. A new tip changes the key, so confirmed counts always belong to the tips shown. `confirmedEmpty` on a PC that is no longer empty is ignored. It applies to `join`, `recordDamaged` included. T1 (a folder with no root, own verify-failed ones aside) has nothing to lose and does not ask.

**Sandbox.** `devSyncSandbox.ts` gains `sync(password, answer?)` over the page's own deps, development builds only.

**Your tests:** S5-DIFF and S5-EMPTY; mutant MS41. The dispatch carries those rows with this section. Fixtures are real store2 trees and real roots.

**Records.** In the DESIGN: table G1 gains the marker `mark` / `pending.mark` (written at the landing of a pull and at `push_begin`; read by the item 11 question), and M3's "restore signal" is noted as the fallback for records without it. Row C1 (first push) gains the warning question; 5.1.1 and the two order tables say that a broken pull is dropped before its question, so that Cancel leaves the record as the question found it; 5.1.2 step 7 gains the repair of t before S, ends the run when S fails, and drops the choice when neither the folder nor this PC can complete t; 5.3 step 9 says that finishing an interrupted sync completes that sync only (MC-16031) and that its asks list every current sync. Table G2 gains row G-t, and the "no" of G-g gets "except G-t":

| # | Gate | What it stops | Blocking condition | Can it be permanent? | Clearing action |
|---|---|---|---|---|---|
| G-t | The index (`.rti`) of a pack that this PC's own unfinished push published is damaged | the verify of every later push that takes the pack over; with a recorded Keep mine or Publish the run ends there, before any pull or question. Not the push of S | real damage to that file | yes, until S6 | S6's confirmed clean-up removes the damaged index (G-e); the lone pack then offers nothing to verify and the next Sync publishes. Without a recorded choice, a pull that lands ends it too. Otherwise, before S6: Forget the folder. No data is lost |

**Obligation on S7:** the dialogs `restored-pull`, `neutral`, `mixed` and `worn` say which other current syncs Keep mine replaces, by device and time (`tips` without `target`), and on the first three which of them the interrupted sync already settles (`target.settles`). `competing` and `rolled-back` say when this PC's own last sync is no longer in the folder (`own`). `neutral` and `mixed` have a form without a device name.

Add to the DESIGN's PC rows, as owed, not run in this PR:
- **D4** divergence, Theirs on two tips, killed between the pull and the publish of S, then one Sync: one tip, no dialog.
- **D4b** as D4, killed right after S's root file appears.
- **D10** folder rolled back to one older sync, then to two.
- **D15** Keep mine over a root whose pack was deleted (the choice half; retention is S6).
- **D16** pull killed after its commit, `.rtb` restore, Sync: the ask names the restore; run both answers.
- **D18** bound PC, nothing pending: restore an older real `.bin` of the same library, Sync: the restore is named; run Publish and Cancel. The same with an in-app restore point.
- **D17** pull killed while a side store is being written, with that store made unwritable: Keep mine, then Sync on the second profile. Then write to that store from its plugin and Sync: the store question; run both answers.


## Expected files

| Stage | Changed | New |
|---|---|---|
| 1 | `base.rs`, `push.rs`, `pull.rs`, `view.rs`, `session.rs`, `stage.rs`, `lib.rs`, their `tests_*.rs`, `tests_vectors.rs`; `syncNative.ts`, `baseRecord.ts`, `syncSession.ts`; `tests/syncNativeFake.ts`, `tests/syncVectors.json`, `tests/syncVectors.test.ts`, `tests/baseRecord.test.ts`, `tests/syncNativePull.test.ts` | none |
| 2a | `syncPush.ts`, `syncPull.ts`, `pullCommit.ts` (one call), `tests/syncNativeFake.ts` | `syncCases.ts`, `syncAsk.ts`, `syncRun.ts`, `tests/syncCases.test.ts`, `tests/syncRun.test.ts` |
| 2b | `pullRecovery.ts`, `pullCommit.ts`, `syncPull.ts`, `syncPush.ts`, `syncRun.ts`, `tests/pullRecovery.test.ts` | `syncSupersede.ts`, `heldSides.ts`, `tests/syncTheirs.test.ts`, `tests/syncUnfinished.test.ts`, `tests/heldSides.test.ts` |
| 2c | `syncRun.ts`, `devSyncSandbox.ts` | `syncDiff.ts`, `tests/syncDiff.test.ts` |

Not touched: `tauri.conf.json`, capability files, `ci.yml`, `store2/**`, `rtb/**`, `rtbRestore*`, `storeImport.ts`, `en.ts`, any `.svelte` file.

## Invariants and compatibility

- DESIGN I1 to I24 hold. I13's exception list gains "a held store".
- **S5-I1** Every run ends in exactly one of: a stop, an ask, or a completed effect. An ask writes nothing to the record or the folder. (Before it, a run may adopt its own published root, remove its own temps and stages, drop a pending that no longer applies, a pull that broke included, record a landing (R6), write items of a landed pull from its stage (R10, before `worn` or `mixed`), and put missing objects of its base into the folder (own-tip repair).)
- **S5-I2** A pull or a publish that would discard something unpublished needs an answer whose fingerprint matches the ask the acting run arrives at.
- **S5-I3** A pending is replaced only by a begin that names it (`over`), in one write.
- **S5-I4** A store known to be half written is never named by a root. One that changed since is named, or overwritten, only by an answer.
- **S5-I5** `base.state` is only ever a recorded value (0.4). S uses the record's.
- **S5-I6** The record's `mark` moves only to a stamp read before the data it stands for was built or replaced; a record without one may also take the mark of a choice that is replaced or dropped. Data that a restore replaced is published only by an answer to an ask that named the restore, wherever the record holds a mark or a choice to compare with.
- **S5-I7** An answer is compared only with facts the answering run computes itself, after its own pull attempt. An ask is formed only from facts read after its run's last write.
- **S5-I8** While a warning holds, no run publishes this PC's data without an answer.
- **S5-I9** An answer replaces only what its ask showed. Every loser of the choice it records is a tip in the ask's `tips`, the interrupted sync the ask is about, an id of the recorded choice it replaces or completes, or this PC's own base where `own` says its root is unreadable or gone (or where another root in the folder already names it). `finish` supersedes nothing of its own. `key` proves that the facts are the same; this rule proves that they were shown. (Outside it: this PC's own verify-failed roots, which Rust requires, and ids the parent already superseded.)
- A record written by S3 to S4b reads unchanged: every new member is optional. A build older than S5 would call a record with the new members damaged and keep it; no released build has the sync folder, so MC-350 is not triggered.
- `.bin`, `.rtb` and store2 bytes and code are untouched; the plan only reads the commit key.
- The folder format does not change: S is an ordinary v1 root.
- No absolute path reaches the page: refs in stops are app-relative keys, as today; the aside copy's name is not returned.

## Acceptance scenarios

| Id | Scenario |
|---|---|
| AC1 | (A2) Join and Replace: this PC holds the folder's data, approvals untouched, base set. |
| AC2 | (A6) Both change; Mine leaves one tip; Theirs on two tips leaves one tip, S on top of t. |
| AC3 | (A12) Restore while bound, by `.rtb`, by a `.bin` that shares content with this PC, or by an in-app restore point, with nothing pending: the next Sync names it and asks before publishing; Cancel asks again next time; after Publish it does not ask again. |
| AC4 | (A20) Rolled back to one older sync: Publish / Cancel, never a pull. To several: the list, each labelled older. |
| AC5 | (A21) Mine over b2 with b1 absent; b2 deleted; b1 arrives: one tip, no question. |
| AC6 | (A22) Theirs on two tips killed after the pull lands: the next run publishes S, no question. If that fails too, the run ends and a later one finishes it, still without a question. |
| AC7 | (A23) A pull killed before its commit and then Mine publishes no mix; killed after it, an edited side is asked about. |
| AC8 | (A25) A damaged root first seen this run is `arriving`. |
| AC9 | (A27, choice half) Broken tip, no local change, whatever is wrong with it: missing, damaged, or authentic and malformed: Keep mine / Cancel; Cancel changes nothing; Keep mine acts in the run that receives it and leaves one tip. |
| AC10 | (A28) A closed join followed by chats shows the join question with `interrupted`, and its first answer acts. |
| AC11 | (MC-16030) Keep mine over a half-written store: the root names the target's copy; the other PC receives it whole; the end of that run and each later Sync here try to write it back, and push nothing for it. |
| AC12 | (MC-16031) A restore during any phase of a pull is asked about; nothing is overwritten first. Finishing completes that sync only: another PC's sync is named in the question and stays untouched, unless the interrupted sync's own recorded choice had already settled it, and the next Sync asks about it. |
| AC13 | (MC-16032) An interrupted Publish finishes over ordinary edits and asks after a restore, also when the folder has no other sync left. |
| AC14 | (MC-16033) Own last sync unreadable: its own question, never "rolled back". |
| AC15 | (MC-16034) A picked sync that is broken returns to the full list. |
| AC16 | (MC-16036) Publish from an empty PC asks a second time with counts. |
| AC17 | (MC-16037) A disk that refuses flushes: Keep mine publishes nothing. A half-applied sync whose root is gone finishes from the local copy. |
| AC18 | (MC-14972) A damaged record is replaced only by the choice, and its bytes are kept. |
| AC19 | An answer given for a situation that changed is not acted on; an answer given for one that did not change is acted on at once. This holds for each of the 16 asks. |
| AC20 | (MC-16039 item 1) A half-written store that was restored or written since: it is named, in the question already asked or alone. "This PC's copy" publishes it; "the synced copy" publishes the whole copy and writes it here; Cancel changes nothing; without a decision nothing is lost or spread. |
| AC21 | (MC-16039 item 2) Restore during a pull whose sync has since left the folder: "Use" per newest sync, Keep mine, Cancel. After Use this PC holds that sync whole, also where the old pull had already replaced items; the old sync arriving again starts no question. |
| AC22 | (MC-16039 item 4) A pull too large for the record writes nothing, gives the count and offers Keep mine or Cancel. |
| AC23 | (MC-16032) After an interrupted Publish and a restore, every choice of the question works, "Use <device>'s" included. |
| AC24 | A first sync whose check failed is simply tried again at the next Sync, without a question, in the run that finds the failure too. |

## Required tests

All are **DESIGNED, NOT DEMONSTRATED**. "Reproducer" rows call functions that exist at 34f043794 and fail there by assertion. "Guard" covers both compatibility rows (pass before and after) and rows for behaviour that is new here: those cannot compile on the base, which is **not** a red, so their evidence is the mutant named in the next section. "Compat" marks the ones that pass before and after.

Fixtures: Rust rows use the real `BaseFile` writer and real sealed roots (`Rig`). TypeScript rows use `pushWorld`/`pullWorld`: a real store2 committer over a memory backend, roots built by the real `encodeRoot`, records made by the fake's own commands, restores made by a real commit with `label: 'import'` or by `Committer.restore`. **The label only sets the stamp, and such a fixture mints every unit key anew, as an `.rtb` restore does.** A page `.bin` import keeps the keys of equal content, so the rows that decide whether a restore is recognised (S5-BIN, S5-MARK (c)) run the real `importLegacyTree` or `restorePoint` and assert `hits > 0`. No hand-written stamp.

### PR 1

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| S5N-READ | Every frozen S3, S4a and S4b record reads, answers the same `base_read` and re-serialises to the same bytes | compat | - | `frozen` records |
| S5N-OVERPUSH | N25: three phases accepted; wrong id, wrong phase, no pending, a push pending: `order`; no `choice`: `bad-request`; newer: `newer`. Each refusal: bytes and stage unchanged. Success: packs handed on, `flushOwed`, stage gone; crash between write and stage delete: orphan stage, removed by the next cleanup | guard | - | Rig |
| S5N-OVERPULL | N26 over a pull with the same id (stage kept) and another id (stage gone after the write; write failure: both kept); over a push with absent, verify-failed and present root | guard | - | Rig, failing `FileOps` |
| S5N-CHOICEDROP | N27; packs kept; no `choice`, a pull pending, no record: `order` | guard | - | Rig |
| S5N-MARK | N28 with a mark, without one (the old one goes), repeated (the first stays); N25 stores `pending.mark`, a second begin replaces it; `push_advance` copies it, also after `recover` in a new session; without one the record's `mark` stays; `pull_advance` and N29's push leave `mark` and carry none; a pull pending with `mark` does not parse; a begin over a damaged record starts without `mark`. N26 over a push with a `choice`, and N27: a record without `mark` takes `pending.mark`, one with a `mark` keeps its own; N26 over a push without a `choice` takes none | guard | - | Rig |
| S5N-ADVANCES | N29 per `choice` shape; crash after the table write and before the record write: old base, old pending; held release by `replacing` only; S's pending names no pack although the pull had inherited some, and with a damaged index among those S still verifies | guard | - | Rig, crash point, a flipped byte in an inherited index |
| S5N-HELD | N30 with and without a base, `at` as oid, `unreadable` and null; N34; 64 and 65 entries | guard | - | Rig |
| S5N-DAMAGED | N31: damaged replaced with the old bytes in the aside file; a second time gives another file; newer and unreadable never; copy failure changes nothing; a file over 8 MiB is kept to its last byte; `cleanup_tables` keeps the aside file | guard | - | Rig, truncated record |
| S5N-SUPERSEDES | N32 on push and pull; 257 ids; an empty list: the member is absent and the record's bytes are those of today | guard | - | Rig |
| S5N-VIEW | N33: `firstSeen` stable over two runs, null for ok roots; two marker copies counted | guard | - | Rig |
| S5N-PHASE | N35: after a failed verify `hash_assets` of a literal asset answers its oid, the phase stays `Failed`, a put is still `order`, and the next begin works; in `Prepared`, `Published` and `Verified` it stays `order` | **reproducer** | 34f043794: `next_phase(Failed, Hash)` and the call answer `order` where `ok` is expected | Rig, a verify that fails on a removed pack |
| S5N-VEC | `rust.s5` regenerates; the fake and both classifiers answer DS24 to DS48 as Rust | guard | - | shared vectors |
| S5N-BODIES | Rust parses every `ts.s5` body to the stated value; an unknown member is `bad-request` | guard | - | page encoders |

### PR 2, commit 2a

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| S5-CASES | Table T, every row, pure; plus the impossible combination (one `older` tip with own ok): `internal`; one `unlinked` tip with own ok, with real roots at 256 and at more than 256 syncs behind (amended at Gate 2 of commit 2a); T1 and each arm of T4 with each warning: `publish`. No base and only an own verify-failed root, (a) reading ok, (b) reading damaged: a first push that supersedes it, no ask, and through the real push one tip; (c) the same in the very run whose D8 verify fails, with a literal-named asset. Base set and only an own verify-failed root: T9, not listed in `unreadable`. An own verify-failed root that names another PC's tip does not hide it | guard | - | generated roots; (a) to (c) real roots after a failed verify |
| S5-TIPS(a,b,d,e,f) | DESIGN rows; (e) b1 named although absent; (f) r0 not in the chooser's lineage, the superseder deleted by hand | guard | - | real roots |
| S5-CAP | X for losers of 300 ids: 256 entries, one per loser in turn; `verifyFailed` first; inherited last | guard | - | pure |
| S5-LIN256 | 300 ancestors: 256 kept, root under 16 KiB | compat | - | 300 roots |
| S5-VALID | choice validity arms: outside tip, `kept` damaged, `kept` null, older tip in lineage | guard | - | pure |
| S5-ROLLBACK | one older tip, own absent: `rollback`; a tip only in `base.supersedes`: also `rollback`; Publish leaves one tip; the ask names that sync's device and time | guard | - | real roots |
| S5-ROLLEDBACK | two older tips: `rolled-back` with labels; one older and one separate: `competing` | guard | - | real roots |
| S5-UNLINKED | (a) `unlinked` notice, (b) `superseded` notice, both without a question when not dirty; dirty asks | guard | - | real roots |
| S5-OWN | own damaged alone, with older tips, with a separate tip, with a descendant tip; no roots at all | guard | - | cut root |
| S5-JOIN | no tips; damaged only; one; three; `recordDamaged` over each | guard | - | real roots |
| S5-SETUP2 | one marker copy: `set-up-twice`, no view or record write | guard | - | fake marker copies |
| S5-DAMAGED | (a) damaged root is no tip and is named; (b) `arriving` until 7 days and 2 runs | guard | - | cut root, clock |
| S5-CHOICE | Mine killed at begin, first pack, prepare, before the root, after the root, before advance: next run finishes with no ask and one tip; join Publish the same; edits made between are in the root | guard | - | crash points |
| S5-CHOICE-RESTORE | The same with a restore before the next run: asks, naming it; Cancel leaves the record byte-identical, and the next Sync asks again; Publish then finishes. **Join Publish killed, restore, every other root gone (T1): ask `publish` with `restored: 'yes'`; Cancel: record and folder byte-identical; Mine: one begin with a choice, published, one tip. A crash before that begin: asked again, the restore named; a crash after it: resumed without a question, since the restore was named and answered.** "Use <device>'s" on `diverged` instead: one write replaces the push, the target becomes the base, nothing pending. The restore leaves this PC equal to its base: with a tip above, pulled without a question, the same end; with the base as the only tip, `unchanged` at two Syncs, record byte-identical, and after an edit asked, naming the restore. Commit 2b adds: the `use` on `join`, and one that breaks behind its begin: the ask of that run and of the next, and T1 after Cancel and the loss of all roots, still name the restore | guard | - | crash points; import commit; restore of the base's own content; an authentic malformed inlay in the target |
| S5-CHOICE-TABLE | table deleted before the resume: asks once; with `table` in `noted`: resumes | guard | - | deleted table |
| S5-WARN | restore plus `diverged`, `competing`, `rollback`: one ask, `restored: 'yes'`; not dirty and nothing pending: no warning; `interrupted` alone turns no push into an ask | guard | - | import commit |
| S5-BIN | Synced base, intact table, nothing pending. (a) an older `.bin` of the same library (one character renamed, one removed) through `importLegacyTree`; (b) the same through the stream importer; (c) an in-app restore point through `restorePoint`. Each asserts `hits > 0`, then Sync: `publish` with `restored: 'yes'`; with a tip above, `diverged` with `restored: 'yes'`; record and folder byte-identical. Cancel, then Sync: asked again. Publish, then Sync: `unchanged`; then an edit: pushed without a question | guard | - | golden `.bin` files imported by the real importer, for the first content and for the restore |
| S5-MARK | (a) a push killed before its root, after it, before the advance; then a restore: the next run (which adopts the root in the last two) asks and names it. (b) a damaged record replaced by Publish, then a restore: asked. (c) a pull without a question lands; then an edit: pushed without a question; or then a real `.bin` restore with `hits > 0`: asked. (d) a restore equal to the base: `unchanged`; then an edit: asked once, and after Publish no more. (e) the store is replaced between the classification and the build, or while the build reads: `moved`, record and folder identical; before a rebuild: `moved`, no root, and the next Sync asks and names the restore. (f) a record without `mark` and a restore with new keys: asked. (g) the store is replaced after the last comparison, inside the begin: the old data is published, and the next Sync asks and names the restore. (h) a push killed before its root, then a restore equal to the base: ask `publish`, naming it; Cancel: identical; after Publish no more | guard | - | crash points; importer as S5-BIN; a leaf that does not seal once; a restore in a hook |
| S5-ANSWER | **One arm per ask of the sweep, part A.** Nothing changes between the ask and its answer, and the answer acts in that very run: (a) the join ask with `interrupted` after R4 dropped a pull; (b) an ask with `interrupted` after D9 dropped an invalid choice; (c) `broken-sync`, `mine`: the pull broke before its begin; behind it; and behind it after it had written an asset that a chat here already names, where the first run itself asks `diverged` and both `mine` and `use` of a whole tip act; (d) `rollback` on an unchanged PC, one edit, `mine`; (e) an ask with a kept choice and `restored`, `use` and `mine`; (h) `publish` over T1, over T4 dirty, over a plain push pending; (i) `own-unreadable`, `rolled-back`, `competing`, `mine` (their `use` in 2b); commit 2b adds: (f) the ask after a `use` that broke after its begin, with `restored` still in the first and in the second run, and over a damaged record; (g) `restored-pull` from each phase, and `use` after `finish` found the target incomplete; (j) `worn` (`mine`: the write is tried once more, then Keep mine publishes; a write that now succeeds: `pulled`; a failed write that left an inlay at neither value: `mixed` in that same run), `mixed` and `neutral`, each act; (k) `held-store` | guard | - | crash points, dropped pack, authentic malformed inlay, failing store write, import commit |
| S5-MAYBE | table missing with L: `publish`; Cancel writes nothing; not L: `unchanged` | guard | - | deleted table |
| S5-PUBLISH-SAME | `mine` with no local change (rollback, own unreadable, broken tip): a root is published | guard | - | no edit |
| S5-REPAIR | publish after an incomplete folder uploads the missing objects | guard | - | deleted pack |
| S5-OWNTIP | not dirty, one tip above: objects of the own base root missing from the folder are repaired before the pull | guard | - | deleted pack |
| S5-OVER-ONCE | Mine over a pull pending while one leaf fails to seal once: the second begin carries no `over`, root published | guard | - | mismatch once |
| S5-KEEPMINE | broken tip by missing pack, flipped envelope, key set, `record-full`; **and authentic but malformed: (i) a tree object (manifest, bucket), (ii) a leaf, (iii) an asset, inlay or side whose size or kind differs from what its bucket or root entry says (a leaf's length is compared only when it is named twice); each on an unchanged PC**: ask; Cancel: folder and record byte-identical to the ask; Mine acts in the run that receives it: `supersedes` has t and t1, one tip; t deleted by hand: still one tip | guard | - | real roots, dropped pack; for (i) to (iii) a second writer that seals the malformed bytes under their own oid and names them up to its root, so every envelope opens |
| S5-RECFULL | `pre` just under and just over the limit; just under with every item failing once after the landing: the counters are written and the record still reads; over: no record write, ask `broken-sync` with the count, Keep mine publishes | guard | - | long keys |
| S5-EXPECT | a chat saved between the classification and the pull's own build: stop `saved`, nothing written, the edit kept (commit 2b adds: a held store written in between) | guard | - | save in a hook |
| S5-STALE | per ask: a new tip, another device's publish, a new edit (`use` refuses, `mine` accepts, except on `broken-sync`, which an edit turns into `diverged`), a restore: the new ask comes back and nothing is written; a broken tip that became whole is pulled by the run that got `mine`, and the answer is void; commit 2b adds: a target that arrived again, a named store written again (`use` and `synced` refuse, `mine` accepts) | guard | - | two runs |
| S5-MAP | one arm per row of the 2a status table | guard | - | fake codes |
| S5-SHOWN | Generated, pure: for every folder below, the ask and `choiceFor` of each answer it accepts. Asserts: `tips` is every current tip and holds `use`; every loser is one S5-I9 allows, judged from the ask and the recorded choice only; every other id of X is in the lineage or `supersedes` of a loser; `finish` gives the recorded choice unchanged or a null `snapId` with an empty X; the tips that `finish` or `use` on `mixed` supersedes are `target.settles`; all 16 cases occurred. **Dimensions:** own root none, ok, damaged, absent (4); 0 to 2 other tips, each `above`, `chose`, `older` or `unlinked`, and each naming the interrupted sync or not; recorded choice none, over a current tip, over an id that left (3). Without a pull: Table T, with the arms broken tip, changed store and empty PC. With one: target ok, damaged or absent (3), its relation to the base (4), the six pairs of ask and phase (`restored-pull` in three, `neutral`, `mixed`, `worn`), and for an ok target found broken in this run or not. **Bound:** under 40,000 folders, no random part, no I/O | guard | - | generated id lists, the real `tipsOf` |
| S5-PLAIN | `pushSnapshot` root bytes, table and call order are those of the base | compat | - | existing push rows |

### PR 2, commits 2b and 2c

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| S5-RL1 | Landed pull, page gone, restore to other content that leaves the replacing items at their pre value; `pullRecover` | **reproducer** | 34f043794: answers `pulled` and writes the items; expected `ask` with no write | import commit over the landed store |
| S5-RL2 | Not-committing pull, restore of exactly the pre-pull content; `pullRecover` | **reproducer** | 34f043794: resumes and commits the target; expected `ask`, store unchanged | import commit of the same tree |
| S5-RL3 | Not-committing pull, unchanged PC; crash at `pullBegin` of the resume | **reproducer** | 34f043794: `pending` is null after the crash; expected still naming the target | fake crash point |
| S5-RL4 | `committing`, commit never ran, one chat edited; `pullRecover` | **reproducer** | 34f043794: neutral ask; expected not landed, pending dropped, `interrupted` | crash at the commit |
| S5-RESTORE | Table R in full: each phase by edit, restore to pre, restore to other, in-app restore point, bulk landing (`baseSeq+2`), recovery with a lower `seq`; R8's window asks with `possible`; a second pull right after a landed one, killed before its commit (its base commit carries the stamp itself, `stampSeq == baseSeq`): resumed, not asked | guard | - | real committer |
| S5-R-S4B | landed records without `mark`: own stamp finishes, later stamp asks | guard | - | frozen landed record |
| S5-FINISH | `restored-pull`: finish, mine, Cancel, from each phase; target gone: no `finish`. **With another PC, each for `restored-pull` and `neutral`: (i) target T and a later competing tip V; (ii) T continued as U, with V competing. The ask lists V (and U); after `finish` T is the base, no S is published, V (and U) are still tips, and the next Sync asks `competing` with one `use` per tip. (iii) A recorded choice (S, X) and a later tip V2 outside X: the choice is recorded unchanged, `settles` names the tips of X and not V2, S supersedes X only, V2 stays, and the next Sync asks `competing` with S and V2. (iv) As (i), killed after the begin and before the commit: the pending has a null `snapId` and an empty X; the next Sync drops it and asks with T and V and `interrupted`, on `restored-pull` naming the restore; without V it finishes without a question. (v) Own root damaged and not named by T, T continued as U, the only tip: no S. (vi) From a pull not committing, the target breaks before the new begin: the record is byte-identical** | guard | - | as S5-RL1; a third world that publishes V; crash point; dropped pack |
| S5-ASK-LIST | Each of `restored-pull`, `neutral`, `mixed`, `worn` with another PC's V in the folder: `tips` has T and V with device, time and relation, `target` names T; `mine` leaves one tip. V arriving while the question is open: the new ask, nothing written. T's root gone: `target.device` null, the ask still returned. Own root damaged and no tip above: `ownUnreadable` on `restored-pull` and `neutral`, the same before and after `finish` found T broken, so the next answer acts; own root gone: `own` is `absent` there and on `competing` | guard | - | two more worlds; cut and deleted root |
| S5-GONE-USE | Target absent, damaged, or found incomplete by `finish`: `restored-pull` and `neutral` offer each current tip; none left: only Keep mine. Use one, from a pull not committing, committing and landed: it acts in the next run, also where that run alone would offer `finish` again; this PC's build equals that root, one tip, one record write replaces the pending (crash before and after it). The used tip is itself broken: before the begin the old pending stands; after it the pending is gone; both ask again | guard | - | roots deleted after the pull; dropped pack; crash points |
| S5-GONE-LOSER | After S5-GONE-USE the old target's root comes back: one tip, on this PC and on a second world. t does not name it: S exists over one tip. t names it: no S. The old choice named t as a loser: t is not in X | guard | - | root file put back |
| S5-GONE-CLASS | The old pull had replaced an asset and an inlay. t carries (a) the old value, (b) the pre-pull value, (c) another, (d) none and names it left out. (a) is `equal` and flushed before the commit, (b) and (c) are written, (d) keeps the value and pushes nothing next run | guard | - | landed pull stopped in the replacing phase |
| S5-THEIRS2 | order commit, replacing, base = t with pending S, S, verify, base = S; crash after each step: one tip, no ask after step 5; an outside tip first: S dropped, asks, without `interrupted`; t's `omitted` names a ref this PC holds: `base.state` = `baseStateAfter` after a crash past S, next Sync pushes nothing; S in the landing page with the real `dbWriteLock` held: no flush, then reload | guard | - | real `dbWriteLock`, crash points |
| S5-S-FAIL | Each step of S fails in the landing run: `finishLanded` still runs once; the next run finishes; verify failure: S2 names S. **Then S fails again in a later run, at the begin, at the root and at its verify, (a) with two tips, (b) with one tip (a gone target as loser), (c) as (b) with a local edit: that run ends `superseding: 'pending'`, no ask, no push, no `choice_drop`; the pending is unchanged or names S2; the run after it finishes without a question, and in (b) the old target's root that comes back does not compete** | guard | - | fake failures |
| S5-S-REPAIR | The folder lacks an object of t that this PC already held, so the pull landed and S failed its verify. The next run puts it back, publishes S2 and asks nothing. The same after an edit removed it here too: `choice_drop`, `competing` without `interrupted`, and `mine` publishes | guard | - | pack of an equal asset deleted before the pull; two worlds |
| S5-S-TABLE | later run with the base table deleted: the table of S knows every leaf of the store, and a later restore is named | guard | - | deleted table |
| S5-MARK2 | (a) Theirs over two tips, killed after the landing, then a real `.bin` restore: the next run publishes S, then asks and names the restore. (b) a landed pull recorded by R6 in a later run, finished; then an edit: no question; or then a real `.bin` restore with `hits > 0`: asked. (c) a landed pull, no restore, replaced by a `use` that breaks after its begin: the ask does not say restored; with a restore after the landing it does | guard | - | crash points; importer as S5-BIN |
| S5-BASE-LOSER | Theirs on an older tip of two; the own base root comes back: one tip | guard | - | real roots |
| S5-JOIN2 | join with three tips, Use one: one tip, no question on another PC | guard | - | two worlds |
| S5-BROKEN-LIST | recorded Theirs broken before and after the begin: pending gone, full list, tip marked, and the next answer acts. The picked sync leaves the folder while it is pulled and nothing is left to ask: `moved`, no push in that run | guard | - | dropped pack; a root removed in a hook |
| S5-MIXED | `mixed`: use finishes from the stage with the root present and deleted, only named and unwritten items change, a later chat edit stays; mine names X plus t; Cancel repeats the ask | guard | - | stage kept, root deleted |
| S5-NEUTRAL | use, mine, mine without durable commit: `unconfirmed`, nothing written | guard | - | crash after commit |
| S5-W2 | Keep mine over a landed pull: one `failed`: `flush-failed`, record and folder identical, again on retry; an inlay the user deleted (`absent`): published without it | guard | - | flush answers bound by `rust.s5.replies.flush` |
| S5-HELD-ROOT | Keep mine over a half-written store: the entry is in the begin's write (crash right after it); the root names target; L false next run; a later chat push still names target; a resumed Keep mine too | guard | - | failing side backend |
| S5-HELD-PEER | second world pulls that root: receives the whole store | guard | - | two worlds |
| S5-HELD-GONE | target object not in the folder: sealed from the stage body; in a pack no root names: sealed from there; nowhere: parent's entry or `omitted`, one push and then `unchanged`; changed and nowhere: asked with `synced: false`, a `synced` answer is refused | guard | - | deleted root and pack |
| S5-HELD-RETRY | write-back: success removes the entry, reloads once, and the next run is `unchanged`; failure records the value left and the next run tries again; crash inside the write: the next run asks; changed store and a run that ends in an ask: untouched; vector tree flush `failed`: entry kept | guard | - | crash in `write`, flush answers bound by `rust.s5.replies.flush` |
| S5-HELD-ASK | (a) landed pull, store half written, restore that writes the store, one that leaves it, and one that makes it unreadable: `restored-pull` names it in the first two only; restored to its pre or target value: not named. (b) entry in the record and the store written since: named in `diverged`, `competing`, `rollback`, `publish`; alone in `held-store` over T4 with and without L; a resumed Keep mine finishes first and the next run asks | guard | - | import commit and side restore by `applySideAction`; plugin write through the side backend |
| S5-HELD-ANSWER | each moment by each decision: this PC's copy is in the root and has no entry; the synced copy is in the root and then in the store; undecided: root names target, store untouched, asked again; `stores` answers followed by a crash: no second question; Cancel: record, folder and store identical | guard | - | as S5-HELD-ASK |
| S5-HELD-MOOT | `use` and `finish` with a named store: it takes the pulled value, no entry left; the pull dropped before its commit: asked again; a target that leaves the store out: entry and store unchanged, asked at the next Sync | guard | - | as S5-HELD-ASK |
| S5-HELD-PULL | a pull over a held store does not stop `changed`, writes it, releases the entry, also when the target's value equals the value here; an interrupted pull (R3) whose held store was written since is not resumed; the changed one asks first | guard | - | held record |
| S5-RESTART | a landed page: every answer gives `restart`, no flush, no session | guard | - | landed page flag |
| S5-MAP2 | one arm per row of the 2b status table | guard | - | fake codes |
| S5-DIFF | three-way, two-way, chat names, caps, unreadable side: `unlisted`, ask still offered | guard | - | real trees |
| S5-EMPTY | empty PC: second ask with counts, then publishes; one character without chats: no second ask; empty folder: none | guard | - | fresh store |

**Existing tests that change**, all contract changes of this plan, not repairs:
- `tests_push.rs`, `the_phase_table_answers_order_for_everything_out_of_sequence`: `Hash` is ok in `Failed` too (PR 1, N35). In the fake, `hashAssets` now checks the phase; a row that turns red names a real order error.
- `pullRecovery.test.ts` r2 (a) and r3 (h): both assert a `pullDrop` before the resume; it is one write now.
- r2 "a resume that stops at its own step 1": its target is gone, so R4 drops the pull and answers `dropped` instead of the stop.
- r4 (d), r2 (b) and r3 (g) keep their assertions, but their helper changes: **`unitEdit` in `syncNativeFake.ts` must become an ordinary save** (no `label`, no `force`). Today it commits with `label: 'import'`, so it stamps a restore, and under this plan r4 (d) and r2 (b) would rightly ask `restored-pull`. No row that means "an edit" (S5-RL4, the edit arms of S5-RESTORE, S5-MARK, S5-BIN and S5-ANSWER) may use the old form.
- `peerCommit` stamps too; its rows look only at the moved `seq` and stay as they are, except AS2 in `syncPullRows.test.ts`: it also recovers, so it uses `resave`.
- S4-INTERRUPT(l) (killed after a bulk marker) stays: a marker carries no new stamp.

Everything else in `src/ts/drive/sync/tests` stays green unchanged, the rows that keep a pending pull after a broken `pullRun` included: the drop is `syncRun`'s.

## Mutants to kill

DESIGN's S5 mutants keep their numbers: M14, M19, M20, M54, M55, M90 by S5-TIPS; M88 by S5-KEEPMINE; M38 S5-ROLLBACK; M39, M75 S5-UNLINKED; M40 S5-LIN256; M22, M71 S5-DAMAGED; M58 S5-VALID and S5-THEIRS2; M89 S5-KEEPMINE; M93 S5-MIXED; M21, M56, M57, M94, M99 S5-THEIRS2. M82 is S6's. New ones, each breaking one rule:

| Id | Break | Killed by |
|---|---|---|
| MS1 | `over` does not compare the phase | S5N-OVERPUSH |
| MS2 | `over` does not compare the id | S5N-OVERPUSH, S5N-OVERPULL |
| MS3 | packs not handed on; `flushOwed` not set (two mutants) | S5N-OVERPUSH |
| MS4 | the stage goes before the write, or goes for the same id (two) | S5N-OVERPULL |
| MS5 | present root of a replaced push accepted | S5N-OVERPULL |
| MS6 | `pull_advance` clears the pending although `choice.snapId` is set | S5N-ADVANCES |
| MS7 | held entries released when the side was not in `replacing` | S5N-ADVANCES |
| MS8 | `over: 'damaged'` accepted for an unreadable or newer record (two) | S5N-DAMAGED |
| MS9 | the aside copy skipped, or overwritten the second time (two) | S5N-DAMAGED |
| MS10 | the fake's new branches answer ok for each refusal (one per branch) | S5N-VEC |
| MS11 | T7 order: unlinked tested before older | S5-ROLLBACK |
| MS12 | `base.supersedes` ignored in `older` | S5-ROLLBACK |
| MS13 | own damaged read as absent | S5-OWN |
| MS14 | T8b pulls | S5-OWN |
| MS15 | warnings dropped when another case asks | S5-WARN |
| MS16 | `pending.mark` not compared at the resume | S5-CHOICE-RESTORE |
| MS17 | an invalid choice left in the record | S5-CHOICE (outside tip arm: after Cancel and the tip's removal it must not resume) |
| MS18 | `kept` = base although its root is absent | S5-CHOICE with rollback |
| MS19 | publish returns `unchanged` | S5-PUBLISH-SAME |
| MS20 | `over` passed again after a rebuild | S5-OVER-ONCE |
| MS21 | `expect.state` not checked | S5-EXPECT |
| MS22 | fingerprint without tips, without mark, `use` without state (three) | S5-STALE |
| MS23 | an answer to `broken-sync` acts without this run's own pull | S5-STALE (the tip that became whole) |
| MS24 | one mapped wrong per status of the 2a and 2b tables | S5-MAP, S5-MAP2 |
| MS25 | `stampSeq > baseSeq` written `>=` (the arm of a second pull); bulk window `+1` (two) | S5-RESTORE |
| MS26 | landed branch ignores the mark | S5-RL1 |
| MS27 | the run uses `pullDrop` then begin | S5-RL3 |
| MS28 | S takes a live digest instead of `base.state` | S5-THEIRS2 |
| MS29 | S failure skips `finishLanded` | S5-S-FAIL |
| MS30 | base not a loser of Theirs | S5-BASE-LOSER |
| MS31 | empty table for S | S5-S-TABLE |
| MS32 | `absent` stops Keep mine | S5-W2 |
| MS33 | `failed` ignored; flush after `pushBegin` (two) | S5-W2 |
| MS34 | mixed `use` reads the folder; writes unnamed items (two) | S5-MIXED |
| MS35 | a held side built from the local bytes | S5-HELD-ROOT, S5-HELD-PEER |
| MS36 | a held side at its real oid, or at the sentinel, in the state (two) | S5-HELD-ROOT, S5-HELD-RETRY |
| MS37 | a held side at `target` in `pre.sides`; classified `equal` (two) | S5-HELD-PULL |
| MS38 | a failed write-back does not record the value it left | S5-HELD-RETRY |
| MS39 | a changed held store overwritten by the write-back | S5-HELD-RETRY, S5-HELD-ANSWER |
| MS40 | marker copies ignored | S5-SETUP2 |
| MS41 | second confirm skipped, or asked for an empty folder (two) | S5-EMPTY |
| MS42 | own-tip repair skipped before a pull | S5-OWNTIP |
| MS43 | the begin leaves `held` out (Keep mine; a pull over a landed pull) (two) | S5-HELD-ROOT, S5-HELD-MOOT |
| MS44 | after a restore the entry takes `at: now` instead of null | S5-HELD-ASK (a) |
| MS45 | a changed store does not make the run ask (T4; `dirty`) (two) | S5-HELD-ASK (b) |
| MS46 | the two decisions swapped; an undecided store treated as `mine`; as `synced` (three) | S5-HELD-ANSWER |
| MS47 | `synced` offered, or accepted, when the copy is gone (two) | S5-HELD-GONE |
| MS48 | `fingerprint.held` not compared for `use` and `synced`; `expect.held` not compared (two) | S5-STALE, S5-EXPECT |
| MS49 | R3 ignores the held stores' values | S5-HELD-PULL |
| MS50 | target gone: no `use` offered; `finish` still offered; `use` refused because this run's own ask offers `finish` (three) | S5-GONE-USE |
| MS51 | the gone target is not a loser; it does not make an S over one tip (two) | S5-GONE-LOSER |
| MS52 | the new pull reuses the old `replacing` or `pre` | S5-GONE-CLASS |
| MS53 | Rust: `push_advance` does not copy `pending.mark`; an advance without one clears `mark`; a landing without one keeps the old `mark` (three) | S5N-MARK |
| MS54 | nothing pending: only `restoreSignal` is asked | S5-BIN (each arm), S5-MARK (c) |
| MS55 | `pushBegin` gets a mark read at the begin instead of `plan.mark` | S5-MARK (g) |
| MS56 | the mark is not compared after a build; compared only before it (two) | S5-MARK (e) |
| MS57 | `key` compares `interrupted`; `dirty`; which sync broke (three) | S5-ANSWER (a) and (b); (d); (c) |
| MS58 | `over` left out over a kept choice: in the answered pull; in the pull without a question (two) | S5-CHOICE-RESTORE |
| MS59 | T1 publishes without asking over a kept choice with a warning; over a `mark` that differs (two) | S5-CHOICE-RESTORE |
| MS60 | an own verify-failed root counts for T1 and T2; its names hide a tip (two) | S5-CASES |
| MS61 | S records the current mark; the later landing of R6 records none, or the stamp from before the commit (two) | S5-MARK2 (a); (b) |
| MS62 | the `failed` counters are not in the size | S5-RECFULL |
| MS63 | an answer to `broken-sync` is void when the failing object is located ok | S5-KEEPMINE (i), (ii), (iii) |
| MS64 | the ask after a broken pull is formed from the facts before it: no second build; no second read of the record (two; the second is run in 2b) | S5-ANSWER (c); (f) |
| MS65 | after a failed S a later run goes on at Table T | S5-S-FAIL (a), (b), (c) |
| MS66 | a kept choice is dropped when the run ends `unchanged`; when it ends in an ask (two) | S5-CHOICE-RESTORE |
| MS67 | no repair before S in a later run; `gone` ignored (two) | S5-S-REPAIR |
| MS68 | Rust refuses `Hash` in `Failed`; allows it in `Published`; the fake checks no phase (three) | S5N-PHASE; S5N-PHASE; S5N-VEC |
| MS69 | N26, or N27, does not hand the mark on; overwrites a `mark` the record has (three) | S5N-MARK |
| MS70 | T4 without L pushes over a plain push pending although a warning holds | S5-MARK (h) |
| MS71 | R12 is tested without R11 after a failed write | S5-ANSWER (j) |
| MS72 | an empty `supersedes` is written as `[]` | S5N-SUPERSEDES |
| MS73 | after an answered pull broke, the run goes on to a push | S5-BROKEN-LIST |
| MS74 | N29 hands the pull's inherited packs to S's pending | S5N-ADVANCES |
| MS75 | `finish` builds its choice by the E1 rule | S5-SHOWN; S5-FINISH (i), (ii), (v) |
| MS76 | an ask lists only the tips it offers; `own` says nothing of a root that is gone; `settles` left empty (three) | S5-SHOWN |
| MS77 | `ownUnreadable` not computed on `restored-pull` and `neutral` | S5-ASK-LIST |
| MS78 | whether a pull began is read off the pending's id | S5-FINISH (vi) |
| MS79 | a dropped `theirs` push choice sets `interrupted` | S5-THEIRS2, S5-S-REPAIR |
| MS80 | `finish` replaces a recorded choice by the empty one | S5-SHOWN; S5-FINISH (iii) |

## Risks and trade-offs

**Size.** The design's row says 1,500 to 1,950. S4b's row said 1,350 to 1,650 and the merge was about 9,600, a factor near 6. These are estimates by comparison with the merged files, not measurements.

| Stage | Production | Tests | Fake and vector code | Generated JSON | Sum without JSON |
|---|---|---|---|---|---|
| 1 | 775 (Rust 580, TS 195) | 2,010 | 875 | 1,200 | 3,660 |
| 2a | 1,230 | 2,640 | 260 | 0 | 4,130 |
| 2b | 1,075 | 2,450 | 250 | 0 | 3,775 |
| 2c | 450 | 800 | 50 | 0 | 1,300 |
| Total | 3,530 | 7,900 | 1,435 | 1,200 | **12,865** |

By MC-15733's practice, passing 1.5 times a stage's sum stops and asks: 5,490, 6,200, 5,660, 1,950. PR 2 (about 9,200) gets one Gate 2 per commit (2a, 2b, 2c), by the orchestrator's disposition.

Against r3: about 60 more production lines (the three members every ask shows; `finish` itself gets smaller) and 360 more lines of tests, most of them S5-SHOWN and the arms with another PC.

**Accepted or named limits**
- A landed pull followed at once by an edit, and a first-commit restore, look alike while the record says `committing`. The run asks and says a restore is possible.
- After a commit key was damaged and recovered (its `seq` restarts), a not-landed pull is dropped and classified, not resumed.
- DESIGN C5 stays as ruled: an unchanged PC takes an unconnected newer sync with a notice, even when this PC's own last root has left the folder. The previous state remains in store2's restore points.
- When this PC's base root is gone and the record is from S4b, `base.supersedes` is absent, so a long-superseded root that returns asks once more.
- 256 verify-failed roots would fill `supersedes`; the loser would then ask again. A verified push clears the list.
- A crash after the begin that replaces a landed pull (Keep mine, or Use another sync) loses the copy of a held store when only the old stage had it; the root then carries the parent's entry or names the store as left out, and the store question offers only this PC's copy.
- A crash inside a write-back makes the next Sync ask about that store, although it was not changed by anyone. The page cannot tell.
- An undecided store question comes back at every Sync, and without another question it stops that Sync's push until it is answered. A store that a plugin writes all the time can therefore ask again after each write to a broken copy; "this PC's copy" ends it.
- A damaged record loses its held entries with everything else in it; a half-written store can then no longer be recognised.
- When "Use" over a gone sync fails after its begin, the next run no longer knows of the interrupted pull. It still names a restore when the record has a `mark`. This PC's data is then a local change like any other.
- When that happens over a pull whose commit was never confirmed (`committing`, ask `neutral`), the next question says "restored" although only this PC's own commit may have replaced the data: nothing recorded tells the two apart. The first question said a restore was possible.
- A record from S3 to S4b code has no `mark` until its first landing or push advance. Until then a `.bin` restore over shared content and an in-app restore point are published without a question. No released build writes such a record.
- A restore that leaves this PC equal to its base is named late, at the first Sync after an edit, and once.
- An interrupted Publish that a restore then made pointless (this PC equals its base) stays recorded, and each Sync answers `unchanged`. The first edit brings the question, which names the restore.
- With no base, no `mark` and no recorded choice, a restore is not named: a plain first push killed before its root, or a join that never landed, then a restore, then an empty folder: the first push goes up without a question, as DESIGN C1 says of every first sync. In the first case the pending does hold a mark; the plan chooses not to compare it, since the folder is empty and nothing is superseded.
- An answer to `broken-sync` walks the broken sync once more, and can meet the low-space question of that pull again. Cancel there ends the run; Continue leads to Keep mine.
- When the broken sync has become whole in the meantime, "Keep this PC's data" ends in a pull. This PC was unchanged, so nothing is lost; the result says `pulled`.
- A pull that broke behind its begin leaves the files it added. When a chat here already named one, this PC counts as changed, and the question is `diverged` although nobody edited anything. An interrupted pull is then asked about instead of resumed (R3 compares the state), as in S4b.
- A repair before S helps only for what this PC still holds. If t lost a file that an edit removed here too, the choice is dropped and the person is asked once more (DESIGN 5.1.2 step 7 says the same of a t that is gone).
- A plugin that writes to a half-written store between the crash and the first Sync after it cannot be told from the half write: `at` is recorded only at that Sync. The write-back, or the finish from the stage, then overwrites it without the question of MC-16039 item 1. The accepted design has the same window for the started store.
- A classified pull builds this PC's state twice. Reusing the first build would need a new contract between the two and saves only time.
- A write-back writes a side store on a live page, then reloads. A plugin writing the same store in that moment can lose its write, as with a `.rtb` restore.
- The state check on `use` can ask again when a background job saves while the question is open. That is the safe direction.
- Nothing runs TypeScript against Rust before the sandbox rows; the vectors are the only binding, as in S4.
- `finish` while another PC's sync is in the folder takes a second Sync: the first completes the interrupted one, the next asks about the other. That is the ruling (MC-16031, confirmed).
- After `finish`, this PC's old base root that was damaged and later arrives whole asks one more question when T does not name it. Superseding it unasked is what `finish` no longer does.
- **A damaged index of a pack this PC's own unfinished push published makes the verify of every later push fail**, because each push begin takes the packs over; a recorded Keep mine or Publish then ends every run at D9. It exists today for ordinary pushes, needs real damage to that one file, and loses no data. S is not affected (N29). The ways out are in row G-t ("Records"); the follow-up aimed at S6 is in "Open items".
- When the root of an interrupted sync has left the folder, its device and time are known nowhere on this PC, so `neutral` and `mixed` cannot name it. If S7 wants the name, one optional member of the pull pending holds it; that is free until the first release that writes the record.

**No new product restriction** is introduced beyond the rulings. The held store is named, not blocked; its scope is one store on one PC, its authority MC-16030, the asset protected is the other PCs' copy.

**Decisions this plan proposes**

| Decision | Kind |
|---|---|
| Two begins with `over` instead of a general replace command | technical, no MC needed |
| Restore recognised by store2's stamp, against one `mark` in the record; no question when the restore changed nothing against the base | technical, reading of MC-12979 item 11 |
| Q11: the list is three-way where the base allows, else two-way, with "cannot be listed" (recommendation taken) | scope cut: no per-message list; follow-up only if S7 asks |
| Q12 (a): a pull too large for the record stops before any write and offers Keep mine | product ruling, made: MC-16039 item 4 |
| Q13 (b): the unreadable record's bytes are kept aside (recommendation taken; MC-14972 already rules the replacement) | technical |
| Q14 (b): restart first, nothing recorded (recommendation taken) | technical, DESIGN 5.1.2 obligation |
| `mixed` "Use <device>'s" always finishes from the local stage (narrows DESIGN 5.3 step 9, extends MC-16037 to the case where the root is still there) | product ruling, made: MC-16039 item 3 |
| A held store is built as its whole copy; one write-back at the end of a run | technical |
| A `mine` answer without a store decision publishes the whole copy and leaves the question open | technical: the safe reading of MC-16039 item 1 |
| "The synced copy" is not offered when that copy no longer exists anywhere this PC can read | technical: there is nothing to offer |
| `finish` only completes the interrupted sync; the question names every other current sync | product ruling, made: MC-16031, confirmed 2026-12-24 |
| An ask also says when this PC's own last sync is gone from the folder, since `use` supersedes it | technical: disclosure only, no behaviour changes |
| A damaged index of an own handed-on pack stays a stop until S6's clean-up | scope cut: follow-up issue below ("Open items") |

## Finding dispositions

Against `Agents/stages/410/S5-gate1-r3.md`, under the direction of `S5-advisor-r3.md`.

| Finding | Disposition | Where |
|---|---|---|
| H1 | **ADDRESSED**, in the reviewer's form. Closure 1: E5 and 2b item 2 state the choice `finish` records: the pending's own, unchanged, or `snapId: null` with an empty X; no rule of E1 applies, the damaged-own-root clause included. Closure 2: S5-FINISH (i) and (ii), each for `restored-pull` and `neutral`, with the stated end; plus the advisor's two arms, (iii) and (iv). Closure 3: MS75, red in (i), (ii), (v) and in S5-SHOWN | E5, 2b item 2, S5-FINISH, MS75, MS80 |
| E1 | **ADDRESSED**: no notice for a dropped S | D9, "Warnings", 2b item 3, MS79 |
| E2 | **ADDRESSED** | S5-I1 |
| E3 | **ADDRESSED** | "Records" |
| E4 | **ADDRESSED**, in both places | "Warnings", named limits |
| E5 | **ADDRESSED**. Confirmed in the source: `planCommit` compares a length only for a leaf named twice, while `locateAll` compares the size of each asset, inlay and side | S5-KEEPMINE (iii) |
| Section 2, a same-id `finish` that breaks before its begin | **ADDRESSED**: `pullPrepare` reports `began` | 2a, "After a pull that broke"; S5-FINISH (vi); MS78 |
| Section 3, a fourth question | **ADDRESSED**, for all 16 asks, by my own pass; and made an invariant with a generated test, so that it does not rest on another manual pass | "The sweep" A, S5-I9, S5-SHOWN |
| Section 3, three crash pairs missing from table C | No change: the verdict finds each covered elsewhere (H2 and R6; the named limits; 2b item 4) | - |
| Improvement 1 | **ADDRESSED in part, the rest a named limit.** For S the cause is removed (N29). For an ordinary push and a recorded `mine`: row G-t and a follow-up for S6. No hand-on filter and no verify change in PR 1, by the advisor's direction | N29, MS74, named limits, "Records", "Open items" |
| Improvement 2 | **ADDRESSED**, as a list instead of a boolean, on every ask | `tips`, S5-ASK-LIST, MS76 |
| Simpler path | Taken for H1. No rewrite alternative is added: neither the verdict nor the advisor names a structural cause | - |
| Rounds 1 and 2 | F1 to F4 and G1 to G3: closed, by the round 3 verdict and those before it | - |

**Where I differ from the advisor's text.** (1) Part 3's clause "this PC's own base where the ask says its root is unreadable" does not cover a root that is *gone*: `use` supersedes it on `rolled-back`, on `competing` and over a gone target. I kept the effect, which S5-BASE-LOSER needs, and let the ask say it (`own`). (2) The invariant does not kill the mutant of part 3 by itself; the second rule of `choiceFor` does. (3) One list of tips does not name the interrupted sync when it is no tip any more, so `target` stands beside it.

## Premises

REOPENED means read in the source at 34f043794. For r3 I read again what the findings and the sweep touch: `base.rs` (record transitions), `push.rs` (phase table, begin, preconditions, verify, recover, repair), `syncPull.ts` (prepare and the additive phase), `pullRecovery.ts`, `pullCommit.ts`, `syncPush.ts` (entry, build, publish, repair), `syncView.ts`, `tips.ts`, `localState.ts`, `locate` in `view.rs`, and the push commands and pull harness of the fake. The other rows keep their mark from r1a and r2 and were not opened again. For r4 I read again only what its parts touch: every reader of `packs` in the Rust half and the page, `classify_pair` and `build_view`, the pending's members, `pullPrepare`, `locateAll`, the leaf comparison of `planCommit`, `repairOwnTip` and `tips.ts`, all identical at fe7c041d2.

| Premise | Status |
|---|---|
| `begin_push`/`begin_pull` create every pending; `begin_pull` writes `choice: None`; `advance_pull` sets pending null; `drop_pull` refuses committing (`base.rs`) | REOPENED |
| `push_begin` with `choice` skips preconditions 2 and 4 but never `pull-pending`; `begin_push` clears `base_state` (`push.rs`, `base.rs`) | REOPENED |
| `push_publish_root` refuses a root that omits a verify-failed id (`push.rs`) | REOPENED |
| `run_recover` acts on push pendings only and ignores `choice` | REOPENED |
| `stage_objects` and `stage_read` need no pull pending; an existing staged copy is replaced (`pull.rs`, `stage.rs`) | REOPENED |
| `pull_flush` needs a pull pending; `absent` is a missing file key (`pull.rs`) | REOPENED |
| `landedPhase` reloads right after `pullAdvance` with no seam; W2 counts every non-`flushed` answer as a failure (`pullCommit.ts`) | REOPENED |
| r2 drops, then begins; r2 and r4 look at values only, never at a restore (`pullRecovery.ts`) | REOPENED |
| `pushInSession` returns `unchanged` before recording anything; `publishBuild` can run twice through `RebuildSignal` (`syncPush.ts`) | REOPENED |
| `pullPrepare` builds state again after any earlier classification (`syncPull.ts`) | REOPENED |
| `withReplaced` stamps `seq` and `epoch`; ordinary saves carry unknown fields; `finalWrite` of a recovery install stamps `install`; imports commit with `label: 'import'` (`commitKey.ts`, `schema.ts`, `recoveryPick.ts`, `importTree.ts`, `importStream.ts`) | REOPENED |
| A bulk commit's final key is two above its base when no peer saves under its marker; an ordinary one is one above (`commit.ts`). The pull commits under the hold, so no save comes between | REOPENED |
| `dbWriteLock` stays held after a landed pull, so a flush would wait | INHERITED FROM SIZING (DESIGN 5.1.2) |
| Shard entries hold `chaId`, `name` and chats; a fresh profile has `characters: []` | REOPENED |
| A chat's core unit `f` holds every chat field except messages, alternatives, tail state and volatile fields, so its `name` (`codec/chat.ts`) | REOPENED |
| The view answers `sightings` but no `firstSeen`, and no marker copies | REOPENED |
| `.bin` import leaves side stores alone | UNCERTAIN; the plan does not rely on it (after any restore the started store is asked about unless it holds a whole version) |
| `applySideAction` clears, then writes line by line, so a cut write can leave any part (`sideStores.ts`, `restoreSection`) | REOPENED |
| The vector tree is the only synced side with files to flush; the others live in the browser (`pullWriteSet.ts`, MC-15734) | REOPENED |
| `need` is true for an object outside R unless it is in one of the push's own packs; `locate` answers from every location whatever root names it (`view.rs`) | REOPENED |
| `begin_pull` and `advance_pull` accept any ok root that is not verify-failed, this PC's own base included (`base.rs`) | REOPENED |
| A pull records `lineage` only at `pull_committing` (`base.rs`), so an earlier target is known by id alone | REOPENED |
| `finishLanded(null)` marks the reload and reloads, with no hold to release (`devSyncSandbox.ts`, the only wiring today) | REOPENED |
| A page `.bin` import passes the base's content index and takes the keys of equal units (`prepareImport`, `importCarry` in `importTree.ts`), so the table keeps hits; a restore point goes through `Committer.restore`, which stamps (`restorePoints.ts`, `commit.ts`) | REOPENED |
| hits 10 of 15 and 8 of 13 after a real `.bin` import, with a changed stamp | INHERITED from the Gate 1 verdict (its run; probe source read, not run again) |
| An `.rtb` restore mints new unit keys | INHERITED from the Gate 1 verdict; the plan needs only its stamp (`label: 'import'`, `rtbRestoreInstall.ts`, REOPENED) |
| Only a fresh first key drops the stamp, and the recovery install that follows stamps again (`commitKey.ts`, `recoveryPick.ts`) | REOPENED |
| `push_begin` without a `choice` over a push pending with one is `needs-choice`; own verify-failed roots are ignored by name in `preconditions`; `push_begin` clears nothing at the top level | REOPENED |
| `view.kept` is the view without own verify-failed roots; `tipsOf` must be given it (`tips.ts`, `syncView.ts`) | REOPENED |
| `pushInSession` answers `unchanged` only when no push is pending | REOPENED |
| `unitEdit` and `peerCommit` commit with `label: 'import'` | REOPENED |
| `s4a_vec_the_consumer_takes_a_section_in_the_documented_shape` fails on this Windows host and passes in CI | INHERITED FROM the S4b handoff, not checked |
| An authentic malformed object stops every pull `damaged`/`invalid`, and `locate` answers ok for it | INHERITED from the Gate 1 round 2 verdict (its run, TypeScript fake; probe source read, not run again); the `invalid` stops and `locate` REOPENED |
| Every `missing`, `damaged` or `invalid` stop comes before `pull_committing`: in `prepare`, the additive phase, or `planCommit`; later stage reads are `io` (`syncPull.ts`, `pullCommit.ts`). So `drop_pull` is never refused after one | REOPENED |
| **A pull that breaks behind its begin can move this PC's state with no edit.** The build counts every asset and inlay that a local chat names and that exists here (`syncPush.ts`), and the additive phase writes missing ones before a later object is found broken | REOPENED and run: scratch diagnostic on the TypeScript fake (vitest 4.1.12, 1 file, 1 test passed). Target with an authentic inlay that is no inlay plaintext, plus one asset. Asset not named here: the second run resumes and stops `damaged`/`invalid` again. Asset already named here: the second run answers `dropped`, nobody having edited |
| `locateAll` asks only for objects that are not `equal` and leaves this PC lacks, while a verify checks the whole closure given to it, so a landed pull does not prove that its root is complete in the folder (`syncPull.ts`, `push.rs`) | REOPENED, traced, not run |
| `repair_begin` checks only for a newer view and the phase (`Idle`, `Advanced`, `Failed`), and packs written in `Repair` are not named in `pending` (`push.rs`) | REOPENED |
| `need` with `inR: true` is false exactly where the closure check of a verify would fail, so `gone > 0` means the verify must fail (`view.rs`, `push.rs`) | REOPENED |
| `Hash` is refused in `Failed`; `hash_assets` changes no phase and writes nothing; the fake's `hashAssets` checks no phase | REOPENED |
| `begin_pull` sets `choice: None` and carries only packs from the replaced push, so its mark would be lost (`base.rs`) | REOPENED |
| A side write clears then writes, an asset write goes through a writer that is finished onto its key, an inlay write touches a meta and a body key; a failed inlay write may leave a value that is neither version | Traced from `pullCommit.ts`; the inlay store's own order was not opened. UNCERTAIN, and the plan is right either way |
| **Nothing needs the packs of S's pending.** All readers: `push_verify` through `pending_packs` (the harm: a damaged index fails it); `need` through the same function, where S asks nothing and the repair before S asks with `inR: true`, so R answers; `recover` (a count, and a list only tests read); the hand-on in `begin_push` and `begin_pull`; `base_read` and its parser (no page code uses the ids). The one cost of an empty list: after a dropped S the next push uploads again what lay only in those packs, as after every ordinary landed pull today. S6's GC rule reads them too (DESIGN 6); it is not written, and an ordinary landed pull drops them the same way | REOPENED (`push.rs`, `session.rs`, `view.rs`, `base.rs`, `baseRecord.ts`, `syncPush.ts`); traced, not run |
| A damaged index fails a verify only through the pack list; with the `.rti` gone the pair counts as invisible and passes that step (`push.rs`, `pack.rs`) | REOPENED |
| The pull pending holds its target's `snapId`, `state` and manifest oid, no device and no time (`base.rs`) | REOPENED |
| Under the rules of this plan every loser is one S5-I9 allows, over all generated folders | Run on a prototype of S5-SHOWN with the real `tipsOf` (Node 26.13.0, exit 0): 36,180 folders, 96,132 answers, 0 violations, about half a second. With `finish` built by E1: 3,272 answers fail the separate `finish` rule (3,256 of them the `settles` check too), and none fails the loser rule. With only the offered tips listed: violations on six asks. With `own` limited to a damaged root: violations on `rolled-back`, `competing`, `restored-pull`, `neutral`. The three cases that share the facts of another one (`broken-sync`, `empty-publish`, `held-store`) were counted, not run apart. The prototype is my reading of the rules, not the code; it shows that the rules agree and that the dimensions are affordable |

The brief names rules PR1 to PR4 of `S4a-advisor-r1.md`; that file calls them R1 to R4. They are followed as: seam table (stage 1), status tables (2a, 2b), one statement per behaviour, no growth of the rule set inside review.

## Open items

**Product questions:** none. MC-16031, as confirmed, decides H1.

**Two readings for the orchestrator**, neither blocks PR 1 or commits 2a and 2b
- *The second confirm of MC-16036.* The plan asks it on `join` only, as in r3. A PC with no base that restored an **empty** backup during its interrupted join gets `restored-pull`, and Keep mine there publishes the empty PC without the counts. The ruling's words ("When this PC has no characters and no chats, Publish asks once more") cover it. Recommended: in 2c, ask it for every `mine` without a base, with the fingerprint of the ask it follows (one clause, one arm in S5-EMPTY). Not changed here, since it is outside the six parts.
- *`neutral` and `mixed` without a device name* when that sync's root is gone (named limits). Recommended: wording in S7; alternatively one optional record member before the first release.

**Follow-up issue to file (aimed at #410 S6; scope cut)**

> **Sync folder: a damaged index of this PC's own unfinished push stops every later publish**
> When a push is interrupted, the next one takes over the packs it had already published. If the index (`.rti`) of one of them is damaged, the verify of every later push fails, and a recorded "Keep this PC's data" then ends every Sync before any pull or question. No data is lost; until this is fixed the way out is to forget the folder, or, without a recorded choice, a pull that lands.
> The confirmed clean-up of S6 already lists damaged indexes. Needed there: one acceptance row and test. *A damaged index of a pack that this PC's pending push names is offered by the clean-up; after the confirm the next Sync publishes, with a plain push pending and with a recorded Keep mine.* If that does not hold, a begin should not take over a pack whose index reads damaged.
> Source: Gate 1 round 3 of #2585, improvement 1; DESIGN table G2, row G-t.

**Orchestrator dispositions** (confirmed)

1. Own last sync unreadable while a *separate* tip exists: the full list is asked with that warning, not Publish / Cancel alone, because Publish would silently supersede the other PC's data (T8b, T10c).
2. A joining PC that finds only unreadable syncs gets the same kind of question (T2).
3. MC-16036's second confirm also applies when the record was damaged, since the PC then joins again.
4. A single older sync that this PC once superseded is treated as a rollback (T7a).
5. A restore warning already named and answered is not repeated when that Publish is resumed.
6. PR 2 gets one Gate 2 per commit: 2a, 2b, 2c.
7. A restore that leaves this PC equal to its last sync is not asked about: item 11 of MC-12979 asks "before publishing", and there is nothing to publish. The question comes at the first Sync after an edit. (Reading 7 of r2, confirmed; the round 2 reviewer found no conflict.)
8. After Cancel, the restore question comes back at every Sync until it is answered. (Reading 8 of r2, confirmed in the same way.)

**Other**
- MC-16038's numbers: the estimate is above the 7,000 to 10,000 the maintainer was told.
- Round 3 was the third consecutive substantive reject; the senior-advisor's direction (`S5-advisor-r3.md`) is followed here. Its rule for a fourth reject on the same seam: stop revising prose, approve stage 1 and commit 2a, build S5-SHOWN first, and let its failures write the 2b text.
- Stage 1 changed in one value (N29, `packs`) with its rows. Nothing else in this revision touches Rust.
- No location survey is needed.
- Artifacts of r3, all under `%TEMP%\risu-b715\sync5\scratch-plan`: `probe-r3\additive.probe.test.ts`, `vitest.probe.config.mjs`, `probe.json` (the diagnostic's result), `out.txt`, `.vite\`; `r3\` (the edit scripts of this file). Command: `vitest run --config <probe-r3>/vitest.probe.config.mjs --maxWorkers=2`, exit 0. Nothing in the repository was changed.
- Artifacts of r4, under `%TEMP%\risu-b715\sync5\scratch-plan\r4`: `shown.probe.mjs` (the prototype), `out.txt` (its four runs), `edit.py` (builds this file from the frozen r3), `r3-r4.diff`. Command: `node shown.probe.mjs <worktree>/src/ts/drive/sync/tips.ts plan|finishE1|noTips|noOwn`. Nothing in the repository was changed.
- Diff check, r4 against `plan-r3-frozen.md`: 67 hunks, 67 of them mapped to an item of the brief, 0 not mapped. First line of each hunk in this file, by item (a hunk with two causes is listed twice): item 1: 50, 195, 264, 348, 651, 656, 682, 845, 929; item 2: 227, 237, 457, 478, 508, 571, 892; item 3: 426, 569, 584, 824, 916; item 4: 278, 280, 282; item 5: 82, 379, 410, 874; 6, E3, S7 obligation: 784; E1: 167, 231, 465, 532, 694, 696, 934, 936; E2: 816; E4: 233, 1086; E5: 911; `began`: 517, 590, 676; title and base: 3, 5; summary: 14; this change list: 17, 19, 37; test and mutant lists: 412, 618, 764, 1047; estimates: 14, 1061, 1065, 1067, 1069; limits and decisions: 1096, 1117; dispositions: 1123, 1127; premises: 1145, 1190; open items: 1199, 1225, 1229.
