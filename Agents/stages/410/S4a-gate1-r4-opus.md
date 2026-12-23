[REJECT]

# Gate 1 r4 (opus-reviewer, critical contracts): PLAN-S4a r7, #2583 / #410 S4a

## Summary

- Reviewed `Agents/stages/410/PLAN-S4a.md` r7 (sha256 52cb435d...5c05059, 1,527 lines; spec part 1-1190 read in full, Appendix A by its A.0 map only) in /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f20. No tracked change.
- Every round-3 finding (G3o S1, E1-E3; G3a F1, E1-E3) is closed in r7 and the closures hold against source. Every ADV direction (R1-R4, C1-C3, W1-W7, next investigations 1-4, "Do not") is applied. Rulings MC-15340 to MC-15347 are applied without contradiction.
- One new SUBSTANTIVE finding, in the r7 seam contract itself (the RC1 class ADV targeted), small and plan-level:
  - S1: N2 states that `push_begin` over a pull pending answers `pull-pending`. Rust's `run_begin` runs `preconditions` first (push.rs:1131), and without `choice` that answers `not-fast-forward` in every reachable pull-pending state (push.rs:1297-1309). The plan's own argument for the TS gate (PLAN:349-351) applies to Rust as well.
  - The fake `pushBegin` and `recover` model none of Rust's preconditions or the view-`newer` stop (syncNativeFake.ts:430-470; no `not-fast-forward` or `needs-choice` anywhere in the fake). Rust's `recover` does stop on that (push.rs:1576-1588).
  - So S4a-VEC, which consumes "Rust's answers to N1-N5 over that state" through "the fake commands loaded with each decision case" (PLAN:369-371, :703), cannot pass with the mirrors N2 and N3 name. The fix needs emulation PR1 forbids without an N line, or a case restriction the plan does not state.
- Three EDITORIAL findings. No maintainer question.
- If the token stands, this is the fourth consecutive substantive reject round (r2, r4, r6, r7). The orchestrator decides whether gates.md:100 asks for a second advisor pass. The closure needs no new mechanism: a restated seam line, a case list and one premise entry.
- Static review against source only. No test, mutant, build or `pnpm check` was run (Gate 1 on a plan).

## Findings

### S1 - SUBSTANTIVE (classification: defect, a seam-contract misstatement with a verification gap; follow-up: fix-in-this-PR; plan-level: yes, "Native seam contract" N2/N3, S4a-VEC, S4a-CLOBBER, "Stop reachability", "Premise check")

- **Governing contract.**
  - PR1 (PLAN:32-38): "Each line names the command, the input state and the answer ... the fake or wrapper behaviour that mirrors it ... Nothing is emulated in `syncNativeFake.ts` ... without a line."
  - `rust.s4a.decisions` (PLAN:369-371): "Rust's answers to N1-N5 over that state", each state "produced by its own command over a folder that command could have met".
  - S4a-VEC (PLAN:703): TS consumes them through "the fake commands loaded with each decision case's record and roots", and "a fake mirror that disagrees with a Rust-produced case fails S4a-VEC" (PLAN:692-693).
- **Plan text.**
  - N2 (PLAN:376): "`push_begin` over a pull pending: `pull-pending`, record bytes equal; today `begin_push` clobbers it (base.rs:223-239)". Mirror: "the fake `pushBegin` refuses".
  - "Stop reachability" (PLAN:471): reached "by a direct call only; S4a-CLOBBER calls it".
  - S4a-CLOBBER (PLAN:697): regression reproducer, "ab25a6f20: begin answers Ok and `pending.kind` becomes `push`", fixture "BaseFile fixture".
  - N3 mirror (PLAN:377): "the fake `recover` answers `none` for a pull pending".
