### MC-7030 — #1244, 2026-12-03: switching the assistant personality leaves an existing conversation as saved

Maintainer, 2026-12-03, via lane A (AskUserQuestion in the #1244 session). When the assistant personality (Iris or plain assistant) is switched while a conversation already exists, the saved lines stay exactly as stored: no note line, no reset prompt, no rewrite of the stored speaker (which stays `Iris`, MC-6960). A bucket that holds only the unsaved intro shows the intro of the mode in force when it is opened; the intro is saved with the first send and keeps its voice after that. New replies use the mode captured when the message is sent. Lines in Iris's voice are still sent to a plain-mode model as earlier assistant turns (accepted).

### MC-7031 — #1244, 2026-12-03: plain mode is neutral in every string the user sees in the sheet and the card

Maintainer, 2026-12-03, via lane A (AskUserQuestion in the #1244 session), widening ruling 1 of the issue. Beyond the header, intro line, handle tooltip and card title, the plain assistant also has neutral variants of the typing line, both reset confirmations, the "could not read this conversation" banner, the "could not save" alert and the card's "changed after the assistant suggested this" message (the neutral name is "Assistant"). The settings rows, the data-management and backup copy, the delete-all confirmation and the privacy hint keep the feature name Iris. Model-visible text (tool names, tool errors, skill files) stays shared and unchanged.

### MC-7032 — #1244, 2026-12-03: the plain assistant answers in the language the user writes in

Session decision (not a fork: it matches the existing Iris response guideline "Answer in the language the user writes in", repeated verbatim in the plain persona block and pinned by a test), not the app language. The persona changes only the voice block of the system prompt and the displayed labels; the rules block from `<Situation>` on is byte-identical in both modes and the Iris-mode prompt is byte-identical to the previous build (golden hash test).
