# Port batch G: shared model picker rulings and records (2026-12-21)

Source: ticket session for #2489 (upstream T20: 406b2e572, 3afabe771, 1d54e23ab, 09906a56d). MC block 14470..14479; 14470..14473 are in `Agents/mc/portGsmall.md` (the #2495/#2497/#2499 PR). MC-14474 and MC-14475 were answered by the maintainer; MC-14476 and MC-14477 were settled inside the session and the maintainer may overrule them.

### MC-14474 — Ollama Cloud keeps the fork's picker wording in the shared model picker, 2026-12-21

Kind: product ruling

- Tag: ui-copy, models. Question: the shared picker can show Ollama Cloud with the fork's wording or upstream's.
- Ruling (maintainer): keep the fork's wording: header "Ollama Model", the selected label stays the localized `settingsPage.cloudModelLabel` ("Cloud / {name}") whenever a model is set, and the manual placeholder stays `language.model`. The shared picker takes these through the optional source hooks `selectedLabel` and `manualPlaceholder`.
- Applies at: `ollamaCloudModelSource` in `src/ts/model/modelGridSources.ts`.

### MC-14475 — A Studio preset-form pick does not write the OpenRouter display name now, 2026-12-21

Kind: scope cut

- Tag: studio, presets. Question: should a model picked in the Studio preset form also write or clear `openrouterRequestModelName`.
- Decision (maintainer): "Not in this ticket, build later". The stored name then only matters as the picker's fallback label until the next Settings pick.
- Deferred part: the Studio pick writing or clearing the name (a presetFields path, a set operation and closure-test changes). Follow-up issue: not opened by this session; the lane A message names it so lane A files it, and the PR body lists it as a leftover.
- Applies at: `src/ts/studio/edit/presetFields.ts` (unchanged).

### MC-14476 — The preset display name is a carried key; `setPreset` writes it unconditionally, 2026-12-21

Kind: product ruling

- Tag: presets, persisted-format. Question: how `openrouterRequestModelName` behaves on a preset switch and in slot rebuilds (Gate 1 F1).
- Ruling: it follows upstream 09906a56d (apply the preset's stored name even when the model is unchanged; clear it only when the model changes and the preset has none), with two fork shapes: `setPreset` always writes the model and the name (the `PRESET_RECORD_FIELDS` pin S0-4 in `ffRecords.test.ts` requires every record field to be written), and the "has a value" checks use `!= null` like the `??` on the model. The name is a carried key like `autoSuggestPrefix`/`autoSuggestClean`: it is not in `PRESET_NULLISH_FILLS`, so an upstream-produced slot gains `openrouterRequestModelName` on its first switch-away save. `presetNullishKeys` T1 (an unedited switch changes nothing) therefore omits that key and asserts its value ('' when the preset model differs, the carried name when equal); this is an intentional change to that guard. Benign for data: older upstream ignores unknown preset keys.
- Applies at: `setPreset`, `presetFromWorkingSettings` in `src/ts/storage/database.svelte.ts`; `PRESET_RECORD_FIELDS`.

### MC-14477 — The model list cache never holds an API key, 2026-12-21

Kind: product ruling

- Tag: models, security. Upstream's cache id embeds the API key string, which then lives in a module-level map for up to 10 minutes. The fork builds each id from a digest of the key as the UI resolves it (`fingerprintElement`, a pure non-cryptographic hash) plus, for NanoGPT, the subscription flag; the fetchers resolve the key themselves through `currentKey`/`resolveSecret`. A collision (about 2^-53) could only serve another key's model list, never a key. While a wrapped Android key is unreadable the UI key is '' and a list fetched with the real key can sit under the empty-key id for 10 minutes: a proposed known limitation (list only, no key exposed).
- Applies at: `src/ts/model/modelGridSources.ts`.
