RECOMMENDATION: BUILD WITH NAMED CHANGES. Keep the mechanism (second loop, `continuing`, `again`). Drop `v: 2`, keep `call` and add to it instead of `calls`, rename six stored members now, and settle the outside-server repeat before stage 3.

# Advisor challenge, #2602 (pauseb3), round 1

Trigger: standing use, an expensive-to-reverse stored form before it is built. Worktree `.claude/worktrees/pauseb3`, base ccac28944, plus the untracked `Agents/stages/2602/DESIGN.md`. Method: reading and `git` reads only. No test, build, server or app was run. Every finding below is reasoning from source unless marked EXECUTED (a `git` or `grep` command).

## Summary

- The mechanism is sound. I found no stop that loses or doubles a file change or a reply, and no entry that never ends, apart from the one the plan makes itself with `v: 2`.
- The plan defends against "today's main". No release holds today's main. That makes `v: 2` and the two record shapes cost without benefit.
- One guarantee is weaker than the plan says: a call to a picked outside server, made before the question, can be made again by the continuation. Only untested wording stands against it.
- Four changes are named. One product question goes to the maintainer.

## MISSED INSIGHT

The pause format has never shipped. CONFIRMED, EXECUTED:

- `git tag --contains 676227637` (the first pause commit, dated 2026-12-26): no tag.
- `git ls-tree v0.1.5`: no `server/node/schedulePauses.cjs`, no `pausedCall.ts`.
- `git show v0.1.5:server/node/scheduleOutbox.cjs`: `KNOWN_NEEDS = ['tool-outcomes', 'external-transfer']`. No `paused-call`.
- `.github/workflows/docker-publish.yml` lines 5 to 8: an image is published only for a pushed `v*` tag.

So every released build ignores the pause folder and holds any `paused-call` record as unknown. "Today's main" exists only on a server someone runs from main, and its entries live at most 7 days. The forever contract (MC-350) starts with the first release that ships pauses. The plan pays for compatibility with a build no user has.

Second point, from `schedulePauses.cjs` line 128: `validEntry` already refuses an unknown state. `continuing` alone makes an entry `unreadable` to a B2 build. `v: 2` adds nothing for that state.

## RECOMMENDED STRATEGY

### Answers to the five questions

1. Smaller mechanism.
   - Second loop through `produce`: keep. The resume loop is built to do one thing (`scheduledRun.ts` 586 to 600: ceiling always false, a request that fails, no services, `tokensLeft: null`, usage dropped, and the approver that says `once`). Going on in it means replacing five members of a live loop. The fresh loop costs two seeds (`rounds` on the state, `covers` in the WeakMap of `folderTier.ts` 167). It also kills M19b by construction.
   - `v: 2`: drop. See change 1.
   - Two routes: keep both. `again` is needed. `continue` is not needed for "nothing lost, nothing twice": `resuming` with an unknown claim already never runs again. It buys one thing, the exact line after a cut-off continuation ("change made, then cut off" instead of "may have changed, check the file"), and it gives `again` and a reply one clear state to come from. B1 reserved it (2600 DESIGN section 13). That is worth one route. Say this reason in the plan, so a reviewer does not ask for more around it.
   - New token with `calls`: keep the token, change the shape. See change 2.
2. Stored forms we would regret: `v: 2`, `calls` beside `call`, and six names. See changes 1 to 3.
3. Commit order: right. See "Commit order" below for the two small points.
4. `RunPart`: realistic, no larger refactor hidden. Three traps, below.
5. Not worth its cost: `v: 2` with M15 and T39; the second record shape; the checked-in base fixtures of T20. The Stop button is a maintainer question (below).

### Change 1: no `v: 2`. Entries stay `v: 1`; `continuing` is a new state.

- Failure it prevents: a second version that every later reader must treat exactly like the first, for all time. `v` would mean "this run went on", which `run.asked` and the state already say. And on a B2 build a v2 question is frozen: nobody can answer it, the viewer cannot remove it (`remove` refuses `unreadable`, line 747), and it takes one of 8 places.
- How a user reaches the case v2 guards: only by running a build of main from between B2 and B3 over entries of B3. No release is such a build. With v1, that build makes the change and lands the last step with no reply. The plan already accepts exactly this for an old runner tab on a new server (its compatibility table). So v2 guards one path and leaves the twin path open.
- Smallest correction: write `v: 1` always. Remove the v2 rows, M15 and T39. T19 keeps the state checks.

### Change 2: keep `blob.call`; add `blob.earlier`. Do not replace `call` with `calls`.

