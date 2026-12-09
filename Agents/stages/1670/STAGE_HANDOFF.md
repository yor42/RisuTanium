# #1670 (#1661 T2) per-character metadata core — stage handoff (2026-12-09)

T2 was split: this PR ships the core only (`Refs #1670`). T2-UI (list and grid display, memo editor, thumbnail pipeline) is the next stage and #1672 (T4) builds on the exports named below.

## Completed

- Branch `claude/1670-t2`, base origin/main 7dd471d76, rebased on current main before the push. Tier 2; critical contracts: persisted format (new fork root field), fast-forward merge of the config root, asset keep-set and sweep, partial `.bin` map, boot repair writes.
- Plan: designer v1, v2, v3 (scratch `plan-t2*.md`); senior-advisor challenge before implementation (PROCEED WITH CHANGES, folded into v1 to v2). Gate 1 opus-reviewer: r1 [REJECT] F1-F7, r2 [REJECT] S1-S2, E1-E5, r3 [EDITORIAL] E6-E9 (carried into the coder checklist). The streak stopped at two; the mechanism was reconsidered at the second reject and kept.
- Decisions: `Agents/mc/1670.md` MC-10090..10098.
- Implementation: three serial Sonnet coder dispatches (A model and dirty tracking, B fast-forward merge, C collectors, reconcile, backups), translator (one key, 7 locales), one remediation round after Gate 2.
- Gate 2 opus-reviewer (xhigh): r1 [REJECT] G2-1 (an entry absent on one side was merged as a whole entry, so a different-field change raised a conflict and an answer dropped it), G2-2, G2-3; remediated; r2 [EDITORIAL] G2R2-1 (thumb assertion) and G2R2-2 (doc sentence placement), both applied.
- Device: T2-D1 (Note 9, worst-case 3.3 MB field in the config root) measured; the maintainer kept the field in the config root (MC-10098). Leases released clean.

## What the core adds

- `src/ts/characterMetaRefs.ts` (leaf, no app imports): `CHAR_META_ASSET_PATH`, `collectCharMetaAssetRefs` (deep walk, path-form filter, also for values this build cannot read), `carriedCharId`.
- `src/ts/characterMeta.ts`: format v1 `{ v: 1, entries: [{ chaId, memo?, thumb?, log? }], imports?: { <source>: { done?, dismissed? } } }`, `MEMO_MAX` (2,000 UTF-16 units, no surrogate split), `LOG_MAX`, readers (`readCharMeta`, `charMetaEntry`, `importMarker`, `charMetaIndex`), writers (`setMemo`, `setThumb`, `setThumbAfterSave`, `appendLog`, `copyEntry`, `setImportMarker`) returning `'written' | 'unchanged' | 'unreadable' | 'gone'`, `reconcileCharMeta` (owner-presence prune). Unknown import sources and log kinds are kept byte-equal.
- `src/ts/characterMetaNotice.ts`: `announceCharMetaUnreadable` (alert `charMetaUnreadable`, 8 locales).
- Merge: `delta.ts` `classifyCharMeta`/`charMetaChoices` (unreadable side offers only keeping answers, MC-10093; a meta-only edit follows the peer's permanent delete, MC-10094); `prepare.ts` takes the field through `fieldStep` with the guard.
- Collectors: store2 config asset list, `getUncleanablesSync`, avatar thumb keep set, `.rtb` closure, partial `.bin` map; settings-only `.rtb` excludes the field (`EXCLUDED_BY_NAME`); card exports never carry it.
- Reconcile at permanent delete, Empty Trash and boot (raw tree, marks the boot write), MC-10095.

## Hand-over to T2-UI

- `'gone'` from a writer is silent (the character left meanwhile); `'unreadable'` shows `announceCharMetaUnreadable`.
- A `thumb` that is not an asset path is treated as absent. `setThumb` stores any non-empty string (Gate 2 G2-3), so T2-UI writes only content-hash `saveAsset` keys through `setThumbAfterSave`.
- T5 passes only finite timestamps to `setImportMarker`; a non-finite one returns `'unchanged'` (G2-2).
- Owed there: CharListAvatar / GridCatalog / CharacterSimpleList display, memo editor with a commit controller registered through `registerLeaveFlush`, thumbnail canvas pipeline using `setThumbAfterSave`, M4 (merge row label shows the raw key today; display name deferred), picker and memo device rows.

## Known limitations

- Worst-case cost in the config root (T2-D1, Note 9, 3.3 MB field): config encode and digest about 175-265 ms per pass against 9-23 ms; a settings edit writes the whole config unit (commit about 420-540 ms against 110-150 ms). Accepted (MC-10098).

## Test and gate results

- Red on base 7dd471d76: stage C files on an untouched base checkout 22 failed / 38 passed (assertion failures; the passing rows are guards); stage B 10 failed; stage A modules absent on base; G2-1 and G2-2 reproducers red before the fix.
- Targeted suites 1013 files / 22,203 tests passed; localeParity and fieldRegistry 380 passed; svelte-check 0 errors.
- Leftover for lane A: `update-decision-index.ps1 -Check` fails on main because `Agents/mc/1463.md` has a `## MC-8634` heading; `Agents/mc/1670.md` passes the heading rule.
