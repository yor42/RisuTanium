[EDITORIAL]

# Gate 1 r3: PLAN-S3 r3 (#410 stage S3, #2582: sync folder snapshot build and push)

Reviewer: opus-reviewer, fresh instance, read-only. Dispatch: sync3-gate1-r3. Date: 2026-12-22.

## Summary

- N1 and N2 from round 2 are both closed in the plan text. I checked each against the plan, DESIGN and source, not against the disposition table.
- I found no new SUBSTANTIVE defect in the critical contracts:
  - format (root body, kinds, state digest, base record and table);
  - durability and commit order;
  - crash adoption;
  - run lock and session wipe.
- Four EDITORIAL items remain (E3-1 to E3-4). None blocks.
- The most useful one is E3-1. The plan runs recovery before precondition 1, so recovery can write the base record in a view that holds a newer root. That contradicts the plan's own S3-PRECOND ("base, pending and `verifyFailed` unchanged on every stop") and the literal I12.
- Verdict: **[EDITORIAL]**. No open new-risk hold. No maintainer question.

## Snapshot checked

- Worktree `C:\Projects\RisuAI\.claude\worktrees\sync3`, HEAD `263c540fe`.
- `git status --short`: `A Agents/mc/sync3.md`, `AM Agents/stages/410/PLAN-S3.md`, `A Agents/stages/410/S3-gate1-r1.md`, `?? Agents/stages/410/S3-gate1-r2.md`. No application code changed.
- Inputs read:
  - `Agents/stages/410/PLAN-S3.md`, r3, whole (510 lines).
  - `%TEMP%\sync3-g1\gate1-r2.md`, whole.
  - `Agents/mc/sync3.md`, whole: MC-14970, MC-14971, MC-14972, all `Kind: product ruling`.
  - DESIGN.md lines 85-114 (terms, G1 table), 255-334 (2.3 head selection, 2.5, section 4 push) and 333-362 (5.1 cases, 5.1.1).
  - DESIGN invariants I12-I16 (DESIGN.md:510-514).
- Source opened: `src/ts/storage/store2/rtb/exportClosure.ts` lines 95-294.
- Execution: none beyond `git rev-parse` and `git status`. This is a plan gate and no S3 code exists. Every judgement below is a reasoning trace over the cited text.

## N1 and N2 disposition check (round 2 findings)

### N1: ACCEPTED as closed

Each of the four r2 closure conditions maps to plan text:

