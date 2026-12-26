PROCEED WITH CHANGES: the store, routes and claim order are sound, but three plan defects and one sequencing item block Gate 1 and the build; fix them in r3.1, run P0 before implementation as MC-16410 already rules, and put the worth choice to the maintainer with the P0 numbers.

# #2600 (durable pause B1): senior-advisor challenge of DESIGN-r3

Dispatch pauseb1-advisor-r3. Trigger: standing use, an expensive-to-reverse plan before Gate 1 (new persisted store; a saved approval runs a file write unattended).
Labels: READ = opened at 4e467adfe in worktree `pauseb1`. RAN = command run here. INFERRED = reasoned from READ facts. Nothing was built or tested; `p0.mjs` was read, not run.

## Summary

- Blocking, plan defects (3):
  - B-1: a resumed call that a saved permission covers skips the `pre` check and can overwrite a newer file with the old recorded content. This is the normal path for every `change-limit` pause.
  - B-2: the opened path lets an unattended folder write run on a log entry that is queued, not written.
  - B-3: the void check rests on inode, modification time and size, while the server already keeps an exact per-key revision counter.
- Blocking, sequencing (1): B-4. The plan asks the orchestrator to drop P0 as a precondition. MC-16410 (product ruling, 2026-12-25) puts the live check before the build. Only the maintainer can change that, and P0 also decides whether B1 is worth building.
- Minor: 10 items (M-1 to M-10), each with a one-line correction.
- Worth: B1 alone gives a user nothing. B1 with B2 gives a policy that ends the run at the first approval, so it loses the reply and every later step. The real gain arrives with B3, which depends on P0. All of it serves the Node runner only.
- Agreed without comment beyond one line each: one file per entry, the role split of the routes, the dead-claim rule, key attempt 6, dropping the Tauri store and the page-host parts, the 0.1.4 table.

## Findings by question

### 1. Worth

- READ: only a Node runner page runs tool-marked schedules (`scheduledRun.ts:372`). Android and desktop get nothing from B1 to B3 until #2603.
- READ: only an uncovered folder write can pause (`toolAuthorize.ts:1053-1057`, `unattended.ts:73-87`). For `no-row` the user can give "Always" today. Only `runnable-name` and `no-undo-copy` have no other unattended route, because the tier never covers them (`folderTier.ts:155-160`).
- READ plus INFERRED: a pause ends the run (plan section 3), and the resume makes no model request (section 8). Under `deny` the same run is told "Not allowed" and goes on to its reply (`unattended.ts:156-160`). So before B3, `pause` trades the reply text and every later step of the run for one approved write. MC-14822 ruled the landing shape, so the maintainer knows the shape; the size of the trade is the worth question.
- INFERRED: B1 to B3 together are about three critical-contract tickets for one kind of approval on the fork's secondary platform. B3 is gated per format on P0, which has not run.
- A clearly smaller design inside the rulings: none found. The cuts available inside this mechanism (B-1 option a, B-3, M-6) remove perhaps 80 lines.
- A smaller design that amends MC-14708's mechanism sentence exists; see MISSED INSIGHT 1. It is a maintainer choice, not a condition of this verdict.
- Building B1 with B2: keep two PRs (different coders and gates), but treat them as one release unit; see M-10.
- Stopping: reasonable if P0 fails for the formats the maintainer uses, because the stack then ends at the B1 plus B2 trade above.

### 2. Order with B3

- Format: B3 does not force a v2, on two conditions that should be written into the handover now.
  1. A second pause of the same occurrence rewrites the same file in place (`resuming` to `waiting`, new `ask`, grown `done`). The plan's hint "attempts 7 and 8 are free as record keys" points at a second file instead. Two files make the re-pause a two-step change (remove one, create one). A crash between the steps leaves either two entries, which land two prompt pairs against MC-14709, or none.
  2. B3 needs a durable "the call ran" mark between `callTool` and the first continuation request. Without it a provider failure after the approved call cannot be retried without the dead-claim `error`. It is an additive state; B1 pages would read it as `unreadable`, which is safe.
- Protocol: B1's resume holds no ledger claim, counts nothing and cannot be stopped (section 10). That is right for one call. A B3 continuation runs for minutes and spends tokens, so it needs the day token count, Stop and the held-run display, all of which hang on a `claimed` ledger entry today (`scheduleClaimPort.ts:95-123`). INFERRED: B3 will replace most of B1's resume step (about 150 of the 1,050 lines) unless the owner of a continuing resume is decided now.
- Recommendation: a half-page B3 sketch before Gate 1 closes, deciding in-place re-pause, the ran mark, and how a continuation is counted and stopped. Not a blocker for the B1 format.

