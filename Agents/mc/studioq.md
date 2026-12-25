# #2910 and #2864 Studio onboarding editor rulings

Block MC-16330..16339. Raised in the batch of #2910 (typing lag) and #2864 (removed questions in Recently Deleted, the deferred part of MC-16051). Asked through AskUserQuestion on 2026-12-25, before the plan.

### MC-16330 — Removed onboarding questions are listed in Recently Deleted from the saved history steps
Kind: product ruling
Recorded 2026-12-25. The released readers of 0.1.3 (`e69ebe03e`) and 0.1.4 (`5c72b686f`) were run on a stored history that holds an unknown kind of deleted item: both refuse the whole record, show no history for that character, set the old bytes aside and never show them again. The maintainer chose "Build from saved steps": the list is computed from the removal steps already stored, and nothing new is saved. Accepted limit: a removed question leaves the list when its removal step leaves the history (100 newer steps, or a trim for size), while other deleted items can stay longer. Rejected: saving a new kind of deleted item.

### MC-16331 — Removed answer options are listed in Deleted items too
Kind: product ruling
Recorded 2026-12-25. Asked after the grilling step. The maintainer chose "Include in this PR": an answer option removed from an onboarding question in Studio is listed in Studio History's "Deleted items" with its own Restore, like a removed question (MC-16330 applies: built from the saved steps, nothing new saved). Rejected: a follow-up issue, and leaving options to Undo only.

### MC-16332 — Onboarding questions without an id of their own are listed and matched by content
Kind: product ruling
Recorded 2026-12-25. Studio and the classic editor always create an id; an imported card may hold a question without one, or two with the same id. The maintainer chose to list them and accept the limits: a question that is restored and then edited appears in the list again, and of two identical ones only one is listed. Rejected: not listing them, and matching the other deleted items exactly.

### MC-16333 — A removed question is shown by its number and title
Kind: product ruling
Recorded 2026-12-25. The row reads "Question 2: <title>". Without a title it shows the description, then the variable name, then only "Question 2". The number is the place in the form at removal. Rejected: number and title without a fallback, and a title without the number.

### MC-16334 — Removed options of a question without an id of its own are not listed
Kind: product ruling
Recorded 2026-12-25, after Gate 1 round 1 of the plan reproduced a removed option being restored into another question that shares the id. For a question whose id is shared or missing, a removed answer option comes back through Undo only. Its removed questions stay listed (MC-16332). Narrows MC-16331. Rejected: listing such options only when a stricter check over the history is certain.
Correction to MC-16332: a card import gives a question without an id a new one and keeps repeated ids (`normalizeOnboarding`), so a repeated id is the case an imported card can bring. The maintainer was told this with the question.

### MC-16335 — A restored answer option stays off the list after it is renamed
Kind: product ruling
Recorded 2026-12-25. Options have no id. The maintainer chose "No, it counts as restored": a restored option does not return to Deleted items because it was edited; it returns when the restore is undone. It is read from the restore step already saved, so nothing new is stored. Rejected: listing it again.

### MC-16336 — A removed option's row names its question and itself, in the form's own word
Kind: product ruling
Recorded 2026-12-25. The row reads "Question 2: <title> · Option 3: <label>". It uses a new text in all languages, so Korean says "선택지" as the onboarding form does. Rejected: reusing the existing "옵션 3".

### MC-16337 — The typing-lag fix and the deleted-items work are two PRs
Kind: scope cut
Recorded 2026-12-25. Gate 1 found nothing against the #2910 part and sent the #2864 part back. The maintainer chose "Split into two PRs": #2910 is built, measured and submitted first. Deferred: Deleted items for onboarding questions and options, tracked in #2864, as the next PR of this session.

### MC-16338 — A removed option's row shows its question's current number
Kind: product ruling
Recorded 2026-12-25; asked again the same day with a consequence the first question left out, and confirmed. When the question was moved after the option was removed, the row shows the question's present number and title, because that is where the option goes back. The option's own number stays its place at removal. Accepted consequence: a removed question's row keeps its number at removal (MC-16333), so two rows can show the same number for different questions. Completes MC-16336. Rejected: the question's number at removal.

### MC-16339 — After a restore line, a removed item may have no row
Kind: product ruling
Recorded 2026-12-25; the first question described the limit too narrowly, so it was asked again after Gate 1 round 2 and confirmed. It needs the restore point's onboarding line, used after undoing steps from an earlier visit. A removed option may then have no row when History cannot find the state the visit began with. If the removal itself had been undone, the line takes the option or question out again without a row, and undoing the line puts it back in the form. Undo works in both cases. The maintainer chose "Accept and document it": the PR for #2864 names the limit. Rejected: a further rule for restore lines.
