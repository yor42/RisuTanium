# #1230 Iris I1b stage handoff

Stage I1b of the Iris side chat (parent #1208). Builds on I1 (#1217, MC-6898 skills mechanism) and I2 (#1236). Branch `claude/1230-i1b`, base origin/main `ab2c845ec`. Decisions followed: MC-6898, MC-6890. No new MC entry: nothing here is a new decision.

## What shipped

- **Generated CBS reference.** `src/ts/iris/cbsReference.ts` renders `src/ts/iris/skills/cbs-functions.md` from the entries of the app's CBS function table (`collectMacroEntries()` over `registerCBS`, the registry the long-text editor already reads). Sorted by name, no dates, internal entries left out.
  - **Checked-in, not built.** The skill is bundled with `?raw` like `cbs-basics`. A build step would need `cbs.ts` (which pulls the stores module) inside a Vite plugin or a node script; a checked-in file needs nothing at build or in CI. `irisCbsReference.test.ts` (T-G1) fails when the file differs from what the generator makes from the live table, so it cannot drift.
  - **Regenerate:** `IRIS_WRITE_CBS_REFERENCE=1 node vitest.mjs run src/ts/iris/tests/irisCbsReference.test.ts`, then run the test again without the variable.
  - **Size:** about 37 KB (pinned at 45,000 characters). It loads only on request and counts toward the existing cap of 3 loads per reply.
- **Five short skills** (each at most 6,000 characters, pinned): `triggers-and-scripts`, `regex-scripts`, `lorebook`, `lua-api`, `app-howto`. Every claim was checked against source (list of sources below). Menu names use the labels of `src/lang/en.ts`.
- **Index.** `irisSkills.ts` lists 7 skills. T-K8 pins at most 12 entries and 1,500 characters for the index text the prompt carries, and that every listed skill loads and equals its bundled file. T-K7 (existing) keeps the registry equal to the files in `skills/`.
- **Retired `src/etc/airisu.cbs`.** Proof: `git grep -n -i "airisu.cbs\|etc/airisu"` outside `Agents/` finds nothing; no `import.meta.glob` or `readdirSync` reads `src/etc`; the only other `airisu` hits are the mascot image `Airisu.webp`, the Iris system prompt text, a settings-search keyword and locale strings. The file was an unfinished character description ("TODO: Not finished yet", no importer). MC-6898 states the skills replace this approach. Its small dictionary of terms (Reroll, Unroll, Chat list, Bot preset) was not carried over: no product text depends on it.

## Sources the skill facts come from

- Trigger styles, V1 button rule, switch warning: `src/lib/SideBars/Scripts/TriggerList.svelte`; "Trigger on" labels: `TriggerV1Data.svelte`, `TriggerV2List.svelte`; help text `triggerScript`, `defaultVariables`, `lowLevelAccess`: `en.ts`.
- Regex types, flags, actions: `RegexData.svelte`, `effectiveRegexFlag.ts`, `scripts.ts`, `en.ts` help `regexScript`.
- Lorebook: `lorebook.svelte.ts` (decorator switch, key queries), `loreKeys.ts`, `en.ts` help text.
- Lua: `scriptings.ts` (`luaCodeWrapper`, entry-point switch, `declareAPI` names, Low Level Access checks).
- Settings pages and backup buttons: `Settings.svelte`, `UserSettings.svelte`, `en.ts` `settingsShell*` and `partialBackup*` keys.

## Leftovers

- `src/etc/docs/*.cbs` (`cbs_docs`, `cbs_intro`, `regex`) are read by no code; only `productNameSource.test.ts` scans them. Out of scope here (the ticket names `airisu.cbs` only); a later chore may retire them.
- Skill text is English only (MC-6898). No `en.ts` keys were added.
- Iris propose-then-apply behavior is not described in any skill (I2 owns it).
- No device rows owed: no UI, storage or native change.