1. **Failed roots are removed before rule (a).**
   - `tips.ts` `ignoredRoots(view, verifyFailed)` drops this PC's `verifyFailed` snapIds by root name, ok and damaged roots alike, before `Named` and the tips are computed (PLAN-S3.md:103-106).
   - The preconditions' lead sentence and the wording of 2(a) and 2(b) apply it (:164-170): 2(a) reads "no ok, damaged or newer root … other than this PC's `verifyFailed` roots"; 2(b) reads "tips of (ok roots minus this PC's `verifyFailed`) are exactly {base}".
   - Traced on the r2 scenario. Base is b0 and r1 has failed verify. Removing r1 leaves Named = b0's lineage and supersedes, so tips = {b0} = base and the push passes. The new root r2 gets parent b0, lineage [b0, …] and supersedes = b0.supersedes + {r1} (:200-202). The advance clears r1 (:211). This matches DESIGN 4.12 (DESIGN.md:323: "parent = old base and supersedes += {it}").
   - Base-null variant: r1 is removed, so 2(a) holds. The next root has parent null, lineage [] and supersedes {r1}. This matches C1 (DESIGN.md:337).
2. **Recovery never adopts a verify-failed root, and base never names one.**
   - Step 8: a failure keeps pending (:206-207).
   - Step 11: a pending snapId in `verifyFailed` is treated as root absent. It is never re-verified and never adopted, and its packs count for dedupe (:213-215).
   - `push_advance` refuses a snapId in `verifyFailed` with `order` (:147-148, :211).
   - The I16 line is extended (:254-255).
   - The r2 scenario 3, where another PC re-uploads the missing oid and re-verify would now pass, is closed by step 11's skip, which comes before any re-verify.
3. **Tests.** S3-VFKEEP is extended (precondition passes, parent b0). S3-VFNULL is new and covers r1 ok and r1 damaged. S3-VFNOADOPT is new and has a Rust half and a TS half (:318-320).
4. **Mutants.** M-s3v1 to M-s3v4 (:375-378) each name the broken rule and a row that observes it. M-s3v1 (subtract after the tips) is killed by S3-VFKEEP, because under that mutant b0 is in Named via r1, so tips = {} and the run stops `not-fast-forward`. M-s3v2 is killed by S3-VFNULL. M-s3v3 and M-s3v4 are killed by the two halves of S3-VFNOADOPT. These pairings are DESIGNED, NOT DEMONSTRATED, as the plan says.

Residual check: does `ignoredRoots` hide anything it must not?

- It never narrows R (:106, :160). So an oid that only r1 references is still dedupe-eligible, and only at a complete location not in `bad` (I15).
- It cannot hide a newer root from another PC, because snapIds are random and the list is this PC's own.
- Another PC's root built on r1 (lineage contains r1) still names r1 through its own lineage. Removing r1 from this PC's root set does not change that root's tip status.

There is one non-blocking S4 consequence; see Non-blocking improvements.

### N2: ACCEPTED as closed

- The plan maps `root` to `store-damaged` and `unreadable` to `io` (:75-79). A damaged manifest is never omitted, because no Ref row names it (:76-77).
- Source agrees with the plan's sites (exportClosure.ts, read this round):
  - `root` is thrown for a commit key that does not parse or is absent (:186-188), no current manifest (:189-191), a non-manifest key (:194-196), a missing or non-binary manifest (:202-204), and a `damaged` manifest (:205-208).
  - `unreadable` comes from `Store2BackendError` (:117-119, :177-179, :198-200, :252-254).
- One extra `unreadable` site is not in the plan's list: :264, where the store reports a non-binary key it was not asked for. Mapping it to `io` is reasonable. Folded into E3-4.
- S3-UNIT gains the damaged-manifest case (:316), and M-s3rt kills the `io` mapping (:371).
- MC-14970 text (sync3.md:9): "any other damaged unit stops the push with `store-damaged`". Applied.
- The never-committed-store sub-case is Open item 6. It is an error-behaviour detail that follows a precedent (a stop that writes nothing). It is neither data loss nor a ruling breach. It stays with the orchestrator, as the plan says.

## Findings

### E3-1. EDITORIAL: recovery's record writes come before precondition 1, contradicting S3-PRECOND and the literal I12

- **Plan text.** Step 3 reads "view and R; recovery (step 11) first; preconditions 1, 2, 4" (PLAN-S3.md:180). Recovery can write the base record in two ways: adopt (`push_advance`), or record a re-verify failure (`verifyFailed`, `bad`) (:216-217).
- **Contradictions.**
  - S3-PRECOND asserts "base, pending and `verifyFailed` unchanged … on the `newer` cases the record file is byte-identical" (:317).
  - I12 (DESIGN.md:510) says a build meeting a higher version anywhere "writes and deletes nothing".
  - The plan applied E-a by moving the cleanups after precondition 1 (:153), but not recovery's record writes.
- **Scenario.** A crash leaves pending r1 with its root published. Before the next run, a newer-build PC publishes an `rts:2` root. Recovery re-verifies r1 and advances base to r1, or marks it `verifyFailed` if a closure oid is now only in a `Pair::Newer` pack it cannot read. Only then does precondition 1 stop `newer`.
- **Harm.** Adopting a verified own root is harmless. The verify-failed branch is the weaker one: it is a permanent never-adopt marker decided over a view that this build cannot fully read. That branch needs a newer build that removed v1 packs, which is unlikely. This is why the finding is EDITORIAL and not SUBSTANTIVE.
- **Recommendation.** State that precondition 1 is evaluated on the view before recovery writes anything, so a `newer` stop skips adoption and the verify-fail write. Add a pending-push fixture to S3-PRECOND's `newer` case.

### E3-2. EDITORIAL: table generation allocation and the `pending` fields `push_begin` resets

- The plan does not say how `<gen>` is chosen, or whether `push_begin` over an existing pending clears `pending.tableGen`, `tableCheck` and `baseState` (:187-188 says only that `packs` is carried).
- If a gen were ever reused (for example `base.tableGen + 1` twice across a resume), `write_durable` would replace a table file the record still names. A crash between that file write and the record write then leaves a check mismatch, which shows up as item 15's ask ("table damaged") after adoption. That is recoverable and loses no data.
- **Recommendation.** Make a gen fresh: never equal to `base.tableGen` or the current `pending.tableGen`. Say which `pending` fields `push_begin` keeps (`packs`, and `choice` when given) and which it clears.

### E3-3. EDITORIAL: does the base record store `supersedes`?

- The base record shape (:143-144) has no `supersedes`. Step 9 (:208-211) says "lineage and supersedes taken by Rust from the root body". `supersedes` is needed there to clear `verifyFailed`.
- The next push takes "base root's supersedes" (:201). Precondition 2(b) guarantees the base root is ok in the view, so the next push can read it from there.
- **Recommendation.** State that `supersedes` is read for the `verifyFailed` clear and is not stored, or add it to the v1 shape. The persisted device format should be explicit before the S7 freeze.

### E3-4. EDITORIAL: complete the `unreadable` site list

- exportClosure.ts:264 throws `unreadable` without a `Store2BackendError`: the store reported a non-binary key it was not asked for.
- The plan's parenthesis (:77-78) lists only the backend-error sites. Mapping :264 to `io` is fine.
- **Recommendation.** Add it to the list, so the M-s3rt and S3-UNIT reader does not treat the list as exhaustive.

## Contracts re-checked this round (no new SUBSTANTIVE finding)

| Contract | Checked | Result |
|---|---|---|
| Root body / supersedes / lineage | Step 7 (:200-202) against rule (a) and (b) (DESIGN.md:265-266), DESIGN 4.12. Base null gives lineage [] and supersedes = `verifyFailed`; otherwise lineage is [base, …base.lineage][:256] and supersedes is the base root's supersedes plus `verifyFailed`, new entries first, cap 256 | consistent; E3-3 wording only |
| State digest and `baseState` | `stateDigest.ts` (:97-100): a side omitted as `changed` has no entry, and the sentinel stands only for unreadable. `localState.ts` (:107-109): hash-named at the name-derived oid, `changed` and carried-from-parent items not added back, so the next run sees L and re-pushes (D0.3/D0.4 intent) and nothing loops (M81, M98) | consistent |
| Durability order | `pending` → `.rtp` → `sync_dir_soft` → `.rti` → append → table durable → record (commit point) → root `sync_all`, publish, `sync_dir` → verify → one advance write → old table delete (:187-211), against DESIGN 4.7-4.10 (DESIGN.md:313-320) and G1-M4/M5 | consistent; E3-2 is a crash-window detail |
| Crash adoption | Step 11 (:213-217) against DESIGN 4.12 and I16 (DESIGN.md:323-324, 514). Verify-failed pending is treated as absent; otherwise re-verify and adopt with `pending.baseState` | consistent; E3-1 ordering |
| `verifyFailed` lifetime | Top-level (A4). `push_begin` never touches it. Cleared only by a superseding advance. Never named by base, with a Rust refusal (:146-148, :211) | consistent |
| Run lock / session wipe | No change since r2, which verified it against record.rs, rtb_native.rs and desktop_shell.rs. `session_close` in `finally` (E-e) present (:178-179) | consistent |
| MC-14970/14971/14972 | Applied: the judge/withoutOmitted reuse and the `root` mapping; forget keeps `sync-base-*` (:137-139); `base-damaged` before any write with the file kept (:150-152) | consistent |

## Rebuttals from the previous round

The r3 plan rebuts no r2 finding: every row is ADDRESSED (PLAN-S3.md:416-427). The "Simpler path: ADOPTED for N1" row answers advisory text. **No rebuttal to answer.**

## Maintainer questions

None.

## Simpler path (advisory, MC-777)

- The single `ignoredRoots` helper removes the N1 class structurally, as r2 suggested.
- The remaining complexity comes from DESIGN's mechanism (table, crash adoption, verify sampling), not from a structural flaw in this subsystem.
- The r1/r2 note that a key-set marker could replace the full table if DIAG shows hashing is cheap still stands as a later option.
- Otherwise: none found.

## Non-blocking improvements

- **S4/S5 obligation.** A pull or advance onto a root whose lineage contains a `verifyFailed` id should clear that id. Otherwise it stays forever, and this PC's next push adds an ancestor to its own `supersedes`, outside rule (b)'s `\ L'`. That case arises only when another PC built on the failed root. Benefit: a clean `supersedes`. Cost: one line in S4's advance. Consider listing it among the plan's S4 obligations.

## Evidence

- Reasoning traces over PLAN-S3.md r3, DESIGN.md and exportClosure.ts at the lines cited, at worktree HEAD `263c540fe` with no application-code changes.
- No tests or mutants were run; none exist yet.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\sync3-g1\gate1-r3.md` (this file).
- No repository writes, no git index operations.
