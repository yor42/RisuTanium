# #1703 (#1661 T2-UI) plan: character meta UI over the merged T2 writer

Tier 1 (UI over the merged writer; no change to the persisted shape, the frozen v1 rules, collectors, prune or merge). If any step needs one, stop and message lane A (Tier 2 Opus). Short in-session plan plus a Sonnet Gate 1 plan review and a Gate 2. Authority: Agents/stages/1661/PLAN.md T2 (2.1, 2.6, T2-N4/N5/N7/N8/N13/N14/N17), Agents/stages/1670/STAGE_HANDOFF.md, MC-9969.4/.9/.15.

## Writer contract the UI follows

- `'gone'` is silent. `'unreadable'` calls `announceCharMetaUnreadable()` once per user action.
- A `thumb` that does not match `CHAR_META_ASSET_PATH` is treated as absent at display. The UI writes a thumb only through `setThumbAfterSave(() => DBState.db, chaId, save)` where `save` is `saveAsset(bytes, '', 'thumb.jpg')`; it never calls `setThumb` with a string of its own, and never a `data:` or `blob:` string (G2-3). Clearing uses `setThumb(DBState.db, chaId, null)`.
- All writes go to the reactive `DBState.db` (never a snapshot copy), so effect 6a marks the config root (2.3).

## Pieces

1. `src/ts/characterMetaThumb.ts` (new, no Svelte): `planThumbCrop(w, h)` = 3:4 centre crop (portrait source crops the height, landscape the width), output at most 480x640, never enlarged; `renderLibraryThumb(file, deps)` decodes through `decode` from `chatCardImage.ts`, fills white, draws, encodes JPEG from q0.82 down in 0.08 steps to q0.42 until at most 200 KB (a result still above 200 KB, an undecodable file or a null encode returns `null`); canvas/encode are injectable deps (the test seam). `pickLibraryThumbnail(chaId, file, deps?)`: render, then `setThumbAfterSave`; returns `'written' | 'unchanged' | 'unreadable' | 'gone' | 'unusable' | 'failed'`; a `saveAsset` rejection writes nothing (T2-N17) and is surfaced with the existing `alertError` path, `unusable` shows one notice. `clearLibraryThumbnail(chaId)`.
2. `src/ts/characterMetaMemo.ts` (new): `createMemoController({ host, chaId, requestSave, setTimer/clearTimer, register })` with `edit(text)` (holds text, arms a 1 s idle timer, re-armed per edit), `blur()` (commit now), `flush()` (commit; writes and calls `requestSave` only when held text differs from the stored memo), `dispose()` (clears the timer, commits pending text, unregisters). It registers its flush through `registerLeaveFlush` at creation and removes it in `dispose`. Commit = `setMemo(host, chaId, text)`; `'unreadable'` posts the notice once per controller; `'gone'` silent; `'unchanged'` writes nothing. `requestSave` is `requestSaveNow` from `globalApi.svelte`. Memo text is held locally, never written per keystroke.
3. `src/lib/Others/CharacterMemoDialog.svelte` (new): modal over the library: title with the character name, the MC-9969.4 help line once (not exported with the card, included in full backups), a textarea (`maxlength={MEMO_MAX}`, counter), Close. Held text from the controller; blur commits; Close, Escape and the Back handler commit then close; unmount disposes the controller. Smallest existing modal's focus pattern (`registerBackHandler`, focus trap, focus return). Theme tokens only (`bgcolor`, `darkbg`, `textcolor`, `textcolor2`, `borderc`, `darkborderc`, `selected`, `draculared`), 44 px touch targets, no new colours. frontend-design pass: quiet sheet, bottom-anchored on narrow screens.
4. `CharListAvatar.svelte`: optional `thumb?: string`. When it matches `CHAR_META_ASSET_PATH`, the lookup uses it; if that lookup resolves to no style (asset gone, an older build deleted it, hide-all-images) the avatar location is looked up instead, so the library falls back to the avatar (2.4). The cache key includes the location actually asked. No `thumb`: behaviour unchanged. RecentStrip, HomeStoryShelf, CharacterTrashList, the rail and chat header pass no `thumb` (T2-N7).
5. `GridCatalog.svelte`: `metaIndex = $derived(charMetaIndex(DBState.db))` (one validation, lookups by chaId); `thumb={metaIndex.kind === 'readable' ? metaIndex.entry(char.chaId)?.thumb : undefined}` on the two `CharListAvatar` call sites (tile and list row). The bulk menu gains, only for exactly one pick that is a character or group: Memo, Set library thumbnail (releases the menu guard before the native chooser, as Update from file does), and Remove library thumbnail when that entry has a valid thumb. The memo dialog is mounted once at the bottom, driven by `memoFor` (held as the chaId, re-resolved against the live list). Only these hunks; T3/T5 follow on this file.
6. `CharacterSimpleList.svelte`: the same `metaIndex` display on its one `CharListAvatar`.
7. M4: `conflictLabelText` in `src/ts/storage/store2/ui/peerUi.ts`: for `label.kind === 'setting'` and `label.name === 'risutaniumCharMeta'`, show `peerRecordCharMeta` ("Character memos and thumbnails") instead of `Setting: risutaniumCharMeta`. New key under `store2Boot`.
8. Strings (en plus 7 locales through the translator, ui-copy skill, Korean included): `charMemoMenu`, `charMemoTitle`, `charMemoHelp`, `charMemoPlaceholder`, `charMemoCounter`, `charMemoClose`, `charThumbSetMenu`, `charThumbClearMenu`, `charThumbUnusable`, `store2Boot.peerRecordCharMeta`. localeParity must pass.

