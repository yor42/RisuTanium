# #2850 Studio undo for onboarding edits rulings

Block MC-16050..16059. Raised in #2850 (follow-up of #2840, MC-15984). Asked through AskUserQuestion on 2026-12-24, after the sizing and grilling reports and before the plan.

### MC-16050 — A Studio onboarding undo is refused only when the same onboarding field changed meanwhile
Kind: product ruling
Recorded 2026-12-24. Studio undo refuses a step whose live value no longer matches, and the refused step blocks older undo. The maintainer chose "Only same field": a history step records only the top-level onboarding fields the edit changed (title, HTML, mode and so on), so a change made in the classic panel to another field does not block undo. All questions together count as one field. Rejected: separating each question, and one whole-object step for any onboarding change (the lore settings record), where every step stores all the HTML twice.

### MC-16051 — Removed onboarding questions are not listed in Recently Deleted in #2850
Kind: scope cut
Recorded 2026-12-24. The maintainer chose "Not in this ticket, build later": a question or option removed in the Studio editor comes back through Undo and Redo only. Deferred: a Recently Deleted entry that restores a removed question on its own, tracked in #2864.

### MC-16052 — An onboarding edit too large for Studio history behaves like the other Studio fields
Kind: product ruling
Recorded 2026-12-24. When one edit alone passes a character's 2 MiB share of the history store, the edit applies, the stored history loses that step and everything older, and the existing "oldest history was trimmed" banner shows (the MC-4690 consequence). The maintainer chose "Same as other fields". The question said that the design keeps ordinary HTML edits small, so that this happens only on very large replacements. Rejected: a confirmation before applying, and applying the edit without a history step.
