# MC entries, #1995 multilingual UI-copy audit, 2026-12-13 (block 11530..11539)

Source: the maintainer's brief for the #1995 ticket session (2026-12-13) and their same-day edits to the ui-copy skill, the translator agent and `.claude/rules/translations.md`.

### MC-11530 — #1995: the translator may also correct Korean (and en) wording under the same scope as the other locales, 2026-12-13

The maintainer clarified on 2026-12-13 that they may also correct mistranslations, so `ko.ts` is edited by the translator under the MC-058 scope like the six other translations. No Korean-only permission, proposal list or review step is required. Existing maintainer edits are preserved and conflicts are flagged. This supersedes the Korean-only restriction in MC-5574 and the November audit; the rest of the writing guidance stands. Recorded here because Gate 2 (F2) found no entry for it; the text in `docs/workflow/ui-copy.md#korean-ownership` carries the same wording. Confidence: high (maintainer instruction, as relayed in the ticket brief and the maintainer's own edits to the governance files).

### MC-11531 — #1995: batch 0 = the maintainer's existing langaudit working diff, 2026-12-13

PR 0 carries the 22 tracked files and the three audit documents as the maintainer left them, plus one Gate 2 fix (`studioRefusalPrecondition` keeps its cause in all 8 locales). Native-speaker and device verification are not claimed; the audit documents record them as unverified. Later audit items go in separate PRs that say `Refs #1995` until the issue is complete.

### MC-11534 — #1995: first-run language detection maps a Chinese browser by script or region, 2026-12-13

Asked the maintainer (AskUserQuestion, recommended option chosen): Welcome's `detectLanguage` kept only the primary subtag, so any Chinese browser (zh-CN, zh-TW, zh-Hans, zh-Hant) matched nothing and showed English, and a test pinned zh-TW to English. Now a bare zh, zh-CN, zh-SG and zh-Hans pick Simplified (`cn`); zh-TW, zh-HK, zh-MO and zh-Hant pick Traditional (`zh-Hant`); an explicit script subtag wins over the region (zh-Hans-TW is Simplified). A detected Chinese language is written at mount like any other supported language. Confidence: high (maintainer answer).
