# Cross-screen checks without a device · 2026-12-13

Source trace only for #1995: no app run, no device, no screen reader, no native-speaker pass. The three checks answer the open items in the [handoff](ui-copy-handoff.md#cross-screen-checks-still-open) that need no device. Tree: `origin/main` a2d54c03c plus the unmerged PRs #1998, #1999 and #2001; none of them touches the files cited here except the Chinese detection in #2001. Evidence names the file and function of that snapshot; re-read before relying on it.

## 1. A translation fails to load

| Thing | Value when a ja chunk fails |
|---|---|
| Displayed text | English (`changeLanguage` falls back to the English table) |
| Saved `DBState.db.language` | `ja`, written by Welcome and the settings select independently of load success; retried at the next boot |
| `document.documentElement.lang` | `ja` (set unconditionally) |
| Intl dates, numbers, relative time | `ja` formats around English words |
| Screen reader | English sentences under a Japanese language tag (inferred from `lang` semantics, not run) |

The text, the Intl tag and the document language disagree because `changeLanguage` (`src/lang/index.ts`, the else branch then `setAppLanguage(lang)` and `document.documentElement.lang = tag`) switches the tag whether or not the table loaded. `index.lazy.test.ts` pins English text and the retry but not the document language or the Intl tag. Severity S2, code follow-up filed as #2002 (recommended: set both to English when the table is missing; a decision for the maintainer whether Intl follows the text or the saved choice).

The fixed English progress label in `NexusBootScreen.svelte` (the `Starting RisuTanium` name, `Step n of m`) is correct under the boot page's `lang="en"` and is not a defect at boot; it is never localized afterwards. No action.

Not traced: the Settings select's `db.language` bind timing; exactly when the boot screen unmounts relative to `changeLanguage`.

## 2. Joined fragments

Single-line `language.` joins in non-test source were swept; multi-line joins, `fillLang` joins and adjacent Svelte markup were not (partial).

| # | Where | Finding | Severity | Action |
|---|---|---|---|---|
| 1 | `pickedAssetLimit.ts`, `assetFilesTooLargeForLimit`, `cardImageTooLarge`, `moduleAssetTooLarge` | Limits are 1024-based (`limitMiB`) but every locale prints "MB"; `formatByteLimit` already prints MiB and GiB | S3 | #2003 |
| 2 | `removeConfirm + name` (15 non-test uses by grep) | A prefix string plus a name: word order cannot move in locales that need the name first | S2 | needs a function-valued key; not a copy-only fix, not filed |
| 3 | `enable + ' ' + HypaMemory` in `OtherBotSettings.svelte` | vi and es alter the product name ("HypaBộ nhớ", "HypaMemoria"); ko transliterates it ("하이파메모리", possibly intended) | S3 | #2003 |
| 4 | `describeOmitted.ts` count + noun phrase | no counter in vi and ja; in ko the space detaches the counter ("개의") from the number; cn has a counter ("个") as a leading fragment | S3 | none until a native pass flags it |
| 5 | `studioAssetPoolWarning` after `kept` | joined with a space in the asset and emotion lists; the joiner was not traced to a verified caller, so no claim about punctuation | S3 | none |
| 6 | `ShellFloatingButtons.svelte` ASCII comma in ja, cn, zh-Hant | full-width comma expected, screen-reader label | S3 | #2003 |

The other joins read were sentence-level and fine. Register (du and Sie in de) is a separate open item (see the [European inventory](ui-copy-coverage-inventory-european.md)).

## 3. Empty arrays printing `undefined`

Both paths are unreachable today; they are latent in the function bodies.

- `assetFilesTooLargeForLimit`: the only caller path is `assetTooLargeMessage`; its callers pass one name or guard `refused.length === 0` (`pickedAssetLimit.ts`). Pinned by a test.
- `othersUi.editFolderRemoveConfirm`: one non-test caller, `GridCatalog.svelte` inside `confirmAndDrop`, reached only after `asked.dissolved.length === 0` returns early; names are never empty or undefined. Pinned only indirectly by the drag tests. es, de, ko, vi, cn and zh-Hant would print `undefined` for an empty list (en and ja have a `?? ''` guard). Cheap hardening is a copy change in six locales if the maintainer wants function-level safety; not done here.
