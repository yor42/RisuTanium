# #1097: what a switch away from a stored plain preset writes (read-only investigation)

Date 2026-12-01. Base origin/main f25d9ed78 (worktree `1097-preset-write`, clean tree, no application code touched). Refs #1097, #706. Agents/** is not CI-covered; this PR is documentation only.

## Verdict (one line)
Not a defect of #706 and not new: switching away saves the whole WORKING database into the active slot, as upstream does. The `gemini-3-flash-preview` / `NAISettings` (16 keys) / `ainconfig` / `NAIappendName: true` seen on device are the working database's own values, which were `setDatabase` defaults because the DQ-R10 fixture `.bin` carried presets but (by the reproduction) no working model fields. The open question is only whether the fork should deviate from upstream here (maintainer's call).

## 1. What the switch writes, and where each part comes from
- Path: `changeToPreset(id)` (`database.svelte.ts:2628`) calls `saveCurrentPreset()` (`:2597`), which replaces `botPresets[botPresetsId]` with `savedPresetFor(db, slot)` (`:2581`) = `presetFromWorkingSettings(db, slot.name, slot.image)` (`:2341`, every group from the working `db`) + `carryPresetMeta` + `keepSlotNullish` + locked groups restored from the slot. Studio "Use in chats" reaches the same function (`presetListActions.ts:60` -> `changeToPreset`), so classic (`botpreset.svelte:229`) and Studio do not differ.
- Written from the working fields, unconditionally: `aiModel`, `subModel` (`:2357-2358`), `ainconfig` (`:2369`), `NAISettings` = clone of `db.NAIsettings` (`:2372`), `NAIappendName` = `db.NAIappendName ?? false` (`:2375`), and every other builder key.
- Only these are NOT written back: keys the slot holds nullish whose working value equals the page's fill (`PRESET_NULLISH_FILLS` `:2458`, nested `cfg_scale`/`mirostat_*` `:2512`, `keepSlotNullish` `:2548`) and locked groups (`lockedGroups`). `aiModel`, `subModel`, `ainconfig` and `NAISettings` are not in the fill table, and the fill for `NAIappendName` is `false` while the working value was `true`, so all are written.
- Age: the builder (`presetFromWorkingSettings`) dates from 7e90f83eb (2026-10-05), `savedPresetFor` from 465457b76 (2026-11-18, CHORE-573), the nullish keep from 6cfe93b83 (#1067). `saveCurrentPreset` is upstream's own function. #706 stages c/d/e did not touch `setPreset`, `savedPresetFor`, `PRESET_NULLISH_FILLS` or `database.svelte.ts` (`Agents/stages/706/STAGE_HANDOFF.md`, stage e "untouched" list). No write on this path is new in #706.
- Source of `gemini-3-flash-preview`: `setDatabase` fills a nullish `data.aiModel` and `data.subModel` with `'gemini-3-flash-preview'` (`database.svelte.ts:104`, `:182`), `NAIsettings` defaults to 16 keys and `NAIappendName ??= true` (`:449`). It is a load default, not a stale-model rule or a migration.

## 2. Reproduction (PC, synthetic, scratch outside the tree)
Probe `%TEMP%\r1097\sw.probe.svelte.test.ts` with a scratch vitest config rooted at the worktree (nothing added to the tree). Fixture: stored presets `[R10 plain {aiModel/subModel gpt4o, mainPrompt, temperature}, R10 NAI]`, `botPresetsId` 0, working fields absent, loaded through `setDatabase` as an import does. Real `$state` database, real `changeToPreset`.
- S1 (load, switch away at once): working `aiModel`/`subModel` = `gemini-3-flash-preview`, `NAIsettings` 16 keys. After `changeToPreset(1)` the stored plain preset has `aiModel` gpt4o -> gemini-3-flash-preview, `subModel` gemini-3-flash-preview, `NAISettings` 16 keys, `ainconfig` present, `NAIappendName` true (30 keys added to the minimal fixture slot). This reproduces every observation of DQ-R10 row C.
- S2 (same, after the first-run skip `applyFirstRunChoices(resolveChoices({skipped:true}))`): the skip loads the OAI2 template into the working fields, so working `aiModel` = `claude-sonnet-4-6`, `subModel` = `gemini-3-flash-preview`, and the switch writes `claude-sonnet-4-6` / `gemini-3-flash-preview`, not the observed gemini for both. The DQ-R10 findings (row C, line 81) say the working `db.aiModel` was `claude-sonnet-4-6` after the skip, and that the runner read only the start state (`gpt4o`) of the stored preset before the switch; the stored result (gemini for both) matches S1, not S2. The two device readings cannot both describe the working state at the switch, and the moment of the `claude-sonnet-4-6` reading is not recorded, so this leg is NOT pinned. S1 is the only probe that reproduces the stored values.
- S3 (the repo's upstream mirror `upstreamChangeToPreset`, `src/ts/drive/tests/upstreamPresetMirror.ts`, a transcription of upstream commit 4d87a70ff, S1 state): upstream's literal writes `aiModel`, `subModel`, `ainconfig`, `NAISettings`, `NAIappendName` from the working database, giving gemini x2, 16 `NAISettings` keys, `NAIappendName` true. Same as the fork.
- The stored `R10 NAI` gaining the working `ainconfig` is the same write (`ainconfig` is in upstream's key list; the slot held none).

## 3. Upstream data (MC-175)
An upstream-created preset is rewritten on switch away exactly as upstream rewrites it (`UPSTREAM_SAVED_PRESET_KEYS` holds all five keys). Fork differences are only reductions (`keepSlotNullish`, #1067, leaves keys absent that upstream would add) and kept meta (`id`, folder, hotkey slot). The values come from the working database, which for a real `.bin` is saved with the file and matches the active preset, so nothing material changes and the round trip fork -> upstream -> fork is unchanged by this write.
It bites only where the working fields disagree with the active slot (a generated fixture, a hand-edited or plugin-edited database): the slot is overwritten with the working values on the first switch, in upstream too.

## 4. Classification
- Pre-existing upstream behaviour: saving the working settings into the active slot at switch away (the working fields are the truth for the active preset; the slot is a snapshot refreshed at switch or save).
- Intended fork normalisation, unchanged by #706: the builder and `PRESET_NULLISH_FILLS` (#1067 narrowed it).
- Test-state artefact: the generated fixture left working model fields at load defaults. Not a product defect.
- Not found: any stale-model rule, migration or #706 stage write.

## 5. Options (nothing implemented)
A. No code change; fix the fixture (generate the `.bin` with working fields matching `R10 plain`) or have the runner apply the active preset first. No persisted-format change.
B. On load, apply the active slot to the working fields when the file lacks them. Changes what a loaded file means, differs from upstream, persisted-behaviour decision (maintainer's) and a critical contract (opus-reviewer).
C. Make the switch skip keys whose working value is an untouched load default. The database carries no notion of "untouched"; high risk of losing real edits. Not recommended.
Recommendation: A. Decider for B/C: the maintainer. MC-011: no repair of already-written fork-local state.

## 6. Verification state and deviations
- Source lines were read by the session at f25d9ed78; S1-S3 were run by the session (3 passed, output as quoted). Independent check: doc-verifier (see PR).
- Deviation: the brief asked for a native investigator subagent; the session traced and reproduced itself (a few reads and one probe).
- Not done: no device run, no contact with Realm or RisuAI services, no comparison with upstream beyond the repo's own transcription (its fidelity is the mirror's claim, not independently checked).
