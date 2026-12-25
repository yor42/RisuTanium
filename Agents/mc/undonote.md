# undonote (#2888) decisions

Block MC-16310..16319, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16310 — "Undo this reply" asks first when older changes of the reply are no longer kept, and the result repeats it, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2888. Offered "Ask first, and in result (Recommended)", "Only in the result" and "Beside the button, and in result", the maintainer chose the first: only when the app knows that earlier changes of the reply left the Undo history, the click opens a small panel with the notice, a button that undoes the rest and Cancel, and nothing is restored before the confirmation. The preview named the button "Undo the rest". The result repeats the notice. Every other reply keeps the immediate Undo. This builds the part MC-16205 deferred. After the second Gate 1 rejection the maintainer was offered "Keep asking first (Recommended)" and "Notice only in the result" and kept this ruling; the question stated that "Undo the rest" checks the files again and shows the usual changed-files choice if one changed meanwhile.

### MC-16311 — The words of that notice, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2888. Offered three wordings, the maintainer chose the one with the effect on files: "Older changes of this reply are no longer kept, so they can't be undone. Some files may not return to how they were before the reply." The question stated that it appears only when the app knows that earlier changes of the reply were removed. The 7 other languages are translated from it.

### MC-16312 — New Undo journal entries may carry a longer id that names the reply's previous change, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2888, on the persisted format. Offered "Yes, longer ids (Recommended)" and "New format version", the maintainer chose the first. The question stated the consequences: 0.1.3, 0.1.4 and old tabs read and keep such ids without the notice, no migration is needed, and the app stays silent about changes those versions recorded. A new version number would turn Undo off in them.

### MC-16313 — For a scheduled run the notice says "run" instead of "reply", 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2888, extends MC-16311. Offered "Yes, say "run" there (Recommended)" and "Same text everywhere", the maintainer chose the first, for the two places that offer the Undo of a scheduled run (the held-runs dialog and the assistant's change list): "Older changes of this run are no longer kept, so they can't be undone. Some files may not return to how they were before the run."

### MC-16314 — An assistant's change list keeps "Undo this reply" for a reply with one change left when older changes are known to be gone, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion), #2888. Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the second: in "Recent folder changes" such a reply or scheduled run keeps its own Undo button even with one change left, and that button asks first as in the chat (MC-16310). The single change keeps its own "Undo". Any other reply with one change stays a single row.

### MC-16315 — "A scheduled run stopped after changing N files" says "at least N" when older changes are known to be gone, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion), #2888. Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the second: the count holds only changes still in the Undo history, so for a run that lost its first changes the message says at least that many files. New text in English and 7 locales.

### MC-16316 — The notice may rarely appear although nothing still wanted undone is missing: accepted, 2026-12-25
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option each time), #2888, asked twice. The first question ("Accept it (Recommended)", "Fix the main case") wrongly said that the main case needs a Node server. The Gate 1 review found that, and the maintainer confirmed the answer on the corrected facts ("Still accept it (Recommended)", "Reduce the cases"). Cases: a change and its Undo both leave the history before the reply's later changes do, because the Undo was made while the reply was still being written (another tab or a scheduled run on a Node server) or because an open Undo panel kept the later changes (every platform); an Undo that had nothing to write; a change whose outcome stayed unknown until a restart; a change that the app could not confirm before it closed and that was then put back by hand. The person sees one unneeded confirmation; everything that is kept can still be undone. The PR names the cases as a known limitation.

### MC-16317 — An open changed-files panel can cost another reply its Undo copies: not in this ticket, 2026-12-25
Kind: scope cut
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2888. Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the first. Deferred: while the panel "Files changed after the AI's edit" stays open on a full history, it protects its reply's copies, so changes another reply makes meanwhile can lose their Undo. This was so before #2888; the older-changes notice does not protect anything. Follow-up issue: #2951.