- Failure it prevents: two record shapes for ever. Each reader must then branch: the intake (`scheduleIntake.ts` 565 to 569), the server's deny check (`schedulePauses.cjs` 712 to 714), `fitMembers`, the step builder.
- How it is reached: every continued run writes the second shape. Normal use.
- Smallest correction: `call` stays the call the entry ended on, as today. `earlier` is optional: the calls asked before it, in order. Steps are `earlier` then `call`. The reason for no reply stays on `call`. A run that never went on then gives today's bytes with no second code path, and the server's deny check does not change.
- Keep `paused-run` in `needs`. It costs one string. If a release is ever tagged with B2 alone, it is the only thing that stops that build from importing a continued record as one bare step.

### Change 3: fix the names and the read rule before the first entry is stored.

Failure it prevents: names that mislead for as long as the form lives. Reached by every reader of the format, not by a user path. Each correction is a rename now and impossible later.

| Planned | Problem | Use instead |
|---|---|---|
| `run.done` | holds `denied` and `called` rows too | `run.rows` |
| row `outcome: 'done'` | the landing record and `PausedCallOutcome` say `ran` | `'ran'` |
| row `asked?: true` | `run.asked` is a number, the row's is a flag | `byAnswer` |
| row `url` = `'internal:folder'` or the word `'service'` | not a URL | `kind: 'folder' \| 'service'` |
| row `target` and `summary` | the same path twice (`redactedStepSummary` is the path, or `from -> to`); the cleaned form of the note is frozen into storage | store `path` once (`to` for a move, `server` for a service); build the note line, the step text and the window line when used |
| top level `first` | first what | `firstQuestion` |
| `then` on the last call | says nothing; and it is copied into the saved turn's step, so it lives in store2 and `.rtb`, longer than any entry | `noReply` |

Read rule, one sentence in the plan: the server checks `run` strictly on create and `again`; every reader is tolerant. Unknown members of `run` and of a row are kept and ignored. A `run` a reader cannot use counts as absent (the entry then ends as today). It never makes the entry `unreadable`. A count above 3 is refused on write only. Reason: `endWaiting` returns without a finish when the page cannot read the entry whole (`scheduledRun.ts` 510 to 513), so a page reader that is stricter than the server leaves an entry nobody ends.

### Change 4: settle the outside-server repeat before stage 3.