- **Source.**
  - `run_begin` (push.rs:1116-1137) calls `preconditions(view, &state, folder, choice.is_some())` before `machine.begin` reaches `BaseFile::begin_push`.
  - Without `choice`, `preconditions` (push.rs:1278-1314) answers `NotFastForward` when there is no base and any root exists (:1297-1300), or when the single tip is not the base (:1301-1309). With `choice`, it answers only `stop_newer` (:1279-1282).
  - A pull pending exists only while its target T is a tip other than the base (on a join, while any root exists): PLAN:349-351, the plan's own reason for placing the TS gate before `publishCheck`.
  - The fake `pushBegin` (syncNativeFake.ts:458-470) checks phase, record and `newer` only. It has no precondition 2 and no `needs-choice`; a grep for `not-fast-forward|needs-choice` in the fake finds 0 matches.
  - The fake `recover` (syncNativeFake.ts:430-452) checks `recordNewer`/`recordDamaged` only. Rust's `run_recover` stops on a newer view through `stop_newer` (push.rs:1576-1588, :1256-1272).
- **Predicted outcome (reasoning, not executed).**
  1. N2 is false for the main reachable input. Over a pull pending of T with T a tip, `push_begin` without `choice` answers `not-fast-forward` and writes nothing, before and after S4a. The new refusal is reached only with `choice` (the S5 E4 path, PLAN:103-105), or over a folder whose single tip is the base (T removed after `pull_begin`). "Today `begin_push` clobbers it" is true of the `BaseFile` method, and of the command only with `choice`.
  2. S4a-VEC cannot be green as planned. Take the reachable pull-pending decision state (also the S4a-RECOVERPULL "target present" state). Rust's `pushBegin` answer is `not-fast-forward`; the fake mirror that "refuses" answers `pull-pending`.
     - The same holds for N1's own states. Over "push pending with `choice`" and "present push pending", Rust's `push_begin` answers `needs-choice` or `not-fast-forward`, while the fake begins.
     - Over "a newer view", Rust's `recover` answers `newer`, while the fake `recover` answers from the pending.
     - The implementer must either add precondition and view-newer emulation to the fake, which no N line names (forbidden by PR1), or silently drop cases. Either way the plan is departed from, and N2 stays a wrong single source.
  3. S4a-CLOBBER at the command level without `choice` would not fail on ab25a6f20, so it is a reproducer only at the `BaseFile` level or with `choice`. MA1 is killed only there. The wire mapping "run_begin maps N2" (PLAN:497) is pinned only if some arm reaches it, and the plan names none.
- **Not a production hazard.** In both orders no pull pending is clobbered: `preconditions` writes nothing, and with `choice` the new refusal applies. The defect is the contract text and a required row that cannot pass as specified. This is the class PR1 was adopted to close (ADV RC1; F22, PLAN:992).
- **Closure condition** (any fix that meets all of these):
  - (a) N2 states the answer by input. Without `choice`, `preconditions` answers first (`newer`, `not-fast-forward` in every reachable pull-pending state, `needs-choice` for a push pending with `choice`). The pull-pending refusal answers with `choice`, and over a folder whose single tip is the base. Or N2 moves the refusal ahead of `preconditions` in `run_begin`, and says so.
  - (b) S4a-CLOBBER names a command-level arm that is red on ab25a6f20 (with `choice`, or the target-removed folder) plus the `BaseFile` arm. "Stop reachability" PLAN:471 is corrected to match.
  - (c) For N2 and N3, either each mirror column lists the full answer set Rust gives over every `rust.s4a.decisions` state (preconditions in the fake `pushBegin`; the view-`newer` stop in the fake `recover`), or the plan states which decision states each fake command is run over, with the reason for each exclusion.
  - (d) The premise check lists push.rs:1116-1137 and :1278-1314 as KEPT (or CHANGED if (a) reorders).
- **Why now.** S4a-VEC is commit 1's binding row for MA83a-e and MA86. A red or silently narrowed S4a-VEC at implementation repeats the round-3 pattern (G3o S1) at Gate 2 instead of Gate 1.

### E1 - EDITORIAL: N9's `pull_begin` arm does not say it runs after N1's refusals

- N9 (PLAN:383) says the cleanup happens at "`pull_begin` (before its write)". The guard "over a parsed v1 record, after its newer check" is attached to `run_recover` only.
- Over a damaged record, which MC-14972 keeps and which may hold a pull pending the build cannot parse, a cleanup placed before the `base-damaged` refusal deletes a stage that record names. S4a-STAGECLEAN has no damaged-record arm.
- No data is lost: the stage is a verbatim copy of folder envelopes, so the only cost is re-fetching. State "after N1's refusals pass (a missing or parsed v1 record)" and add the arm, or name it as a reason under PR2.