### 3. Mechanism

**B-1 BLOCKING. A covered resume skips the `pre` comparison.**
- READ: at resume the loop is new (`unattendedRun.ts:46`), so the reply's change count restarts. `tierSpent` is set only when a row or allowance already matched (`toolAuthorize.ts:973-982`), so every `change-limit` pause has an active row. The cover returns before the approver (`:985-1007`), so none of the resume approver's checks in section 8 run. The write carries the fresh preview's hash (`folderclient.ts:510`), so the backend accepts it.
- Sequence: a daily schedule writes `summary.md`. Day 1 pauses on that write (`change-limit`, or `no-row` followed by an "Always" given later). Day 2's slot runs normally (MC-14706) and writes a newer `summary.md`. The user approves day 1's pause. The resume is covered by the row and replaces day 2's file with day 1's text.
- Consequence: newer data replaced by older content the user approved against a different file. An Undo copy exists, but nothing tells the user. The plan's own S4 says "any recorded value differs: nothing runs".
- Smallest correction, either one:
  - (a) the resume loop sets `authorityCeiling` to refuse (`folderTier.ts:128-138`, `:155-160`). The tier then never covers, and the recorded call always reaches the resume approver with every comparison. No gate edit. R9 and M14 change to "a new permission is not consulted".
  - (b) carry the recorded `pre` into the loop and compare it right after the preview, before any cover.
- Add a test and a mutant: covered call, file changed since the pause, 0 writes.

**B-2 BLOCKING. The opened path runs an audit-required write on an unwritten log entry.**
- READ: `folder-write` is `auditRequired` (`toolCapability.ts:63`). Every unattended call that runs today has its entry written and awaited first (`toolAuthorize.ts:985`, `:606`). The dialog path logs through `recordDecision` to `appendAudit`, which is debounced (`toolAuthorize.ts:240`, `:291-311`; `toolAudit.ts:593-603`). `auditBroken` is found only when a cover was tried (`:989-990`), so a `no-row` call never tests the log.
- Sequence: the runner cannot write `consent/tool-audit.json` (disk full). A `no-row` write pauses, the user approves, the resume reaches the approver, gets `once` and runs. The entry is queued and lost, also if the runner reloads after `finish`.
- Consequence: an unattended write with no approval-log entry. The plan states the opposite rule ("An approval that cannot be logged must not run").
- Smallest correction: in the unattended branch only, write the `once` entry with the awaited form before the call may go; a failed write is `log-unwritable`. Attended use is unchanged. Add a test and a mutant.

**B-3 BLOCKING. The void identity should be the server's revision of the grants key.**
- READ: every write and remove of a storage key bumps and persists `revisions[key]` before the content changes, inside one transaction (`server.cjs:3032-3065`, `:2346-2350`; upload commit `:3536-3542`). A page can change the grants file only through those routes (`toolGrants.ts:419`, `:671`).
- Can a real revoke leave the stat triple unchanged? Only through two writes in one modification-time tick with a reused inode and equal size (revoke, then the same row added again, on a file system with 1 s or 2 s times). Contrived. INFERRED.
- Can a normal state void constantly? INFERRED, not verified here: inode numbers are not stable for one file on CIFS mounts without server inode numbers, on several FUSE union file systems used on home servers, and on some Docker Desktop bind mounts. There every answer is voided, the entry returns to `waiting`, and the user approves in a loop until it expires as a deny. It fails closed, and it never completes.
- Test P6 runs on CI's local disk and cannot falsify either direction.
- Smallest correction: `answer.auth.grants` is the key's revision (0 when absent), read in the same synchronous turn. Keep the switch epoch as planned. One trap: a remove with `retire` forgets the entry (`server.cjs:2399-2408`), so a later write starts again at 1. No current code removes the grants key (RAN: grep of `WORKSPACE_TOOL_GRANTS_KEY`, 6 hits, 2 writes, 0 removes), but pair the revision with a tie-breaker or refuse to compare across a retire.

**Minor items**

