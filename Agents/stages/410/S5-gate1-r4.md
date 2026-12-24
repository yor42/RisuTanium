[EDITORIAL]

# Gate 1, round 4: #2585 (#410 S5), PLAN-S5.md r4

Dispatch `sync5-g1r4`. Fresh reviewer; I wrote no plan revision, verdict or advice.
Snapshot: branch `claude/sync5`, HEAD fe7c041d2, no application code changed. Against 34f043794, `src-tauri`, `src/ts/drive` and `src/ts/storage` differ only in `src/ts/storage/tests/nodeIndexPage.test.ts`. "Plan:N" is a line of `Agents/stages/410/PLAN-S5.md`.

## Summary

| Part | Verdict |
|---|---|
| Stage 1 (PR 1, native half) | **APPROVE**. Safe to merge alone; the text is final enough to implement |
| 2a | **APPROVE** |
| 2b | **EDITORIAL**: one sentence missing (N1) |
| 2c | **EDITORIAL**: one type and one carried item (N2, N3) |

- No SUBSTANTIVE finding is open. H1 is closed, the advisor's two extra arms included.
- My own sweep over the 16 asks found no answer that supersedes or discards something its ask does not show.
- No plan revision is needed. N1 to N3 can go on the implementation checklist beside C1.
- All planned tests and mutants are still designed only. This verdict covers the plan, not behaviour.

## Findings

All three are EDITORIAL, follow-up class known-limitation (non-blocking). None changes PR 1.

### N1. EDITORIAL (2b). The plan does not say that S is published in the landing run although the recorded choice is no longer valid

- E5 and S5-FINISH (iii) publish S when a tip outside X exists (Plan:264-271, 929). The hook in `landedPhase` checks only that t is an ok root (Plan:682-692). R10 reaches the same hook without a question.
- After the base advance, a later run (D9) checks `choiceValid` first. For the same outside tip it drops the choice and asks (Plan:167, 694). DESIGN 5.1.1 and 5.1.2 step 7 also say an invalid choice is dropped.
- So the outcome depends on the crash point: "S and V2" in the landing run, "T, V and V2" after a crash behind the advance. Both are loud. S supersedes only X, which the person was shown, so no data is lost.
- The arm "an outside tip first: S dropped, asks" of S5-THEIRS2 (Plan:934) does not name its crash point. An implementer who injects the tip before the landing gets the other outcome and may take it for a bug.
- **Correction:** say that the landing run publishes S without checking for outside tips, and that a later run checks. Name the crash point in the S5-THEIRS2 arm. Add the difference to the DESIGN amendments in "Records".

### N2. EDITORIAL (2c). `SyncAsk.diff` holds one list, the text promises one per tip

Plan:471 has `diff: SyncDiff | null`; `diffOf(local, tip, base)` returns one `SyncDiff` (Plan:772); Plan:776 says "one diff per tip in `use`, plus the pull target". With two tips S7 cannot render item 9's list per choice from that type. **Correction:** key it by snapId, for example `Readonly<Record<string, SyncDiff>> | null`. It is null until 2c, so 2a is not affected.

### N3. EDITORIAL (2c). Carried item C1 needs three details the text rules out today

C1 asks the second confirm for every `mine` without a base. The text still says that `key` holds the case `join` for it (table of `key`, 2a) and that it "applies to `join`" (2c). Under C1:
- the key takes the case of the ask it follows (and its pull id and phase where that case has them);
- `empty-publish` after `restored-pull` or `neutral` carries that ask's `target`, `own` and `stores`. Otherwise `mine` supersedes an interrupted sync the second question does not show, against S5-I9;
- T1 stays excluded: the folder holds no sync, so there is nothing to count.

S5-SHOWN should then build `empty-publish` over those cases too, not only over `join`.

## 1. The r3 to r4 diff

Executed: `diff -U0` gives 67 hunks, as the plan states. I read every hunk and every deleted phrase.
- Each hunk serves H1, the tips on every ask, S5-I9 and its test, the sweep columns, N29, the named limit, E1 to E5, `began`, or bookkeeping. None is unmapped.
- Nothing an earlier verdict confirmed is broken. I checked in particular: Table R rows, `key` (`tips` has the ids `key` already had; `own`, `target` and `settles` are shown only), the drop rule after a broken pull, the hand-on of `mark`, `overOf`, held stores.
- `ownUnreadable` on `restored-pull` and `neutral` is in `key`. It is the same before and after `finish` finds T broken, because it reads only the own root and the tips. The waiting answer still acts.

## 2. H1 and E5

