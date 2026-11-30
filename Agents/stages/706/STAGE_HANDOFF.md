# #706 stage handoff: stage b done, stage c next

Completed: stage b (PR on yor42/RisuTanium, branch claude/706-stage-b, Refs #706; the PR number is on the PR). Base origin/main 34c458c4f, rebased before the PR. Next: stage c (Ooba parameters and Ooba args, PRESET_PROVIDER_SPEC 3.4 first rows, 7 row c; Gate 2 is opus-reviewer). Start only after the maintainer is asked (MC-3621, MC-3622). Stage a is merged (PR 1032). Stages a to e each edit fieldRegistry.ts, one at a time; f (PRESET_SEPARATE_PARAMS_SPEC, also #929 S3) after e.

## What stage b built
- Four rows appended after presetApiType: presetOpenrouterRequestModel (text, keeps) and presetOpenrouterOrder/Only/Ignore (textList in the openrouterProvider container, an absent list reads []). Registry, FIELD_PRESENTATION, sessionKinds setPaths, PRESET_FIELDS rows.
- The OpenRouter module is in src/ts/setting/providerPlacement.ts (showsOpenrouterRequestModel, showsOpenrouterProviderLists, openrouterPinnedItems, OPENROUTER_ROWS, openrouterRowsFor); BotSettings and OpenrouterSettings render from it. LLMFormat there now comes from model/types (importing modellist broke tests that mock the stores); two BotSettings tests mock it.
- Copy-on-write for a container two holders can share (MC-5501): PRESET_SHARED_CONTAINERS in presetFields.ts, copySharedContainer and the assignOp branch in presetTarget.ts. NAISettings (stage d) must join that list; stage c containers (ooba, reverseProxyOobaArgs) are copied by setPreset (check before assuming), and the spec 5 whole-effective-object rule applies to ooba.
- Form: StudioPresetOpenrouterModel.svelte, a providers variant of StudioPresetListField.svelte, one memoised getOpenRouterProviders() per form.
- studioPresetProviderClassic no longer names OpenRouter (8 locales).

## Lessons for stage c
- Same pin list as stage b: presetPaths.test-helpers.ts (add PRESET_706C_PATHS), fieldRegistry.frozen/.test (EXPECTED, RESTORE_PATH_ORDER), historyModel.w0a, historySetPaths, presetFields.svelte.test count (now 77 plus the new paths), numberKind loops if number paths, the provider form tests (P-aC matrix, exactly-the-paths test), the form tests that render presets now need the OpenRouter fetch mock (src/ts/model/openrouter) when a preset can be on an openrouter model.
- Record extraction guards on the unmodified base BEFORE touching the classic components (stage b did: .claude/scratch/706b/guards-base.txt shape), mutants in place with exact restore.
- Run node node_modules/vitest/vitest.mjs and NODE_OPTIONS=--max-old-space-size=8192 node node_modules/svelte-check/bin/svelte-check from the worktree (no pnpm through the junction); cd into the worktree before each Agent call so subagents get the worktree cwd grant; designer and reviewers cannot write into the repo, they write under TEMP.
- Gate 2 forward note for stage d: writesSharedContainer/assignOp test isSharedPresetContainer on the holder property from homeOf (spec.db on the active copy, spec.slot on an inactive one); they match for openrouterProvider but NAISettings has db name NAIsettings and slot name NAISettings, so test both names before adding it.
- Open items for triage (not stage c scope): classic OpenrouterSettings read the three lists unguarded (only the list read is guarded in the new rows code; add and remove still throw); producers share the openrouterProvider object between presets.