- Failure: a message is sent twice. A run calls a picked server (post, send), then a file change waits. After the answer the model starts from the saved turns. A call to a picked server passes the gate with no question (`unattended.ts`, `unattendedGate`: a pick's address answers null). `already` covers folder changes only. So the only guard is the third note block, and its wording was never run against a model. The live check measured file notes only, and there both OpenAI models repeated work in 13 and 20 of 20 runs when they had chosen the name. A sent message cannot be undone.
- How a user reaches it: a schedule with a picked server and "pause", whose task sends first and writes after. Occasional use.
- Note: 2323 DESIGN section C refused an exact repeat of a third-party call in code. The plan drops that, because a refused repeat also blocks a read the run needs again. That is a real trade-off. It is the maintainer's, not the designer's.
- Smallest correction: see NEXT INVESTIGATION. Stages 1 and 2 do not depend on it.

### Commit order (question 3)

Checked: answer, claim, change, `continue`, requests, `again`, `finish`, intake, with a stop after each. Result: a recorded change runs at most once (the claim is on disk before `callTool`; an unknown claim is never run). A continuation starts at most once (`continuing` is on disk before the first request; an entry met at the start of a step is never run). One reply at most (one key; `outbox.has` answers `exists`; the pair import is by turn id). Every state has an end at the next pass or at the deadline. The premise that a kept finish adopts the listed claim is CONFIRMED (`resumeWaiting`, lines 772 to 780), so invariant 3 is needed and right.

Two small points, one test each, no new mechanism:

- `stepWaiting` tests `resuming` with an unknown claim first, then Deny, then expiry (lines 696 to 707). `continuing` with an unknown claim must be tested in that first place too. Otherwise a change that was made, answered close to the deadline, is reported as "Not changed. The time limit passed first." Add to T10: row 6 met after the deadline, for Allow and for Deny.
- `createPauseApprover` calls `endStopped` when the run was stopped, also after an unclear store (`pausedCall.ts` 526 to 527). With `again` that sends a finish after an unclear `again`. It is harmless: a stored question of a stopped run should end, and a question that was not stored is refused with 409 and lands next pass with the listed claim. But it contradicts invariant 3 as written. Word the invariant "unless the run was stopped", and let T13 cover it.

### `RunPart` (question 4)

`produce` touches the ticket in two places only (`noteAttempt` line 1377, `deliverNode` line 1420). CONFIRMED. The seven parts of `RunPart` match what the function reads. Three traps for the coder's brief:

- The hold's abort writes a `ResumeContext` (line 728). `produce` reads a `RunContext`. Stop, the minutes limit and a restore must reach the object `produce` reads. One object, or a forward.
- An unclear `again` leaves `produce` with reason `not-delivered` (lines 1193 to 1194), the same word as a reply the server did not take. `continueRun` must branch on `ctx.cause`, not on the verdict's reason. M4 covers it.
- `pauseApprover` and `createPauseApprover` are part of the change (`create` against `again`, the totals of earlier parts, the rows). Stage 5 is larger than stage 4. The size estimate still holds.

T34 (all existing runner tests unedited) is the right guard for stage 4.

### For the maintainer (product, not the designer's to decide)

- Outside-server repeat, after the live check (change 4).
- Stop button for a continuing run (plan's open item 4). The main switch, the minutes limit, the rounds and the day's tokens already end a continuation. The button costs a Stop mark that is no longer tied to a claimed slot (`scheduleStateNode.ts` 455 to 456 says a mark never outlives its claim), edits in three state files, M24 and a cleanup in `chargeScheduleDay`. Offer: "In this ticket" / "Not in this ticket, build later". If cut, `noReply: stopped` stays for the main switch.
- For the PR body, one line: after a continued run replied, the schedule row still reads "Last: stopped to ask you" until the next slot, because the ledger entry stays `failed: paused` (`runCopy.ts` 131).

## NEXT INVESTIGATION

1. Release order. Ask lane A: can a release be tagged from main before #2602 merges?
   - No: changes 1 and 2 as written; T20 shrinks to "a run that never goes on gives the record the existing tests expect".
   - Yes: still changes 1 and 2. Then `paused-run` is what protects that release, and T20 keeps one fixture of that release's own record.
2. Outside-server block. A live check like P0 (needs the maintainer's approval; synthetic data): each of the four formats, 20 runs, a task that calls a sending tool and then writes a file, the planned third block in the request. Count repeated sends.
   - 0 repeats in every format: build as planned, state the count in the PR.
   - Any repeat: ask the maintainer. Options: refuse an exact repeat of an earlier outside call in code (a read with the same arguments is then refused too); no continuation once the run has called an outside server (the change only, as today, and the card says so); go on with the note only.
   - No live check wanted: ask the same question without the numbers.

## DO NOT

- Do not go on in the resume loop. It carries the one-use approver; that is the M19b defect by design.
- Do not replace `v: 2` with another marker. Nothing needs to keep a B2 build off these entries.
- Do not drop `continuing` to save a route without telling the maintainer. The cut-off line would then say "may have changed" for a change that was made.
- Do not add a ledger form for the continuation (2600 section 13 expected one). `chargeScheduleDay` is the smaller way and is enough for the day count.
- Do not make readers reject on the number 3. It is a ruling, and a ruling can change.

## UNCERTAINTY

- No code was executed. The crash rows were traced by reading `scheduledRun.ts`, `pausedCall.ts`, `schedulePauses.cjs` and `scheduleIntake.ts`; T10 to T13 remain the proof.
- "A B2 build degrades safely on a v1 later question" is traced through `validEntry`, `claim`, `runResume`, `readStoredEntry` (drops `run`) and `finish`. Not run.
- How often a model repeats an outside call with the planned block is unknown. That is the point of investigation 2.
- I did not read the adapters' loop bodies or the Svelte files. The plan's "calls are awaited one by one" premise stays as the plan marks it.
- `git` reads were made in the worktree at ccac28944; tags are those present locally (`v0.1.1` to `v0.1.3`, `v0.1.5`; `v0.1.4` is not a local tag and was not checked).

## Evidence (files read)

`Agents/stages/2602/DESIGN.md`, `SIZING.md`, `Agents/mc/pauseb3.md`; `Agents/stages/2600/DESIGN.md` sections 5 to 7 and 11 to 13; `Agents/stages/2323/DESIGN.md` sections C and D; `Maintainer-Context.md` MC-14701, MC-14708; `Agents/mc/pauseb1.md` MC-16416, MC-16417. Source: `server/node/schedulePauses.cjs` (whole), `scheduleOutbox.cjs` (needs handling), `src/ts/process/utility/schedules/scheduledRun.ts` lines 1 to 1538, `pausedCall.ts` (whole), `scheduleIntake.ts` 380 to 709, `unattendedRun.ts`, `nodePauses.ts`, `runCopy.ts` 125 to 136, `scheduleStateNode.ts` and `nodeRunnerPoll.ts` (Stop mark lines), `src/ts/process/mcp/unattended.ts` (whole), `folder/folderTier.ts` (whole), `toolAuthorize.ts` 836 to 1125, `request/toolLoop.ts` (state members, `redactedStepSummary`), `src/lang/en.ts` (pause strings), `.github/workflows/docker-publish.yml` 1 to 20, `Agents/Live-State.md` lines 17 and 23.
