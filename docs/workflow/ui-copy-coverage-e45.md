# UI copy inventory, E4 and E5 (accessibility, tooltips, onboarding) · 2026-12-13

Slice of #1995 (Refs #1995). Base `origin/main` 54f1d03e6. This page records the dispositions of the 71 paths of class E45 that earlier passes had not judged, for all seven non-English locales (ko, ja, cn, zh-Hant, de, es, vi). It does not edit [the main coverage table](ui-copy-coverage.md). The per-pair reasons are in [the key report](ui-copy-coverage-e45-keys.md). Class definitions and the flatten recipe are in the [East Asian inventory](ui-copy-coverage-inventory-eastasian.md).

Nothing here is native-speaker or device verified. Only Korean is reviewed by the maintainer; the other six locales ship as **not native-reviewed**, and no merge waits for that review. The proposals, retained text and open questions below are kept apart.

## Method and limits

1. Flattened the eight language tables to dotted paths (array elements `path[i]`, functions once) at the base and dropped every pair that already carried a recorded judgment (codes A/K/T/R/P/C in the main table, the dispositions of the repeated-wording groups and of the backup, save, restore and store2 pass) or was edited by #1996 to #2009, and the three `pickedAssetLimit` strings that #2003 owns.
2. Sharded the rest by flow (about 45 paths each). A tracer read the real call site of every path. One translator per shard and locale returned proposals as data only, never editing a file. Four adversarial lenses (meaning, overclaiming, length and accessibility, register) reviewed each shard; an arbiter settled disputes. English-source defects went to the maintainer before any English edit.
3. Accepted edits were applied by a deterministic script that replaces only the addressed value (AST position) and preserves CRLF and everything else byte for byte, then checked: only the intended pairs changed, placeholder and token multisets match, changed functions return strings for sample inputs, the typed parameter list of every function is unchanged, `localeParity`, `pluralCounts` and `svelte-check`.
4. Known limits: a tracer can miss a key reached through an alias or a computed lookup; the keys it reported without a call site were rechecked by hand, and only those listed under "No call site" are unreferenced. Keep decisions mean the text was read against the English and the call site, not that a native speaker confirmed it. A key with no call site is reported, not edited (MC-5632).

## Counts

| Locale | Pairs | Edited (A) | Kept (K) | Needs review (R) | No call site (D) |
|---|---:|---:|---:|---:|---:|
| ko | 71 | 1 | 69 | 0 | 1 |
| ja | 71 | 3 | 67 | 0 | 1 |
| cn | 71 | 1 | 69 | 0 | 1 |
| zh-Hant | 71 | 5 | 65 | 0 | 1 |
| de | 71 | 3 | 67 | 0 | 1 |
| es | 71 | 2 | 67 | 1 | 1 |
| vi | 71 | 2 | 68 | 0 | 1 |

Codes: A edited, K reviewed and kept, R needs review (not applied), D no call site.

## English source changes (maintainer-approved 2026-12-13)

1 English string changed after the maintainer approved the list; the seven locales were then aligned with the new English.

| Key | Defect | New English |
|---|---|---|
| `onboarding.hideUnusedToolsLater` | Home keeps showing Roleplay is false when the box is ticked. | Open Utility from its row on Home. |

### English claims left unchanged

Reviewers raised these, and the English stays as it is. Reason as given by the arbiter or proposer.

| Key | Why the English stays |
|---|---|
| `onboarding.allSet` | Finish is brief, buttons are disabled, and the heading is a status label. Wording nit; failure path likely returns to editable state. Keep. |
| `onboarding.geminiDesc` | Maintainer's existing provider blurbs share this style; a neutral replacement would need facts the app does not hold. Flag for maintainer taste, not a defect. |
| `onboarding.hideUnusedHintTools` | The hint is true for what ticking does. The contradiction is in the note hideUnusedToolsLater, which is fixed there. |
| `onboarding.hideUnusedReview` | A review row states the chosen setting; the state-style wording is conventional and does not mislead. Keep. |
| `onboarding.notSet` | Not set means no choice made in setup, true for all four rows. Keep. |
| `onboarding.stepUse` | Context (step rail, row with a value, heading useTitle) makes it a noun. Intended use is taste; short label already effective. Keep. |
| `onboarding.tokenSizes` | Phrase reads as tokens for both; the context and response labels identify them as sizes. Maximum nuance is implicit in the limit names. Keep. |
| `onboarding.welcomeLead` | Wording nit. The sentence is harmless, and 'any of this' can read as the setup that follows. No false statement for a reachable case. |
| `sidebarWelcomeHint` | Term inconsistency only. The instruction is true and clear. Renaming one key would not fix the 'bot' term used elsewhere, so a broader terminology decision is needed. |
| `uiCommon.licenseTooltip` | Name is not a straight repeat, since the tooltip carries the full license name. The text-only scope states the Realm CC convention, and no app behavior depends on it. Not a defect. |

