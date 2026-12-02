Stage A [APPROVE]; Stage B [EDITORIAL]

# Gate 1 round 2, #745 plan r3 (opus-reviewer, fresh)

## Summary
- **Stage A: no findings.** F2 is resolved: the toast action is now decided after landing, from the live list and the span the builder stamped. I re-traced it against `liveSpanOf` and `triggerRestoreRule`. Every Restore row in RA15′ lands. MA14a, MA14b and MA18 can each be killed. F6, F7 and F8 are resolved. RA0's pure level was executed in round 1, and the service-level row is kept.
- **Stage B: the round-1 blocker (F1) is resolved, and nothing substantive remains.**
  - The keep check now names the step the landing carried, by id, through the real save planner (`planFull(...).baseline.parts.has(stepPart(id))`). I confirmed by execution that this planner keeps exactly what the save keeps (P19): the same `walkOwner` runs under `planDelta` and `planFull`, and `prepareSave` uses `ownerCapFor(input.cap)`.
  - All 10 advisor changes are in the plan, and the site table checks out at 66/66.
- **The five stage B findings are wording or test precision; none changes behaviour.**
  - B1: RB10′ row 9's preset item expects the wrong refusal, and mutant MB22 cannot be killed. Completion refuses first, with `precondition`, because session readers have no `objListRaw`. The outcome ("refused, nothing changes, adapters never receive the write") still holds.
  - B2: RB10′ row 7, the test that kills MB16c, cannot be reached through service actions. It needs a seeded record.
  - B3: RB10′ row 1 must be sized so that it kills MB15′.
  - B4: K10 omits two later-loss paths.
  - B5: file list and ordering notes.
- **Rebuttal F4 (toast Undo): ACCEPTED.**
- No product question was missed.

## Findings

### B1. EDITORIAL, fix-in-this-PR (plan text: RB10′ row 9, MB22, I12, O6, the "Session readers ... need not" line)
- **Mechanism (traced):**
  - `planFor` runs before the risky-flag gate and before the phase refusal (`ownerHistory.svelte.ts:1382-1398`).
  - The obj intent calls `completeObjOps` inside `planFor` (`:1095`).
  - In r3, a reader without `objListRaw` refuses an `objListSet` draft with `precondition`. The session readers (`presetTarget.ts:316`, `groupTarget.ts:102`) implement only `objList`.
  - So a preset regex test draft returns `{ok:false, reason:'precondition'}` from `planFor` (`:1383-1385`), and the phase refusal never runs for a session owner.
- **Consequences:**
  - RB10′ row 9's sub-row "preset regex test draft → `asset-no-undo`" fails against the plan's own design. It gets `precondition`.
  - MB22 ("phase refusal placed after the session branch") is an equivalent mutant. For a stored owner the order relative to the session branch makes no difference, and a session owner never gets that far. No test can kill it.
  - The stage-internal base of RB10′ says row 9 "lands" without the gate. The preset sub-row does not land there either.
  - I12's "before the session branch" and O6's "refused by the phase rule" describe a path that never runs for session owners.
- **Why this is editorial:** the accepted behaviour holds. A session owner never lands an emptying op, nothing changes, and its adapters never receive the write. Product reach is nil: there is no session builder, and session records live in memory only. MC-6707's "same message" therefore has no surface on a session owner.
- **Correction:**
  - Move the preset sub-row to C with expected `precondition`, live value unchanged and no adapter write.
  - Drop MB22, or replace it with "phase refusal placed after the write". That replacement is killed by the `memoryOnly` rows of row 9, which then show a changed live value.
  - Reword I12 and O6: session owners are refused at completion, because they have no `objListRaw`. The phase refusal covers stored owners in `memoryOnly`, and in `ready` with reason `unwritable`.
  - Add row 3 to the list of rows that land without the gate. It also lands there.

### B2. EDITORIAL, fix-in-this-PR (test precision: RB10′ row 7, MB16c)
- Through service actions alone, a Reset that was kept when it landed is still kept when its own undo moves it to the top of `undone`, as long as `deleted` is the same.
- The reason (traced, then checked by execution):
  - At landing, the walk is `deleted`, then an empty `undone` (the commit clears it), then the Reset first in `done`.
  - When the Reset is back on top of `done`, every step above it has been undone, and undoing them reverses their deleted listings.
  - The Reset then becomes the newest `undone` entry, so only `deleted` is walked before it.
