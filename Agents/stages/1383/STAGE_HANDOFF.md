# #1383 stage handoff: research (Lore Plus)

- Stage: research and options paper. PR "Refs #1383" (does not close the issue). Docs only: `Agents/stages/1383/RESEARCH.md`, this file, `Agents/mc/1383-research.md`. No application code, no tests changed.
- Base: `origin/main` `2c4aa3001`, branch `claude/1383-research`.
- Decisions: MC-8070..MC-8075 (direction: semantic recall add-on; switch: existing `lorePlus` flag; phone: remote embedding provider, lexical fallback with notice; independent of the memory engine; vectors in a fork-local cache only, `loreCache` never written; unused budget only, pick cap default 3). MC-8076..8079 unused, held for #1383.

## Findings that bind the next stage

- Upstream's LoreBook+ engine (`c3f422104`, 2023-11-13) was deleted in `706e208f5` (2024-04-15). The flag has no engine effect in upstream or the fork; it only hides fields that still take effect.
- Plug point: the `LoreRecallTap` contract consumed in `loadLoreBookV3Prompt` (`lorebook.svelte.ts`, recall block after the budget cut), today built only under ChroMemory plus `ltmSettings.searchLore` (`index.svelte.ts`, near the `searchLore` check). Dense ranking is a reserved `dense: null` slot in `loreRecall.ts`.
- Phones refuse local embedding models (`denseEmbedder.ts`, `local-model-on-phone`).
- Round-trip constraints: `character.lorePlus` and `loreBook.loreCache` stay upstream-shaped and untouched in `.bin` and cards.

## Next stage

S1 of RESEARCH.md section 6 (Tier 2): `lorePlus` as an engine-independent recall switch, per-character pick cap, the editor stops hiding live fields, help text in 8 locales. Ask Q1 (relation to `ltmSettings.searchLore`) during sizing, before the designer plans. S2 (dense ranking plus fork-local vector cache, `opus-reviewer`) and S3 (UI and device rows) follow. Lane A files the stage tickets when the maintainer schedules them and asks before starting any stage (MC-3621, MC-3622).

## Unresolved

- RESEARCH.md Q1 to Q3 (product, for S1 and S2) and leftovers L1 to L3.
- No device rows owed by this PR.
