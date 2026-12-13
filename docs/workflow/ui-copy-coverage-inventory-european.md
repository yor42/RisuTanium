# Inventory slice: de, es, vi (and English defects) · 2026-12-13

Slice of the #1995 full inventory ([handoff](ui-copy-handoff.md) step 2). Base: `origin/main` a2d54c03c after PR #1997. East Asian locales and the storage/backup/open-question groups are other slices and have their own files; this page does not edit [the main coverage table](ui-copy-coverage.md).

## Method and limits

1. Flattened `en`, `de`, `es` and `vi` to dotted paths (functions counted once, array elements as `path[i]`): 6,649 paths in each, as in the handoff.
2. Removed the pairs the earlier passes already judged (A, K, T, R or P in the coverage table): de 157, es 161, vi 148.
3. Screened the other pairs with a script for leads: same text as English (over 12 characters), extreme length ratio, token-count difference in static strings, du and Sie in one string (de), stray English words, and "nothing" wording (nichts, nada, ningún, không có). Function strings were not token-compared; `localeParity` covers their arity.
4. A translator reviewed each candidate against the English source and the same term elsewhere in the file. Review-only; I applied accepted edits by exact match.

This is a screen plus review of leads, not a read of every pair. Pairs that neither an earlier pass nor this screen flagged have only structural coverage (keys, arity, placeholders); a native speaker has not read any of this.

| Locale | Judged before | Screened candidates | Reviewed, retained | Defects proposed | Applied |
|---|---:|---:|---:|---:|---:|
| de | 157 | 257 | 245 | 12 | 8 |
| es | 161 | 363 | 354 | 9 | 5 |
| vi | 148 | 381 | 374 | 7 | 4 |
| Not screened (structural only) | de 6,235 · es 6,125 · vi 6,120 | | | | |

## Edits (snapshot 2026-12-13)

| Locale | Keys | Reason |
|---|---|---|
| de | `help.unrecommended`, `removeConfirm2`, `cbsStrayMacroClose` | repeated sentence; spelling (Mal); quote glyph |
| de | `backupTaskParametersConfirm`, `presetExportTaskParametersConfirm`, `rtbRestoreSettingsAtStart`, `iris.assistantIntroTip`, `utility.slash.skillReadFailed` | du in flows whose siblings use Sie (the file has about 770 Sie matches against about 100 du matches, by a rough word count) |
| es | `help.unrecommended`, `backupRestoreFailed`, `hypaV3Modal.convertErrorUnexpected`, `utility.sources.none`, `store2Boot.flaggedBody` | repeated sentence; lost "restore failed"; lost "unexpected"; literal wording; grammar |
| vi | `help.regexScript`, `bootstrap.reportErrorQuestion`, `store2Boot.nameUnavailable`, `rtbRestoreLineOmittedUnits` | broken `$1` token ("1$") and "ký tự" for character; untranslated "module"; "(no name)" stated where the name could not be read; wrong term for the alternative-response unit |
| all 8 | `help.regexScript` | The help named the group replacement as `$(name)`. `src/ts/process/scripts.ts` handles `$<name>` and nothing handles `$(name)`, so the token now reads `$<name>` in en, ko, ja, cn, zh-Hant, de, es (`$<nombre>`) and vi (`$<tên>`). |

## Proposed, not applied

- `help.sayNothing`, `sayNothing` (de, es, vi): reviewers proposed keeping the literal "say nothing". The app sends the text `*says nothing*` (`composerActions.svelte.ts`), so neither the English nor the proposals name it exactly. English-side question, left for the maintainer.
- `fixedChatTextarea` (de, vi): the translation omits the parenthetical about Shift+Enter; the English has no space before it. Low confidence on the intent, left unchanged.
- `sbCopyNoChat` (de, es, vi, ko): the translations say "no chat open for this owner, so nothing to copy"; the English says "No chat is open to copy values from". The chat belongs to the open owner (`LongTextPreview.svelte`), so the owner wording is accurate; the extra consequence clause is the difference. Retained.
- `cbsStrayMacroClose` (es): curly quotes kept; style only.

## English-side observations

- `fixedChatTextarea`: no space before "(".
- `backupBranchesConfirm`, `backupForkChatDataConfirm`, `cleanUnusedFilesCancelled`: "chat(s)" and "file(s)" plurals (MC-5631) with the count available at the call site.
- `utility.sources.none` ("No instruction files fed this run.") is an awkward verb.
- `settingsShellLangPending`: "It changes when..." has no stated subject, which German needs; caller not read.
- Curly quotes remain in `studioLoreTestScope` and `studioTgCarryAskDrop`.

## Register and terminology (left alone)

- de: du appears in the studio, settings-shell and chat areas (`parkedReplyBody`, `slashCustomListUnreadable`, `charMemoHelp`, `emotionDecisionPrivacy`, `studioLoreTest*`, `studioAssetFileUnchecked`, `chatImportCaiNoMatch`) while the file is mostly Sie; a register decision for the maintainer, tied to the handoff's open du/Sie check.
- es: activos/recursos, respaldo/copia de seguridad and habilidad/skill are mixed across the file.
- vi: toggle (công tắc, chuyển đổi), asset (tài nguyên, tài sản), preset (cài đặt trước, bộ cài đặt sẵn) and upstream (upstream, gốc, thượng nguồn) are mixed across the file.

Not verified here: device rendering, long-label layout, TalkBack, native-speaker naturalness.
