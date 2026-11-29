# #706 stage handoff: stage a done, stage b next

Completed: stage a (PR on yor42/RisuTanium, branch claude/706-stage-a, Refs #706; the PR number is on the PR). Base origin/main fea832651. Next: stage b (OpenRouter, PRESET_PROVIDER_SPEC 3.3, 7 row b). Start only after the maintainer is asked (MC-3621, MC-3622). Stages a to e each edit fieldRegistry.ts, one at a time; f (PRESET_SEPARATE_PARAMS_SPEC, also #929 S3) after e.

## What stage a built
- Provider settings group (section id provider, between Fallback and Other) in StudioPresetAdvancedForm.svelte; five rows appended after scenarioFix in ieldRegistry.ts (presetInstructChatTemplate, presetJinjaTemplate, presetCustomProxyRequestModel, presetCustomApiFormat, presetApiType), adapter rows in presetFields.ts, sessionKinds.ts setPaths.
- Shared pure predicates and the six reverse-proxy API formats in src/ts/setting/providerPlacement.ts (not *Data*.ts: settingLabelKeys.test.ts globs that name). BotSettings.svelte calls them. Studio's own-model context in src/ts/studio/edit/presetProvider.ts (overrides useInstructPrompt and instructChatTemplate from the preset's own slot, MC-3979).
- Controls: a keeps enum with nothing stored shows a blank "not set" option (not writable on the active preset); a number enum with an unoffered stored value shows a disabled "(unknown)" entry.
- Classic link row studioPresetProviderClassic reworded in all 8 locales (still needed: Ooba, NovelAI, NovelList, OpenRouter, custom flags, separate parameters stay classic). Stage f removes it.
- Spec correction: classic never shows the chat format pair for reverse_proxy with the Ooba switch (MC-5460).

## Lessons for stage b
- New registry rows: update fieldRegistry.frozen.test.ts, fieldRegistry.test.ts (EXPECTED and the RESTORE_PATH_ORDER pin), historyModel.w0a.test.ts, historySetPaths.test.ts, presetPaths.test-helpers.ts, numberKind test loops, presetFields.svelte.test.ts count, StudioPresetAdvancedForm.svelte.test.ts (section list and the not-used part count). Character-kind pins that end in lternateGreetings stay unchanged.
- Dispatch registration: draft JSON outside the dispatch folder, workflow-control.mjs register --file, llowedWrites as forward-slash relative paths, finish the coder dispatch before registering another writer.
- Run 
ode node_modules/vitest/vitest.mjs run <files> and 
ode node_modules/svelte-check/bin/svelte-check directly from the worktree (no pnpm through the junction).
- Gate 1 history: r1 REJECT (F1 not-used part count pinned at 2), r2 EDITORIAL. Gate 2 and mutants: see the PR body.