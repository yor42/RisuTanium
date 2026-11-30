# #1036 stage handoff: producers own their containers (for #706 stages c to e)

Completed: #1036 in one PR on yor42/RisuTanium, branch claude/1036-preset-share, base origin/main 37a18f413 (after #1034). The PR number is on the PR. Decisions: MC-5520, MC-5521 in Agents/mc/1036.md. Next: #706 stage c rebases on this once it is merged; start only after the maintainer is asked (MC-3621, MC-3622).

## What changed
- src/ts/storage/database.svelte.ts: 13 one-line copies. `presetFromWorkingSettings` copies formatingOrder, bias, localStopStrings, openrouterProvider, regex, dynamicOutput (`safeStructuredClone(db.dynamicOutput) ?? null`). `setPreset` copies formatingOrder, bias, NAIsettings (`safeStructuredClone(newPres.X) ?? db.X`, so a missing slot value keeps the working object itself), localStopStrings, openrouterProvider, dynamicOutput (plain clone, undefined and null pass through) and presetRegex (`?? []`). All 17 object-valued botPreset fields are now copied by both producers.
- Comments only in src/ts/studio/edit/presetFields.ts (PRESET_SHARED_CONTAINERS) and presetTarget.ts (copySharedContainer, writesSharedContainer, assignOp): the producers copy; the copy-on-write stays as a defence against hand-built sharing.
- Tests: new src/ts/storage/tests/presetContainerOwnership.svelte.test.ts (per-field reproducers for both producers, plain and on the real `$state` root, NAISettings `??=` reproducer, first-run OAI2, generic G-OWN1/G-OWN2 guards whose fixture is typed by PresetRecordField, byte goldens and fallback guards); presetSlotSync.svelte.test.ts R-D1 rows; flips in presetOpenrouter, presetRegex and presetRegexMark tests (they pinned the old sharing; they now assert copies and still guard in-place working edits); four file-local polyfill mocks now return undefined for undefined like the real safeStructuredClone.

## For stage c (Ooba) and stage d (NovelAI)
- ooba, ainconfig and reverseProxyOobaArgs were already copied by both producers before this ticket; NAISettings was copied slot-ward only and is now copied both ways. No producer shares a container any more, so the "check before assuming" note in the #706 handoff is settled: neither container needs copy-on-write for producer sharing. Adding NAISettings to PRESET_SHARED_CONTAINERS in stage d is optional defence, not a requirement (MC-5521); the db/slot name difference (NAIsettings vs NAISettings) from the #706 stage b handoff still applies if it is added.
- A test that asserts `toBe` between a slot container and the working container after setPreset, changeToPreset or appendWorkingSettingsPreset now fails by design. To exercise the Studio copy-on-write with a shared container, hand-seed the sharing after the producer call (presetOpenrouter.svelte.test.ts shows the pattern).
- G-OWN1/G-OWN2 fail if a new object-valued record field is added to a producer without a copy; the fixture is a Record over PresetRecordField, so a new record field must also be given a fixture value.
- A file-local `vi.mock('src/ts/polyfill', ...)` must return undefined for undefined; a JSON round-trip mock throws on it.

## Test results
Every regression reproducer fails on the base (39 tests fail with origin/main's database.svelte.ts, each on its intended assertion; checked independently at Gate 2). Targeted files and the neighbourhood run (1117 files, 23794 tests) pass; svelte-check 0 errors; 21 of 21 mutants killed (one-line reverts, shallow copies, fallback variants, and two removed existing clones caught by the generic guards). Gate 1: two rounds (REJECT on the test plan, then EDITORIAL); Gate 2 opus-reviewer EDITORIAL (two wording fixes, applied).

## Unresolved
- Device rows (preset switch and new preset on Android, an OpenRouter list edit not leaking into another preset) are written by this PR's session in the PR body; the device run is pending and was reported to lane A for scheduling.
- Optional follow-up: clone presetTemplate in presetFromTemplate (hygiene only, MC-5521).
