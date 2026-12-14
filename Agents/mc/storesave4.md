### MC-12010 — #2072: an unchanged tainted pass keeps the bases its own whole encode re-proved (amends MC-9270), 2026-12-14

- Tag: maintainer decision (AskUserQuestion in the storesave4 session). Date: 2026-12-14. Related: #2072, MC-9270, MC-11861; plan `%TEMP%\risu-b715\storesave5\plan.md`, Gate 1 advisor amendment A3 (`g1-adv.md`).

**Ruling.** Ship the #2072 re-mint and amend MC-9270. The sentence "a list, root or fallback mark clears every basis" becomes: such a mark clears every basis, except that when the tainted pass writes nothing, a character keeps its view basis if it held one before that pass and the pass encoded it whole and found it equal to the acknowledged entry. No new loss case: a hook-invisible change in that character would make the pass write. The rejected option kept the sentence literal and closed #2072 as won't-fix, leaving every resident encoded whole on its next visit after an unchanged tainted pass.