## Required tests

| id | scenario | class | mutant killed |
|---|---|---|---|
| U-1 | `planThumbCrop` 4000x3000, 3000x4000, 480x640, 100x100: 3:4 centre crop, at most 480x640, never enlarged | N | no crop / enlarge |
| U-2 | `renderLibraryThumb` with a stub canvas: output at most 200 KB, quality steps down; still above: `unusable` | N | no step-down |
| U-3 | `pickLibraryThumbnail` with `saveAsset` rejecting writes no thumb (T2-N17); success stores only the returned `assets/` key, never `data:`/`blob:` (T2-N4) | N | path set before await / inline URL |
| U-4 | `'unreadable'` posts one notice, bytes unchanged; `'gone'` posts nothing | N | notice on gone |
| U-5 | memo controller: typed text then `flushBeforeLeaving` (real `saveOnHide` registry) commits and requests a save (T2-N13); with nothing new a repeat flush writes nothing and requests nothing (T2-N14) | N | not registered / writes when unchanged |
| U-6 | memo controller fake timers: 1 s idle commits, an edit inside the second re-arms, blur commits at once, dispose commits pending text and unregisters | N | no debounce |
| U-7 | memo cap: 2,001 units held, stored 2,000 | N | cap removed |
| U-8 | `CharListAvatar` with `thumb`: asks the thumb location; a thumb that is not an asset path is not asked; a lookup with no style falls back to `src` | N | non-asset thumb used / no fallback |
| U-9 | Grid and Simple pass `thumb` for a character with an entry, none for one without; the rail, RecentStrip and chat header sources do not mention `thumb` (T2-N7) | N | thumb in the rail |
| U-10 | dialog mount: help line rendered once (T2-N8); Close commits; Back commits and closes; unmount unregisters | N | help line removed |
| U-11 | Grid bulk menu offers Memo / Set / Remove only for one pick | N | offered for several |
| U-12 | `conflictLabelText({kind:'setting', name:'risutaniumCharMeta'})` is the display name; another setting name keeps `Setting: {name}` | N | raw key shown |
| U-13 | a writer-level guard: the memo and thumb writes land in `DBState.db` and the registered dirty effect requests the config unit (reuse T2-N2 harness if present) | G | write into a copy |

Mutants: run each of the "mutant killed" edits once against its test and record red.

## Device rows (owed when no lease)

T2-UI-D1 Note 9: pick a 20 MB image as a library thumbnail, restart the app, check Grid/List/Simple show it and the rail keeps the avatar. T2-UI-D2: type a memo, press Home within 1 s, swipe the app away, reopen: text kept. Both go to lane A as owed rows unless a lease is available.

## Amendments A1-A6

A1-A5 concern T5/T5m and do not apply (not met / not applicable: no module or plugin-import code here). A6 (senior-advisor before T2 implementation) was met by the T2 core ticket; this ticket changes no contract it covered. No amendment requested.

## Gate 1 round 1 response (v2, binding for the coder)

Round 1 [REJECT] (verdict in the 1703 scratch folder, `g1-verdict.md`): F1, F2 SUBSTANTIVE; F3-F7 EDITORIAL. Dispositions:

- **F1 (fallback predicate).** A failed lookup yields a non-empty style containing `url("")`, never an empty one. `CharListAvatar` falls back to `src` when the thumb lookup resolves to `null`, to an empty style, or to a style containing `url("")` (and hide-all-images needs no fallback: the style is empty for both). A Tauri URL for an absent file cannot be detected without an existence check; recorded as a known limitation (the collectors keep every referenced thumb, so only an older build's sweep, a partial restore or an import can leave one dangling). U-8 drives the real `getCharImage` result shapes (a style with `url("")`, `null`, a good style), not a stub returning ''.
- **F2 (memo flush).** `flush()` runs `flushSync()` (svelte) after `setMemo` and before `requestSave`, the same settle the draft path uses, so effect 6a has marked the config unit when the save is requested. U-13 becomes mandatory: real effect registration and save-mark path, a memo typed then `flushBeforeLeaving` with no blur, assert the config unit is marked when `requestSave` runs; mutant: drop the `flushSync`, expect red. If the real harness cannot be built cheaply, the coder reports it and U-13 falls back to asserting `flushSync` order with a spy plus the existing T2-N2 harness.
- **F3.** `flush()` calls `requestSave` only when `setMemo` returned `'written'`; U-7 adds a repeat-flush assertion for a 2,001-unit held text and for '' held against an absent memo.
- **F4.** `renderLibraryThumb(file, deps, signal)` threads an `AbortSignal` into `decode`; the menu action aborts it on teardown; U-2 covers an undecodable file returning `unusable`. A `'gone'` result after the save leaves an unreferenced asset the sweep collects (silent).
- **F5.** "Set library thumbnail" checks `charMetaIndex(DBState.db).kind` first and announces the unreadable notice before rendering anything; the memo dialog announces at open and shows the textarea read-only when the value is unreadable.
- **F6.** CharListAvatar key is `hide|thumb|src`; U-8 adds a thumb set after the avatar rendered and a thumb cleared, both re-running the lookup.
- **F7.** The bulk-menu action list is extracted into a pure function (`metaMenuActions(picks info)`) in the existing `charListEdit.ts`-style helper file the coder picks (not GridCatalog), tested directly (U-11); U-9 uses the mounted components with a mocked `getCharImage` instead of a source-text scan; U-11b: the Set action releases the `menuOpen` guard before the chooser and re-resolves the character by identity after it.