## Edited pairs (17)

Reason per edit; old and new text are in the key report and in the diff.

| Key | Locale | Reason |
|---|---|---|
| `onboarding.browserLanguage` | ja | Inconsistent term: ja uses デフォルト 57 times against 既定 5 at the base, including デフォルト変数; 既定 is the minority term. |
| `onboarding.hideUnusedHintStories` | zh-Hant | Register: file and neighbouring onboarding strings (useTitle, keyAdvisory) use 您; 你 is inconsistent. |
| `onboarding.hideUnusedHintStories` | de | Register: du in an onboarding block that uses formal Sie throughout. |
| `onboarding.hideUnusedHintTools` | zh-Hant | Register: dominant 您 in file and onboarding flow; change 你 to 您. English contradiction with hideUnusedToolsLater noted. |
| `onboarding.hideUnusedHintTools` | de | Register: du in an onboarding block that uses formal Sie throughout. |
| `onboarding.hideUnusedToolsLater` | ko | New English drops the Roleplay-stays-visible claim; ko must say only that Utility opens from its Home row. |
| `onboarding.hideUnusedToolsLater` | ja | New English drops the Roleplay-stays-visible sentence; ja must match. Remaining sentence kept from current text. |
| `onboarding.hideUnusedToolsLater` | cn | English changed: false 'Home keeps showing Roleplay' removed; text must say only to open Utility from its Home row. |
| `onboarding.hideUnusedToolsLater` | zh-Hant | English changed: first sentence removed; locale must say only that Utility opens from its Home row. Second sentence kept as is. |
| `onboarding.hideUnusedToolsLater` | de | New English drops the false 'Home keeps Roleplay' claim; also du changed to Sie, matching sibling hideUnused hints. |
| `onboarding.hideUnusedToolsLater` | es | English changed; drop the false 'Inicio sigue mostrando Rol' sentence and keep only the Utility instruction. |
| `onboarding.hideUnusedToolsLater` | vi | English changed: drop the false 'Home keeps showing Roleplay' sentence; keep only the Utility instruction, reusing existing vi terms. |
| `onboarding.keyCautionBody` | vi | 'tiêu hết tín dụng' says all credits are spent; English says only 'spend your credits' (faithfulness). |
| `onboarding.niceToMeet` | zh-Hant | Register: onboarding and file dominantly use 您; 你 is inconsistent. Interpolation unchanged. |
| `onboarding.personaTitle` | zh-Hant | Register: 您 is dominant in file and onboarding flow; 人設 term matches file usage. |
| `sidebarWelcome` | es | Inconsistent term: masculine 'Bienvenido' vs the gender-neutral onboarding.welcomeTitle wording used for the same greeting. |
| `sidebarWelcomeHint` | ja | Inconsistent term: ja UI uses キャラクター (about 317 uses) for the object, ボット is rare, and other locales say character. |

## Korean for maintainer review (1)

The maintainer reviews Korean only. Terms 첫 메시지 and 임포트 and earlier maintainer edits were preserved.

| Key | Before | After |
|---|---|---|
| `onboarding.hideUnusedToolsLater` | 홈에는 롤플레이가 계속 표시돼요. 유틸리티는 홈의 유틸리티 항목에서 열 수 있어요. | 유틸리티는 홈의 유틸리티 항목에서 열 수 있어요. |

## Register edits (7)

German: the file is dominantly Sie (heuristic word-marker count per line of de.ts at base 54f1d03e6: 636 lines with only Sie markers, 93 with only du markers, 8 with both; method in the Process disclosure). The maintainer approved converting the six du strings whose neighbours in the same dialog use Sie and leaving the other du areas for a dedicated ticket. Other locales: within-flow consistency only.

