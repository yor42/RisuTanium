# #1703 (#1661 T2-UI) character meta UI: stage handoff (2026-12-11)

PR `Closes #1703`. Tier 1 (UI over the merged T2 writer, PR #1699); no change to the persisted shape, the frozen v1 rules, a collector, prune or merge.

## Completed

- Plan `Agents/stages/1703/PLAN.md` (v2 carries the Gate 1 round 1 findings F1-F7). Gate 1: Sonnet adversarial-reviewer, round 1 [REJECT] (F1 avatar fallback predicate, F2 memo flush settle; five editorial), both fixed in the plan before coding.
- Implementation: one Sonnet coder dispatch, translator for 7 locales (Korean included; the maintainer reviews it), orchestrator fixes (drag test menu index, theme-part census, two type errors in new tests).
- New: `src/ts/characterMetaThumb.ts` (3:4 crop, 480x640, 200 KB, `saveAsset` then `setThumbAfterSave`), `src/ts/characterMetaMemo.ts` (commit controller: blur, 1 s idle, dispose, `registerLeaveFlush`; `flushSync` then save request, only when the memo was written), `src/lib/Others/CharacterMemoDialog.svelte`, `src/lib/Others/charMetaMenu.ts`.
- Edited: `CharListAvatar.svelte` (`thumb` prop, fallback, key `hide|thumb|src`), `GridCatalog.svelte` (display, bulk-menu entries, dialog mount), `CharacterSimpleList.svelte`, `peerUi.ts` (M4), `en.ts` and 7 locales. Existing GridCatalog/HomeLibrary tests: menu array indices only.

## Hand-over (for T3 #1671, T5 #1673 on GridCatalog.svelte)

- `metaIndex` (`charMetaIndex(DBState.db)`), `memoFor`, `metaPick()`, `setLibraryThumb()` are the new GridCatalog members; the bulk menu now has up to three extra entries for one pick, so tests that answer the menu by a fixed index must use the last (cancel) index.
- `appendLog` (T3) and `setImportMarker` (T5) are untouched here.
- The dialog has no `data-part` names on purpose (MC-10182).

## Known limitations

- A thumbnail whose file is absent on a native store (URL returned without an existence check) shows a broken picture instead of the avatar (MC-10181).
- Memo has no read-only display in the lists.

## Device rows owed (no lease taken)

- T2-UI-D1 (Note 9): pick a 20 MB image as library thumbnail; restart the app; Grid, List and Simple show it; rail and chat header keep the avatar.
- T2-UI-D2 (Note 9): type a memo, press Home within 1 s, swipe the app away, reopen: text kept.

## Test and gate results

See the PR body (filled at open).
