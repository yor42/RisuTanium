[APPROVE]

# Gate 2 delta review, round 2: #2302 B-1b merge adaptation (after g2-merge F1/F2)

## Summary

F1 and F2 from round 1 are fixed in code. The new rows fail when the old Hybrid-only early returns are put back, as an executed mutant shows. A scheduled run now matches the attended send (`prepareSend`) in both modes on three points: the preset, the refusal of a gone, unreadable or deleting assistant, and interceptor suppression. Persona and pin follow from the same `resolvePresetCopy` call. The arm-hash model input comes from the same resolved preset object as the copy that is sent. The 4-file adaptation diff adds no other defect. No critical contract changed. No findings.

Scope: the unstaged `git diff -- src` (4 files: `scheduleRunTarget.ts`, `scheduledRun.ts`, `scheduleRunTarget.test.ts`, `scheduledRunRequest.test.ts`), read against merged main code (`utilityConversation.svelte.ts`, `assistantLifecycle.ts`, `remindLedger.ts`, `remindRule.ts`). The staged conflict resolutions were reviewed in round 1 and are not reopened. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\b1b`, HEAD 45edb5928, MERGE_HEAD b288b2641, index = merge resolution, plus the 4 unstaged src files. One unstaged doc file, `Agents/stages/2302/PLAN.md`. Untracked: `Agents/stages/2302/{STAGE_HANDOFF.md, g2-merge.md, merge1.md}`. My checks left the worktree unchanged: `git diff --stat -- src` was the same afterwards, and the only untracked files were those three.

## Findings

None.

Advisory, not a finding: the row "a gone assistant sends nothing" asserts only that no request was sent and no suppression was registered. It does not assert the skip reason. I checked the reason in scratch (Evidence 4): the ledger reads `skipped`/`assistant`. An assertion like `expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'assistant' })` would pin it. This is optional.

## Rebuttals from the previous round

- F1 (SUBSTANTIVE): no rebuttal. merge1 "Delta fix" withdraws its claims that bound Utility is not a scheduled shape and that `schedulePresetId` already equalled UC. The fix is verified CLOSED below.
- F2 (EDITORIAL): no rebuttal. Verified CLOSED below.

## F1 closure

- Code: both `record.mode !== 'hybrid'` early returns are gone (`scheduleRunTarget.ts:22-35`, `:42-45`). `schedulePresetId` now follows `readAssistantBinding` in any mode. It gives `none` → item preset, `unreadable` → refusal, and gone or `!assistantAcceptsWork` → refusal; otherwise `assistant.presetId ?? itemPresetId`.
- Parity with the attended send, traced:
  - Binding read: the open path reads it in any mode (`utilityConversation.svelte.ts:2477-2481`). The runner does the same through `readAssistantBinding`.
  - Preset and refusal: `prepareSend` refuses when `assistantId !== null && (assistant === undefined || !assistantAcceptsWork(assistantId))` and swaps in `assistant.presetId` when it is non-null (`:1286-1293`). `schedulePresetId` gives the same answers. In the runner a refusal sets `assistantRefused`, which gives `staticReason` 'assistant' (`scheduledRun.ts:225-226`). At the stretch it gives `copy === null`/`input === null`, which gives skip 'changed' (`:353`). A deletion between claim and append therefore still sends nothing.
  - Persona: both call `resolvePresetCopy(db, presetId, { kind: 'mode', mode, assistant })` (`utilityConversation.svelte.ts:1312`; `scheduledRun.ts:141`). Persona is `''` outside Hybrid (`:1162`), so Utility persona is unchanged.
  - Pin: `connectionPin = pinOf(found)` comes from the same resolved preset.
  - Interceptors: the attended send uses `suppressesInterceptors(mode, workspaceId, assistantId)`, true for any bound run (`:905-906`). The runner now passes `item.assistantId` (`scheduledRun.ts:430`). When `scheduleBoundAssistant` is undefined for a bound record, `findAssistant` is also undefined, so `schedulePresetId` refuses and nothing is sent. A null `assistantId` therefore never reaches a bound run that actually sends.
- Arm-hash input equals what is sent: `input = scheduleArmHashInput(raw, scheduleRunModel(db, resolved.found))` and `copy = resolved.copy` come from the one `resolvePresetCopy` result in `readItem` (`scheduledRun.ts:139-146`). The stretch re-reads through the same `readItem` and refuses on `now.input !== item.input || now.copy === null` (`:353`). The send uses `now.copy`. The preset the hash models is therefore the preset that is sent, now also for bound Utility.
- Binding drift between the pre-claim read and the stretch: the stretch uses `item.mode`/`item.assistantId` from the pre-claim read. This is not reachable in practice. `setUtilityAssistant` binds only an unlocked open conversation and refuses once the workspace choice is locked (`utilityConversation.svelte.ts:408-424`). A saved target with turns therefore keeps its binding. Not a finding.
- Rows: `scheduleRunTarget.test.ts` adds a bound-Utility row, and the defect-encoding row is flipped (`scheduleBoundAssistant(record({ assistantId: 'a1' }))?.id === 'a1'`). The unbound row's title is corrected. `scheduledRunRequest.test.ts` adds "it runs on the assistant's preset and suppresses plugin interceptors" and "a gone assistant sends nothing". All four fail under the old early returns (Evidence 2). The suppression plumbing can now go red on its own (Evidence 3).
- Docs: the doc comments of `schedulePresetId` and `scheduleBoundAssistant` now say "in either mode". PLAN step 3 and T6 already carry the M4 wording in the unstaged `PLAN.md` diff. merge1 lists this erratum as "Not done", which is now stale. That is a report-only discrepancy, not a code finding.

## F2 closure

The fixture is now a real R-1a entry. It uses `buildRemindItem(...)` (`remindRule.ts:108-121`) and the ledger entry `{ slot: remindSlotKey('2026-12-19', 11, 55), slotAt, state: 'notified', at, rev: remind.updatedAt }`. `readRemindEntry` (`remindLedger.ts:97-108`) accepts it: `slot` is a string, `slotAt` a number, `state` is 'notified', and `at` and `rev` are numbers. `rev` equals the item's `updatedAt`, as `matchedEntry` requires. The row is a compatibility guard: it should pass before and after, and it was not run on pre-merge code. It shows that a done run leaves the reminder item, its ledger entry and the unknown `remind` members byte-equal.

## Critical contracts (unchanged by this delta)

- The ledger reads 'done' only after the reply's store2 commit. The `produce` order is unchanged by the diff: `settleAssistantTurn`, then `saveAndWait(...) === 'covered'`, then `{ state: 'done' }` (`scheduledRun.ts:600-612`).
- The snapshot never writes: the diff does not touch `scheduleClaimPort.ts`.
- R-1a remind entries stay opaque and are never rewritten. `readItem` still returns null for non-`run` views (`:126`), and the new F2 row executes this.
- MC-350: no persisted shape or format change. The diff touches only runner reads and tests.
- Accepted limitation, carried and not a finding: scheduled runs send no assistant memory (DESIGN L-B2).

## Open items (outside the delta; not findings)

- Deleting an assistant calls `stopAssistantRun(id)`, which stops only the open conversation's run (`utilityConversation.svelte.ts:430-434`, `assistantLifecycle.ts:114`). A scheduled run already past its stretch on a bound conversation that is not open runs to completion and stores its reply after the assistant is removed. The delete confirmation does warn "running", via `utilityRunLive`. The runner uses no tools and writes no memory, so it makes no write scoped to the assistant id. The same applied to bound Hybrid before the merge (base 45edb5928 had the same `stopAssistantRun`). M4 only widens it to bound Utility. The owning session may want a one-line note in the PR; it is not a contract break.

## Evidence (executed)

1. `node node_modules/vitest/vitest.mjs run src/ts/process/utility/schedules src/ts/process/utility/tests/boundUtilityChat.svelte.test.ts src/ts/bootstrap` in the worktree: exit 0, 68 files, 1071 tests passed. Round 1 counted 1068; the 3 new rows account for the difference. Log: `g2m2-vitest.txt`.
2. Mutant A, in my own fresh scratch copy `g2m2-copy`: both `if (record.mode !== 'hybrid')` early returns put back into `scheduleRunTarget.ts` (inserted at lines 23 and 46). Ran the two test files: exit 1, 4 failed / 23 passed. The failures were "a bound Utility conversation follows its assistant as an attended send does", "scheduleBoundAssistant is the bound assistant in either mode, and nothing else", "it runs on the assistant's preset and suppresses plugin interceptors" and "a gone assistant sends nothing". On the unmutated copy, the same 2 files passed 27/27 (`g2m2-scratch-base.txt`). Log: `g2m2-mutantA.txt`. This confirms merge1's red claim (4 rows, 2 per file).
3. Mutant B: `suppressesInterceptors(item.mode, null, item.assistantId)` changed to `(item.mode, null, null)` in `scheduledRun.ts`. Result: exit 1, 1 failed, "it runs on the assistant's preset and suppresses plugin interceptors" (`expected "vi.fn()" to be called 1 times, but got 0 times`). File restored, hash equal to the worktree's. Log: `g2m2-mutantB.txt`.
4. Probe: in the gone-assistant row, I added `expect(h.ledger()).toMatchObject({ state: 'skipped', reason: 'assistant' })` (scratch only) and ran it with `-t 'gone assistant'`. Exit 0, 1 passed. The refusal path is 'assistant', not some other skip. File restored. Log: `g2m2-probe-reason.txt`.
5. `NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine` in the worktree: exit 0, `COMPLETED 11818 FILES 0 ERRORS 9 WARNINGS`, the same 9 pre-existing tsconfig overwrite warnings. Log: `g2m2-check.txt`.

Reasoning (not executed): the parity trace, the hash-equals-sent argument, the binding-lock argument and the deletion open item above.

## Artifacts (scratch, outside the repository; all under `C:\Users\yor42\AppData\Local\Temp\risu-b715\b1b\`)

- `g2m2-copy\`: a fresh copy of the worktree's src, patches and root configs, plus a `node_modules` junction to `C:\Projects\RisuAI\node_modules`. Its three probed files were restored to the worktree content. Remove the junction first, never recursively through it.
- `g2m2-diff.txt`, `g2m2-vitest.txt`, `g2m2-scratch-base.txt`, `g2m2-mutantA.txt`, `g2m2-mutantB.txt`, `g2m2-probe-reason.txt`, `g2m2-check.txt`, and this file `g2-merge2.md`.

No repository files were written and no git state was changed. The commands I ran were `git status/diff/show/rev-parse` and vitest/svelte-check reads; vitest ran in the worktree as in round 1.
