# #1383 Lore Plus, stage S3 handoff (#1390)

- Stage: S3 of Option B. Ticket #1390, branch `claude/lore-s3-1390`, base `origin/main` `697020c64`, 2026-12-06. Rulings: MC-8280..MC-8284 (`Agents/mc/lore-s3-1390.md`) on top of MC-8070..8075, MC-8100..8105, MC-8120..8129.
- Closes #1390, refs #1383. Stage C (remote flip, floors, privacy note) is NOT done: follow-up owed (MC-8280).

## What S3 did
- `loreMaxPicks?: number` on character and group chat (fork-only, `.bin` only, absent = 3). `lorePicks.ts`: default 3, range 1..8, `clampLorePicks`, `lorePicksOf` (read-side clamp). The send passes `maxPicks: lorePicksOf(nowChatroom)`; the default `maxRenders` is `2*maxPicks+2` (an explicit dep still wins).
- Studio history registry: `loreMaxPicks` appended last (number, character holder, absent delete) with a presentation row; the field reveal also accepts it. Frozen tests, `numberKind.test.ts` and the per-kind path lists were updated.
- Inputs in classic (`LoreBookSetting.svelte`, clamps on change, placeholder 3) and Studio (`StudioLoreSettings.svelte`, parts `studio-lore-plus-picks` and `studio-lore-plus-status`), shown only while Lore Plus and experimental features are on.
- `loreStatus.ts`: pure mapping of static refusals (local model on phone, online model while `LORE_REMOTE_DENSE` is false, no floor) and the owner's last trace to copy; the pause-reason text moved there from `last-send-tab.svelte` with identical output. The last-send tab renders `fused ?? lexical` and a dense row.
- en.ts keys plus 7 locales (translator; Korean for the maintainer to review); `help.lorePlus` reworded in all 8.

## Tests
- Targeted and broad runs (2874 files, 57103 passed, 54 skipped) green except `packBase.svelte.test.ts`, which fails only because the worktree's `node_modules` junction cannot resolve `@tailwindcss/oxide` (environment; CI runs it). svelte-check 0 errors.
- Reproducers T1, T2, T3 failed on base; T6/T12/T13 evidenced by mutants in the new source (see impl report). Gate 1: round 1 REJECT (S1 live status, S2 reveal), round 2 EDITORIAL. Gate 2: see the PR.

## Leftovers
- L-S3-1: Stage C follow-up ticket (floors for hosted models with maintainer keys, flip `LORE_REMOTE_DENSE`, privacy note and consent surface). Until then phones are keywords-only.
- L-S3-2: `LORE_STATUS_REMOTE_DENSE` duplicates `LORE_REMOTE_DENSE` in `loreStatus.ts` (a test pins equality); fold into one export in the follow-up.
- L-S3-3: codec round trip for `loreMaxPicks` not added to `loreSettingsRoundTrip.test.ts`.
- L-S1-1 and L-S1-2 unchanged.

## Device rows owed
PC (Tauri, synthetic profile): cap input persists across restart in classic and Studio; Studio undo/redo of the cap; `.bin` round trip keeps the cap; a V3 card export lacks the key; status line shows the last-send state after a send with a local model (bgem3 or multiE5Small); local fill and `derived/lore-vectors/v1/<m>/` appears after idle; paraphrase-only entry recalled; model switch A to B and back shows no re-embed; restart reloads vectors; English-only model (MiniLM) with a Korean chat shows the script line and no dense picks.
Note 9: default local model with Lore Plus on shows the phone line before any send; no `derived/lore-vectors` folder; no embedding request leaves the device (remote model also stays keywords-only until Stage C). Carried from S1/S2: S1 gate rows, classic editor all fields, ChroMemory Index tab without the search-lore checkbox.

## Gate 2 (opus-reviewer, critical contract save-format)
Round 1: [REJECT] on one substantive finding S1 (the history-focus test asserted containment, so a mutant removing the focus hand-off survived). Fixed: the test now asserts `document.activeElement` is the picks input; the reviewer's executed scratch check showed it fails without the hand-off, and the file passes (49/49). The format contracts (`loreMaxPicks`, registry widening) held. E1-E6 editorial, accepted as known limitations (E3: copy says "Lore Plus" while the UI label is "LoreBook+"; E4: `LORE_MAX_RENDERS` now an unused export; E5: touch targets match the surrounding inputs).