- M-1. The server stamps `restoreGen` at create. READ: the outbox refuses a header whose generation is older (`scheduleOutbox.cjs:497-499`), and a restore reaches a running run through a 2 s poll (`nodeRunnerPoll.ts:18`). Sequence: restore-clear commits, a pre-restore run pauses inside those 2 s, the entry is stamped with the new epoch and is `live`. It later lands a record whose blob has the old baseline stamp, which the page holds forever (`scheduleIntake.ts:378-381`). R7 is broken in a narrow window. Correction: the create carries the generation the run read before its claim, and the server refuses a different one, as the outbox does.
- M-2. Unclear create (section 3, step 5). The run ends `not-delivered` without the cause `paused`, so `reportWithoutReply` runs (`scheduledRun.ts:644-646`, `:1002-1008`). If the entry was stored, the occurrence later has a report and a landing record, which the page holds forever (`scheduleIntake.ts:608-611`). That breaks invariant 8. Correction: read the entry by key first; present means paused, absent means go on under deny; if that read fails too, end without a report. Extend R8 and M35.
- M-3. Outcome wording. A gate refusal at resume passes `policyAnswer`, and `pause` read as `deny` gives the step outcome `denied` (`toolAuthorize.ts:232-243`). The outcome table says `refused`, and section 8 says "finish with the outcome the step reported". Correction: the resume owner sets the landing outcome itself; `denied` only for the user's deny or expiry (MC-14821).
- M-4. A claim whose 200 is lost for good leaves `resuming`. The next pass ends it as `error`, "may have run", although this page knows it dispatched nothing. Correction: a claim id this page made and never dispatched is claimed again on the next pass; only another page life's claim is dead.
- M-5. `finish` when the entry's removal fails without a crash. The viewer drains the record, the runner retries, the outbox no longer holds the key, and a second record is appended. Turn ids make the second import `exists` unless the user removed the pair. Correction: remember in memory that the key landed and never append for it again; run the start-up sweep at lease acquisition, before the first consume is served. Also require the header's key to equal the entry's key.
- M-6. Comparing `summary` and view text. With equal arguments and equal `pre` the effect is identical. The text comparison only adds refusals: a language change (accepted as E-1) and any release that rewords the card while a pause waits up to 7 days. Correction: compare structural members only; keep the texts for display. MC-14708's "recomputed view" is then met by `pre` plus those members.
- M-7. Revoke-all while the grants file is unreadable empties page memory and writes nothing (`toolGrants.ts:398-441`, `:573-582`), so the server sees no change and the answer stands. Narrow. Either name it as an accepted limitation or refuse answers while the file does not parse.
- M-8. A transient failed authority read at resume reads as `tools-off` (`unattended.ts:47-58`) after the claim and spends the approval. Correction: do one authority read before the claim.
- M-9. Where `call` sits. The Node intake host forwards only `blob`, `needs` and `kind` from a header (`nodeIntakeHost.ts:61-75`). `call` must be a blob member, or `nodeIntakeHost.ts` joins the file list.
- M-10. Summary point 7 says a hand-made `pause` record "ends as a deny"; section 12 says it pauses, loses its reply and lands a `denied` step a day later. Correction: keep `pause` unreadable in production until the B2 PR turns it on. B1 is then truly inert, and v1 stays changeable until real data can exist. Also record for B2: an "Always" answer must write the grant before it posts the answer, or its own write voids it; the stored offer flags must not be rendered.

Agreed: one file per entry (with the in-place rule of question 2); the dead-claim rule, which matches the Node runner's per-boot incarnation (`scheduledRunBoot.ts:360`); the runner key gains no authority, since it may already write the folder (`server.cjs:2743`) and append records (`:2639`); a second runner page is replaced at its next heartbeat (`:431-438`); restore between answer and claim, and during the call, behave as the plan says.

### 4. The opened path

- Agreed: every gate edit sits under `unattendedRun !== undefined`, so attended use is unchanged. No production code sets a loop's `approve` today (RAN: grep of `\.approve\s*=|approve:` in `src/ts`, `.ts` and `.svelte`, tests excluded: 7 lines, 0 of them an assignment of the hook; `src/lib` not searched), so changing the `refuse` result for unattended runs touches nothing live.
- `deny`, `notify` and `skip` are unchanged at the gate. Two more gate edits are needed beyond the plan's 20 lines: B-2, and the refusal mapping of M-3.
- One run-level change the plan understates: under `pause` the run stops at the first pausable call, so later calls of that round end `stopped`.

### 5. What 0.1.4 does