**Closure conditions of round 3:** 1 met (E5; 2b item 2). 2 met: S5-FINISH (i) and (ii), each for both asks, with the stated end. 3 met: MS75, red in (i), (ii), (v). **Advisor's arms:** recorded choice with a later tip is (iii); crash before the commit with another tip is (iv).

**Attack on E5**

| State | Outcome | Judged |
|---|---|---|
| Crash before the begin | the old pending stands, R2, R7, R8 or R9 asks again | sound |
| Crash after the begin, before the commit, T the only tip | R3: `baseSeq` and `pre.state` are the new ones, so the earlier restore no longer counts; finished, as answered | sound |
| The same with another tip, or with an edit | R4 drops it; the record's `mark` still names the restore; full list | sound |
| Crash during the commit | R5 to R8 with the new `baseSeq` | sound |
| Crash after the landing | R9 to R12; base T; without a recorded choice no S | sound |
| Crash after the advance, recorded choice, later tip | D9 drops the choice, full list | sound, see N1 |
| T no longer a tip (U names it) | the begin needs only an ok root (`syncPull.ts:468-471`); base T, then T5 pulls U or `competing` lists it | sound |
| Own root damaged or gone | not superseded; if it returns and T does not name it, one more question | named limit |
| T breaks before the begin | `began` is false, the older pending of the same id stays, `use` per tip | sound; MS78 |
| T breaks behind the begin | the new pull is dropped, Table T asks with the restore | sound |
| A second restore, a second `finish` | the empty choice is reused, `settles` is empty | sound |

`pull_begin` is the first write of `prepare` (`syncPull.ts:561-567`), so `began` can be reported exactly.

## 3. My own sweep, then the comparison

I wrote my table before I opened the sweep section (`own-sweep.md`). Method: for each ask and answer, the losers of X, the PC's own data, the replaced choice and the stores, each looked up in the ask's members.

**Result: 16 of 16, nothing decided unseen.** My table and the plan's columns agree on every row. Three points I tested harder:
- `publish`, `mine`: X takes the ids of a replaced choice. They are not in this ask, but they were shown when that choice was made, and none is a tip now. Within S5-I9.
- `rolled-back`, `competing` and a gone target, `use`: this PC's own last sync is a loser. `own` now says it is gone or damaged.
- `mixed` and `worn`, `mine`, and `restored-pull` when the store is unreadable: the store that was cut off half written goes up as the synced sync's whole copy (MC-16030). It is in neither `items` (R11 exempts the started side, `pullRecovery.ts:219`) nor `stores` (changed ones only). This is **not** a finding: no sync is superseded, no value of this PC is lost, the ruling fixes the outcome and offers no alternative, and `did.held` reports it. See improvement 2.

## 4. Can S7 render the ruled copy from the ask alone?

Yes for 15 of 16, checked against items 9, 11, 15, 16, 17 and 18, DESIGN 5.1, 5.2.3, 5.3 step 9 and 7, G-s and the MC-160xx texts. The gaps:
- the per-tip list of item 9 where there are two or more tips: N2;
- `empty-publish` under C1: N3;
- the device and time of a target whose root is gone, and "recommended when this PC is empty": both named in the plan, the first accepted by disposition.

`rollback` now has the older sync's device and time; `worn` and `mixed` have the target.

## 5. S5-I9 and S5-SHOWN

- **The designer's claim is right.** Executed: with `finish` built by the E1 rule, no answer fails the loser rule. 3,272 answers fail the separate `finish` check, 3,256 of them also the `settles` check. Listing every tip makes H1 invisible to S5-I9 alone.
- **Neighbours.** I extended a copy of the prototype with four mutants, all caught:

| Mutant | Caught by |
|---|---|
| the ask has no `target` | loser rule, on all four asks of Table R |
| `settles` empty | `settles` rule |
| `finish` adds the current tips to a recorded X | `finish` rule and `settles` rule |
| `finish` replaces a recorded choice by the empty one | `finish` rule only |

- **Bounded:** 36,180 folders, 96,132 answers, about half a second, no random part.
- **Right reason:** the test judges the choice from the ask and the recorded choice, and `tips` against the real `tipsOf`, so it does not repeat `choiceFor`.
- **Sufficient for this seam.** It does not show that `mine` supersedes *enough*, nor that `syncRun` passes the right facts. S5-FINISH, S5-ASK-LIST and S5-GONE-LOSER cover that. Own verify-failed roots are not a dimension; S5-CASES covers them.
- The prototype is a reading of the rules, not the plan's code.

## 6. N29 with an empty `packs`, and PR 1

**Nothing else needs them.** All readers, from source:

