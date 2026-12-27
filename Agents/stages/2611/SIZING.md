# #2611 + #2570: sizing packet

Base: main 160e51bcb. Method: reading, nothing executed. READ = opened at this commit; INV = `INVESTIGATION-2570.md`; INFERRED = reasoned.
SC = `src/ts/process/utility/schedules`. Tier 2: outbox record, saved turn, and for #2570 who may read or write what.

## Part 1, #2611: tool steps on an imported reply

1. READ. A saved assistant turn already has `steps` (`conversationModel.ts`: at most 100, name 128, summary 123, outcome 32 code points; the rest counted in `stepsOmitted`). `importScheduledPair` stores through `storedAssistantTurn`, which applies these bounds. No format change is needed in the save.
2. READ. An attended reply stores its steps through `storedStep`: name, outcome, `via`, and the file path only for the workspace and folder tools. Arguments and tool output are never stored.
3. READ. The screen shows steps only of the current run (`ToolStepList` with `getUtilitySteps()`); opening or reloading a conversation empties that list. Stored steps are shown only for the landing record of a paused call (`PausedCallStep`). So a display is needed for imported replies, and the same gap exists for ordinary saved replies.
4. READ. The runner's first part sets no `onStep` (`unattendedRun.ts`); `reportToolStep` already calls it on every path. Retried attempts share one loop and a run that dispatched a call is never retried.
5. READ. The record header line is at most 32 KiB (`HEADER_LINE_BYTES`, server `headerBytes`), the `tools` member 4 KiB, `external` 12 KiB. 100 full steps can exceed it, so steps need a byte limit and a rule that drops steps, never the reply.
6. READ. Older versions: a `blob` member they do not know is ignored by `readBlob` (0.1.4 and main) and not checked by the server's `parseAppend`. An unknown `needs` token would make an older server refuse the append and an older page hold the reply. So steps travel as an additive member without a token: an older page imports the reply without steps.
7. READ. A record written before this change has no steps and imports as today. `.bin` leaves out every Utility conversation already (`backuplocal.ts:407`), so the export is unchanged.
8. READ. A run that went on after a question already fills `steps` with the asked calls (`runStepsOf`), shown by `PausedCallStep`. The designer settles how the run's other steps join them without showing a call twice.
9. A run that ends without a reply imports no turn, so it has nowhere to show steps. Out of scope; its report stays.

Size (INFERRED): 6 to 9 application files, 200 to 350 lines; 1 to 4 strings.

## Part 2, #2570: replies while no page is open

What a person loses today (INV Q6):
- Normal: a later run of the same conversation does not see the earlier replies that still wait (MC-14951). Every recurring schedule meets this when no page opens between two runs.
- Rare: at 256 waiting records or 64 MiB later runs are skipped. The shortest repeat is once a day per schedule; at the default of 10 runs a day that is about 25 days without any page.
- Rare: a restore drops waiting replies with a notice; an export names what it could not import.
- Not lost: the replies themselves. The next page that opens imports them.

If the runner writes the save (INV Q1 to Q4):
- A commit cannot be limited to one conversation. The runner page would also write its own copy of settings, plugin storage, presets and usage counters.
- A page that is open with unsaved work in the same conversation gets the conflict question. "Keep mine" then drops the reply for good, because its record is already consumed. READ: the choice exists (`conversationMerge.ts`).
- The server cannot tell whether a page is open. A hidden tab holds no connection and may hold an edit.
- The runner key would need write access to the whole save (`store2/*`), which MC-14823 refuses today. The runner loads plugins and runs tools.
- Already safe: a reply imported twice (`exists`, MC-15121), a crash before or after the commit, a restore before the commit.
- Size: 6 to 10 application files, 300 to 600 lines and more. Contracts: MC-14630, MC-14823, no-commit mode, MC-13334 re-check.

The read-only way: the runner reads the waiting replies of the conversation and adds them to the request, and writes nothing.
- Removes the normal loss. Does not remove the cap or put replies into the save.
- Contract: the runner key may read the outbox (READ: `checkViewerKey` refuses it today). It wrote those records itself.
- Must get right: no reply twice or missing when a page imports it at the same moment; the three uses of `promptMessages`; the conversation's token cap does not count waiting replies.
- Size: 3 to 4 application files, 150 to 250 lines.
- MC-14951 accepted the loss and named #2570 as the place to narrow it, so it needs a new answer.

## One gate or two

With the read-only way both parts share the record, the runner and the run's request: one Gate 1, one Gate 2, one PR. If the runner is to write the save, #2611 is built first and #2570 gets its own session (MC-14550).

## Decided (Agents/mc/schedsteps.md)

MC-16980: the read-only way, no runner write. MC-16981: name, result, file path. MC-16982: a closed line under every saved reply with steps. So: one Gate 1, one Gate 2, one PR, closing both issues.

## Open for the designer

Byte limit and drop order of steps; the member's reader (rebuild and clean every field, `escapeBidiControls`); fact 8; the read order of the waiting replies (list first, then a tree proven current); what the runner does when the list cannot be read.
