# #1383 Lore Plus, stage S1 handoff (#1388)

- Stage: S1 of Option B (RESEARCH.md section 6). Ticket #1388, branch `claude/1388-lore-s1`, base `origin/main` `ed4e59d11`, 2026-12-05.
- Rulings: MC-8100..MC-8105 (`Agents/mc/1388-lore-s1.md`), on top of MC-8070..MC-8075.
- Next stages: S2 #1389 (dense ranking), S3 #1390 (UI, per-character pick cap, status line, device rows).

## What S1 did

- Recall gate (`src/ts/process/index.svelte.ts`, the lore recall block before `loadLoreBookV3Prompt`): recall runs when the scanned owner (`nowChatroom`, which is the group in a group chat) has `lorePlus === true` and `db.useExperimental === true`, under any memory engine or none (MC-8073, MC-8100, MC-8104). The step always gets `mode: 'inject'`, so ChroMemory's shadow setting no longer affects lore (MC-8105). The per-chat memory toggle no longer affects recall either. The try/catch fallback to the plain scan and the trace clear on a send without a tap are unchanged. `ltmSettings.loreRecallCap` is still read as the token cap.
- `ltmSettings.searchLore` is no longer read by anything at send time. `settings.ts` still parses and preserves it, and nothing migrates or deletes it (MC-8100). Its checkbox in the ChroMemory Index tab is gone.
- `LORE_MAX_PICKS` changed from 1 to 3 (`loreRecall.ts`), so `LORE_MAX_RENDERS` is now 8 by its formula (MC-8103). There is no per-character field yet.
- The classic lorebook entry editor (`LoreBookData.svelte`) no longer hides keys, secondary keys, activation probability, insert order, selective, regex or case-sensitive under Lore Plus. The `lorePlus` prop was removed from `LoreBookData`, `LoreBookList` and `LoreBookSetting`'s call. The toggle itself stays behind `useExperimental` in classic and Studio (MC-8101).
- Locales: `help.lorePlus` was reworded in all 8 locales, `chroMemorySearchLore` and `chroMemorySearchLoreDesc` were removed, and `chroMemoryLoreRecallCapDesc` lost its "only when Search lorebooks is on" sentence.
- No persisted-format change and no migration.

## Architectural notes for S2 and S3

- The lore index (`loreIndexStore` in `index.svelte.ts`, `createLoreIndexStore` in `loreIndex.ts`) builds lazily from the send itself and is not tied to ChroMemory. The first send per character or lore fingerprint reports `index-building` and recalls nothing.
- Under a legacy memory engine (supa, hypaV2, hypaV3), the send takes the `memoryTakesChats()` branch, which does not run the recalled-lore give-up loop. Recalled lore is counted in the token total and bounded by unused lore budget, so the send still fits. S2/S3 should keep that in mind if they change the trim.
- The recall trace still publishes to the ChroMemory lore trace store. Under any other engine there is no visible surface until S3's status line.
- The `loreRecallCap` input exists only in the ChroMemory settings, so non-ChroMemory users run at the default of 5000 tokens until S3.
- S2: dense ranking fills the reserved `rank.dense` slot. It uses the shared `db.hypaModel` through ChroMemory's embedder resolver (MC-8102), is remote-only on phones (MC-8072), and keeps vectors in a fork-local cache, never in `loreCache` (MC-8074).
- S3: the per-character pick cap is a fork-only character field next to `lorePlus` (`.bin` only, absent = 3; MC-8103), with inputs in classic and Studio and a Studio history registry entry. S3 adds the status line and may drop the `useExperimental` gate on both the toggle and the runtime (MC-8101, MC-8104).

## Tests

- New or changed: `sendChatLoreRecall.svelte.test.ts` (gate rows R1-R7, G1-G5), `loreRecall.test.ts` (3 picks), `ChroMemoryModal.svelte.test.ts` and `ChroMemoryModal.parts.svelte.test.ts` (Index tab without the checkbox), `LoreBookData.valueNames.svelte.test.ts`, new `LoreBookData.lorePlusFields.svelte.test.ts` (all fields shown), `LoreBookSetting.names.svelte.test.ts` (toggle hidden without experimental features).
- Red on base: 27 failed and 198 passed over 12 files before the change. Green after.
- Mutants (scratch copy): 10 of 10 gate and pick mutants killed. These covered ignoring lorePlus, dropping useExperimental, OR or AND with searchLore, obeying shadow, reading the member's flag, reading the per-chat memory switch, picks 2 and 1, and no trace clear.
- Pre-push: 189 files (source-scan and readFileSync tests, localeParity, themePack, Studio provider, fieldRegistry, lore and ChroMemory tests) passed, 6239 tests with 3 skipped.

## Unresolved and leftovers

- L-S1-1: `docs/design/chromemory-spec.md` still describes the old `searchLore` gate. It was outside S1's file scope; a later stage or lane A updates it with a pointer to MC-8100 and MC-8104.
- L-S1-2 (RESEARCH L2, unchanged): `disable_ui_prompt` collects `disabledUIPrompts` that the scan never returns. Lane A traces it separately.
- Korean strings were written by the session's translator; the maintainer reviews them afterwards.

## Device rows owed (for S3 #1390)

On a Note 9:
- Lore Plus on with experimental features on, under no memory engine and under HypaV3: a keyword-missed entry that fits the latest message appears in the prompt after the index-building first send.
- Lore Plus on with experimental features off: no recall.
- Group chat: the group's flag decides.
- The classic entry editor shows all fields with Lore Plus on.
- The ChroMemory Index tab shows no search-lore checkbox.
- S3 adds its own rows for the status line, the pick cap and the phone lexical-only notice.
