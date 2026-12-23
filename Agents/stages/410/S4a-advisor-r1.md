RECOMMENDATION: keep the mechanism and the patch path (no rewrite wins); before r7, make the native seam a written contract pinned in both languages through `syncVectors.json`, make every status-returning check status-complete, state each behaviour once, and freeze S4a's rule set. Without those four rules the sweep below predicts the round-4 rejects.

# Senior-advisor report: PLAN-S4a r6, Gate 1 (#2583, #410 stage S4a)

## Summary

- **Trigger.** Three consecutive substantive Gate 1 [REJECT] rounds (r2, r4, r6 of the plan). gates.md:100 applies: the advisor weighs a rewrite against the patch.
- **Verdict.** Patch path. No bounded rewrite of the pull mechanism removes the failure class, because the class is not in the mechanism. All six reports uphold the mechanism (G1o "approach is sound"; G2o "No rewrite would remove N1 or N2"; G3o "There is no rewrite candidate"; G1a, G2a, G3a "None found"). Distinct substantive findings fell from 8 (round 1; 10 as filed) to 2 (round 2) to 2 small ones (round 3).
- **Shared cause, confirmed by source.** The plan verifies TS against hand-written doubles of Rust and of the file system, and names "fake parity" only as a file-list item (PLAN:462-465). No part of the plan lists which Rust behaviours TS relies on, so no row pins them. 5 of the 12 distinct substantive findings are this class (table under RC1), and so are 2 more hits I found in r6 that no round has filed (W1, W3 below).
- **Three amplifiers, each confirmed:** rows that assert one status of a multi-status check; one behaviour restated in up to nine sections of a 1,220-line plan; rulings added inside the review loop (r4 and r6 were never gated on their own, r5 was never reviewed).
- **Round 3 closures.** G3o S1 and G3a F1 are both CONFIRMED against source and their closure conditions are correct. One simplification makes S1's closure smaller (C1).
- **Complexity reductions that keep MC-15340 to MC-15347 and DESIGN row S4a:** C1 (drop the `pending_packs` widening: no S4a consumer), C2 (assert `discard` on the fake's close log, not on emulated record bytes), C3 (one classifier per decision). None changes a ruling.
- **Product trade-offs for the maintainer:** none required. Two readings stay with the orchestrator (KEY_CAP under MC-15342; the D 4.12 owner, W7).
- **Blocking caveat on this report.** Static source reading only; no test, build or mutant was run. The report was written to the scratch path, not to the repository path the brief names (see Evidence).

## ROOT CAUSE

### RC1 (dominant). The native seam has no written contract; TS rows run on doubles that nothing binds to Rust. CONFIRMED.

TS decides, Rust reads, keeps the record and owns the stage (PLAN:130-131). Every TS row runs on `syncNativeFake.ts` (982 lines, a hand copy of the Rust session, record and push machine) plus, since r3 and r6, a store wrapper with a folder rule (PLAN:626-627) and a folder model (PLAN:628-633). Rust rows test Rust alone. S4a has no device row (PLAN:705) and no page caller until S7 (PLAN:81), so nothing executes TS against Rust before S4b.

Instances, by round:

| Round | Finding | What the double could not show |
|---|---|---|
| S3 (precedent) | S3-advisor-r1.md:11, :70 | the fake answered MISMATCH where Rust answers OK for a repeated oid |
| 1 | G1o S5 | Rust `pull-pending` code outside TS `STOP_CODES` (syncPush.ts:53-56); S4a-CLOBBER was Rust-only |
| 1 | G1o S2 / G1a F1 | the in-memory store had no native "final key in the writer's folder" rule (chunked_io.rs:113-127) |
| 2 | G2o N1 / G2a F1 | a fake record holding a pull pending over a folder that could not produce it |
| 2 | G2o N2 | the in-memory store has no file-versus-folder behaviour |
| 3 | G3o S1 | the fake `recover` has no kind filter (syncNativeFake.ts:431-452) while Rust filters `kind == "push"` (push.rs:1607) |
| 3 | G3a E3 | probe request body built in TS, parsed in Rust, tested apart |

Each fix added more emulation (pull pending, folder rule, folder model, probe, recover cleanup, free bytes), so the surface that can diverge grew every round. The S3 advisor's "align the fake" was applied to one branch and never became a rule.

### RC2. Rules checked against their own words, not against the run order or the plan's own edits. CONFIRMED for rounds 2 and 3.

- Round 2: the designer's own diagnosis (PLAN:49-50).
- Round 3: r5's "Stop reachability" table rests on "recovery: none answers on T" (PLAN:424), whose only evidence is push.rs:1607. The same plan lists `push.rs` "recover filter" as an edit (PLAN:454) and says `run_recover` includes a pull pending's packs (PLAN:394). The audit checked whether a stop is reachable, not whether a cited premise sits in a line the plan changes.

### RC3. One behaviour stated in many places. CONFIRMED as an amplifier, not a cause on its own.

- Contradictions found in round 3 alone: PLAN:394/454/653 against PLAN:411 (S1); PLAN:112-115 against PLAN:816-818 (G3o E1); PLAN:204 against rule 1 at PLAN:174-175 (G3o E2); PLAN:801 against row S4a-LOWSPACE "one dir `null`: the other is used" (PLAN:669; G3a E2).
- A behaviour appears in Summary, step text, "Rust commands", the Commits file list, a row, a mutant, the K table, Invariants and Risks. r6 "applies MC-15346 and MC-15347 only" yet lists changes to more than 20 sections (PLAN:1062-1067).
- About 270 of 1,220 lines are history, not specification: "What r5 reconsidered" (PLAN:47-68), two disposition sections and the gate history (PLAN:947-1067), the Premises lists (PLAN:1069-1193).

### RC4. Rows and mutants cover "check skipped", not "status mapped wrong". CONFIRMED.

- G1o S4 (bytes equal with and without `discard`), G1a F3(b) (no mutant for `decodeFrame` skipped), G2o E2 (the `req` arm), G3a F1 (`damaged` frame outcome), G3o E3 (order proven, reply not).
- `decodeFrame` answers three statuses through ten non-ok return sites: `damaged` at frame.ts:55, :59, :63, :70, :86, :91 and `too-new` at :73, :76, :79, :82. The plan's frame rows assert `too-new` only (PLAN:672). MA8, MA33 and MA42 are all "skipped" mutants.

### RC5 (not in the dossier). The rule set grew inside the review loop.

- MC-15342 came from round 1; MC-15343 was applied in r4, MC-15344 and MC-15345 in r5, MC-15346 in r6. r4 and r6 had "no new Gate 1 verdict" as input (PLAN:1032, :1060), and r5 was never reviewed (G3a summary). Round 3 therefore reviewed three revisions' new surface at once.
- Step 1.6a is a TS prediction of what the volume and the Rust writer will accept. Each ruling added one more predicted case; the residue list is the prediction's remaining error (PLAN:815-835: five numbered residues, the fold residue, Windows device names). This is RC1 in production code. The rulings stand; the point is that the list of predicted cases must stop growing in this ticket.

## MISSED INSIGHT

1. **The repository already has the tool that closes RC1.** `syncVectors.json` is produced and consumed by both languages: Rust writes the `rust` section and reads the `ts` section (tests_vectors.rs:1-6, :26-28), and S3 extended it with `ts.s3` (tests_vectors.rs:305-315; keys `buckets`, `hashNamed`, `inlay`, `kinds`, `omittedList`, `portableParent`, `root`, `sentinel`, `side`, `state`, `table`). The plan never mentions it. It holds formats only today; nothing stops it holding request and reply bodies and decision cases. `src/ts/storage/tests/assetKeyParity.test.ts` is a second precedent by name (content not read, UNCERTAIN).
2. **The S1 contradiction protects nothing.** `pending_packs` has two consumers, `run_need` (view.rs:763) and `run_verify_with` (push.rs:1487). Both are push-machine paths. Under a pull pending the TS gate stops the push before its build (PLAN:404-406) and `push_begin` refuses (PLAN:393), so neither consumer runs. MA24 guards a function result no S4a path reads. What the design needs is that the record keeps the packs (DESIGN.md:442 names `pending.packs` for GC), and that is MA2 and MA49, not MA24.
3. **The "dirty-record precondition" rows cannot be built on today's fake, and need not be.** `FakeRecord` holds `base`, `pending` and `verifyFailed` only (syncNativeFake.ts:69-73): no `bad`, no `seen`. The fake models close as a log, `closes: {discard}[]` (syncNativeFake.ts:137, :332-334). The plan's TS rows assert "record bytes equal" after dirtying `bad` or `seen` (PLAN:634-641), which needs an emulation of `persist_view_state` and the close write (session.rs:233-249, :316-333) that the fake's parity list (PLAN:462-463) does not name. The close log already answers the question those rows ask.
4. **Convergence is real but sampled.** Two round-3 findings sit in text that existed since r2 (MA24's sentence; the frame rows). Reviewers find one or two per pass because the matrix is too large to check exhaustively by reading. A mechanical rule finds the rest; another reading pass will not.

## RECOMMENDED STRATEGY

Direction only. r7 changes no mechanism and adds no rule to step 1.6a.

### Class-closing rules the plan adopts

**R1. Native seam contract (closes RC1).** One new section, the single source for every Rust or file-system behaviour that TS code or a TS row relies on. Each line names:
- the command and input state, and the reply, code or side effect;
- the Rust row that pins it, and a Rust mutant for each state-classifying branch;
- the fake (or wrapper) behaviour that mirrors it;
- a shared case in `syncVectors.json`, run by both suites: byte vectors in both directions for wire bodies, and decision cases (record summary, roots present, `verifyFailed` in; code or action out) for classifications.

A TS row whose outcome depends on a seam behaviour not in the table is not valid evidence. Minimum lines, from source and the plan:

| Seam behaviour | Plan line | Pinned in Rust today? |
|---|---|---|
| `run_recover` over a pull pending: cleanup, then `none`, phase idle | 410-411 | no (S1) |
| `pull_begin` refusals (four) and pack hand-on | 320-324 | planned S4a-PENDING, S4a-PACKS; fake unbound |
| `push_begin` over a pull pending | 393 | planned S4a-CLOBBER; the fake clobbers today (syncNativeFake.ts:463-464) |
| `pull_add_replacing` identical or different entry | 389-391 | planned S4a-PENDING; fake unbound, S4b's resume relies on it (B8) |
| `pull_drop` only while `!committing` | 388 | planned S4a-STAGECLEAN; fake unbound |
| close with and without `discard` over a dirty record | 89, 634-641 | tests_session.rs:481 exists (body not read, UNCERTAIN) |
| `locate`, `leaf_head`, `stage_objects`, `stage_read`, `pull_free`, probe: reply bytes | 200-204, 282-284, 343 | each side tested apart |
| `pull_begin` and `pull_add_replacing` bodies; `base_read` pull members; `stagesRemoved` | 318, 399, 492-500 | each side tested apart |
| key acceptance: TS rule 1 against Rust `asset_path` plus `KEY_CAP` | 174-177, 208-211 | no; the plan's own UNCERTAIN (PLAN:1190-1192) |
| writer folder rule, `create_dir_all`, `remove` keeps folders, hidden temps | 626-633 | chunked_io test (per G1o S2); planned S4a-PROBE |

**R2. Status-complete checks (closes RC4).** For every status-returning source the plan holds one status-by-outcome table: stop code, detail, `discard` or not, what is written. Every non-ok status has a row arm, and a mutant "status X mapped to ok" (or to another stop) replaces each "check skipped" mutant. Sources: `decodeFrame`, `frameHeaderStatus`, the parent frame, `checkReqTokens`, `baseOfRead`, `locate`, the `stage_objects` reply, the probe byte, the `recover` action, the step 1.1 record states, the `buildLocal` stops, `onLowSpace`. An arm that is left out is listed with its reason.

**R3. One statement per behaviour, and a premise check (closes RC2, RC3).**
- Each behaviour is stated once, in its step or in the R1/R2 tables, with an id. Commits, rows, mutants, Invariants and Risks cite the id and do not restate it.
- Every premise that cites a line in a file on the edit list is marked KEPT or CHANGED. push.rs:1607 would have been marked both, which is the S1 contradiction.
- History moves out of the plan into a companion file: the two disposition sections, the gate history, "What r5 reconsidered", the dated Premises lists. The gate then reads about 950 lines of specification. This is deletion and referencing, not a re-draft: the designer supplies a section map so a reviewer can check that no behaviour changed.

**R4. Freeze (closes RC5).** S4a's rule set is closed at MC-15346. A new residue found in round 4 is a named limitation with a follow-up issue unless it breaks a ruling or a DESIGN row. A ruling-only revision is gated before the next ruling is stacked on it. This is the orchestrator's routing, not a product choice.

### Rewrite against patch (gates.md:100)

- No rewrite alternative exists in the plan (PLAN:66-68), and I find none that is bounded and removes the class. Moving decisions into Rust would shrink the seam but break the S3 split (PLAN:130-131), exceed the ruled size (MC-15347) and still need a fake for TS rows.
- The patch path wins on the condition that R1 to R4 are adopted in r7. Without them, expect W1 to W7.

### Complexity reductions (all keep MC-15340 to MC-15347 and DESIGN row S4a, DESIGN.md:479)

- **C1. Drop the `pending_packs` widening and MA24.** No S4a consumer (Missed insight 2). Keep the record hand-on (MA2, MA49). `run_recover` then has one new duty, the stage cleanup. Record "a consumer that runs under a pull pending widens the filter" as an S5/S6 obligation. This removes the S1 sentence at its origin.
- **C2. Assert `discard` on the fake's close log.** TS rows for MA14, MA28, MA45, MA47, MA48, MA60 and MA70 assert that the run's last `closes` entry is `{discard: true}`. One Rust row shows both arms over a dirty record (with `discard`: bytes equal; without: bytes change). The dirty-record precondition and the `seen`-through-a-damaged-root special case (PLAN:634-641) leave the TS rows.
- **C3. One classifier per decision.** Step 1.1's early refusals re-implement `pull_begin`'s classification in TS (PLAN:140-142 against :320-322). Keep both, driven by the same decision cases (R1). A dry-run native command is the alternative; not recommended, since it adds a command and the fake needs the cases anyway.
- **Not recommended:** dropping the stage of tree objects (A-S4a-1), since it reverses "S4b reads no folder after step 3"; extending the probe to ancestors (below).

### Round 3 closures, checked against source

| Finding | Check | Result |
|---|---|---|
| G3o S1 | push.rs:1607 filters `kind == "push"`; the count comes from the filtered pending (push.rs:1611); `present` resumes the push machine (push.rs:1615-1623); `advance` refuses a non-push pending (base.rs:321); `recoverPending` acts only on `present` (syncPush.ts:251-256); the fake `recover` has no kind filter (syncNativeFake.ts:431-452); no production TS reads `RecoverReply.packs` (grep `\.packs\b` over src/ts/drive/sync/*.ts: one match, baseRecord.ts:87, the pending parser) | CONFIRMED. Closure correct. With C1 it becomes: remove both widenings; one Rust row (pull pending, target present and absent: action `none`, phase idle, no verify read, orphan stage removed, named stage kept, record bytes equal); mutant "filter widened to pull"; the fake `recover` answers `none`; S4a-PACKS drops "recovery count them" |
| G3a F1 | frame.ts return sites as listed under RC4; PLAN:672 asserts `too-new` only; PLAN:695 covers kind, size and id; PLAN:671 flips envelope bytes, which fails before the frame | CONFIRMED. Closure correct. Build it as the R2 table, not as three more arms: the above-cap route can reach only the header reasons (frame.ts:59, :63, :70); length and payload CRC are B2's (PLAN:102) |
| G3o E1 | the probe answers `absent` for `NotADirectory` (PLAN:213-214); the temp pattern is reserved for the last segment only (keyRules.ts:109-110) | CONFIRMED; the UNCERTAIN at PLAN:817 is answered: such an ancestor passes rule 1. Reword B7. Do not extend the probe: MC-15346 names folders, and R4 applies |
| G3o E2 / G3a E1 | `tauriCreatableViolation` caps a segment, not the key (keyRules.ts:128-145) | CONFIRMED. Settle it through the R1 key-acceptance line. Naming an over-cap key `damaged`/`key` is a reading of MC-15342 for the orchestrator; `internal` before any write is also safe |
| G3o E3 | - | adopt; it is one R1 line |
| G3a E2 | PLAN:801 against PLAN:669 | CONFIRMED; reword to "when both read" |
| G3a E3 | - | adopt through `syncVectors.json` |

### Sweep: where r6 would draw the next reject

Raw count 7, listed 7. COMPLETE for the four classes over PLAN:1-1220 as rows of this table; the arms inside W6 are examples, PARTIAL.

| # | Plan lines | Class | Problem | Closure |
|---|---|---|---|---|
| W1 | 634-641; rows 669, 672, 674, 684-686; MA14, 28, 45, 47, 48, 60, 70 | RC1 | "record bytes equal" on a fake with no `bad`/`seen` and no close write | C2 |
| W2 | 138-144 | RC1, RC4 | the TS early refusals `needs-choice`, `order`, `base-damaged`, and "`snapId` is not an ok root" have no TS row; only `pull-pending` has (PLAN:669) | decision cases (R1); arms and mutants (R2) |
| W3 | 318, 386-391, 399, 492-500 | RC1 | TS-built bodies and Rust-built replies are tested apart; the first joint run is S4b | a `pull` section in `syncVectors.json`, both directions |
| W4 | 116-117, 388-391 | RC1 | the `pull_add_replacing` and `pull_drop` rules are pinned in Rust only; S4b runs on the fake | R1 lines |
| W5 | 394, 653, 740 | RC2 | MA24 has no reachable consumer | C1 |
| W6 | 150, 162, 224, 256, 265, 285, 343, 112-115 | RC4 | no arm for: an authentic object that does not parse; the `buildLocal` stops, and whether its `newer` discards (K0, PLAN:513); probe `session-gone`; an unhashable literal and an unreadable inlay (`preOid: null`); `locate` bad-only; `stage_objects` `missing` in step 3; the B7 step-3 write failure (`io`, key named, pending kept) | R2 table: an arm or a stated reason each |
| W7 | 85-89, 142, 322 against DESIGN.md:322-327 | RC2 | D 4.12 puts crash recovery "at the start of every run", and D 4.13 the own-tip check on "pull-only runs included". `pullRun` runs neither; a pull over a present push pending answers `order`. No S4b or S5 obligation names the owner (PLAN:98-122). Same shape as G2o N1 | one sentence naming the owner, or `pullRun` calls `recover` first; then the S1 row serves both runs |

## NEXT INVESTIGATION

1. **Does tests_session.rs:481 dirty the record before the close?** Read the test body.
   - Yes, and a no-`discard` arm exists: C2 needs no new Rust row.
   - No: add the two-arm row to S4a-1.
2. **Who runs recovery before a pull (W7)?** Read DESIGN.md 5.1 and the S5 row (DESIGN.md:481).
   - The S5 orchestrator: record it as an S5 obligation; S4a keeps `order`.
   - Unstated: `pullRun` calls `recover` first; add it to the R1 table.
3. **Does Rust `asset_path` refuse any key TS rule 1 admits, apart from `KEY_CAP`?** Run one key list through both (the R1 key line).
   - No difference: rule 1 plus a length cap is exact.
   - A difference: list it in the plan; it answers `internal` before any write, or joins rule 1.
4. **What does `assetKeyParity.test.ts` already pin?** If it is a TS/Rust key parity test, extend it; otherwise use `syncVectors.json`.

## DO NOT

- **Do not write r7 as a fourth patch list.** The S1 contradiction came from a patch (PLAN:411, r5) laid beside an older sentence (PLAN:394, r2).
- **Do not add emulation to the fake without an R1 line.** Each un-pinned copy of Rust is a place the next reject comes from.
- **Do not add a rule to step 1.6a** (ancestor files, device names, fold residue). Each is a reading or an extension of a ruling, and each adds prediction surface (RC5).
- **Do not widen `run_recover`'s filter in S4a.** D 4.12 gives pull recovery to 5.3 step 9, which is S4b (DESIGN.md:325, :415-418).
- **Do not re-draft the whole plan.** A re-draft resets the reviewers' knowledge and invites new contradictions; move history out and add the tables.
- **Do not split the Gate 1 or the PR.** MC-15341 and MC-15347 rule one PR, two commits, one Gate 1.
- **Do not treat TS rows on the fake as evidence of native behaviour** (AGENTS.md: mocked success does not prove native behaviour).

## UNCERTAINTY

- Not executed: every behaviour claim is reasoning from source at HEAD ab25a6f20.
- tests_session.rs:481 and `assetKeyParity.test.ts`: names seen, bodies not read.
- Whether S6's GC will read `pending.packs` from the record or through `pending_packs`; C1 records the obligation either way.
- W7: which stage DESIGN intends as the owner of pre-pull recovery; not traced beyond DESIGN.md:322-327.
- The round 1 and round 2 reports were read with long lines cut (1,400 characters for G1o, 900 for G1a, 1,100 for G2o and G2a); their findings and closure conditions were read, the tails of a few long bullets were not.
- Line numbers for syncNativeFake.ts:431-452, push.rs:1611-1623 and keyRules.ts:109-110 are counted from a ranged read and may be off by one or two; push.rs:1607, session.rs:256, base.rs:225, view.rs:763 and push.rs:1487 are grep results.
- Whether a round 4 finds a defect outside the four classes. The sweep covers these classes only.

## Evidence

- Snapshot: /home/yor42/Projects/RisuTanium-sync4a, branch claude/sync4a, HEAD ab25a6f20; `git status --short`: untracked `Agents/mc/sync4a.md`, the plan and the six gate reports; no tracked change.
- Read in full: PLAN-S4a.md r6 (1,220 lines); S4a-gate1-r3-opus.md; S4a-gate1-r3-adv.md; Agents/mc/sync4a.md. Read in part: the four r1/r2 reports; S3-advisor-r1.md:1-30 and its headings; DESIGN.md:318-328, :374-420, :474-482; gates.md:100-102; ownership.md:57, :70.
- Source opened: push.rs:1478-1496, :1540-1640; session.rs:225-265; base.rs:200-240, :305-340; view.rs:750-775; tests_vectors.rs:1-40 and a grep for `s3`; syncNativeFake.ts:50-75, :425-475, and a grep for `discard`, `bad`, `seen`, `close`; syncPush.ts:40-60, :240-270, :300-312, :355-405; syncSession.ts:55-101; baseRecord.ts:12-40; frame.ts:15-30 and its return sites; keyRules.ts:105-146.
- Commands: `sed`, `grep`, `wc`, `git status`, `git log`, one `python3 -I` read of the key names of `syncVectors.json`. No test, build, mutant or `pnpm check`.
- Report path. The brief names /home/yor42/Projects/RisuTanium-sync4a/Agents/stages/410/S4a-advisor-r1.md. The senior-advisor profile forbids repository writes and ownership.md:57 says scratch roles never receive repository grants, so this file is in the session scratch directory and the repository was not written. The Write tool's hook failed on this host (PowerShell-only), so the scratch file was written with a shell heredoc.
