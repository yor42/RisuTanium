### MC-11620 — #1995: the remaining copy audit covers classes E2 to E5 in seven locales, English only after approval, 2026-12-13

- Tag: maintainer scope decision (session brief, 2026-12-13). Date: 2026-12-13. Related: `#1995`, `#1998`, `#2003`, MC-058, MC-5630 to MC-5633.

**Ruling.** This round covers class E2 (other error and refusal keys), E3 (confirmation and destructive text), E4 (accessibility and tooltips) and E5 (onboarding and first run), for ko, ja, cn, zh-Hant, de, es and vi in the same pass. Class E6 (settings and labels) and E7 (help) are not part of it; ask before starting them. `en.ts` is not edited on the session's own judgment: English defects are batched per class and put to the maintainer first. The MB versus MiB wording and the `pickedAssetLimit` strings belong to `#2003` and stay untouched. Only the maintainer reviews Korean; the other six locales are recorded as not native-reviewed and no merge waits for that review. Native or device verification is never claimed. One PR per class (E4 and E5 share one), each with a per-key report, `Refs #1995` and no closing keyword.

### MC-11621 — #1995: `onboarding.hideUnusedToolsLater` loses its false first sentence, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the copyinv session; answer "Yes, change it (Recommended)"). Date: 2026-12-13. Related: MC-11620.

**Ruling.** The English "Home keeps showing Roleplay. Open Utility from its row on Home." becomes "Open Utility from its row on Home.", because ticking the box does not keep Roleplay on Home. All seven locales follow the new English. The other English claims raised for this class (`onboarding.allSet`, `onboarding.geminiDesc`, `onboarding.hideUnusedReview`, `onboarding.welcomeLead` and others) were reviewed and stay as they are; the reasons are in `docs/workflow/ui-copy-coverage-e45.md`.

### MC-11622 — #1995: six German du strings become Sie, ten stay, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the copyinv session; answer "Convert the 6 now, leave the 10 (Recommended)"). Date: 2026-12-13. Related: MC-11620.

**Ruling.** The German file is mostly formal (heuristic word-marker count over `de.ts`: 625 strings with Sie markers, 93 with du markers, 8 with both). Six du strings whose neighbours in the same dialog use Sie are converted: `chatShellFlipRefusedDraft`, `backupPresetLocksConfirm`, `iris.assistantCloseDiscardConfirm`, `iris.assistantResetConfirm`, `onboarding.hideUnusedHintStories` and `onboarding.hideUnusedHintTools`. The other ten du strings stay for a dedicated ticket. A string that is rewritten anyway because its English changed is written in Sie. The maintainer was told the count before the change (rule 4 of the brief); the Chinese 您/你 split was not part of this ruling.