- Scratch `walk.test.ts` (case "MB16c shape") shows equal keep results in both positions for four sizes.
- **Consequence:** "the Reset's own undo lands after deleted items fill the share" cannot be built from a Reset landed through the service. If the row is built that way, MB16c survives. The difference is also nearly unreachable in production: in-session, MB16c's behaviour equals the correct one.
- **Correction:** row 7 starts from a seeded record: the store double loads `done=[…, Reset(X)]` with `deleted` already filling the share. Or state MB16c as equivalent outside that fixture. Either way, the plan states the fixture.

### B3. EDITORIAL, fix-in-this-PR (test precision: RB10′ row 1, MB15′)
- MB15′ (the check uses the store cap without `ownerCapFor`) is killed by row 1 only when row 1's step is counted between `ownerCapFor(cap)` and `cap`.
- A row-1 step larger than `cap` lets MB15′ survive. State the band. RB12 already sits in it ("exceeds `ownerCapFor(CAP_BYTES)` by a few bytes").

### B4. EDITORIAL, known-limitation (K10 wording)
K10 should also list two paths:
- **A new edit after an undo of a revert of a Reset discards the kept copy.** This is RB10′ row 5. There, the only stored copy of X is the moved revert step in `undone`, and the Reset in `done` was trimmed (scratch case "row 5"). A new edit clears `undone` (`commitStep`). After a reload, the loaded record has no Reset, so X is gone.
- **A save that fails after the landing.** A save that answers `kept`, `notLoaded` or `unwritable` moves the phase on and leaves the old value in page memory only. The "save at once" text says the save is not guaranteed, but K10 does not.

Both follow MC-6707's guarantee at landing only. Neither is a new defect.

### B5. EDITORIAL, fix-in-this-PR (plan text)
- **Expected files, `historyModel.ts`:** also gains `objListRaw?` on `LiveReader` (`historyModel.ts:956`). The readers live in `studioSetters.ts` (`:205-215`, `:337-350`), not in `ownerHistory.svelte.ts`.
- **`isStoredOwnerKey`:** it exists in `ownerPhase.ts:90`, so the narrowing named in step 3 of the keep check is available. `slot.stored.key` is the same string (`ownerHistory.svelte.ts:814-815`). Correct as written; no change needed.
- **Ordering:** stage B now also edits `StudioScreen.svelte`. The r2 ordering note serializes SC-11 and B only on `StudioScriptsForm.svelte`. Name `StudioScreen.svelte` among B's shared files for the staging prompt (ownership.md: the staging prompt settles overlapping files).

## Rebuttals from the previous round
- **F4 rebuttal (the toast Undo cannot receive this refusal; `studioToasts.ts` stays unchanged): ACCEPTED.**
  - There are 14 non-test call lines of `postAssetAction`/`postUndoAction`: asset list, merge preview, emotion list, bias list, portrait, toggle builder and toggle uses. None posts for a revert or restore step.
  - The toast Undo replays with `expectTop: stepId` (`studioToasts.ts:250-264`), so it only ever undoes its own step.
  - The undo of a Reset executes `[] → X`, and the undo of a stage A repair re-inserts a row. Neither empties a list, so neither reaches the keep check or the phase refusal.
  - `postDeleted` runs `restoreDeleted` (inserts only) and already reads `obj` (`:304`).

