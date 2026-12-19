# STAGE_HANDOFF: #2289 Manager M3 (assistants view)

Date 2026-12-19. Branch `claude/m3`, base origin/main 5b6ca3dbd. `Closes #2289` only; #2274 stays open for M2, MT and M4.

## Completed
- Assistants tab in the manager (new files under `src/lib/Manager/ManagerAssistant*.svelte`, `ManagerDuplicateDialog.svelte`, `ManagerStartupResume.svelte`; `src/ts/manager/assistant*.ts`): list with default mark and "N of 100", create (inline "New preset"), rename, re-point, set/clear default, duplicate (setup only, dialog says so), delete only through `deleteAssistant`, a dangling preset shows "choose a preset".
- One persona rule (`canStartHybrid`): manager Hybrid start, `homeStartTargetExists`, Quick Chat binding (MGR-R9), startup resume (MGR-R11). Manager and Settings switches share one preference and show the reason (MGR-R5).
- 46 locale keys under `language.utility.manager` in en and all 7 locales.

## Decisions
MC-13470..13472 in `Agents/mc/m3.md`. The merged #2274 plan was Gate 1. ManagerScreen edits are small and separate (tab strip, one Back effect, dialog host); new files carry the view.

## Gates
| Gate | Reviewer | Verdict | Disposition |
|---|---|---|---|
| Gate 2 round 1 | fresh opus-reviewer | [REJECT] F1 (stale Back handler), F2 (stale switch); six editorial | F1, F2, F8 fixed with mutant-proven tests; F3, F4, F5 accepted limitations; F7 fixed (this file); F6 process note |
| Gate 2 round 2 | fresh adversarial-reviewer, delta only | [APPROVE] | one editorial: the effect guard alone is redundant with `isOpen` |

Verification: targeted vitest (`src/lib/Manager`, `src/ts/manager`, `src/lib/Utility`, `src/ts/android`, `src/lib/SettingsShell`, `src/lang`) 158 files, 2370 tests passed; `svelte-check` 0 errors; 11 plan mutants killed; T3.10, T3.11, T3.11b, T3.12 red on the old behaviour.

## Unresolved / for later
- PC/device row D6 (Note 9: create, duplicate, default, delete; persona-less default with the switch on relaunches normally) not run.
- Reason line cause wording when the default's preset is gone (MC-13471).
- M4 (assistant persona, mode gate lift) next; its `canStartHybrid` change adds "or the assistant has a persona". Utility start for an assistant is disabled with `startAssistantHybridOnly` until M4.