### E2 - EDITORIAL: T15 leaves `stage_objects` command failures without an arm or a reason

- PR2 asks every status of every source to have an arm, or a stated reason for leaving it out (PLAN:39-43). T15 (PLAN:456-460) lists `damaged` and `missing` for `stage_objects`, but not its native failures: `io` (for example disk full while staging into `app_local_data`), `busy` and `session-gone`.
- They take the native-code pass-through like T1's `io/busy/session-gone` row (PLAN:408). Add that row with the same reason.

### E3 - EDITORIAL: the request cap of `locate`, `leaf_head` and `stage_objects` is not in their seam lines

- `parse_oids` refuses a body over `MAX_REQUEST_OIDS` (65,536) with `bad-request` (view.rs:46, :587-590). The existing wrappers do not split a request (syncNative.ts:406); callers batch it (`READ_BATCH` 512, syncView.ts:36, :172).
- N11 states its caps and wrapper batching. N7 and N8 do not, although a join of the maintainer's library walks about 451k bucket items (D:923). An unbatched `locate` would stop `internal` on a real library, and no S4a row uses more than 65,536 oids.
- State the batching once in N7 and N8 (caller or wrapper) and add an S4a-REPLY wrapper arm, as for `pullProbeKeys`.

## Rebuttals from the previous round

None. r7 marks every round-3 finding and every ADV item ADDRESSED or ADOPTED, and none REBUTTED (PLAN:1011-1058). ACCEPTED/NOT ACCEPTED does not apply.

## Prior findings and advisor directions: closure check

