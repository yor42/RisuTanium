# Sizing of #3006: conflict questions wait for the running reply

Base `7536d02ab`. Tier 2, critical contract: the store2 save loop and the merge between pages (persisted read and write, commit order). `ff/` = `src/ts/storage/store2/fastForward/`. Read by the orchestrator from today's code; the designer re-checks what the plan rests on.

## Trigger
Two pages on one Node server change the same record. The page that saves second gets a `conflict` from `prepareFastForward`, `saveLoop.ts` parks it as `same-record`, and `utilityCannotSave()` answers `parked`. The tool gate of a running Utility or Hybrid reply (`utilityConversation.svelte.ts`, `dispatchGate`) then stops it with `failureCannotSave`. Workspace rows already wait (#2939): `workspaceAsked` sets `waits.replies` in `ff/prepare.ts`, and `waitBlocked` in `ff/index.ts` blocks on it.

## Settled
1. **Replies that count:** what `replyRunningHere` already answers: Utility, Hybrid and scheduled runs in any conversation, and a send being prepared. A stopped run does not count (A1 of #2939).
2. **Chat screen:** `src/ts/process/index.svelte.ts` never reads the park. The readers of `isSaveLoopParked` are Utility/Hybrid, scheduled runs, Iris import, restore and GC. A chat reply is not stopped, so a question does not wait for it. Its existing `d1`/`chars`/`chats` waits stay as they are.
3. **Sign:** MC-16840. A new line, at once, when a question waits; it covers workspace questions too. Waits without a question keep `peerWaitingSend` and its 30 seconds. One new string in 8 locales (`ui-copy` skill; the translator writes the 7 others).
4. **The alternative** (a parked page keeps its reply alive) is not chosen.

## Data at risk during the wait
| | Today | With the wait |
|---|---|---|
| Edits after the peer's commit | unsaved until the dialog is answered | unsaved until the reply ends and the dialog is answered |
| The reply | stopped at its next tool step, unsaved until the answer | finishes, unsaved until the answer |
| Sign | the dialog, at once | the new line, at once (MC-16840) |
| Close | the web build always asks before a close or reload (`preload.ts`), without naming unsaved data | the same |

A crash loses what the tab has not saved in both cases; the window grows by the rest of the reply. There is no cap (MC-16541).

## Hidden tab
`hiddenHeldAdmits()` exists for the hold of a module question, but the three loop gates that use it test only `deferral !== null`. A hidden page whose encoding carries its modules therefore repeats the pass over a fast-forward deferral too. Each pass returns `deferred` again with its own `settledWhen` chain, one timer a second, and none ends before the reply does. This change makes it more common. A lead, not a decision: a fast-forward deferral cannot save anything while it stands, so the hidden page could be admitted only over a module hold. To check: which hold stands when both exist, and whether a hidden page then loses a save it makes today.

## Left to the plan
- R14 of #2939: a send that starts between the decision and the park is still stopped. Close it only if it is small.
- Parks that ask nothing (chat drafts changed in both tabs, `membership:*`, a page that cannot ask) still stop a reply. They are not questions.
- RW7 of `workspaceReplyWait.test.ts` pins today's behaviour for a character and changes on purpose.

## Overlap
#2961 part 2 (`rerollmem2`) edits `codec/**`, `leafFallback.ts`, `saveEncoder.ts` and `ffMergeOracle.test.ts`; #2824 edits `ffPrepare.test.ts`; #2998 and #2999 edit `utilityConversation.svelte.ts`; #2999 and #2824 edit the locale files. None edits `ff/**` or `saveLoop.ts`. The plan leaves `utilityConversation.svelte.ts` alone.

One stage, one PR.
