RECOMMENDATION: PATCH, no rewrite. r4 is a short delta: `finish` only completes the recorded pull (the reviewer's form), every ask lists every current tip, a new invariant binds what an answer supersedes to what its ask shows, and N29 writes no packs for S as DESIGN:365 already says. Do not code stage 1 before the r4 text exists.

# Senior advisor, #2585 (#410 S5), after Gate 1 round 3

Dispatch `sync5-adv1`. Trigger: third consecutive substantive Gate 1 `[REJECT]` (gates.md:100). Snapshot: worktree `C:\Projects\RisuTanium\.claude\worktrees\sync5`, branch `claude/sync5`, HEAD 34f043794, no application code changed; untracked `Agents/mc/sync5.md`, `PLAN-S5.md` (r3) and the three verdicts. "Plan:N" is a line of `Agents/stages/410/PLAN-S5.md`; "DESIGN:N" a line of `Agents/stages/410/DESIGN.md`.

## Summary

- The three rounds are mostly separate defects in a large case table, and they are converging: 4 findings, then 3, then 1, with falling severity. A rewrite fails the MC-697 test.
- One seam did produce three of the eight findings (F2, G1, H1): the relation between what an ask shows, what `key` compares and what the answer's effect does. The plan binds the first two in one direction only. H1 is the other direction. The reviewer's "no common cause" holds for the mechanism and not for this seam.
- The reviewer's simpler form of `finish` is right. I found no state in which it strands the person, breaks DESIGN or a ruling, or loses data.
- **Blocking caveat for the orchestrator:** this advice changes one value in the Rust half (N29, `packs`). So PR 1 is not frozen until r4 is written.
- No maintainer question is required. One optional scope question is named under Q6.

## ROOT CAUSE

**What the rounds have in common.** Each round found a hole in a relation that cuts across the whole case table, and each fix was to state that relation once and sweep it:

| Round | Relation that had no stated rule | Now stated as |
|---|---|---|
| r1 F2, r2 G1 | the facts `key` compares can be computed again by the answering run | S5-I7 |
| r2 G2 | a warning reaches every publish that asks nothing | S5-I8 |
| r3 H1 | **what an answer supersedes is something its ask showed** | nothing yet |

F1, F3, F4 and G3 are ordinary single defects (a wrong premise, a missing sentence, a missing row, a control-flow gap).

**Why H1 exists.** The plan uses `key` as the proof of consent (S5-I2, Plan:750). `key` holds the sorted tip ids (Plan:458), so an answer given while V exists "matches". But `restored-pull`, `neutral`, `mixed` and `worn` show no tip except the pending target: `use` is empty, and the diff covers only the target (Plan:601, 717). r3 wrote down which members are shown and never compared (Plan:464). Nobody checked the reverse: members that are compared and never shown. The ask is built in one place and the loser set X in another (E1, E2, Plan:236, 253, 623), each from the current facts, with nothing that ties them.

**The reviewer's independence claim, tested.** Correct at the level of mechanism: the r3 answer mechanism is not at fault, and H1's text predates it. Not correct at the level of the model: F2, G1 and H1 are all on the seam ask / `key` / effect. F2 and G1 refused answers that should act; H1 acts on more than was shown. This matters for r4 only in one way: the fourth sweep question must become an invariant with a test, not another manual pass. The r3 sweep covered all 16 asks by hand and still missed H1.

## MISSED INSIGHT

1. **`key` is a staleness token, not a consent token.** Consent needs a second rule: the ids an effect supersedes are a subset of what the ask displayed. This protects the other PCs' data. Every existing invariant (S5-I2, I6, I8) protects this PC's data only, although the brief's failure scenario is "another PC's data silently superseded after an answered question".
2. **The plan departs from DESIGN in N29 and that departure is what makes the reviewer's improvement 1 worse under r3.** DESIGN 5.1.2 step 7 gives S's pending `packs:[]` (DESIGN:365). The plan hands it the pull's inherited packs (Plan:79, 342). S writes a root only, and its advance clears the pending, so those packs serve nothing. But `push_verify` takes its "this run's packs" from the pending (`push.rs:1494`, `session.rs:267-277`) and fails on a damaged index among them (`push.rs:1431`). With an empty list, S can only fail its closure check, which the plan's repair and `gone` rule already handle.
3. **A recorded `mine` has the same permanent stop as S.** D9 resumes a valid `mine` at every Sync and ends there (Plan:164). If its verify fails for good, every Sync ends before Table T. The reviewer named S only. This arm is not removed by point 2. It comes from S3's verify rule and DESIGN 5.1.1, and DESIGN's own table says a failed verify cannot be permanent (G-g, DESIGN:136), which is false for a damaged index of a handed-on pack.
4. **The ask cannot carry DESIGN's own copy in several cases.** `rollback` must name the older sync's device and time (item 16, DESIGN:50), but T7a returns `use: []` and no other member holds that tip (Plan:514). `worn` has no member for the target either. One list of all current tips on every ask closes H1's disclosure gap and these at once.

## RECOMMENDED STRATEGY

Patch. r4 is a delta of six parts; everything else stands on the three verdicts.

1. **`finish` (2b).** It completes the pull that is recorded. A recorded choice is reused unchanged. Without one it records nothing that supersedes. It never applies the E1 rule, the "own root is damaged" clause included. State which form the no-choice case takes (no choice, or a Theirs choice with no S and no X) and say what R3 does with it after a crash: with another tip present the pull is not resumed, it is dropped and the full list is asked. That outcome is wanted.
2. **One list on every ask.** Every ask carries every current tip (id, device, time, relation). `options.use` stays the subset that may be picked. Declared in 2a, as `stores` and `diff` are; filled for the Table R asks in 2b. A boolean "other syncs exist" is not enough: S7 must be able to name the devices, as the item 9 and 17 dialogs do.
3. **A new invariant, with a pure test.** Whatever an effect supersedes is one of: a tip in the ask's list, the pending target the ask is about, an id of the choice being replaced, or this PC's own base where the ask says its root is unreadable. The test generates small root sets over every relation, every pending phase and every own-root state, and checks each ask and each answer. It belongs to 2a's pure module. One mutant builds `finish`'s choice by the E1 rule.
4. **Sweep part A gains two columns:** what each answer decides, and where the ask shows it. All 16 asks. My own pass is under Q3.
5. **N29 writes no packs for S**, as DESIGN:365 says. Rust half: one after-state, the S5N-ADVANCES row and vectors DS34 to DS38. The designer first confirms nothing else reads them; I found only the verify, the recover reply and `need` (`push.rs:1494, 1627, 1635`, `view.rs:1127`), and packs written in `Repair` are not recorded (`push.rs:526-527`).
6. **The rest of improvement 1** is a named limit with a row in DESIGN's table G2 and one follow-up issue aimed at S6. Plus the reviewer's E1 to E5.

The designer writes r4 as a minimal diff, with no rewording elsewhere.

## The six questions

### 1. Structural cause, patch or rewrite

Separate defects, plus one seam without an invariant (above). **Patch.**

Against a bounded rewrite (gates.md:100):
- It would not remove a failure class the patch leaves. The one structural gap is closed by part 3 above, inside the existing pure module.
- It would cost more. No code exists, so a rewrite means a new plan of about 12,400 lines' scope. That reopens the record transitions, `mark`, `overOf`, `view.kept`, held stores and Tables R and T, which three fresh reviewers confirmed.
- The reject streak would reset while the same ground is exposed again.

Considered and not recommended: a product simplification that offers `finish` only while the target is the only tip and otherwise shows the list. It needs the maintainer to amend MC-16031, and it saves about one sentence of plan.

### 2. H1, the reviewer's form

Right. States checked (T is the pending target, B the base before the pull):

| State | After `finish` without a root of its own | Next Sync |
|---|---|---|
| T is the only tip | base T | nothing to do |
| T and a later V are tips | base T; V untouched | T10c `competing`, T as `own`, V listed |
| T continued as U | base T | T5 pulls U |
| T continued as U, V competing | base T; U and V untouched | `competing`, U and V listed |
| Another PC chose its data over T (W) | base T | T6 pulls W with the notice |
| A recorded choice (S, X) and a later tip V2 | S supersedes X only | `competing`, S and V2 |
| T is not an ok root, or breaks | no `finish`; `use` per tip (unchanged) | - |
| This PC's old root B is damaged | no root supersedes B | if B arrives whole and T does not name it: one more question |

- **Stranded:** no. Every row ends in an act or in an ask whose answers act. A crash before the commit with another tip present drops the pull (R4) and asks the full list.
- **DESIGN or a ruling:** none broken. DESIGN:345 builds a superseding root only on a list of two or more tips, never on a single pull; DESIGN:421 re-runs the pull "under the recorded choice when there is one". MC-16039 item 2 (target gone) is untouched.
- **Data:** strictly less is superseded than under r3. `finish` still discards this PC's restored data, which the ask names.
- **Costs:** two Syncs where r3 needed one; and the extra question in the last row, where r3 would have silently settled it.

Add to the reviewer's closure: an arm for a recorded choice with a later tip outside X, and an arm for the crash before the commit with another tip present.

### 3. The fourth sweep question

Apply it to all 16 asks, as columns of sweep part A. My pass:

| Ask, answer | Decides beyond what is shown | Direction |
|---|---|---|
| `restored-pull`, `neutral`: `finish` | supersedes other tips (H1) | part 1 |
| `restored-pull`, `neutral`, `mixed`, `worn`: `mine` | supersedes every other current tip (Plan:253, 619); none is listed | part 2 |
| `restored-pull`, `neutral`: `use` after the target is gone | can supersede this PC's own base when its root is damaged; the `ownUnreadable` warning is computed only in Table T | compute it for these asks too |
| `rollback`, `own-unreadable` (T7a, T7b, T10a): `mine` | nothing unseen (the tips are ancestors), but the ask cannot name the older sync | part 2 |
| `worn` | the target is not in the ask | part 2 |
| all others | nothing found | - |

**`mine` on the four asks.** The effect is designed: Mine supersedes every other tip (DESIGN:344), and DESIGN:421 says so for the mixed and neutral asks. `restored-pull` follows from MC-16031's "keep the restored data and publish it", `worn` from G-s. What is missing is disclosure, and the list closes it. `key` already holds the tip ids, so a tip that appears while the dialog is open returns a new ask. **The maintainer need not be asked**, because no behaviour changes. Record an obligation on S7: these four dialogs say which other syncs Keep mine replaces.

One reading to be aware of: item 17's own words are "offer 'use <PC>'s sync' for any competing sync" (`Agents/Maintainer-Context.md:54356`). On these four asks the other tips get no "Use" in that dialog. DESIGN:421 chose this on purpose ("never falls back to a plain C6"), and each of those syncs is offered at the next Sync after `finish` or "Use". I read that as settled.

### 4. Expensive to reverse

Not warranted as a blocker today. Confirmed by search: no file under `src` outside `src/ts/drive/sync/` imports these modules; the sandbox is development-only.

Two parts become expensive at the first release that exposes the folder (S7), so they are worth one check now:
- **The device record.** DESIGN:76 makes it durable from its first released write. All new members are optional, and `choice` is opaque to Rust. Nothing to change.
- **The ask and result types.** S7 builds screens and copy in 8 locales on them. Challenge: for each of the 16 asks, can S7 render DESIGN's ruled copy from the ask alone? Today it cannot for `rollback`, `worn` and the four asks of Q3. Part 2 answers this. Let the r4 reviewer run that check once over all 16.

### 5. Shrinking the review

**Stage 1 before r4: not sound as asked.** Part 5 changes N29. Once r4's text exists, and Q6 is settled, nothing else in this advice touches Rust.

**Confinement.** Do not confine r4's review to commit 2b. H1 was in unchanged text since r2, so a pure delta review would have missed it. Each full read so far found one latent defect, always in the TypeScript case logic; the Rust half and the record transitions have had no finding since r1. So:
- The r4 reviewer checks mechanically that the r3-to-r4 diff touches only the six parts.
- It reviews those parts, and **redoes the fourth-question sweep over all 16 asks itself**, plus the copy check of Q4.
- It relies on the r3 verdict for the rest: G1 to G3 closed, the mechanism, PR 1 safe alone (after re-reading N29).
- Remaining latent defects in the case logic are better caught by the generated test of part 3 and by the per-commit Gate 2 than by a fifth full read of prose.

Coding stage 1 while the r4 review runs is technically low risk once the text is fixed. It is still implementation before Gate 1 passes, so nothing is committed before `[APPROVE]`. Waiting costs one small review.

### 6. Improvement 1

Something else, in two parts.

- **For S: remove the cause** (part 5). It costs less than naming the limit.
- **For an ordinary push and a recorded `mine`: named limit, a G2 row and a follow-up issue for S6.** S6's confirmed clean-up already removes a damaged index (G-e, DESIGN:134; DESIGN:61); a lone pack then offers no envelope and the verify passes that step (`pack.rs:242-246`, `push.rs:1430`). The follow-up asks S6 for one acceptance row: after that clean-up the next Sync publishes. Until S6 the only clear is Forget, which DESIGN accepts for other rare permanent stops (G-a, G-b).
- **Why not the reviewer's fix in PR 1.** Not handing on a pack whose index reads damaged is small and errs in the safe direction. But it is a new rule on live S3 commands, added inside a review that has rejected three times, for a state that needs real damage to this PC's own file and loses no data. The orchestrator may disposition this as a known limitation under the follow-up policy (gates.md:80-86). If it prefers to put it to the maintainer, it is a scope question (gates.md:230).

## NEXT INVESTIGATION

1. Does anything read the packs of S's pending besides the verify, the recover reply and `need`?
   - No (what I found): N29 writes none.
   - Yes: keep them, and name "S fails at every Sync" as a limit with its own G2 row.
2. The r4 reviewer's own fourth-question sweep.
   - Finds nothing beyond the table in Q3: approve on the delta.
   - Finds another answer that decides unseen: a fourth substantive reject on the same seam. Then stop revising prose. Approve stage 1 and 2a for implementation, build the generated test of part 3 first, and let its failures write the 2b text.
3. Does the generated test, once it exists, fail on a row nobody listed?
   - No: the seam is closed.
   - Yes: a plan-level finding for the designer (gates.md:94), fixed in the pure module.

## DO NOT

- **Do not rewrite or re-plan.** The confirmed parts would be reopened for no removed failure class.
- **Do not fix H1 by listing the other tips on `restored-pull` and letting `finish` supersede them.** It grows the rule set (the gone-target rules applied to a target that is not gone) where the reviewer's form removes a rule.
- **Do not change what `mine` supersedes** on the four asks to "only what was shown". The recorded choice would be invalid from its first write (a tip outside X), so a crash could never resume it, and AC2's "one tip" would fail.
- **Do not add the hand-on filter or any verify change to PR 1** inside this review.
- **Do not start stage 1 from the r3 text.**
- **Do not accept a boolean** for "other syncs exist".
- **Do not let r4 reword anything outside the six parts.** The confined review depends on a clean diff.

## UNCERTAINTY

- I did not re-verify "PR 1 is safe alone" or the closure of G1 to G3. I rely on the three verdicts.
- DESIGN:421 is accepted design text, not a quoted ruling. My reading that it settles Keep mine over unlisted tips, against item 17's "any competing sync", is a judgement. If the orchestrator reads item 17 literally for those four asks, that is one maintainer question; it does not block r4.
- That S6's clean-up clears the remaining limit is read from DESIGN; S6 is not written.
- The N29 direction rests on my reading of four readers of the pending's packs. The designer should confirm it before writing.
- The size of the generated test is not estimated.
- Whether the session offered the maintainer a product simplification at the second reject (gates.md:17) is not visible in the files I read.

## Evidence

**Executed**
- `node tips.probe.mjs <worktree>/src/ts/drive/sync/tips.ts` (Node 26.13.0, exit 0), the real `tipsOf` over hand-made id lists. It shows the tip rule only; no `finish` run exists yet.
  - H1 confirmed: tips T,V become S alone; tips U,V become S alone.
  - Under the simpler form the folder keeps T,V or U,V. Against base T: V is `unlinked`, U is `above`, W is `chose`.
  - A recorded choice with X = [V] and a later V2 leaves S and V2.
  - Keep mine over T and V leaves M alone.
- `grep` over `src` for imports of the sync modules outside `src/ts/drive/sync/`: 0 files.
- `git status --short` and `git log -1` after my work: HEAD 34f043794, the same five untracked files as at the start, nothing else. I wrote nothing in the repository.

**Read**
- The plan r3 whole; the three verdicts; `Agents/mc/sync5.md`; DESIGN sections 0.1 to 0.7, 5.1 to 5.3 and the rulings table; `Agents/Maintainer-Context.md:54356-54357`; gates.md lines 15-17, 33, 78-100, 230.
- `tips.ts` whole; `pullRecovery.ts` whole; `syncPull.ts:440-488` (a pull target need only be an ok root, 468-471).
- `base.rs:333-370, 396-690` (hand-on at 442-445 and 500; pull advance clears the pending, 657; an empty `packs` is valid, 338).
- `push.rs:95-121, 418-470, 1275-1535, 1586-1635`; `pack.rs:205-278`; `view.rs:340-379`; `session.rs:240-278`.

**Not run:** cargo, `pnpm check`, vitest, any build.

## Artifacts

`C:\Users\yoonc\AppData\Local\Temp\risu-b715\sync5\probe-adv1\`: `tips.probe.mjs`, `out.txt`.
