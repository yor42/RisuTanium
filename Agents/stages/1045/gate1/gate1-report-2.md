[EDITORIAL]

# Gate 1 review, #1045 plan r2 (opus-reviewer, round 2)

## Summary
- The r2 plan closes all four substantive round 1 findings (F1-F4). I could not falsify any of the six brief scenarios against source:
  - The listing index equals the walk index on accepted files.
  - Every L-step and the F1 walk come before `lockCancel` and `assetDeletionSettled`.
  - Once the `try` start moves up, every exit after `ready` is inside it. Its finally is then the only close after `ready`.
  - The padded fixture plus the cross-module `nativeSampleRandom` mock make the mutant table killable.
- Nothing blocks. The six findings below are all EDITORIAL. Two need attention before or at Gate 2:
  - E1: MC-6454's "differ -> refuse" branch picks the option MC-6450 did not choose. The maintainer should be told, since the reading is open to veto.
  - E2: the plan nulls `nativeJob` after a plan refusal. That drops the retry of a failed close that today's code gets from the finally.
- Token note: the brief says `[ACCEPT]`, but the review-change doctrine names `[APPROVE]`/`[EDITORIAL]`/`[REJECT]`, so this report uses the doctrine's set.

## Round 1 dispositions (all ACCEPTED)
| F | plan disposition | verdict | check |
|---|---|---|---|
| F1 | walk-backed plan fallback, `sameIndex`, T19a-c, M18/M19/M21 | ACCEPTED | `planNativeImport` closes through its own `leave` on refusal (nativeImport.ts:482-528). The plan's step 2-4 walk precedes `lockCancel` (backuplocal.ts:2594). For the branch on a difference, see E1. |
| F2 | padded 28-entry fixture, `nativeSampleRandom` mocked to 0 | ACCEPTED | Partial Fisher-Yates with random 0 gives j = i, so (d) is the 16 lowest remaining ordinals = 1-16. Dropping rule (b) or (c) adds 21-24 to the pool, but 1-16 still fill (d), so the targets stay unsampled. The seam works only because nativeImport.ts passes the imported binding (plan section 2 says so). |
| F3 | T5b tampers both the fake `sources` and the page File | ACCEPTED | The fake keeps its own `sources` map (nativeImportFake.ts:112-113, 207-220), so tampering both keeps identity equal. |
| F4 | REL/NW/MW through a hoisted getter box | ACCEPTED | `noteMeasurePhase` reads `MEASURE` at call time (importPhaseRing.ts:64-67). The getter mock pattern exists (exportReadAheadKnob.test.ts:34, 41-45). For a caveat, see E5. T11a drops a non-database filler, and T9a asserts the distinct note. |
| F5 | #1131 file list corrected, P5 re-verify | ACCEPTED | Agents/stages/1131/PLAN.md:75-90: A edits bootstrap.ts, maintenance.ts, lib.rs, asset_batch.rs, native_import.rs (`pub(crate)`), backuplocal.ts, exportWriters.ts, exportShell.ts. B edits the URI arm, lib.rs and eligibility. Not edited: nativeImport.ts, and checkReleaseDist.mjs is not named. The only edited file the two share is `backuplocal.ts`. The plan's section matches. |
| F6 | named in Risks | ACCEPTED | Wording: Rust's every-256 check compares the source length only (`job.source.len() == job.size`, native_import.rs:52, 1107-1112). It is not an fstat identity check, so a same-size in-place change during a dialog is caught only by the per-entry header digest (1124-1132) or by `openedFileChanged`. This does not change the risk class. |
| F7 | (a) moot, (b) M20/T13c, (c) `hasDatabase` dep | ACCEPTED | - |
| F8 | recorded | ACCEPTED | `crypto.getRandomValues` exists in Node v24.19.0 (executed: `node -e`, output `v24.19.0 function`). |

## Findings

### E1 EDITORIAL: MC-6454's "differ -> refuse" branch picks the option MC-6450 did not choose
- Follow-up class: known-limitation, pending the maintainer's word (see below).
- MC-6450 (Agents/mc/1045.md): "a page-side check that finds the Rust listing disagreeing with the file closes the native job and runs today's JS route over the same file (full walk and JS copy) ... bad files then get today's messages". "Not chosen: refuse the restore".
- MC-6454 and plan section 3 step 4: when `sameIndex` finds a difference after a plan refusal, the restore is refused with `backupFileUnreadable`. `sameIndex` is itself a page-side check finding the listing disagreeing with the file.
- Failure scenario:
  - The file is good.
  - The Rust listing has a framing error at unsampled long-named entries. The error is contiguous and compensated, so it survives the targeted check.
  - Rust then refuses the plan (`overBound`, `badState`).
  - Today this file restores through the JS route. Under the plan it is refused with "backup file unreadable", which is untrue: the file reads fine.
