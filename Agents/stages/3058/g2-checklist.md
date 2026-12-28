[EDITORIAL]

# Gate 2, #3058 L47 desktop: a schedule with tools may change the checklist

Commit read and tested: 87c0831ec266478a210b411fce8d36454972d2ba, base cfe725860, clean tree. Draft PR 3133.

## Summary

The behavior is accepted. No saved data at risk, no outsider path, no stuck state. One comment on the record's contract is now false (E1). The other items are optional.

Three questions of the core rule: saved data no, key or outsider no, stuck app no.

## Findings

### E1. EDITORIAL, fix-in-this-PR: a contract comment is now false
`src/ts/process/utility/conversations/conversationModel.ts:102` says of `checklist`: "read through `readChecklist` and written only by `writeChecklist`". Since this commit `settleAssistantTurn` (conversationStore.ts:403-413) writes it too. The server part (next PR) will rely on this line to find the writers.
Correction: name both writers.

No SUBSTANTIVE findings.

## Requirements

S = `src/ts/process/utility/schedules`.

1. **Offered only on the desktop with tools on: met.** `changesChecklist` (S/unattendedRun.ts:246) needs `!serverFolder`, and only the desktop boot passes `openFolders` (S/scheduledRunBoot.ts:682-685). The Node boot calls `unattendedLoopFor(run)` (482). Android has no `loopFor`, so an item marked `tools` is skipped (S/scheduledRun.ts:1565). Three separate locks on Node: not advertised, no `checklist` in the snapshot, no sink. Executed (P6): a call there answers "Not allowed in this scheduled run: update_checklist", the step reads `denied`, the list stays and the prompt has no tool name. A sub-task's loop has no sink of its own.
2. **Stored together: met.** The sink only sets a variable of the loop. `settleAssistantTurn` puts turn and list in one `assign`, with no await between the comparison and the store.
   - Retries: `dispatchGate` counts every dispatched call and such a run is never retried, so a list never survives into another attempt. Executed (P3): 1 request, `failed`, list unchanged.
   - Refused store: executed (P1, `too-many-pages`): neither turns nor list changed.
   - The used-memory retry uses the same `listed` value in both attempts (by reading; the retry itself was not executed).
   - Unconfirmed save: executed (P4): the ledger reads `failed` / `not-saved`; reply and new list both stay in memory, as the reply alone did before. They never part.
   - The approved call of a paused run (S/scheduledRun.ts:961) also builds a loop with the sink, but dispatches only the recorded folder call and never reads the list.
3. **A list changed during the run stays, and the report says so: met.** Compared with the list of the last request (S/scheduledRun.ts:2210, 2404). The step becomes `refused` and the report gets `checklist-changed`. In practice this is rare: only a model's reply writes the list, and a typed reply during the run adds a turn, which ends the run earlier as `conversation changed`.
4. **Paused runs: met.** The stored question holds the step as `refused`. Executed (P5) for allow and for deny: the landed reply holds the marked folder call plus `update_checklist` / `refused`, so `SavedToolSteps` lists it. The continuation does not get the tool.
   No new stored form: the value comes from `checklistJson`, the same as `writeChecklist`; `refused` is an existing step outcome, accepted by `schedSteps.ts:34`. `checklist-changed` is raised only after the store, on the desktop, and goes only to the in-memory page report, so no older build can read it. 0.1.6 reads the same `v: 1` shape. 0.1.3 has no checklist code; a normal reply already writes the same member today, so this change adds nothing there. No old build was run.
5. **Instructions: met.** The prompt names the tool only when the loop carries `checklist`. The size estimates and the native preparer keep the read-only text, a small difference in length. The normal chat calls `settleAssistantTurn` without the new argument and is unchanged; its introduction is unchanged.
6. **Texts: met.** Both keys are in en and the 7 other languages, in the lists where their neighbors are, and use each language's existing word for the checklist (cn 清单, de Checkliste, es lista de tareas, ja チェックリスト, ko 체크리스트, vi danh sách kiểm tra, zh-Hant 清單). Meaning is right in all. The desktop card note already says a run "uses the built-in tools", which covers this tool, so no text became false. "checklist not changed" is also true for a refused call in a normal chat.
7. **Tests: met.** All 11 mutants are caught (below). The three "changes nothing" rows would pass without the change; they are marked (G), and the (RR) row proves the list is not written before the reply.

## Non-blocking improvements (advisory, no effect on the token)

- ja: `この実行の版` (ja.ts:5310) is understandable, but the file otherwise says バージョン for a version. `この実行での変更は保存されませんでした` would read more naturally.
- After a pause the only sign of the dropped list is inside the closed line "Other tool steps (1)". Accepted by design; the PR body could say that the line has to be opened.
- The server test's name says "its gate refuses the call", but it does not check the answer of the call. P6 shows the claim is true. One `expect` on the returned text would show it in the test.

## Maintainer questions

None.

## Evidence

All runs through `lightrun.mjs`, `--maxWorkers=2`, in the worktree, synthetic data.

- Author's tests: `scheduleChecklist`, `unattendedGate`, `SavedToolSteps.svelte`, `runNotes`, `desktopPauseLanding`: 5 files, 87 tests passed, exit 0.
- Six own probes (P1 to P6) added to `scheduleChecklist.test.ts` at load time only: all passed. P2: a turn with a used-memory member and a list is stored with both.
- Mutants, applied at load time only (`scheduleChecklist` and `unattendedGate`), each matched and each made at least one test fail:

| Mutant | Caught by |
|---|---|
| M1 no comparison with the sent list | list changed during the run |
| M2 store ignores the list | both (RR) rows |
| M3 offered on the server too | server runner |
| M4 offered to a continuation | run that stops to ask |
| M5 unknown members dropped | empty list |
| M6 step stays "ran" | list changed; stops to ask |
| M7 prompt never names the tool | first (RR) row |
| M8 offered over an unreadable list | newer version |
| M9 gate ignores the offer | two rows of `unattendedGate` |
| M10 no report | list changed |
| M11 prompt always names the tool | stops to ask; tools not allowed |

Not run: type check, build, full suite, `localeParity` (CI), the desktop app itself, older builds.

## Artifacts

`C:\Users\yoonc\AppData\Local\Temp\risu-b715\schedcheck\review\`: `vitest.config.ts`, `mutants.json`, `probe.txt`, `base.log`, `probe.log`, `M1.log` to `M11.log`, `.vite`. No repository file was changed (`git status` clean afterwards).
