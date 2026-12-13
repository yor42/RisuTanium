### MC-11640 — #1995: 16 English confirmation and destructive-action strings change after approval, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the copyinv session; answer "All 16 proposals"). Date: 2026-12-13. Related: MC-11620 (scope and rules of the round, in `Agents/mc/copyinv-e45.md`), `#1995`.

**Ruling.** The 16 English strings of class E3 (confirmation and destructive-action text) that the session proposed to change are approved and change in `en.ts`; the seven locales are rewritten against the new English. The list, with each defect claim and the new English, is in `docs/workflow/ui-copy-coverage-e3.md`. English claims raised after that batch (for example that `utility.history.deleteConfirm` and `deleteAllConfirm` presume an older backup exists) are not changed: they are listed there as needs-review and wait for the maintainer.
