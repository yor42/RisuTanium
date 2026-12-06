# #1270 stage H3 handoff: Hooks section, presets and locales (last stage; PR "Closes #1270")

## Completed
- Branch `claude/1270-h3`, base origin/main 49876bbb7 (H2b, PR #1452).
- `hookUiState.ts` (`hooksUiState`: edit / repair-block / readonly from `blockLock` and config readability), `hookPresets.ts` (six presets, `presetInput`), `WorkspaceHooks.svelte` (rule list, add/edit form from the stored rule, presets, newer/corrupt/skipped notes, confirm-gated single and bulk removal, settings banner and no controls when the config cannot be read), mounted in WorkspaceManager.svelte after Deny rules.
- `ToolApprovalLog.svelte` `why.hook`, `ToolStepList.svelte` `blockedByHook` (own label; deny-list keeps `blockedByRule`), `InstructionSources.svelte` lists `hookLabels ?? []` (escaped).
- en.ts `language.utility.hooks.*` (refusal map is `satisfies Record<ConfigRefusal, string>`) plus 7 locales by the translator; `refusalHooksCorrupt` aligned with each locale's Hooks heading word (de, vi keep the English term, so unchanged). Korean (훅 heading) is for maintainer review; see the ko proposals in the PR body.
- No change to the reader, mutators, gates or any persisted format. MC-8590..8594 in Agents/mc/1270-h3.md.

## Decisions and deltas against PLAN.md
- F5 and O6 ruled by the maintainer (MC-8590, MC-8591): two detectors, six presets.
- Gate 1 round 1 [REJECT] (controls tied to `view.lock`; edit pre-fill from the compiled rule; incomplete refusal text map) fixed in the plan before code (REVISION 1); round 2 [EDITORIAL].
- ToolStepList got its own `blockedByHook` label (stage table), a delta from H2a's reuse of `blockedByRule`.
- Known limitation (MC-8594): applying a preset twice duplicates its hook rule.
- Known limitation: a rule stored over the write caps (a later build's) opens in the edit form with the over-cap value; save returns `bad-entry` (names the caps); toggle and remove still work.

## Tests
- See the PR body for counts. New: hookUiState.test.ts, hookPresets.test.ts, WorkspaceHooks.svelte.test.ts; updated InstructionSources, ToolStepList and ToolApprovalLog tests. 27 scratch mutants killed by assertion (M39, M40, M41, M53a/b, N1-N5, extras). localeParity green.

## Device rows owed (not run; the PR's session of the device lease owns them)
- D1 (Note 9, 360 px): Hooks section, presets, rule form, newer/corrupt/skipped notes, the confirm, the settings-banner state; long labels wrap; TalkBack labels.
- D2: before-send blocked by "Don't send secrets" (synthetic key) in Utility and Hybrid; typed text kept; message readable at 360 px.
- D3: a hook-refused tool step and the instructions-panel labels; Compact now off in a hand-seeded locked workspace.
- D4 (MC-350): update in place over a build holding workspaces with hooks; config and rules intact. Synthetic data, leased device-runner.

## Next
#1270 closes when this PR merges. The scripts follow-up ticket is lane A's (PLAN.md "Follow-up ticket: scripts").
