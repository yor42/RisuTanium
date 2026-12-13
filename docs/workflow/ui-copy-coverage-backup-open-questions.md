# UI copy dispositions: the 17 open-question paths · 2026-12-13

Ticket slice of #1995 (PR "Refs #1995"). Each path in the handoff's open-questions table was read against the cited source on origin/main 8c911a377 by native investigators; maintainer rulings are MC-11543 to MC-11546. Slice 1 dispositions are in [the backup dispositions](ui-copy-coverage-backup-open.md). Scope: English and the callers; locale text was compared where a row says so. No native-speaker or device verification is claimed.

| Path | Disposition | Reason |
|---|---|---|
| `charMetaUnreadable` | EDITED (new key) | Single-item edits refuse before any change, so "Nothing was changed" is true there and the key stays. Bulk duplicate does create the clones, so it now shows the new `charMetaBulkUnreadable` ("memos and thumbnails were not copied"). Plugin import still uses the old key and its other data may already be written: retained, open. |
| `rtbRestoreDamaged` | EDITED | Early refusals write nothing, but a damage found during the copy stage appends the copied-kept note (images or chat media may already be added or replaced). "Nothing was restored" and "current data was not changed" then contradicted it. Now "it was not restored" and "characters, chats and settings were not changed", true on every path. |
| `iris.proposalFailed` | EDITED (MC-11543) | "Studio History cannot record this change" was a cause the code does not know for validation and target failures. "Nothing was changed" is kept (MC-6968). |
| `iris.proposalPartial`, `iris.proposalPartialStudioOff` | RETAINED | They state the result and the undo path. A confirmed list versus an unknown read-back result is not distinguished; surfacing it needs a third key and a product choice, so it is recorded here, not changed. |
| `updateErrorStorage` | EDITED (new key, MC-11545) | The seal step that runs after the space check has passed reports a storage failure with no size, so the app showed "isn't enough free storage (0 B needed)" for a cause it did not find. With no size the flow now shows `updateErrorStorageNoSize`. The low-space string is unchanged. |
| `updateErrorVerification`, `updateErrorWrongSigner` | RETAINED | They state a blocked install and the signature distinction and make no deletion claim that the code does not back (MC-3575 requirements kept). |
| `errors.hypaV2NoSummaryModel` | RETAINED (en); vi label order handled by the translator pass | English matches the UI labels, states that nothing was sent and names the action. |
| `chatModulesInfo` | RETAINED (en); cn and es edited | English is understandable; its "enable" wording and the picker's select icon are small gaps that would need a mode-specific string (product choice). cn and es lacked the sentence about the character-specific gesture, now added. Long press on a device is unverified. |
| `staticsDisclaimer` | EDITED (MC-11546) | No code or setting defines a "July 2024" boundary. The table that shows the disclaimer lists the `db.statics` counters (`messages`, `imports`), which upstream added in December 2024 (a8782dbe7) and which travel in `.bin`; the maintainer's belief that the feature is fork-only dates from 2026 is not borne out by history, but the ruling stands because no source supports the date. The date is dropped in all 8 locales: "The statistics may be incomplete." The design mock `docs/design/settings/data5c2.js` still carries the old date; it is a mock, not shipped copy. |
| `chatShellNumberError`, `chatShellBookmarksHeading`, `chatShellBookmarksFirst` | RETAINED, open | The sentences are accurate. JumpSheet formats numbers with the device locale, so a device/app locale mismatch can show grouping like "1.234" in an English sentence, and the parser accepts only ASCII digits. That is a code question about the number formatter, not copy. |
| `help.oaiapikey` (de) | EDITED (de) | German gave a host plus an arrow path instead of the URL the other locales show. |
| `help.urllora` (es) | EDITED (es) | Spanish dropped the gdocs2direct link that English and the other locales keep. |
| `help.comfyWorkflow` (zh-Hant) | RETAINED | The single `{{risu_prompt}}` states the required token once; the second English mention is a pronoun in zh-Hant. It is not a missing runtime token. cn translates the menu label `Workflow > Export (API)`; whether ComfyUI is shown in Chinese is unknown, so cn is retained, open. |

## Open items

- `charMetaUnreadable` (plugin import path)
- `iris.proposalPartial` (confirmed versus unknown field list)
- `chatShellNumberError`, `chatShellBookmarksHeading`, `chatShellBookmarksFirst` (number formatting, code)
- `help.comfyWorkflow` cn menu label
- `chatModulesInfo` mode-specific wording and device long-press check
