# STAGE_HANDOFF: #2290 Manager M4 (one assistant record for both modes, assistant persona)

Date 2026-12-19. Branch `claude/m4`, base origin/main 24e49c2d1, with origin/main 46753e933 (M2 #2315, D1-3c, B1a, B1c engine) merged in. `Closes #2290` only; #2274 stays open.

## Completed
- **Persona (MC-13376).** `UtilityAssistantRecord.persona?: string`, `AssistantView.persona` (absent `''`, non-string `null` = unreadable). `setAssistantPersona` deletes the key on blank and refuses `'unreadable'` over a non-string stored value. `duplicateAssistant` copies a string persona only. `sendPersonaOf` gives the assistant persona when non-blank, else the preset's, in Hybrid only; it is carried inside M2's `resolvePresetCopy`. `canStartHybrid` accepts an assistant persona.
- **Gate lift (MC-13372).** `setUtilityAssistant`, `askingRunLines`, `openAsConversation`, `prepareSend`, `compactionPresetId`, the open path, `homeStartTargetExists`, `startUtilityConversation` (gains `assistantId`), the Home row note and `managerStart` are mode-neutral. A bound Utility send, Continue, summary, sub-task and Compact now run on the assistant's preset through M2's resolver and wrapper, pin included (T4.17).
- **MC-13550.** `memoryScopeFor` and `memoryEligibility` admit a bound, workspace-free Utility chat under the assistant's memory switch. `suppressesInterceptors` suppresses every bound run.
- **MC-13551.** `setUtilityMode('hybrid')` unbinds, keeping the preset selection, only when `canStartHybrid` fails. The screen shows the persona reason after such an unbind.
- **Workspace pick (Gate 1 F1).** `applyWorkspacePreset` leaves a bound chat's selection unchanged in any mode.
- **Minimal UI (rule of 2026-12-19, existing components, no restyle, no new theme part).** Utility select with "Assistants" and "Presets" groups through a function binding. Home assistant chips in both modes. A gone-preset chip is disabled with the "choose a preset" reason. Manager persona field (saved on every edit path, including the popup editor). Duplicate dialog persona line.
- **Strings.** 4 added, 9 reworded (backup strings drop "Hybrid" only), `startAssistantHybridOnly` removed; all 8 locales; localeParity passes.

## Decisions
MC-13550 and MC-13551 in `Agents/mc/m4.md`. Delta plan `Agents/stages/2290/PLAN.md` (revision 2 plus Gate 1 round 3 corrections).

## Gates
| Gate | Reviewer | Verdict | Disposition |
|---|---|---|---|
| Gate 1 round 1 | fresh opus-reviewer | [REJECT] F1 (workspace pick in a bound chat); E1-E6 | revision 1 |
| Gate 1 round 2 | fresh opus-reviewer (rerun after a container restart lost the first) | [REJECT] S1 (select handler writes untested); E7-E11 | revision 2; mechanism reconsidered at the second reject and kept |
| Gate 1 round 3 | fresh opus-reviewer, delta | [EDITORIAL] N1, N2 | applied in the plan; Gate 1 passed |
| Gate 2 round 1 | fresh opus-reviewer | [REJECT] S1 (mutant M12), S2 (mutant M8), S3 (popup-edited persona not saved); E1-E9 | S1-S3, E1-E4, E6 fixed with red evidence; E5, E7, E8, E9 known limitations |
| Gate 2 round 2 | fresh opus-reviewer, delta | [APPROVE] | K1 recorded as a known limitation |

## Verification
- `svelte-check`: 0 errors (9 pre-existing warnings).
- Targeted vitest over utility, request, mcp, manager, Utility, Home, Manager, quickChat, lang, usage: all pass (stage C: 488 files / 10022 tests; remediation: 264 files / 4787 tests).
- Every reproducer red on its stated base (T4.17 on 46753e933 without M4). Mutants: the plan's list killed (stage A 29, stage B 18, remediation M12 and M8); reports in `%TEMP%\risu-b715\m4\implA.md`, `implB.md`, `fix1.md`.
- Local runs used the main checkout's `node_modules` (vite 8.3.5 vs the lockfile's 8.3.7, patch-only); CI uses the lockfile.

## Known limitations (accepted)
- **E5.** In Hybrid, a persona-less assistant option is disabled without inline reason text. The reason shows as the screen notice after an MC-13551 unbind. `openHybridEntry` unbinds silently, as Quick Chat does (MGR-R9).
- **E7.** An unreadable stored persona shows the "unreadable" note with no field (as `ManagerPresetEditor` does), not a disabled field. The value is untouched.
- **E8.** The MC-13551 notice reuses "Add a persona to this assistant or its preset to start a Hybrid chat."
- **E9.** A preset whose id starts with `assistant:` cannot be picked in the Utility select (ids are UUIDs).
- **K1.** An unsaved persona or name edit can be reset by an assistant write from elsewhere while the field is being edited (pre-existing; the persona now also saves during typing, which narrows it).
- An assistant whose preset is gone can be bound from the Utility picker; its send refuses as preset-gone until re-pointed (MC-13379).

## Unresolved / for later
- **D2-1:** the file-context mark must be written on bound Utility runs too, or grant-read text in a workspace-free bound Utility chat becomes a memory source (plan R1).
- **PC/device row D7** (Note 9: a Utility chat bound to an assistant reopens bound after relaunch) not run.
- UI polish of the picker, chips and persona field goes to a frontend-design session (rule of 2026-12-19).
