# UI copy inventory, ko / ja / cn / zh-Hant · 2026-12-13

Slice (b) of #1995: the complete remaining inventory for the four East Asian locales. Base `origin/main` `0409db340`. The existing [coverage table](ui-copy-coverage.md) is not edited here; PR #1997 changes it. Proposals, retained text and open questions are kept apart. Nothing here is native-speaker or device verified.

## Inventory (derived, reproducible)

Flatten `languageEnglish` to dotted paths (array elements `path[i]`, functions once), then cross each path with ko, ja, cn and zh-Hant. 6,649 paths, identical in all four, 26,596 pairs. Prior judgments come from the codes in `ui-copy-coverage.md` (192 keys; A/K/T = judged, R/P = open, `-`/C = no context judgment). Exposure classes are by key name; they are a work queue, not a verdict.

| Class | Paths | Pairs | Status in this slice |
|---|---:|---:|---|
| E1 `errors.*` | 122 | 488 | Reviewed in PR 1 (below) |
| E2 other error/refusal keys | 545 | 2,180 | Queued |
| E3 confirmation/destructive | 476 | 1,904 | Queued |
| E4 accessibility/tooltips | 15 | 60 | Queued |
| E5 onboarding/first-run | 56 | 224 | Queued |
| E6 settings/labels/other | 5,293 | 21,172 | Queued |
| E7 help | 142 | 568 | Queued |

Per class, a prior judgment exists for 16/206/52/0/0/264/4 pair cells (E1/E2/E3/E4/E5/E6/E7) and an open R or P for 4/28/0/0/0/24/1. Every other pair has no recorded context judgment. R and P cells are noted only; they belong to the other sessions.

## E1 `errors.*`: decisions (PR 1)

| Locale | Reviewed | Edited | Retained | Needs review |
|---|---:|---:|---:|---:|
| ko | 122 | 8 | 114 | 0 |
| ja | 122 | 4 | 118 | 0 |
| cn | 122 | 12 | 110 | 0 |
| zh-Hant | 122 | 9 | 113 | 0 |

Retained rows were read against the English text; the translators did not open every call site. The ko and ja pass left a per-key report whose KEEP rows carry a generic reason. The cn and zh-Hant pass was reported PARTIAL and wrote no report, so its retained rows have no per-key record. Treat retained E1 cells as "read, kept", not as call-site verified, and re-open them in the next tranche if a screen is traced.

Proposal classes applied (each is wording only; keys, signatures and interpolations unchanged):

- **Match the English.** ko `toomuchtoken` (max token to max context size), ko `alreadyCharInGroup` (same name), cn `toomuchtoken` (minimum required), ko `coldStorageIncompleteBackupConfirm` and `coldStorageIncompleteRestoreConfirm` unresolved-item wording where English says "could not be linked to a character".
- **Control labels.** ko, ja, cn and zh-Hant `coldStorageChatLoadFailed` quote their own label of the cleanup control instead of the English phrase. English quotes "clean cold storage" while the control reads "Clean Unused Archived Data and Assets"; the maintainer ruled (MC-11551) that English quotes the real label; English was corrected in the follow-up PR.
- **Terminology.** "client" to "app" (ja, cn, zh-Hant `requestLogRemovedDesc`); the web-version hint lists desktop, local and other versions as three options (ko, ja, cn, zh-Hant `networkFetchWeb`, matching English).
- **Wording (taste, needs-review).** ja `coldStorageAltRepliesDropped` uses 別の返信 for "alternate replies"; a Gate 2 reviewer flagged it as taste only.
- **Consistency.** ko `unknownModel` spacing and ending; ko `emotionDecisionFailed` drops the once-per-failure-type notice, which narrates an internal safeguard.
- **Imperatives.** cn and zh-Hant add 请/請 to bare imperative remedies (cn `coldStorageNamedRestoreUnreadable` (请重试), `invalidJsonFileType`, `vertexAuthIncomplete`, `multiGenWithTools`, `separateParamsMissing`, `pluginNameChangeBlocked`, `wavespeedEnterKey`). This is standard register in Chinese, not added friendliness; needs-review if the maintainer prefers the bare form. cn `onlyOneChat` states that one chat must be kept.

## Open and queued

- Open from this slice: the English quote mismatch above. Open from earlier passes (R/P) in these locales stay with the other sessions.
- Queue order by exposure: E2, E3, E4, E5, E6 (settings, then help E7). Re-derive the remaining pairs with the flatten recipe above and drop cells with a recorded judgment.