- Why it does not block:
  - Nothing is written either way, so MC-081 and MC-5410 are untouched.
  - The case needs two faults at once.
  - Without the plan refusal, the same file would go through the native copy under the residual MC-6451 accepts. The refusal is strictly safer than that path.
  - MC-6454 is recorded as open to veto.
- Needed: "the maintainer may veto" works only if the maintainer is told. The session should carry it in its next AskUserQuestion, or in the PR body as a known limitation. Two options:
  - (a) keep the refusal;
  - (b) the literal reading of MC-6450: on a difference, treat the case as a fallback before `ready`, and re-run scan, scale question, decode and left-out question from the walk result. In that case the dialogs are asked again, because they were answered on wrong data.
- MC-6455 checked against MC-6450: consistent. Nothing is written, and the one-message rule is the existing contract (backuplocal.ts:2519-2525). Its factual claim also holds: today the picker `onchange` handler rejects with no message (3163-3173), and the `input === null` wrapper shows one (3149-3153).

### E2 EDITORIAL: nulling `nativeJob` after a plan refusal drops the retry of a failed close
- Follow-up class: fix-in-this-PR (one line), or say why not.
- Source:
  - `planNativeImport`'s `leave` calls `closeNativeJobQuietly`. That never throws, but it returns false and leaves the flag set on a `busy` answer or any thrown refusal (nativeImport.ts:278-288, 489-495).
  - Today `nativeJob` stays set after a plan fallback (backuplocal.ts:2572-2590), so the inner finally closes again (3129-3133). A second close of a job already closed answers `noJob`, which maps to `closed` (nativeImport.ts:262-275), so the retry is idempotent.
- Plan section 3 step 1 nulls `nativeJob`. If the first close threw (an IPC error), the job stays `planned` in Rust and `jobFlag` stays true until the next boot.
  - Is it unsafe? No: Rust writes only in `copying`.
  - The effect: `maintenance.shouldStop` stays true (maintenance.ts:92), and `slot_holds_job` keeps holding the startup sweep (lib.rs:393-395) for the rest of the session.
- Needed: keep `nativeJob` set (or set it to null only when `planNativeImport` reports that its close answered `closed`), so the existing finally retries.

### E3 EDITORIAL: T5(d) is a guard, not an N row
- Follow-up class: known-limitation (plan text).
- On the base, the open comes before `heldAssetListing` (backuplocal.ts:2552 vs 2569), and both are inside today's `try`. A throw from the held listing therefore already reaches a finally that closes the job. T5(d) passes on the base. The class column "(base: no job is open at those exits)" is true for (a)-(c) only. Mark (d) as G.
- In the same vein, T3 and T4 are order rules rather than regression reproducers of the defect, which is "the walk runs on the native route". They do fail on the base, so their evidence value stands. The label is a choice of vocabulary.

### E4 EDITORIAL: name the MW variant of T19a, and say that `measureWalk` is the raw walk
- Follow-up class: known-limitation (plan text).
- M21's kill rests on "T19a variant in MW (walk count exactly 1)", but no such row exists in the test table. Add it as T19d (padded / MW: plan refused after `ready`, walk count exactly 1, JS commit).
- `deps.measureWalk` must be the raw `indexBackupEntries` call with 'check' progress and the Cancel throw. It must not be `walkAndJudge`, which alerts and returns an end. The judging (marker, truncated, no database) then happens once, in `walkAndJudge`, over the reused walk. Plan sections 2 and 3 imply this but do not state it. A judged walk inside `openNativeImport` would raise a message while a native job is open, and a second one after the fallback.

### E5 EDITORIAL: what REL mode does and does not switch off
- Follow-up class: known-limitation (plan text).
- With the plan's `{...importOriginal(), get MEASURE()}` factory, every module that reads the `MEASURE` binding at call time sees the box. Three things do not:
  - the original module's own functions: `putBackEnabled` and `tripwireEnabled` read the real `MEASURE` (measureFlag.ts:9, 26-41);
  - any value another module derived from `MEASURE` at import time.