## Round-1 findings and advisor changes: resolution check
| Item | Resolved? | Evidence |
|---|---|---|
| F1 (blocks-merge) | Yes | Carried id: top of `undone` for an undo, else top of `done`. `applyReplayMove` moves exactly one step and appends it (`historyModel.ts:3613-3640`). A revert or restore line lands through `commitStep` with `coalesceKey: null` (`ownerHistory.svelte.ts:1271-1285`). Revert ops are `[...stored, ...objExecuted]` (`historyModel.ts:2842`); restore-line ops are `[...base.ops, ...lineOps]` (`:3203`). So the carried step always holds X. RB10′ rows 4, 5 and 6 can be reached through the service, and their keep results match by execution (scratch). |
| F2 | Yes | `liveSpanOf` (`scriptMode.ts:50-55`) and `triggerRestoreRule` (`triggerRestore.ts:57-68`). RA15′ fixtures: `{comment:'d', effect:[{type:'x'}]}` is not editor-readable (no `conditions`) and reads `v1`; `liveSpanOf([])` is `v1`. MA18 is killed, because the pre-press rows give `null`. |
| F3 | Yes | Status line, Q7 closed. |
| F4 | Yes | List taken from the op. `StudioScreen.svelte:196` currently uses `refusalTextOf` only, and the plan routes `obj`. The existing `StudioScreen.history` rows carry no `obj`, so `objRefusalText` returns null and they stay green (`objListCopy.ts:38-39`). |
| F5 | Yes (B4 adds two paths) | K10. |
| F6, F7, F8 | Yes | KL2; the span-table note plus the RA6′ control; RA17′. |
| Advisor 1, 2 | Yes | `holdsObjList` (`historyModel.ts:129-131`), `objLabelAllowedFor` (`:148-150`). `OBJ_ACTIONS` (`objectListOps.ts:151-167`) has no per-list rule. `loreStepText` is exhaustive (`objListCopy.ts:82-99`). Regex and trigger fall to their `default` (`:153`, `:187`); members has a default (`:111`). |
| Advisor 3 | Yes | Working-state rule. MB25 is killed by RB7′: after the inverse of the V2 switch the working rows are empty, while the live list is not. |
| Advisor 4 | Yes | `unreadableTableListOf` (`objectListOps.ts:820-830`), called at `ownerHistory.svelte.ts:1090`. MB26 is killed by RB4′. |
| Advisor 5 | Yes | The grep was rerun: 66 lines in 10 files, matching the table line for line. The `objInsert`/`objRemove`-only history-core sites (`objectListOps.ts:452, 836, 1011, 1018, 1158, 1229`; `historyModel.ts:3273`; the session adapters) are conditionals that skip any other op. Deferring them to the PR table is low risk. |
| Advisor 6 | Yes (B1 wording) | `removalRefusal` (`ownerHistory.svelte.ts:1618-1633`) answers only from the phase when `retained` is `undefined`. `MemoryOnlyReason` and `ReadyReason` are at `ownerPhase.ts:101-105`. |
| Advisor 7 | Yes | `fireSave` vs `requestSave` (`ownerHistory.svelte.ts:1493-1499`, `:866-879`). |
| Advisor 8 | Yes | `planFull` and `storedSizeOf` (`studioHistoryStore.ts:745-784`); `prepareSave` (`:868-872`); the production store default (`studioStoreIdb.ts:81`, worker `:13`); one production store (`studioHistoryService.svelte.ts:117`). |
| Advisor 9 | Yes | `studioHistoryNoRoom`. |
| Advisor 10 | Yes | I7′ limits (a) and (b); RB8a (C) and RB8b (D). |

## Checks against the brief's failure scenarios
- **Undo, redo, revert or restore-line bytes differ:** stage A, none (round-1 executed pure level; RA0 service row kept). Stage B: the writers are named per holder, and the composite order is preserved, because `orderAssetWrites` is stable within group 2 (`assetSetters.ts:357-361`). RB7′ and MB11 cover module order.
- **A record misapplied by this or an older build:** acceptance is gated on `holdsObjList` through `parseOp → isOpAllowedFor` (`historyModel.ts:767-770`). Older builds refuse whole (I7′, INHERITED; RB8a will execute it).
- **A write not marked:** the single stored write path is `applyStudioWrite` (the `writeLive*` calls at `ownerHistory.svelte.ts:1475-1485`). The keep check sits before `getMarkCount()`, so a refusal marks nothing.
- **An emptying landing whose step is not stored:**
  - F1 sequences: resolved.
  - `memoryOnly` and `unwritable`: refused by phase for stored owners, and at completion for session owners (B1).
  - `noWrite`: excluded by r1's `[]`-side witness rule (r1 MB8). In the replay `already` path (`historyModel.ts:2077-2091`), the witness plans the opposite ops with tags off.
- **A writer site that drops the new write silently:**
  - The four writers are named, and MB28 covers chat.
  - The session adapters cannot be reached (B1; completion refuses).
  - `buildWrittenModule`'s `objListOf` skips a non-array; r1's `replaced` map handles it.
- **Lore on chat records:** `localLore` (`objectLists.ts:48`). `applyChatWrites` (`studioSetters.ts:1092-1100`) is named; RB2b has a chat row.
- **Row-0 T3 exemption leakage:** unchanged from round 1 (none).
- **Cross-mode restore (MC-4114):** Restore is offered only when the span matches. The restore rule's own `modeDiffers`/`modeWouldChange` checks remain.
- **Silent loss (MC-350):** the landing guarantee holds. Later-loss paths are K10 plus B4.

## Stage table, slot and order
- Stage A is still outside the history-core slot: `triggerOps.ts` (`landedSpan()`), the Svelte views, no `studioToasts.ts`.
- Stage B is ★ and runs alone. It now also edits `StudioScreen.svelte` and `objListCopy.ts`; see B5 for the ordering note.
- Tiers, Opus coders and opus-reviewer at Gate 2 fit the named contracts.

