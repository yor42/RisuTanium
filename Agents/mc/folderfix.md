# folderfix (#2951, #2938) decisions

Block MC-16630..16639, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-16630 — A waiting changed-files panel reserves nothing: the oldest changes leave a full Undo history first, even if they are in the panel, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2951. Offered "Oldest, even if in panel (Recommended)" and "None, go over the limit", the maintainer chose the first. The question stated that the answer in the panel can then be refused, that the panel gives no sign of this before the press, and that the other option lets the history grow past its limits while a panel is open.

### MC-16631 — An answer that comes too late restores nothing and says so, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2951. When changes the panel's Undo needs have left the history, no file changes, even if other files in the panel could still be restored. Changes that are left keep their Undo buttons. Offered "Restore nothing, say so (Recommended)", "Offer the rest right away" and "Restore what is still kept", the maintainer chose the first.

### MC-16632 — The words of that refusal, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2951: "Nothing was restored. Changes this Undo needs are no longer kept." Offered besides it: "Nothing was restored." alone. The 7 other languages are translated from it.

### MC-16633 — An Undo's own entries can push other replies' changes out of a full history: not in this ticket, 2026-12-26
Kind: scope cut
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2951. Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the first. Deferred: a rule for what may go when an Undo needs room. Follow-up issue: #2983.

### MC-16634 — The Android message for a folder that could not be linked, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2938: "Couldn't link a folder. Try again." It replaces "Couldn't read saved folders. Try again." for the pick code `io`, which has several causes the app can't tell apart. Offered besides it: "Couldn't open the folder picker. Try again."

### MC-16635 — The Android message when read and write access was not given, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2938: "Couldn't get read and write access. Try again or choose a different folder." It replaces the network-folder message on Android only. Offered besides it: "This folder can't be used."

### MC-16636 — "Undo this reply" leaves a file alone when one of the reply's changes to it can't be restored, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion), #2951. Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the second. The case in the question: a reply edited a file twice, the person changed it afterwards, and the first edit's Undo copy is damaged or can't be read. "Restore anyway" then wrote the version between the two edits and said "Restored 1 of 1 file."; "Skip changed files" could do the same for a file the person did not change. The question stated that this part needs its own plan and another Gate 1 round.
- Server part, same day (AskUserQuestion): the same loss on a Node server whose workspace folder is on a disk that ignores letter case (for example WSL with a folder on `C:`) is fixed in this PR too, in the server's name check (`server/node/workspaceFs.cjs`). It is older than #2951 and was found in Gate 1 round 3 (F2). Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the second.

### MC-16637 — The reasons shown for a file that a reply Undo leaves alone, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2951: "skipped, because a related change was skipped". It replaces "skipped, because a later change to this file was skipped" everywhere. Offered besides it: "skipped, because another change to this file was skipped", which is wrong for the other file of a move.
- Second row text, same day (AskUserQuestion, recommended option): "no usable undo copy" replaces "undo copy can't be read" everywhere, also in the lists of recent folder changes. One text covers a damaged copy and a copy that was never kept (a file over 5 MiB). Offered besides it: a separate text for a copy that was never kept, and keeping today's text.

### MC-16638 — "Restore anyway" is not offered when no changed file can be restored; "Skip changed files" stays when another file can, 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2951. Offered "Skip and Cancel (Recommended)" and "Only Close", the maintainer chose the first. It matches MC-8008 item 6.

### MC-16639 — A reply Undo that nobody's edit blocks, but with a file that can't be restored, offers "Undo the rest", 2026-12-26
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, two questions), #2951. The person changed none of the files, one of them can't be restored, and today the panel offers only Close. Offered "Not in this ticket, build later (Recommended)", "Include in this PR" and "Never / not wanted", the maintainer chose the second. The panel's title is "Some files can't be restored" (recommended option; besides it: no title). It lists the files with their reasons and offers "Undo the rest" (the existing text) and "Cancel".