| Item | Closed in r7 | Checked against source | Result |
|---|---|---|---|
| G3o S1 (recover widening) | C1. PLAN:336-340 filter and `pending_packs` KEPT. N3, T16, S4a-RECOVERPULL (PLAN:698), MA72, fake mirror. S4a-PACKS (PLAN:700) no longer says "recovery count them". MA24 withdrawn | push.rs:1606-1626 (filter `kind == "push"`, count from the filtered pending, `resume_published` only on `present`). session.rs:251-262. `begin_verify` refuses from Idle (push.rs:403-406), so "a following `push_verify` answers `order`" holds | CLOSED |
| G3o E1 (B7 overclaim) | B7 limited to a folder after the probe (PLAN:96-99). Residue 2 (PLAN:897-903) | - | CLOSED |
| G3o E2 / G3a E1 (`KEY_CAP`) | rule 1 bound (PLAN:161-166), N13, P11, S4a-KEYS 17x240 arm, MA82; reading 1 in Open items | push.rs:59 and :937 (`key_len <= KEY_CAP`, bytes). `asset_path` = `addressable_violation` then `guarded_asset_path` (push.rs:816-821; asset_batch.rs:103-160) | CLOSED |
| G3o E3 | S4a-PUSHSTOP and S4a-PUSHAFTERPULL assert no `pushVerify`/`pushAdvance` and `recover` answering `none` | syncPush.ts:251-256 | CLOSED |
| G3a F1 (frame `damaged`) | T3/T7/T8. S4a-FRAME (a)-(d). MA73-MA75, MA92. MA8/MA33/MA42 redefined as mapping mutants | frame.ts:53-91. Header-only reasons (cut, magic, header CRC, `fmt` 0) at :54-70. Length and payload CRC at :84-91 are B2's | CLOSED |
| G3a E2, E3 | Risks low space (PLAN:878-880). N11/N14 vectors, MA86 | - | CLOSED |
| ADV R1-R4 | PR1-PR4; N1-N14; T0-T16; premise check; Appendix A | the N2/N3 rows are S1 above | APPLIED (S1 is a defect inside R1's table, not a missing rule) |
| ADV C1, C2, C3 | C1 as above. C2 "Close assertions" (PLAN:679-684), N6. C3 `pullBeginRefusal` (PLAN:133-134) | tests_session.rs:463-498: Rust newer drops a dirty edit; `close_with(discard)` sets `stop_writes`, so `flush_base` writes nothing (session.rs:322-333, :535-538) | APPLIED |
| ADV W1-W7 | as tabled at PLAN:1046-1049 | W7: D:322-327 against D:309, D:481. W2: T1 rows, S4a-EARLY, MA83-MA85 | APPLIED |
| Rounds 1-2 (G1o S1-S6, G1a F1-F4, G2o N1/N2, G2a F1) | carried unchanged (Appendix A.2) | spot-checked: syncPush.ts:376-402 order, base.rs:223-239 | still CLOSED |

## Accepted limitations and rulings checked

- MC-15340: the ask is still the last step-1 check (T13, MA50), and the estimate is additive plus stage. Holds.
- MC-15341 / MC-15347: one PR and two commits, with triggers at 5,775 / 7,725. The r7 bottom-up is about 10,520 (1.17 of the ruled 9,000) with no per-commit trigger firing; it is flagged to the orchestrator (PLAN:1148-1150). No finding.
- MC-15342 to MC-15346: rules 1-5 unchanged except the `KEY_CAP` bound G3o and G3a asked for. Not reopened (PR4).
- MC-14972: the damaged record is kept (N1, MA77). E1 concerns only the stage.
- D:837 sweep limitation, B4, O-5, O-6, A-S4a-6 (B2), residues 1-7: carried; their invariants hold and no trigger fired.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- S1 (a) has a cheaper variant: put the pull-pending refusal first in `run_begin`. That makes N2 true as written for every `choice`, shrinks the fake's mirror to "refuses", and leaves only the newer and N1-state cases of the fake `pushBegin`/`recover` to exclude by reason.

## Simpler path (MC-777, advisory)

- S1 does not come from the subsystem's structure. It comes from one seam line written against `BaseFile::begin_push` rather than the `push_begin` command, plus a consumption rule for decision cases that does not say which fake command runs over which state. Restating N2 and the case list removes it; no rewrite would.
- None found beyond that. The r7 rules are already the structural fix ADV proposed.

## Evidence and method

- Snapshot: /home/yor42/Projects/RisuTanium-sync4a, HEAD ab25a6f20. `git status --short`: untracked `Agents/mc/sync4a.md`, the plan and the six round 1-3 reports. No tracked change. `sha256sum` of the plan: 52cb435d30e893f5830f1e735c7c4086ee93d2fd1bf263ed9a95ce5386c05059.
- The advisor report is not at the path the brief names (Agents/stages/410/S4a-advisor-r1.md is absent). It was read from the session scratch path that PLAN:1151-1153 names: /tmp/claude-1000/-home-yor42-Projects-RisuTanium/cbe08abc-ab9d-5ce8-8c8b-55912c5d58ce/scratchpad/S4a-advisor-r1.md.
- Read in full: PLAN-S4a.md lines 1-1190; S4a-gate1-r3-opus.md; S4a-gate1-r3-adv.md; the ADV report; Agents/mc/sync4a.md; Agents/mc/sync3.md (head); S3_HANDOFF.md INV-REF (:36-41). DESIGN.md:303-330, :374-420, :474-484, :600-640.
- Source opened:
  - push.rs:50-65, :790-830, :910-945, :990-1065, :1116-1137, :1256-1314, :1470-1500, :1540-1700
  - base.rs:118-260, :300-340, :530-578; session.rs:200-345, :522-541; tests_session.rs:455-498
  - view.rs:36-48, :580-612; asset_batch.rs:95-165; tests_vectors.rs:1-40; rust-check.yml:1-80
  - syncPush.ts:40-100, :240-440, :1231-1330; baseRecord.ts:1-110; syncView.ts (roots, `READ_BATCH`)
  - syncNativeFake.ts:50-140, :248-256, :425-475; frame.ts:15-110; rtbRestoreHold.ts:115-150; refsFingerprint.ts:76-90
- Commands: `sed`, `grep`, `cat`, `ls`, `wc`, `find`, `git status`, `git log`, `sha256sum`. All reads. No test, build, mutant or `pnpm check`.
- Every behaviour claim is reasoning from source and is labelled as such. S1's outcome is traced through push.rs:1131 -> :1278-1306 and syncNativeFake.ts:458-470; it was not executed.
- Artifacts: none outside the repository. This report is the only repository write.