| Key | Locale | Reason |
|---|---|---|
| `onboarding.hideUnusedHintStories` | zh-Hant | Register: file and neighbouring onboarding strings (useTitle, keyAdvisory) use 您; 你 is inconsistent. |
| `onboarding.hideUnusedHintStories` | de | Register: du in an onboarding block that uses formal Sie throughout. |
| `onboarding.hideUnusedHintTools` | zh-Hant | Register: dominant 您 in file and onboarding flow; change 你 to 您. English contradiction with hideUnusedToolsLater noted. |
| `onboarding.hideUnusedHintTools` | de | Register: du in an onboarding block that uses formal Sie throughout. |
| `onboarding.hideUnusedToolsLater` | de | New English drops the false 'Home keeps Roleplay' claim; also du changed to Sie, matching sibling hideUnused hints. |
| `onboarding.niceToMeet` | zh-Hant | Register: onboarding and file dominantly use 您; 你 is inconsistent. Interpolation unchanged. |
| `onboarding.personaTitle` | zh-Hant | Register: 您 is dominant in file and onboarding flow; 人設 term matches file usage. |

## Needs review (1)

Not applied. Each needs a behavior or product answer, a decision that an English change would settle, or belongs to a class outside this round (the proposed text, where there is one, is in the key report).

Follow-up (2026-12-13): after this page was written the maintainer approved the pending fix. `help.defaultVariables` is applied in [the follow-up page](ui-copy-coverage-b2.md). The row below is the state of this page when it was written.

| Key | Locale | Reason |
|---|---|---|
| `help.defaultVariables` | es | Outside this round: help.* is class E7. The key entered E4 only because defaultVariables contains "aria". Proposed for the E7 pass: es term consistency (template -> plantilla del prompt); the propose... |

## No call site

Not edited (MC-5632); candidates for the dead-key ticket #1048. Rechecked by hand against the aliasing patterns that make a tracer miss a key.

- `setup.welcome`

## Scope note

Help text (`help.*`, class E7) is not in this round. One help key entered this slice by its name alone: `help.defaultVariables` matched the accessibility pattern through the letters "aria" in "defaultVariables". Its single proposed edit (es, "template" to "plantilla del prompt") was not applied and is listed under Needs review for the E7 pass.

## Process disclosure

- The proposal, review and arbitration agents ran as subagents of a Workflow run, not as Agent-tool dispatches, so none of them was registered with the workflow controller individually. The deterministic applier, the diff check and the test runs were scripts, not agents. The independent Gate 2 review of this PR was a registered dispatch.
- Measured subagent token use for the whole round to date (all classes, reported once per PR, not split by class): E4+E5 pilot 28 agents, 1.77M; E3 first pass 140 agents, 11.28M; E2 first pass 142 agents, 11.30M; English-defect proposals 77 agents, 3.49M; follow-up pass 105 agents, 5.47M; a targeted re-judge of 77 refusal pairs that the first passes had marked as having no call site 9 agents, 0.44M. Total 501 agents, 33.75M subagent tokens. Gate 2 reviewers were registered dispatches and are not in that total; their token use is stated in the PR description. The orchestrating session's own usage is not included.
- Register counts are a heuristic word-marker scan, not a reading of every string: counted per line of each file at base 54f1d03e6, `de.ts` has 636 lines with only Sie markers (Sie, Ihr and its forms), 93 with only du markers (du, dein and its forms, dich, dir) and 8 with both; `cn.ts` has 229 lines containing 您 and 112 containing 你; `zh-Hant.ts` has 241 containing 您 and 82 containing 你. The maintainer approved converting six German du strings (chatShellFlipRefusedDraft, backupPresetLocksConfirm, iris.assistantCloseDiscardConfirm, iris.assistantResetConfirm, onboarding.hideUnusedHintStories, onboarding.hideUnusedHintTools), spread over the three PRs of this round; this page's "Register edits" table lists what this PR changed. The other du strings stay. Chinese 您/你 was changed only where the same flow already used one form (the edits are listed under Register edits); all other differences stay, for a dedicated ticket. Punctuation fixes (full-width colon and similar) were made in strings that were edited for another reason, or that a reviewer flagged for the punctuation alone; other strings may still carry half-width punctuation.
- A string whose English changed (maintainer-approved) was rewritten in all seven locales against the new English, in the file's majority register.


## Not covered

Classes E6 (settings and labels) and E7 (help) are not part of this round. Device rendering, long-label layout, TalkBack and native-speaker naturalness remain unverified.