- REL rows prove release behaviour of the call-time readers in nativeImport.ts, nativeListingCheck.ts, backuplocal.ts and importPhaseRing.ts, which is what T1, T2, T8, T19 and T20 need. The release proof that no knob or walk remains in the build stays with `checkReleaseDist` (CI release check) plus T14. Say so in the plan's harness text.

### E6 EDITORIAL: "receives decoded routing names" vs "names over 64 bytes compare as bytes"
- Follow-up class: known-limitation (plan text).
- Section 2 says the check module receives decoded routing names, and also that long names "compare as bytes". The first means a string comparison; the second needs the raw listed bytes.
- For routing, the decoded string is what matters. The planner and the inlay parser both use `routingName` (nativeImport.ts:300-304). Framing is covered by the length fields. A string comparison of the page's decode against the listed routing name is therefore sufficient.
- Pick one and state it. If bytes are kept, keep them only for target rows, not for all 150k rows (memory on a Note 9).

## Scenario falsification (brief items, r2 snapshot)
1. **A write before the whole file is proven marker-free.** REFUTED for the planned order (reasoning from source).
   - Writes begin only after `lockCancel` (backuplocal.ts:2594) and `assetDeletionSettled` (2603). `writeMayHaveBegun` is set at 2604.
   - Everything the plan adds comes before those lines: open, identity, streaming checks, header check, MEASURE walk, the database decode, `planNativeImport`, the F1 walk and `sameIndex`.
   - `saveFirst` (2332) is unchanged.
   - On the ready route, freedom from the marker rests on the Rust listing plus L4 (every name of 64 bytes or less is re-read from the page File). That is MC-6451's accepted trade-off.
2. **Index equivalence.** Not refuted.
   - The walk's names map keeps the decoded names with nameLength <= 64, keyed by headerOffset (backupContainer.ts:367-371).
   - `scanBinForImport` and `hasDatabaseEntry` use the same cutoff (`SCAN_NAME_MAX_BYTES = BACKUP_INDEX_SHORT_NAME_BYTES`, storeImport.ts:79, 303-335). headerLength = 8 + nameLength (151-167).
   - Names over 1024 bytes take the walk's `nameSkipped` path with the same headerLength (389-402).
   - Empty file, truncated tail and the marker in a cut tail: the listing gives `truncated` or no database, so the route falls back to the walk, which keeps today's messages (backuplocal.ts:2388-2404).
   - Every page-side consumer on a ready route reads a checked row:
     - the database (rule b), which feeds the scale question, the decode and the commit;
     - cold units (b), which feed `estimatedUnitBytes` and the commit reader;
     - inlay parts (c), read after the copy at listed offsets (2990-3000);
     - long-named assets, which only Rust copies, re-checking each header against its own listing (native_import.rs:1124-1132).
   - The one unchecked page read of a long-named row is `readRoutingName` for a name Rust refused. It is cosmetic, notice text only.
3. **Job lifecycle.** Not refuted.
   - With the `try` start at the gate, every exit after `ready` returns inside the `try` or throws into its catch: scale or left-out decline, decode failure, Cancel, a held-listing throw, a plan refusal or Cancel. The finally then closes first (backuplocal.ts:3129-3133).
   - Before `ready`, `openNativeImport` closes through `leave` (nativeImport.ts:390-399). The plan requires a header-check throw and a `hasDatabase` result to go through it too (section 2, the "throw is a disagreement" rule).
   - A reload while a dialog is open leaves the job `listed`. `nativeImportAtBoot` closes `opened|listed|planned` with no card (nativeImport.ts:682-687).
   - Rust `install` replaces a job that is not copying (native_import.rs:357-364, per round 1).
   - A boot follow for a job that was listed but never copied does not exist: the boot close returns before the follower starts.
   - The one weakening is E2.
   - The move of the `try` is safe:
     - `restoreInstalled` is set only after a `landed` commit (3095).
     - `bootEnd` changes only at `commitBootImport` (3037).
     - `releaseDbWriteLock` is acquired only after the PONR (3031).
     - Today nothing runs between the hold acquisition (2504) and the `try` (2531).
