PROCEED WITH CHANGES

Recommendation: build T1 (#2322) now as a tool-ask hook only; hold T2-T4 for a design revision 2 that (1) executes the approved call as recorded instead of waiting for the model to re-emit a byte-identical call, (2) puts the Node record in S3b's server-owned approvals store, and (3) says what happens when the conversation grew while a run was paused.

# #2323 / #2322 advisor challenge of DESIGN.md revision 1

Dispatch: ud2323-sa-r1. Trigger: standing use, expensive-to-reverse plan before implementation (new persisted format under MC-350, security enforcement path). Written to %TEMP% because this role holds no repository grant; the worktree path was not attempted.

## Summary

- T1 is sound and cheap to reverse. Two edits: drop the spawn kind until it has a host (C7), and record that the hook is not the authority seam (C6).
- The durable pause has one strategic defect and two holes. Defect: the saved answer applies only if a re-sampled model emits a byte-identical call, which is unlikely for any call with generated arguments, and the planned live check does not measure it (C1). Holes: the Node placement contradicts D0's own runner rules (C3), and the resume ignores that the scheduled turn must be the last turn of its conversation (C4).
- Option (3), the plain-text note, is the right channel. It also removes the reason the spike rejected "run the approved call at resume", which the design did not notice (MISSED INSIGHT).
- C1 changes a product ruling (MC-14701) and C4 may be one. Both go to the maintainer; nothing here decides them.
- Blocking for T2-T4: C1, C3, C4. Not blocking T1: everything.

## Scope and method

- Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/unattended-design`, HEAD 8262c0059, `Agents/stages/2323/` and `Agents/mc/unattended-design.md` untracked there.
- Read in full: DESIGN.md r1, SPIKE.md, `Agents/mc/unattended-design.md`, `Agents/mc/autonomy.md`. Read in part: D0-DESIGN.md sections 3 (D-5..D-13), 5b, 9; MC-13541, MC-13571, MC-13572, MC-14633, MC-14634, d0design-P1/P2. `gh issue view` 2454, 2322, 2323.
- Source opened at the cited lines (label READ): `toolAuthorize.ts` 540-600 and 640-913, `toolLoop.ts` 20-130, `mcp.ts` 385-467 and 685-705, `toolApproval.ts` whole, `approvalSlot.ts` 85-165, `scheduledRun.ts` 1-120 and 330-629, `scheduleRestoreClear.ts` whole, `scheduleRecordGuard.ts` 1-40, `scheduleStateNode.ts` 1-30, `folder/folderTier.ts` 76-96, `stdioApproval.ts` 130-225, `stdioSpawn.ts` (grep), `keyRules.ts` 116-125.
- Nothing executed against the app. No LSP. No repository write. Everything about model behaviour is reasoning, not measurement.
- Not opened: UC `stopForSave` body (grep hit only, :1901), `nodeHttpStore.ts` beyond grep, `subRun.ts` beyond the frame constants, any adapter.

## Premises checked

| Premise in DESIGN.md | Result |
|---|---|
| One production `askToolApproval` call; every later check applies to a hook answer | CONFIRMED, `toolAuthorize.ts:821-913`. `stopped()` at :829 runs after the asker, so a policy that aborts the run and answers deny ends as `stoppedBefore` |
| `authorityCeiling` is read only by the folder tier, without `rootOf`, and no run sets it | CONFIRMED, `toolLoop.ts:108-113`, `folderTier.ts:83-93`, `toolAuthorize.ts:654`, `:770` |
| Grant, allowance and server covers act before the asker | CONFIRMED; one closure `covered()` at `toolAuthorize.ts:573` serves all three (`:692`, `:712`, `:722`) |
| Approval precedes dispatch; `callTool` is the single model entry | CONFIRMED, `mcp.ts:428-452`, `:697-705`; the four adapters call it with parsed arguments |
| `snapshotArgs` text is the args | CONFIRMED and stronger: it is sorted-key canonical JSON of plain data (`approvalSlot.ts:99-155`), so it parses back to an equal value |
| "On Node the record is server-side over `/api/write`, no new route" | REFUTED as a fit; see C3 |
| S3b delivers a "tool-bearing scheduled loop on page and Node" | CONTRADICTED by #2454's body ("Node tool loop, Tauri skip, Android refusal") and d0design-P2 ("hosts that do not know it skip such a run"). Open until S3b sizing |
| "Resume is a fresh run with normal setup" | INCOMPLETE; see C4 |
| `viewHash` of the whole request binds what the user approved | REFUTED as stable; see C2 |

## Challenges

### C1 (Q1). Matching a re-emitted call makes the approval rarely apply. BLOCKS T3; maintainer ruling needed

Evidence.
- DESIGN D: the answer is consumed only on equal `(tool, url, argsHash, viewHash)` of a call the resumed model emits. `argsHash` is SHA-256 of the canonical args text, so one changed character is a mismatch.
- The resumed request is not the paused one: it carries the note and comes from a fresh sample. For a call whose arguments are fixed by the task (delete a named file, move A to B) an equal re-emission is plausible. For a call with generated arguments (file content, a message body, a query) it is not (INFERRED; not measured).
- Calls that reach the asker in an unattended run are by definition outside delegated authority (DESIGN A). Under MC-14241 those are mostly writes, deletes, transfers and execution; writes and transfers carry generated text.
- F8: a mismatch applies onException again, so it pauses again, up to 3 times, then denies. MC-14707 posts one system notification per pause. The user can approve three times and the call never runs.
- P0 as written checks "no 4xx, the model continues, a tool round completes". It does not measure the match rate, which is the quantity the mechanism depends on.
- MC-13571 worded M-resume as "at resume, run the approved pending call". The spike's Alt 2 (hold the pending call, run it after approval) was judged viable only with the provider-raw assistant message, because it assumed the result must return as a tool pair (SPIKE (b) Alt 2). Option (3) removes that need.
- `callTool` is a plain function the run owner can call with the recorded tool, URL and parsed args after normal setup (`mcp.ts:697-705`; the adapters do exactly that). The full authorize path still runs.

Smallest plan edit. In section D, replace "the answer is consumed when the model re-emits a matching call" with: the resume owner, after normal setup and before the first model request, submits the recorded call itself through the model entry. The installed policy consumes the saved answer for that submission (durable consume before dispatch, unchanged). Covers, refusals, `serverStale`, the revoke check (MC-14704) and the view recheck apply as for any call. The result joins `done` and reaches the model through the note. F8 shrinks to "the view or the authority changed, so the answer is unused and reported".

Maintainer question (the orchestrator asks; MC-14701 is a product ruling and its sentence "applies only if the model asks again" changes). Suggested options:
1. Run the approved call exactly as approved, then continue the task (recommended: the user approved one concrete call, and that call is what runs).
2. Keep "the model must ask again, identically". Then P0 must measure the match rate per argument class, and the set-time copy must say an approval may not apply.
3. No continuation: the run denies, finishes and reports as MC-14242's default does, and the report offers "run this call now". No resume, no note.
4. Not in this ticket, build later.

The brief's alternative ("deny plus a one-click re-run with approval") as a whole re-run is worse than the plan: the first run continued after the deny, so a re-run repeats its applied calls, and a pre-approval for the re-run has the same matching problem. Its sound form is option 3, and that is the right fallback (see C5).

### C2 (Q1). `viewHash` over the whole request changes for reasons the user never approved

Evidence. The view carries offer flags computed from page and run state, not from the call:
- `offerServer` depends on whether the conversation is active on screen (`toolAuthorize.ts:738`, `:758-765`).
- `offerAlways` depends on `toolGrantsOffered()` (`:775`, `:788`, `:798`).
- `offerRun`, `runClass`, `changeLimit`, `capReached` depend on this reply's change count and allowances (`:770-778`, `:799`), which restart in a fresh run.

So a resume can mismatch with identical arguments and an unchanged world. This holds under C1's edit too.

Smallest plan edit. In section B, `viewHash` covers only what describes the change: tool, url, kind, summary, action, instructionTarget, replacement and the folder card. Offers are left out and recomputed; section E already limits the saved answer to once or deny.

### C3 (Q3). On Node, a page-byte-store file is the wrong home. BLOCKS T2's Node half

Evidence.
- The sibling record is not on `/api/write` on Node. Schedule state is "the server-owned file behind `/api/schedule/state`", compare-and-set on the server's `rev` (`scheduleStateNode.ts:6-8`, `server/node/scheduleState.cjs`). `consent/schedule-state.json` is the Tauri form only. The design cites scheduleState as its precedent and then departs from it on Node.
- D0 D-12 item 3: after probe P-1 the server refuses the paired runner key on `/api/write*` and `/api/remove*` with 403 `runner-read-only` (S3a-2; not built yet, #2452 is open). The pause entry and `consumedAt` are written by the run owner, which on Node is the runner page. With the backstop adopted every Node pause is `pause-unavailable`.
- DESIGN E says the runner page never answers (D0 5b, C9/F26). In 5b that is a route rule: the runner posts a pending entry, signed-in pages answer, the runner key gets 403. One blob written by both sides over `/api/write` cannot hold that rule. This is D0's own rule, cited by the design, not new hardening (MC-191 calibration kept).
- D0 D-10: the restore discard is "decided by the server, not by the generation a page chooses", committed in the same lease-held handler as the arms clear. That form was chosen after Gate 1 rejected a page-chosen generation. A page-side `clearToolPausesForRestore` plus a page-checked `gen` repeats the rejected shape.
- Hosts: #2454 lists "Node tool loop, Tauri skip, Android refusal". If sizing keeps that, Node is the only host with tool-bearing unattended runs, and the Tauri file has no writer.

Smallest plan edit. Section B placement becomes: one logical record behind a port with two backends, as schedule state has. Tauri backend: `consent/tool-pauses.json` as designed. Node backend: S3b's server-owned approvals store, with the runner writing the pause and the consume through runner routes, viewers answering through the answer route, and the discard inside the server's restore-clear commit. Its shape is an input to #2454 sizing, not part of T2. Whichever backend has no host after S3b sizing is not built.

On the other alternatives: a member of an existing consent file is wrong (the tool-grants file has a different lifecycle; the schedule-state file is under the MC-13207 guard, `scheduleRecordGuard.ts:1-15`, as the design says). A separate Tauri file is right if Tauri gets a host. MC-350 is satisfied by the design's keep-unreadable rules; add only that no Android build writes the file before Android has a consumer, so no live format is created early.

### C4 (Q1). The resume does not say what happens when the conversation grew. BLOCKS T3; possibly a product question

Evidence.
- A scheduled run appends its user turn to the item's one conversation before the request (`scheduledRun.ts:393-394`), and stores the reply only while that turn is still the last turn; otherwise the run ends `failed: conversation changed` (`:444-448`, `:557-559`, `:596-598`). A busy conversation is a miss (`:385-387`).
- MC-14706: later slots of the same schedule run normally while one is paused. They use the same conversation (`Item.conversationId`). MC-14705 lets a pause wait up to 7 days. On Tauri the user can also write in that conversation meanwhile.
- So for a recurring schedule the paused slot's turn is normally no longer last at resume. Section F has no row for it; F7 covers only schedule edits.
- On Node the runner appends nothing until the reply is complete; the pair lands together by record key (D0 D-5, D-8).

Smallest plan edit. Add a failure row and a rule to section F. Direction: follow Node's shape on both hosts. Nothing of the paused slot stays in the conversation as an unanswered turn, and the resumed pair lands at the tail, built from the conversation as it is at resume. Discarding the pause when the conversation grew is cheaper but would make a pause on a frequent schedule almost never resume, which empties MC-14706. What the user sees in the conversation while a slot is paused is visible behaviour: ask the maintainer if the design cannot derive it from MC-14701/14706.

### C5 (Q2). The note is sound; the replay scope, invariant 5 and P0 are not

Evidence.
- Authority: an instruction planted in a recorded tool result can steer the resumed model, but any call it causes goes through the covers and the policy like any other. No authority is added. The surface is quality, in the same class as an in-flight tool result. The frame precedent exists (`subRun.ts`, `SUB_TASK_RESULT_FRAME`).
- Replay covers every `ran` call, reads included (DESIGN D). A read answered from the record is up to 7 days old and clipped to 8 KiB, presented as the result. Reads are safe to run again and should be.
- Read results are the main untrusted text in the file and in the note. Third-party reads are the likeliest carrier of planted instructions.
- Replay matches on `argsHash`, so it has C1's weakness: a re-emitted change with regenerated text is a new call. If a grant covers it, it runs again. Invariant 5 ("no re-execution of a done call") therefore holds only for byte-identical re-emission. The real protection is the note.
- P0 gates T3, but format v1 (`done[].text`, the caps) merges in T2. P0's pass criteria do not include duplicates, planted instructions or (under option 2 of C1) the match rate.

Smallest plan edits.
1. `done` records, and replay answers, only calls whose class is not side-effect-free; third-party calls count as side-effecting. Reads run again. The note lists the changes already made with a short outcome; it carries no read output.
2. Restate invariant 5 as what is guaranteed, and name the remainder as an accepted limitation for Gate 1 to carry.
3. P0 moves ahead of the first durable-pause build ticket and records counts per provider and argument class: resumed runs that repeat a done change, resumed runs that obey an instruction planted in a recorded result (against the same text as an in-flight tool result), and, if C1 option 2 is chosen, matching re-emissions. The maintainer sets the bars; these are correctness bars, not soft performance bars.
4. The fallback when the note fails for a format is C1 option 3 (no continuation), not option (1). Option (1) adds a writer to `side.mcp-tool-calls` and puts markers into Utility turns (SPIKE (c), (d)), the costliest path in the study.

A live provider check is necessary but, as specified, not sufficient: it proves acceptance, not behaviour.

### C6 (Q4). T1 before S3b's plan is fine; MC-14703's stated purpose is half wrong and must not leak into S3b

Evidence.
- MC-14703: the hook is built "so that S3b plugs its authority source (MC-14240) and onException (MC-14242) into it".
- The design's own finding (section A) is correct and source-confirmed: grants act at the covers before the asker, so a schedule row cannot narrow a covered call from the asker. Reads never reach the covers or the asker at all (`toolAuthorize.ts:743` comment), so narrowing reads is a third point, the advertised set.
- T1's cost of being wrong is small: three files, unset means today's path, and the signature can change before any owner sets it.

Smallest plan edits.
1. T1 keeps its content for the tool ask. Its PR text and the handoff to #2454 say: `approve` carries onException and the remote asker only; the authority source needs a cover-level ceiling (root-resolved, consulted in `covered()` and the folder tier) and an advertised-set rule for reads, both owned by S3b sizing.
2. Do not generalise `authorityCeiling` in T1. Its request vocabulary (`cap`, `url`, `ws` today) depends on what a schedule row can express under MC-14241, which is unsettled until sizing. Guessing it now is the rework risk the question asks about.
3. Lane A records the correction beside MC-14703 so no later designer cites the hook as the authority seam.

### C7 (Q4, Q5). Drop the spawn kind from T1 and from format v1 until a host can reach it

Evidence.
- Stdio spawn is desktop-only: `stdioSpawn.ts:13-16` refuses off Tauri and on Android; `workspaceStdio.ts:283-284` asks and reads nothing off the desktop.
- #2454 lists "Node tool loop, Tauri skip". If that holds, no unattended run reaches a spawn consent after S3b.
- The spawn half is where T1's subtle state is: decline memory, shared prompts, hook-marked keys (DESIGN A; H8-H10, M6, M7). It would ship unreachable.
- Format v1 already keeps an unknown `ask.kind` without acting on it, so adding the kind later is additive.

Smallest plan edit. T1 touches `toolLoop.ts` and `toolAuthorize.ts` only; `LoopAsk` stays a union so a later kind is additive; H8-H10, M6, M7 and the `spawn` ask move to the ticket that first gives desktop Tauri a tool-bearing unattended run. MC-13572 stands; this is sequencing. It narrows #2322's written scope, so the orchestrator confirms it with the maintainer or keeps the spawn half if S3b sizing puts a tool loop on desktop Tauri.

### C8 (Q5). The split is layered; slice it so the riskiest part is last and cuttable

Evidence.
- T2 reviews a persisted format with no producer. P1's fixture is "the entry written by the real policy", and the policy is T3, so T2 cannot meet the real-producer fixture rule with its own code.
- T4 (the only user-visible part) depends on T3 (the only provider-dependent part). If the note fails P0 for a format, nothing ships.
- With C1's edit, "consume the answer and run the approved call" needs no model and no note.

Smallest plan edit. Reorder by dependency on the model:
1. T1 now.
2. After S3b sizing: design revision 2 (C1-C5, hosts and backends from sizing), then its Gate 1.
3. First build ticket: the store on the backend that has a host, the pause write that ends the run, the durable consume, and running the approved call as recorded. Critical format and commit order; Opus coder and opus-reviewer as planned.
4. Second: answer surfaces, expiry field, notification, locales (today's T4).
5. Last: continuation, which is done capture, the note and replay (the rest of T3), gated on P0.

Until revision 2, #2323 stays the umbrella (MC-14700 allows it) and T2-T4 are not filed with fixed file lists.

## ROOT CAUSE

The design took the spike's Alt 1 (drop the pending turn, re-ask, match) and option (3) (plain-text note) as independent choices. Alt 1 was preferred in the spike only because Alt 2 seemed to need provider-shaped pairs. Once results travel as text, Alt 2 is the simpler and deterministic mechanism, and Alt 1's cost, model nondeterminism at the exact point where the user's answer is spent, is left with no benefit. Separately, the record was placed by analogy with the Tauri consent files, while every Node schedule record so far is server-owned with per-role routes.

## MISSED INSIGHT

1. The user approved a concrete call that is fully recorded and parses back exactly. Re-emission by the model adds no safety; it only adds a way for the approval to miss.
2. The same weakness sits in `replayOf`. Byte equality protects against the easy repeat and not the likely one. The note carries the real load, so it must be measured before the format is fixed.
3. The asker is one of three enforcement points for unattended authority (advertised set, covers, asker). T1 delivers only the third.
4. A paused slot interacts with the "scheduled turn is last" invariant of the existing runner. MC-14706 turns that from an edge case into the normal case.

## RECOMMENDED STRATEGY

- Now: T1 as a tool-ask hook with root resolution, plus the C6 note for #2454.
- Before any durable-pause ticket: ask the maintainer C1 (and C4 if needed); run P0 in its extended form; fold S3b sizing's answers on hosts, the approvals store and the restore discard into revision 2.
- Build order after S3b merges: approve-and-run-as-recorded first, surfaces second, continuation last.
- Keep from revision 1 unchanged: ending the run at the approval point, the whitelist writer and never-persisted list, consume before dispatch, at-most-once, expiry as deny, keep-unreadable rules, the restore discard with notices, option (3) over markers, no adapter change.

## NEXT INVESTIGATION

| Observation | If A | If B |
|---|---|---|
| Maintainer answer to C1 | Option 1: revision 2 uses run-as-recorded; F8 shrinks | Option 2: P0 must show the match rate per argument class before T3 is filed. Option 3: drop done capture, note, replay and P0 |
| #2454 sizing: which hosts run a tool-bearing unattended loop | Node only: build the Node backend only; the spawn kind and the Tauri file wait | Desktop Tauri too: both backends; the spawn kind returns to scope |
| #2452 S3a-2: is the `runner-read-only` backstop adopted | Yes: `/api/write` is closed to the runner; C3's Node backend is mandatory | No: C3 still holds on the answer rule and the restore commit |
| P0, extended (maintainer's key, synthetic data, approved first) | The resumed model repeats done changes or obeys planted text above the bar the maintainer sets: no continuation for that format (C1 option 3) | Below the bar: continuation ticket proceeds |
| One trace at revision 2: what a failed scheduled run leaves in the conversation today (the unanswered user turn) | It stays: decide whether a paused slot may leave one (C4) | It is removed: reuse that path at pause |

## DO NOT

- Do not file T2-T4 from revision 1. Their scope depends on three open inputs (C1, S3b hosts, the Node store).
- Do not build the match-on-re-emission consume without a measured match rate. It can fail silently in the user's face three times per turn.
- Do not put the Node record on `/api/write`. It conflicts with D-12 item 3, the 5b answer rule and the D-10 restore commit.
- Do not generalise `authorityCeiling` in T1. The schedule row's vocabulary is not decided.
- Do not keep option (1) as the named fallback. The no-continuation form is cheaper and safer.
- Do not replay reads from the record. They would be stale, clipped and the main carrier of untrusted text.
- Do not add a tighter guard on plugin providers or the Note 9 path because of this report; none is proposed.

## UNCERTAINTY

- The low match rate for generated arguments is reasoning from how sampling works. It is not measured. P0 in its extended form is the observation that settles it.
- Whether run-as-recorded has an obstacle inside the client layer (a client that needs state from the original round) was not traced past `callTool` and `callMCPTool`. The risuai and folder bindings are recomputed per authorize (`toolAuthorize.ts:900-907`), which suggests none (INFERRED).
- S3b is unsized. Every statement about its hosts and stores rests on #2454's body and D0 r6 as written.
- The `runner-read-only` backstop is designed, conditional on probe P-1, and not in source at 8262c0059.
- A single Tauri page per device (DESIGN premise 13) was not checked.
- C4's "the unanswered turn stays after a failed run" was not traced; the table above names the trace.

## Artifacts

- This file: `C:/Users/yor42/AppData/Local/Temp/ud2323/ADVISOR.md`.
- Scratch copies of the three issues, created by this run: `issue2454.txt`, `issue2322.txt`, `issue2323.txt` in the same folder. No repository file was written.