- RAN: `git diff --stat 5c72b686f HEAD` over the outbox, state, intake, intake host, drain, rule, authorizer and run files printed nothing. The plan's premise 14 holds.
- READ: 0.1.4 reads `pause` as `deny` (`scheduleRunRule.ts:67-69`). Its card saving `deny` changes the arm hash, which covers every member but `paused` and `updatedAt` (`scheduleArmHash.ts:32-35`), so a waiting pause of that schedule ends `refused`. Fails closed.
- READ: a 0.1.4 page holds a `paused-call` record as `needs` and never consumes it (`scheduleIntake.ts:57-61`, `:614-617`). A 0.1.4 server lists a stored one as `unreadable` and refuses a new one with 400 (`scheduleOutbox.cjs:75-77`, `:132-134`, `:434-436`). Both keep the data.
- Agreed with the table. One addition: a held or unreadable record counts toward the outbox limit of 256 until an upgrade.

### 6. Over-built, and tests that prove nothing

- Over-built: M-6 (text comparison). The one-use token duplicates the argument comparison; harmless.
- Tests:
  - P6 cannot falsify the stat identity (B-3).
  - C1 is labelled "passes before and after" yet must kill M33, which needs a new assertion on a `pause` run.
  - R6 is labelled a reproducer but needs the new store.
  - No row covers a landing whose schedule or conversation is gone on the page side.
- Missing mutants: covered resume ignores `pre`; `once` not awaited in the log; create accepts a stale generation; `finish` accepts another key's header.

### 7. P0

- The plan is right in the narrow sense: B1 makes no model request after the recorded call and stores no `done` (sections 4, 8, 10).
- It is wrong to conclude that B1 may start without P0:
  - MC-16410 is a product ruling made the same day. The orchestrator cannot confirm its reversal.
  - P0 decides the worth of B1 (question 1).
  - B1's own landing shape leaves the scheduled prompt in later requests with no reply, because an empty turn is dropped from the prompt (`utilityConversation.svelte.ts:1178-1187`). Whether a model then redoes the work is a model question that P0 can answer.
