# #1995 stage handoff, PR 0 (2026-12-13)

Base: `claude/langaudit` on 8acea431a. Scope: the maintainer's uncommitted audit diff (en + 7 locales, BotSettings label keys, tests, skill/agent/rule/docs, three audit docs) plus the Gate 2 F1 fix.
Evidence: targeted vitest 897/897 in 43 files; `svelte-check` 0 errors, 9 warnings (12 GiB heap, run directly because `node_modules` is a junction); Gate 2 (native Sonnet adversarial reviewer): [REJECT] on F1 only, fixed, re-check pending in the PR.
Unresolved (EDITORIAL, known limitations): F3 Ooba parameter labels stay hard-coded English on the classic page; F4 de Sie/du mix (open cross-screen check); F5 minor precision losses listed in the Gate 2 report. Native-speaker and device checks: unverified.
Next stages (each its own PR, started after the maintainer is asked): (a) repeated-wording group per `docs/workflow/ui-copy-handoff.md` item 1; (b) remaining inventory; (c) the 17 open-question paths; (d) cross-screen checks without a device (first-run Chinese script detection is a contract question: ask first).
