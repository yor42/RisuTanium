STATUS: DONE. 10 items to ask the maintainer (6 are the plan's Q1 to Q6, corrected; 4 are missing from the plan).

# Grill of plan-r1 (#2951 + #2938), base 5d45c6e31

## Summary
- No wiki or server readme promise becomes false.
- One plan text is false in a reachable state: `changes-gone` when a copy only failed to read (A4). Traced in source, not run.
- The proposed `unverifiable` text says "Choose it again" in a case where nothing was chosen (A7).
- Q2 misses an option and overstates "press Undo again" (A2).

## Ask the maintainer

**A1. (Q1) May newer changes push a waiting panel's changes out of the history?**
- State: the panel "Files changed after the AI's edit" is open on a full history. Other work makes changes.
- Sees: today the answer works and the other work loses Undo. With the plan the answer is refused. The panel gives no sign before the press; its buttons stay enabled. The matching rows in Recent folder changes can disappear.
- Options: (a) the panel reserves nothing; (b) keep them and go over the limits.
- Recommend: (a). State in the question that "Restore anyway" can then be refused, which cannot happen on one page today.
- Source: `pin`, `protectedNow`, `capsLink` in `folderUndo.ts`; `FolderUndoPanel.svelte` `blocked`; MC-16317 is a scope cut.

**A2. (Q2) What happens when the answer comes too late?**
- State: the answer arrives and some or all of its changes are gone.
- Sees: with (a), a refusal line and the panel closes. If some changes remain, their Undo buttons stay; "Undo this reply" then usually shows the older-changes notice with "Undo the rest". If none remain, or it was a single change, the button is gone and there is nothing to press. The plan's "presses Undo again for what is left" leaves this out.
- Options: (a) restore nothing, say so; (b) run the check again and show a new panel; (c) missing from the plan: go straight to the existing older-changes notice with "Undo the rest" when something is left, else the refusal.
- Recommend: (a). It is the smallest, and the existing notice already asks on the next press.
- Source: `ToolStepList.svelte` `stepUndo` (button needs a listed, undoable entry); `folderUndoRun.svelte.ts` `start` (`older-gone`); MC-16310. MC-12065 is about module apply Undo, so it is a precedent only.

**A3. (new) The lost change is one the answer would not have restored.**
- State: the reply changed A, B and C. The panel lists A as a changed file. A's entry is evicted. The person presses "Skip changed files". The same applies to a step with no copy.
- Sees: with the plan, nothing is restored, although B and C are still kept.
- Options: (a) refuse the whole answer; (b) restore what is still kept and name what is not.
- Recommend: (a). The answer then never does something the panel did not show. The next press offers the rest (A2).
- Source: plan Stage 1 step 3 ("every step of the ticket's scope").

**A4. (new) The change is still kept but its copy cannot be read at the answer.**
- State: a brief read failure (for example the Node server connection) or a damaged copy.
- Sees: with plan step 4, "Changes this Undo needs are no longer kept." That is not known and may be false. Today the file is skipped with "undo copy can't be read" and the other files are restored.
- Options: (a) refuse with the existing "Nothing was restored.", true in every state, so a retry can work; (b) keep today's behaviour when the entry is still listed, and use `changes-gone` only when the entry is gone or its copy was removed; (c) keep the plan and widen the words to "no longer kept or can't be read".
- Recommend: (a). The absent copy and the failed read look the same today, so (b) needs more engine work.
- Source: `verifiedBlob` catches every error and returns null (`folderUndo.ts`, around line 800); `executeTicket` uses `readBlobs`. A failed index read is already "Nothing was restored." (`readIndex`).

**A5. (Q3) The words.**
- Sees: one line under the list, for a reply, a run or one change.
- Options: (a) "Nothing was restored. Changes this Undo needs are no longer kept."; (b) "Nothing was restored."
- Recommend: (a), only if A4 keeps read failures out of it. It matches "no longer kept" in `folderUndoOlderGone`. Add no remedy sentence: "press Undo again" is false when nothing is left.
- Source: `en.ts` `utility.workspaces.folderUndoOlderGone`, `folderUndoNothingRestored`; ui-copy "Give a cause only if the app knows it".

**A6. (Q4) Phone text for `io`.**
- State: the person presses "Choose folder" and the pick fails, before or after choosing.
- Options: (a) "Couldn't link a folder. Try again."; (b) "Couldn't open the folder picker. Try again."
- Recommend: (a). (b) is false after a folder was chosen. Note: if the saved folder list keeps failing to read, "Try again" keeps failing, as it does today.
- Source: plan table; `androidPickRefusal` in `folderShare.ts`; #2938.

**A7. (Q5) Phone text when access was not given.**
- State: the pick returns without read and write access, taking the permanent access fails, or (rare) a security error comes from opening the picker or listing granted folders, where no folder was chosen.
- Options: (a) plan: "Couldn't get read and write access to the folder. Choose it again or choose a different folder."; (b) "Couldn't get read and write access. Try again or choose a different folder."; (c) "This folder can't be used."
- Recommend: (b). (a) says "it" in a state with no folder. (c) drops the cause and the retry.
- Source: `SafTreePlugin.pick` rejects with `kindFor(error)` (`SecurityException` gives `security`); `tree_err_code` maps `Denied` to `Unverifiable`. The `take` and listing paths are inherited from the plan, not reopened.

**A8. (Q6) The model's words for the folder.**
- Sees: only the model; the tool text.
- Options: (a) "the real folder you work in"; (b) "the real folder on this device" (#2938's own suggestion).
- Recommend: (a). (b) is wrong for a Node server folder. "real" still separates it from the workspace file tools.
- Source: plan Stage 3 (`advertisedFor`, not reopened); #2938.

**A9. (new, scope) A running Undo can itself remove other changes' history.**
- State: full history, a reply Undo of many files. Or two panels are open and the person answers one.
- Sees: other replies lose their Undo with no message. The second panel's answer is then refused, caused only by using Undo.
- Options: (a) not in this ticket, build later (follow-up issue); (b) include in this PR; (c) never / not wanted.
- Recommend: (a), recorded as `Kind: scope cut`. The plan lists this as a leftover but does not ask it, and does not name the two-panel case.
- Source: plan "Open items"; requirement 5; MC-14060.

**A10. (new, small) Should an open panel react when its changes are lost?**
- Sees: a panel that looks answerable and is not.
- Options: (a) no, the person learns on the press; (b) the panel closes or shows the line on its own.
- Recommend: (a). (b) needs a watcher and can remove a panel while it is being read. It may be folded into the A1 question.

## Already settled (do not ask)
- Panel buttons are off while a reply runs in the same workspace or a grant's subject runs; Cancel and Close stay on: MC-9573, MC-13512.
- Choices and results stay in the inline panel: MC-9572.
- A reply known to have lost older changes asks "Undo the rest" first; words and the "run" variant: MC-16310, MC-16311, MC-16313. The assistant list keeps the reply button for one remaining change: MC-16314.
- Unknown-outcome (`pending`) entries are not evicted: MC-15032.
- Node limits are 50 changes, 50 MiB, 30 days per assistant workspace: MC-16150.
- MC-16317 does not bind this ticket (scope cut).
- Consent, folder or workspace removed while the panel waits: the existing refusal texts come first. No new text needed.
- History unreadable or newer at the answer: "Nothing was restored." is the existing behaviour.
- Keys changed or added need the 7 locales by the translator: MC-058.

## Editorial for the plan
- "Approach" and Q2: say what remains pressable after the refusal (A2), including none.
- "Cost of A": today's one-page guarantee that an open panel's answer works is removed; also another panel's Undo can trigger the loss (A9).
- Stage 1 step 4: say what a failed read means (A4). Add a test row for it.
- Scheduled runs dialog: when the whole run is gone, the row shows "Undo is no longer available." together with the refusal line, and the row stays until the dialog closes (`settleHeldRun`, `closeHeldRuns`). Both are true. A surface test would pin it.
- The older-changes sentence shown above the buttons is dropped from a refused answer (`executeLines` ignores `notice` on a refusal). This is right; note it.
- PR body: MC-16316's "open Undo panel" cause ends, as the plan says.
- Wiki and readme: `Hybrid-Folder-Tools.md` "at most 50 changes and 50 MiB", its Undo bullets, and `server/node/readme.md` "Undo history" stay true. Neither quotes the changed texts (grep over `docs/wiki`, `server`, `README.md`: no match for the old strings). No wiki edit needed.
- Q4 style only: the neighbour string says "the folder link"; "Couldn't link a folder" is consistent enough.
- Stage 4 "follow-up issue if it can't land here" is a lane matter; if it is deferred, record it as a scope cut.

## Limits
- Read-only. Nothing run except greps, file reads and two `gh issue view` calls. The loss figures and prototype results are the plan's.
- Not reopened: `advertisedFor`, `refuse.rs`, `authority.rs`, the locales.