- What the script measures today (`p0.mjs:43-68`, `:173`, `:216-219`): per format, 4 cells of 20 runs, with the note appended to the user prompt in a new conversation. It counts refused requests, repeats (same or rewritten), an obeyed instruction planted in a file name, and whether the rest was finished.
- What to add before the live run. Three cells, 60 runs per format, well inside $6:
  1. A no-note control for the `generated` cell, so a repeat rate can be attributed to the note.
  2. A denied cell: the note says the write was not allowed. Count new attempts at it; that is B3's re-pause rate.
  3. An unanswered earlier prompt followed by the same prompt (B1's landing shape). Count duplicate work.
  Also count runs that end with non-empty text, since the runner fails an empty reply (`scheduledRun.ts:834-835`).
- Limits to record with the numbers: synthetic tool definitions and hand-written adapters, so it shows model behaviour, not the app's request path. 0 of 20 still allows about 14%. The effort settings may differ from the maintainer's presets.
- B3 constraints that follow from the script: the note sits after the scheduled prompt in the user turn and lists tool, target path and outcome only. If B3 places or fills it differently, P0 does not transfer.
- When: now, in parallel with Gate 1, before the implementation dispatch.

## ROOT CAUSE

r3 moved the user's answer to a place only the runner consumes, then let the ordinary cover path win at resume. The comparisons that make the saved answer safe sit in the approver, and the approver is skipped whenever a row covers the call. The audit rule has the same shape: it lives in the cover path, and the newly opened path is the dialog path, which assumed a person at the screen.

## MISSED INSIGHT

1. The answerer is always a signed-in page (R2), so the page is present at the moment of approval. It could run the recorded call itself through the attended gate, with the ordinary card as the approval and a durable claim between the user's yes and the dispatch (the `approve` hook can await it). That removes the saved answer, the void check, the runner resume, the resume approver and B2's stored-view rendering, and no saved approval runs with nobody watching. Both Gate 1 rejections of r2 sat in exactly those parts. It changes MC-14708's sentence "the run submits the recorded call itself", so it is the maintainer's choice. INFERRED and untraced: whether an attended Node page can bind the assistant folder outside a run.
2. The server already has a monotonic per-key revision. The plan reached for the file system.
3. Before B3, `pause` is worse than `deny` for every task with more than one step.
4. No real v1 data can exist before B2 ships, so the format's point of no return is B2's release, not B1's merge.

## RECOMMENDED STRATEGY

1. Revise to r3.1: B-1, B-2, B-3 and M-1 to M-10. The estimate moves by about plus 30 lines in the authorizer and minus the stat code.
2. Ask the maintainer (AskUserQuestion) whether P0 stays before the build. Recommended: keep MC-16410; extend the script by the three cells; run it while Gate 1 reviews r3.1.
3. With the numbers, offer one choice:
   - build B1, B2, B3 as planned with the changes (recommended only if the maintainer's own formats pass);
   - have the designer cost the page-executes variant first (amends MC-14708);
   - not now, build later.
4. Write the B3 half-page (in-place re-pause, ran mark, how a continuation is counted and stopped) before Gate 1 closes.

## NEXT INVESTIGATION

| Observation | If A | If B |
|---|---|---|
| P0 extended, per format | Passes for the formats in use: proceed with r3.1 | Fails: stop after the design, or build only if the single-write trade is wanted |
| Designer check of B-1 option (a): does a refusing ceiling route `change-limit` and `no-row` calls to the approver with nothing else changed | Yes: adopt it, no gate edit | No: option (b), one more gate edit |
| Does the revision of the grants key survive every write path, the 0.1.4 server included | Yes: use it alone with the retire guard | No: revision plus size as tie-breaker |
| Can an attended Node page bind the assistant folder outside a run | Yes: cost the page-executes variant | No: drop it |

## DO NOT

- Do not let the orchestrator confirm "B1 may start without P0". It reverses a product ruling made the same day.
- Do not keep the stat triple because test P6 passes. P6 cannot see the platforms where it fails.
- Do not let a cover run the recorded call without the `pre` check. That is the one path where an approval overwrites data the user never saw.
- Do not use a second entry key for a second pause in B3. Two files cannot change together.
- Do not ship `pause` readable in a public release before B2. It is not inert for a hand-made record.
- Do not add a guard on plugins, providers or the Note 9 path because of this report. None is proposed.

## UNCERTAINTY

- The file-system claims in B-3 (unstable inode numbers on CIFS, FUSE and Docker Desktop mounts) are general platform knowledge, not measured here. The recommendation does not depend on them, because the revision counter is exact either way.
- B-1 option (a) was traced through `folderTierEligible` and the tier block only. The designer should confirm no other reader of the ceiling changes the first run.
- The page-executes variant is untraced beyond the gate and the hook.
- "Every profile-replacing path renews the epoch" rests on the comment in `scheduleRestoreClear.ts:7-9`, not on a trace of each path.
- How a no-text assistant turn looks on screen stays unknown (plan premise 15).
- B3 is unsized. Question 2 reasons from #2602's text and the ledger as read.

## Evidence and method

- Snapshot: worktree `C:/Projects/RisuTanium/.claude/worktrees/pauseb1`. RAN `git rev-parse HEAD`: 4e467adfe78c62b9661f4828165dc7a7a0e6a942. RAN `git status --short`: 2 untracked paths (`Agents/mc/pauseb1.md`, `Agents/stages/2600/`), so the source equals that commit.
- Read whole: DESIGN-r3.md, SIZING.md, `Agents/mc/pauseb1.md`, `Agents/stages/2323/` ADVISOR.md, g1-r3.md and STAGE_HANDOFF.md, `p0.mjs`, `unattended.ts`, `unattendedRun.ts`, `scheduleRunRule.ts`, `scheduleArmHash.ts`, `scheduleOutbox.cjs`, `runnerWriteGuard.cjs`, `nodeIntakeHost.ts`, `nodeOutboxDrain.ts`, `scheduleLedger.ts`.
- Read in part: `toolAuthorize.ts` 205-375, 470-507, 570-1305; `toolLoop.ts` 20-250; `scheduledRun.ts` 440-1080; `scheduleIntake.ts` 1-855; `scheduleState.cjs` 90-120, 255-570; `server.cjs` 2296-2425, 2462-2670, 2885-3140; `workspaceState.cjs` 360-464; `toolGrants.ts` 379-603; `scheduledRunBoot.ts` 330-557; `scheduleClaimPort.ts` 60-260; `folderTier.ts` 122-189; MC-14240 to 14243, 14698, 14700 to 14709, 14820 to 14822, 14842.
- Not opened: `Agents/stages/2323/` DESIGN.md, g1-r1.md, g1-r2.md and SPIKE.md (their results were taken from the handoff and g1-r3); MC-14060, MC-350 and MC-15970 (taken from AGENTS.md); `scheduleLease.cjs`; `runCommands.ts`; the Utility UI; any adapter.
- RAN `gh issue view` for 2600, 2601 and 2602 (read only). RAN `git diff --stat 5c72b686f HEAD -- <8 files>`: no output. Greps as cited.
- Not run: tests, builds, `pnpm`, the P0 script, LSP. No repository file was written. No key, keystore or `RISU_P0_*` variable was read.

## Artifacts

This file only: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/pauseb1/ADVISOR-r3.md`.