## Required tests and mutants
- **Classification:**
  - RA6′, RA15′ and RA17′: R/C as stated.
  - RB1′: R. Records written by the stage B service are refused at c75f83029.
  - RB2b and RB4′: their c75f83029 failure claims hold at runtime. Vitest does not type-check, so a draft cast through to c75f83029 completion is refused as stated (`objectListOps.ts:822-826`, `:906-909`).
  - RB8a: C. RB8b: D. RB10′ and RB13: R against stage-internal bases (B1 corrects row 9 and the base list). RB12: C.
- **Mutants:**
  - Killable as mapped: MA14a, MA14b, MA18, MB6′, MB12′, MB16′ (row 5), MB16b (row 6), MB20, MB21, MB23, MB24, MB25, MB26, MB27, MB28.
  - MB15′ is killable with row 1 in the B3 band. MB16c needs the B2 fixture. MB22 is equivalent (B1).

## Simpler path (advisory, MC-777)
- **Stage A:** none found.
- **Stage B:** none found beyond what r3 already adopted, namely the existing planner as the keep oracle and the asset family's `removalRefusal` as the phase rule.
  - One simplification: state that session owners are excluded at completion (they have no `objListRaw`). Then the phase refusal needs no placement relative to the session branch, and MB22 goes away (B1).

## Evidence
- **Snapshot:** worktree `C:\Projects\RisuAI\.claude\worktrees\745-plan`, HEAD c75f83029. `git status --short` showed only `?? Agents/mc/745-plan.md`, before and after my run. `node_modules` resolves through the worktree.
- **Executed: site inventory.**
  - Command (Git Bash, worktree): `grep -rn "'objSet'\|'propSet'" src/ts src/lib --include=*.ts --include=*.svelte | grep -v "\.test\.\|test-helpers\|/tests/"`.
  - Result: 66 lines (raw 66, compared line by line with the plan table, COMPLETE).
  - Companion grep for `'objInsert'|'objRemove'` lines without an `objSet`/`propSet` literal: reviewed, listed by area above (PARTIAL by design: dispositions only for the history-core and writer sites).
- **Executed: diagnostic.**
  - Command: `node node_modules/vitest/vitest.mjs run --config <g2scratch>/vitest.scratch.config.mjs --reporter=verbose`, run from the worktree.
  - Result: exit 0, 3/3 passed.
  - What it showed, on c75f83029's real `planFull`, with synthetic stand-in steps (the walk only serializes them):
    - row 5: the moved revert step is kept and the Reset is not;
    - row 4: a redo behind a large `undone` step is not kept;
    - MB16c shape: the keep result is equal in both positions.
  - Not executed: any stage B code (it does not exist), service-level rows and Svelte rows. B1 is traced by reading.
- **Read:**
  - inputs: PLAN-r3.md, gate1-report-1.md, advisor-1.md, `Agents/mc/745-plan.md`, PLAN-r1.md (grep for the witness and module writer);
  - source: `ownerHistory.svelte.ts` (1040-1135, 1195-1300, 1335-1660, 836-880, 695-715), `historyModel.ts` (100-152, 520-540, 705-800, 1315-1330, 1655-1740, 1834-1875, 2045-2100, 2525-2545, 3150-3210, 3545-3560, 3604-3690), `objectListOps.ts` (130-170, 436-445, 815-912, 1030-1160, 1278-1327), `studioHistoryStore.ts` (1-30, 120-135, 615-790, 845-891), `ownerPhase.ts` (1-215), `studioSetters.ts` (180-215, 335-350, 752-1000, 1085-1102), `objListCopy.ts` (36-60, 75-195), `scriptMode.ts` (30-60), `triggerRestore.ts` (1-70), `studioToasts.ts` (20-30, 121-133, 255-310), `StudioScreen.svelte` (185-205), `StudioHistoryPanel.svelte` (175-190), `StudioScriptsForm.svelte` (88-110), `StudioScreen.history.svelte.test.ts` (380-495), `assetSetters.ts` (357-361), `objectLists.ts` (47-56), `characterCards.ts` (triggerscript grep only; `:1816` passes a non-array through `??`, a lead for O1, not a check).

## Artifacts
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g2scratch\vitest.scratch.config.mjs`
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g2scratch\walk.test.ts` (diagnostic)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g2scratch\walk-run.txt`
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\745\g2scratch\sites.txt` (site grep output)
- This report. No repository writes, and no git or index operations.

## Open items
- B1-B5 are text corrections to the plan. Under the editorial rule, the orchestrator checks the changed lines against source; no new Gate 1 round is needed.
- O1 (producer check before stage B is built) remains as the plan states.