4. **Stale state in the fallback.** Not refuted.
   - The JS pass builds its own held judge (2635-2652); `nativeJudge` is never shared (2576).
   - A MEASURE walk is reused only through `fallback {walk}`/`ready.walk`, and it read the page File. For whether it is raw or judged, see E4.
   - The F1 equal-path proves the listing-derived arrays equal to the walk's before the JS pass, so `scan.index`, `store2Import.entry` and `facts.omitted` are walk-equal.
   - `nativeOffered` only feeds the route note.
5. **Desktop path arm.** No difference in mechanism.
   - Header slices go through the `binFileOfSource` reads. The cost is P7 (E), and PC1 covers function only.
   - The plan measures header-check cost on Android only (DV1/DV2). A desktop cost row is not planned, which is acceptable because the 256 KiB window reader bounds it by the walk it replaces.
6. **Tests and mutants.**
   - T1 and T2 are true reproducers: on the base the walk is called once before the open (2349-2386 vs 2552).
   - T3, T4 and T5(a-c) fail on the base for the stated reason. T5(d) does not (E3).
   - Mutant kills checked by reasoning against the fake. The fake copies by its own walk, not by the tampered listing (nativeImportFake.ts:91-110, 171-195), so a surviving tamper surfaces as a wrong outcome:
     - M6, M7, M7b: by T6, T6b and T8 (REL as well as NW, so a header check gated on MEASURE dies too).
     - M8: by T7.
     - M9: by T11a (entry 27's bytes missing).
     - M10: by T9a (note).
     - M13: by T13b.
     - M18 and M19: by T19a and T19b. A `sameIndex` that compares only lengths also dies on T19b: the JS pass's per-entry re-check stops after earlier writes, so the "0 writes" assertion fails.
     - M21: needs the unnamed MW row (E4).
   - None of this has been executed. No implementation exists.

## Simpler path (advisory, MC-777)
- Round 1's suggestion is adopted (single close site in the existing `try`).
- One further option, tied to E1: structure the pre-PONR part after the index as `prepare(index, names)`, covering scan, scale question, decode and left-out question. Then the `sameIndex` difference would be just "call `prepare` again with the walk", which is MC-6450's literal behaviour, with no new message.
- Whether that is worth it in a function of this size is the session's call. Otherwise none found: the residual comes from MC-6451's trade-off, not from the subsystem's structure.

## Evidence
- Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1045-plan` at 2cd9cd5ef (`git log -1`). Its only change is untracked `Agents/mc/1045.md`.
- Plan: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1045\PLAN-r2.md` (32,054 B). Round 1 report: `gate1-report-1.md` (15,900 B).
- Rulings read: MC-6450..6455 (Agents/mc/1045.md).
- Source reopened:
  - backuplocal.ts: 2225-2280, 2280-2620, 2620-2700, 2940-3189
  - nativeImport.ts: 1-130, 260-540, 660-698
  - backupContainer.ts: 75-175, 330-434
  - storeImport.ts: 79, 290-335
  - importPhaseRing.ts: 55-80
  - measureFlag.ts (whole)
  - exportReadAheadKnob.test.ts: 30-50
  - nativeImportFake.ts: 80-260
  - nativeCopyVectors.ts: 18, 100-140
  - store2ShellStub.ts: 1-30
  - nativeImportRoute.svelte.test.ts: 735-800 and the T17/TD1/TD3 names
  - native_import.rs: 52, 302-304, 1085-1140, 1225-1260, close at 504-527
  - maintenance.ts: 85-100
  - lib.rs: 385-400
  - util/checkReleaseDist.mjs: 1-40
  - Agents/stages/1131/PLAN.md: 60-100
- Executed (read-only):
  - `node r2-frame.mjs src/ts/drive/tests/binGoldens/*.bin`. Every golden frames exactly to its size. Names are 16, 17 or 53 bytes, so every golden entry is short and the T10 goldens exercise the names map fully.
  - `node -e` gave `v24.19.0 function` (`crypto.getRandomValues`).
- Not run: vitest, `pnpm check`, cargo. This is a plan gate. Everything else is reasoning from the cited source.

## Open items
- E1: maintainer visibility of MC-6454's refusal branch (AskUserQuestion or a line in the PR body).
- E2: one-line change to the plan's step 1.
- O1/MC-6455: no objection from this review.

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\1045\r2-frame.mjs` (scratch, a read-only .bin framer).
- This file.
- No repository writes.
