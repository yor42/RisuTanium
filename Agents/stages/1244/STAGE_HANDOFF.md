# STAGE HANDOFF #1244 (Iris stage IP: assistant personality)

Completed by the PR from `claude/1244-persona` (base f30479a53). Closes #1244. Next stages: I3 (#1245) and I4 (#1246), which edit the same prompt and card-title files.

## Decisions
- MC-7030 (history left as saved on a mode switch), MC-7031 (neutral wording for every visible plain string), MC-7032 (plain answers in the language the user writes in); see `Agents/mc/1244-persona.md`. Maintainer, 2026-12-03, via lane A.
- One optional global Database field `assistantPersona?: 'iris' | 'plain'`. Absent or any other value reads as Iris; only the exact string `'plain'` is plain; the reader (`irisPersonaOf` in `src/ts/iris/irisPersona.ts`) never writes. The `.bin` export deletes the field silently beside `irisEnabled` (`backuplocal.ts`); the settings-only `.rtb` field allowlist does not list it; a full `.rtb` keeps it. No migration (MC-350).
- The plain prompt was written from scratch. The community plugin risuhelper.js (GPL-3.0-only, community code path, MC-027, MC-6870) was not opened; no code or prompt text was copied or quoted.

## Structure I3 and I4 must keep
- `src/ts/iris.ts`: `irisPersonaBlock(persona)` is the voice (everything before `<Situation>`); `irisRulesBlock(ctx)` is the fixed rules from `<Situation>` to the end; `getIrisSystemPrompt(ctx)` = voice + rules, `ctx.persona` optional (absent = Iris). New rules text (I3, I4) goes ONLY in the rules block or the tools/skills, never in a persona block, and must not name Iris.
- Pins: `src/ts/iris/tests/irisPromptGolden.test.ts` (sha256 of the whole Iris-mode prompt over six contexts, taken from the base: an intended prompt change must update these hashes on purpose), `irisPersona.test.ts` (P1 plain voice, P2 shared style sentences, P3 rules identical across modes and prompt = voice + rules, P5 Iris voice hash). I3/I4 keep P3 and P5 green; P6 hashes change only if the rules text changes, and the PR must say so.
- Session: `irisSession.svelte.ts` captures the persona in `Binding` (`bindingOf`, synchronous block of `sendIris`); `continueIris` reuses it. The stored speaker stays `'Iris'`; `irisSpeakerLabel(speaker, persona)` (irisDialogue.ts) maps the label at render only. `buildIntroDialogue(persona)` and `loadIrisBucket(key, persona)` build the intro of the mode in force when the bucket opens.
- Labels: neutral keys `iris.assistantName`, `assistantOpen`, `assistantIntroText`, `assistantIntroTip`, `assistantProposalTitle`, `assistantTyping`, `assistantResetConfirm`, `assistantResetConfirmGeneral`, `assistantLoadFailed`, `assistantSaveFailed`, `assistantProposalStale`; settings keys `settingsShellInputIrisPersona*`. Any new card (I3/I4) takes the optional `persona` prop of `IrisProposalCard` (default Iris) and needs a neutral title key if it carries "Iris" text; `settledCard` and `reportSaveFailure` read the live setting. Pinned by U4 (`IrisProposalCard.persona.svelte.test.ts`), `IrisSheet.persona.svelte.test.ts`, `irisAssistantKeys.test.ts`.
- Novel skin and sprite render only in Iris mode (`IrisModal.svelte` gate); `IrisSheet.svelte` hides the Novel button in plain mode. No data-part names were added or renamed.
- Settings: row `acc.irisPersona` (select, shown only while `irisEnabled`, `getValue` returns the normalised value so viewing never writes); placed in `input.menu` after `acc.irisEnabled`.

## Changed files
See the PR diff. Production: iris.ts, iris/irisPersona.ts (new), iris/irisDialogue.ts, iris/irisSession.svelte.ts, IrisSheet/IrisModal/IrisProposalCard.svelte, ShellFloatingButtons/ChatShell.svelte, database.svelte.ts, backuplocal.ts, accessibilitySettingsData.ts, inputShellSettingsData.ts, 8 locale files (15 keys each). Tests: see the PR (golden, persona, session, settings rows, export, rtb round trip and settings exclusion, sheet, card, select, handle, locale keys, productName).

## Test results
Wide vitest run (the grep-driven iris set plus src/ts/themePack, src/lib/ChatShell, src/lib/Others, src/ts/setting, src/lang, src/ts/iris, src/ts/drive, src/lib/Setting): 965 files, 17878 passed, 2 skipped. Source-scan set (readFileSync tests, areaParts, StudioPresetAdvancedForm.provider, fieldRegistry, overlayVocabulary): 173 files, 6311 passed, 3 skipped. svelte-check (8 GB heap): 0 errors. Reproducers were shown red by scratch mutants of production code (the base cannot be compared after implementation); evidence in the session's scratch folder, summarised in the PR.

## Known limitations (PR body)
- Model-visible text is shared by both modes: tool names, tool errors and skill files say "Iris"; earlier lines in Iris's voice are sent to a plain-mode model as assistant turns after a switch (MC-7030).
- Settings rows, data-management and backup copy, the delete-all confirmation and the privacy hint keep the feature name Iris.
- A `.bin` round trip resets the personality to Iris (same as `irisEnabled`).
- Auto-fix cannot be enabled from a ticket session.

## Device rows OWED (Note 9, 360 px, synthetic data; no Tab S9, no Fold 7)
1. The personality select under the Iris toggle: present in both modes, absent while Iris is off.
2. Plain mode: sheet header "Assistant", intro line and tip, handle tooltip.
3. Plain mode: the proposal card title ("Assistant suggests changes to {name}").
4. Plain mode: the novel skin and sprite are absent (also after switching from a stored novel view).
5. Switching the mode with an existing history: old lines stay as saved, new replies use the new mode.
6. The soft keyboard up in the plain sheet.
