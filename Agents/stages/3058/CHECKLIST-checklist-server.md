# Checklist on the server: wins over PLAN-checklist-server.md

From Gate 1 round 1 (`g1-checklist-server.md`, [EDITORIAL]). Path keys as in the plan.

1. **Order of the import (E2).** Ask for the reply first, but judge a deleted chat before that answer is used. Deleted chat: proven current tree, not `blocked`, then remove, with no wait for a save, as for summaries. Every other removal waits for the confirmed save.
2. **A removal that did not succeed counts as "stays".** Any answer of `outboxConsume` other than `removed` or `absent` holds the later lists of that chat in this pass.
3. **I3 gets a third case:** two overlapping passes on one page store the list once and show no warning; in a conflict they show one.
4. **`N/readme.md` (E4):** the sentence "A server older than this version keeps a summary it cannot read" names checklists too.
5. **App row 2 (E3):** the scheduled run's request must have gone out before the typed reply sends X. The fake model holds the typed reply's first answer until then.
6. **New text for `scheduledRuns.toolBlockedReason['checklist-changed']`:** "the checklist changed after the run started, so the run's version wasn't saved". English by the coder, the 7 other languages by the translator afterwards.

Known limitations added for the PR body:
- Two visible pages that import the same reply at almost the same moment can end in the existing question "both changed this chat" (E1). Nothing is lost.
- A list that stays while its reply is already in the chat is not in the export's count (E4). It comes in later.
- A checklist call refused after an earlier one was accepted reads as `ran` once the list is stored.
