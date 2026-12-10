# #1672 (#1661 T4) duplicate character and bulk export, stage handoff (2026-12-11)

## Completed
- Branch `claude/1672-t4`, `Closes #1672`. Tier 2, Sonnet gates. Plan: designer, Gate 1 r1 [REJECT] (one substantive finding: entry channel could hang when a card fails before its writer exists; fixed as amendment G1-1 with test T4-N24), Gate 2 fresh Sonnet reviewer.
- Decisions: `Agents/mc/1672.md` MC-10130..10133.

## What it adds
- `src/ts/characterBulk.ts`: bulk Duplicate runner (`orderWithInsertedAfter`, skips folder/group/restricted/unloadable) and bulk Export runner (one streamed ZIP, unique entry names, folder expansion, skip list, cancel).
- `src/ts/exportZipEntry.ts`: pure single-chunk entry channel. `Zip64Writer.addStreamedOrAbandon` (additive; existing methods unchanged): a failed card is abandoned and listed, the ZIP stays readable by central-directory readers.
- `characters.ts` `duplicateCharacter`, `allChatsPayload` factored from `exportAllChats`; `characterCards.ts` `cardExportCopy`.
- `GridCatalog.svelte`: Duplicate and Export in the bulk menu only; 6 existing GridCatalog test files adjusted for the two new items.
- Strings: 24 en keys plus 7 locales (Korean written by the translator; the maintainer reviews).

## Known limitations
- Sequential local-header ZIP readers stop at an abandoned (skipped) entry; central-directory readers read the rest.
- Cancel leaves the partial file (MC-10130).

## Owed
- Device row T4-D1 (Note 9: bulk export of 20 synthetic characters, 200 MB): not run, no lease taken by this session.
- Follow-up: Export in the folder menu (MC-10133).