| Reader | Effect of an empty list for S |
|---|---|
| `verify_run` through `pending_packs` (`push.rs:1494`, 1421-1431) | no envelope of an unrelated run is opened, and a damaged index among them no longer fails S. The closure check uses every complete pair in the view (`push.rs:1476-1477`, `view.rs:350-383`) |
| `need` (`view.rs:474-486`, 1127) | S asks nothing. The repair asks with `inR: true` (`syncPush.ts:1351`), so any good location counts |
| `run_recover` (`push.rs:1627-1639`) | a count, and `resume_published` with an empty list. Only `published()` reads that, in tests only; `begin_verify` needs the snapId alone (`push.rs:404-407`) |
| `begin_push`, `begin_pull` (`base.rs:442-445`, 500) | an empty hand-on to S2 or to a later begin |
| clean-up of tables, temps and stages (`base.rs:993-1016`, 1021; `stage.rs:315-333`) | reads generations and the pull's id, never packs |
| `valid`, `baseRecord.ts:208` | an empty list is valid |
| S6's GC rule | not written. S's closure is t's closure and stays live through the root of t |

A crash before S's root (`absent`), after it (`present`) and after a failed verify all work with an empty list. The only cost is the one the plan states: after a dropped S, objects that only those packs hold are uploaded again, as after any landed pull today.

**PR 1 alone: safe.** The change to N29 has no effect on live callers: `begin_pull` writes `choice: None` today and no caller passes one, so `pull_advance` still ends with a null pending. The three changed live commands are as round 3 judged them. The two N29 texts, the DS34 to DS38 sentence, S5N-ADVANCES and MS74 agree. N1 to N3 touch no Rust, wrapper, vector or fake rule. **The text is final enough to implement.**

## Rebuttals and dispositions from the previous round

- H1, E1 to E5, the same-id `finish` (`began`), the fourth question, improvement 2: **ACCEPTED**.
- "No change" for the three crash pairs missing from table C: **ACCEPTED**, as round 3 itself found them covered.
- Improvement 1 in part, the rest as row G-t with a follow-up for S6: **ACCEPTED**. It loses no data and needs real damage to one own file.
- The three differences from the advisor's text (`own` for a gone root, the second rule of `choiceFor`, `target`): **ACCEPTED**. The runs above confirm the second.
- Dispositions for r4 readings 1 and 2: consistent with the rulings. For reading 1 see N3.

## Maintainer questions

None.

## Non-blocking improvements

1. **Do not publish S when its decision is already overtaken.** Another PC may have settled the same competition as W (parent T, superseding V). `finish`, or R10, then publishes S beside W: executed, tips {W} become {W, S}. S holds T's older tree under a new date, and every PC at W gets a question it would not have had. Nothing is lost without an answer. Condition: some current tip is outside the choice and none is in X. A gone target as the only loser must still get its S. Cost: one test in the hook and one arm.
2. **Let the ask name a store that is known to be half written**, not only a changed one, so that S7 can say on `mixed` and `worn` that the synced copy of it goes up. Cost: one state in `StoreChoice`, or a second list.

## Simpler path (advisory, MC-777)

None found beyond what r4 takes. `finish` now removes a rule, and one pure function builds every choice.

## Evidence

**Executed** (Node, exit 0 each)
- `node shown.probe.mjs <worktree>/src/ts/drive/sync/tips.ts plan|finishE1|noTips|noOwn`: the designer's prototype, run again. Same counts as its `out.txt`; 0 violations for `plan`.
- `node shown.mutants.mjs ... plan|noTarget|noSettles|finishRefresh|finishDrops`: my extension, results above.
- `node e5.probe.mjs .../tips.ts`: the tip rule over the end states of E5, on hand-made id lists. It does not run a `finish`, which does not exist yet.
- `diff -U0`, `git diff --word-diff`, `git diff --name-only 34f043794 HEAD`, `git status --short` (the same seven untracked files before and after).

**Read**
- The whole plan, the r3 verdict, the advisor's text, the dispositions, `Agents/mc/sync5.md`, DESIGN 0, 5, 7, 9 and the S5 rows, parts of gates.md.
- Rust: parts of `base.rs`, `push.rs`, `view.rs`, `session.rs`, `pack.rs`, `stage.rs`.
- TypeScript: `tips.ts`, `pullRecovery.ts`, parts of `syncPull.ts`, `pullCommit.ts`, `syncPush.ts`, and `pullAdvance` in the fake.

**Relied on from round 3:** G1 to G3 closed, the answer mechanism, the marks, held stores, N25 to N28 and N30 to N35. I met no defect there.

**Not run:** cargo, vitest, `pnpm check`, any build.

## Artifacts

In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-g1r4\`: `own-sweep.md`, `e5.probe.mjs`, `shown.mutants.mjs`, `rerun-*.txt`, `m-*.txt`, `r3r4.diff`, `word.diff`. Nothing in the repository was changed.
