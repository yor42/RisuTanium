SIMPLIFY: make the resume one try whose claim comes before the run slot, so an approved call that cannot start ends at once as `refused` with its own reason, and give the runner page's folder requests a time limit instead of abandoning them; this needs one maintainer decision, because the user then sees "not made" within a minute instead of a silent wait until the deadline.

# #2600 (durable pause B1): senior-advisor direction after three Gate 1 rejects

Dispatch `pauseb1-advisor-g1r3`. Trigger: three consecutive substantive `[REJECT]` rounds (GATE1-r1, r2, r3), `docs/workflow/gates.md:100`.
Labels: READ = opened at 4e467adfe in worktree `pauseb1`. RAN = executed here. INFERRED = reasoned from READ facts. SC = `src/ts/process/utility/schedules`.

## Recommendation

**SIMPLIFY.** Keep the store, the routes, the claim, the revocation and the landing as r3.3 has them, and rewrite only the resume step (section 10) to the shape an ordinary run already has: claim, then a synchronous stretch, then the work, and every exit after the slot ends the entry. Close the open-request fault where it is, in the folder request of the runner page, as its own small ticket before B1.

If the maintainer wants the call tried until its deadline, the fallback is PATCH with rule 1 below in place of the reviewer's correction (a). Correction (a) as written does not close G3-1 (see "Comparison").

### Rules r3.4 should state

1. **Requests end.** On the runner page every folder request has a time limit that also covers reading the answer, and the request is aborted when it passes. A read that meets it answers `io`, a write `unknown`, as a failed request does today. Only the runner boot sets the limit; every other page is unchanged. This is a separate issue and PR that merges before B1 (maintainer question 2). r3.4 cites it as a premise.
2. **Nothing is abandoned.** The resume never stops waiting for a loop build while its request is open. The 30 s limit on step 8, the sentence "it holds nothing open" and the build half of M77 go. The waits of a try are bounded by rule 1, by the 15 s of the schedule requests and by the minutes limit.
3. **Order of a try.** Checks that take nothing (steps 1 to 6 of r3.3) → ticket hold → claim → one synchronous stretch (the check again, the abort signal, then the run slot) → loop build → `callTool` → `finish`. The claim comes before the slot and before the loop.
4. **Once the slot is taken, the entry ends in that try.** Every exit after the slot is a `finish` that was answered, or a landing header kept in memory that step 1 of later passes delivers without a slot. There is no third end.
5. **What cannot start is an outcome.** After the claim, each of these ends the entry with `refused` and one new reason value (for example `unavailable`): the stretch's check is not `ok` for a reason other than a changed schedule, the slot is refused, the loop is null, throws or lacks the recorded tool, or a read of the entry or of the authority gets no clear answer. A changed schedule keeps `schedule`, a voided approval `revoked`, a passed deadline `expired`. Nothing was dispatched, so the record never says `error`, `interrupted`.
6. **Repeats stay inside the try.** A read without a clear answer may be repeated as the plan already does elsewhere (now, 2 s, 4 s). Nothing about a try is carried to a later pass except the claim id and the landing header.
7. **Before the slot, an entry is ended or left untouched.** Left untouched means: no slot, no hold kept, nothing written. The cases are a busy conversation, a full outbox, `later`, an unreadable state document, the global switch off, and a claim request without a clear answer. The next look is the next pass. A claim whose answer was lost is claimed again with the same id by the next pass, as r3.3 has it, without the 60 s rule.
8. **One claim per pass.** A pass asks the `answered` entries in the order of their answers, one claim request each, and runs the first one that is claimed. The plan states the longest time this can hold up the due slots (8 requests of 15 s).
9. **Budget table.** r3.4 lists everything the resume can repeat, its pace, what one repeat holds open or writes, and the bound per entry. Two bounds must appear: an entry writes at most two approval-log entries in its life (`once`, and `revoked` if it then did not go), and no folder request of the resume outlives its limit.
10. **No approval while the folder is off.** The answer route refuses a `once` while the assistant's folder switch is off (maintainer question 3). Such an approval can never run: see MISSED INSIGHT 1.
11. **No one-use token.** Step 10's token, its condition in the approver, M14 and the second half of R9 go.
12. **Invariant 14 becomes:** the runner takes a run slot for an entry only under a claim made in the same try, at most once per entry and page life, and for at most one entry per pass. **S19 becomes:** approved calls whose folder is off, missing or not answering each end with one `refused` step that says so; no folder request stays open; schedules that fall due run on time.
13. **Reproducers of the earlier blocking findings.** G2-1: runner started through `start()`, eight approved entries whose loop is never ready: exactly eight slots are taken in ten minutes, each entry has one record, a due slot is claimed after at most one try, and a ninth entry that can start writes once. G3-1: eight entries over at least five assistants whose folder route never answers: every folder request was aborted by its limit, at most one is open at any time, a due slot runs. G1-1 and G1-2 keep R1, R5, P6, P11 with M55 to M57.
14. **`readAuth` conflates two answers (G3-2).** The resume's own reader gives three: authority, a readable "off", no clear answer. "Off" gives `stopped`; no clear answer gives rule 5. The distinction no longer decides whether a claim is kept.

## Summary

- The chain the round 3 reviewer names is real and it is the shared cause of the last two rejects. It is two causes, not one: the plan lets a call be tried without end, and the runner page's folder requests never end. G3-1 is where they met.
- The plan's size is not a cause of defects. Outside section 10 no blocking finding has appeared since round 1.
- The reviewer's smallest correction (a) leaves G3-1 open when five or more assistants are affected. RAN.
- One product choice was never put to the maintainer: what happens to an approved change that cannot start. Three minor corrections decided it step by step. It should be asked now.
- A fourth round of the same kind is likely to fail again on whatever rule the patch adds.

## ROOT CAUSE

**Cause 1, in the plan.** r3.x adopted an unstated requirement: an approval must never be spent by a failure before the dispatch. It entered through four minor corrections, never as a requirement and never as a ruling: ADVISOR-r3 M-4 ("claimed again on the next pass") and M-8, G1-7 ("leave the entry unclaimed for the next pass"), G2-4 ("keep the claim"). MC-16415 rules only the deadline. Each correction turned the resume a little more into a retry scheduler: a pause rule, an order rule, a rule per pass, two time limits, a third kind of end, a kept claim.

**Cause 2, in the source, older than the plan.** A folder request of a Node page has no time limit and takes no abort signal: `src/ts/process/mcp/folder/folderBackendNode.ts:63-73` and `:79-93` (READ). The runner page's schedule requests have 15 s (`SC/nodeRunnerTransport.ts:10`, `:80-83`, READ). The r3.3 designer saw this ("found while checking G2-1") and treated it at the caller, with a race that gives up and leaves the request open.

**How the findings map.**

| Finding | Cause 1 | Cause 2 |
|---|---|---|
| G1-7 readiness before the claim | introduces the repeated try | |
| G2-1 the runner spins | the entry is left after a slot was released; a released slot starts a pass at once (`SC/scheduledRun.ts:1147-1166`, `:1184`; `utilityRuns.svelte.ts:72-84`, `:105`, READ) | |
| G2-3, G2-4 first half, G3-2 | rules that exist only to keep a claim | |
| G3-1 open requests | one request per try | the request never ends |
| G1-1 content in the step, G1-2 stale deny | no | no |

So the chain explains both blockers of rounds 2 and 3 and five of the eight findings of those rounds. It does not explain round 1. The reviewer's sentence "all three come from one choice" is right for cause 1 and leaves out cause 2.

**Size.** The plan file grew 39.9, 53.8, 79.5, 96.4 KB over four revisions (RAN, directory listing). Section 10 is 98 of 819 lines of r3.3 and holds every blocking finding since round 1. The server part, the claim and the revocation were checked sound three times. Size makes each review dearer; it did not cause the rejects.

## MISSED INSIGHT

1. **An approval given while the folder is off can never run.** The server gives an epoch only for a folder that is on, and mints a new one at every turn-on (`server/node/workspaceState.cjs:407-418`, `:419-433`, READ). r3.3 stores `epoch: null` for such an approval and voids an approval whose epoch differs (sections 5 and 8). Turning the folder on therefore always voids it (INFERRED). G2-1's own sequence, the most reachable stuck case, was retried for up to seven days for nothing.
2. **The runner already has the shape.** An ordinary run claims first (`SC/scheduledRun.ts:502-512`), then rechecks and takes the slot in one synchronous stretch (`:560-622`), and a failed stretch settles the slot with a reason (`:623-626`). It never goes back to try the same slot again (READ). The resume left this shape to save the approval.
3. **Correction (a) is scoped too narrowly.** It allows one open request per assistant. The browser has six connections and the feed holds one. The cap is eight entries. Five assistants on one dead mount are enough. RAN below: 5 and 8 requests left open.
4. **HTTPS does not help.** `server.cjs` starts `https.createServer` or `http.createServer` (`:4071`, `:4079`) and never HTTP/2 (RAN: grep `http2` over `server/node/*.cjs`, 0 hits). So the limit of six holds with a certificate too, unless a proxy in front speaks HTTP/2 (INFERRED). This settles one "not checked" item of round 3.
5. **The existing fault is worse than "waits".** An ordinary tool run awaits its loop with no limit (`SC/scheduledRun.ts:719`), and the folder resolution looks at the abort signal only before it starts (`runScope.ts:78`). The minutes timer only aborts the signal (`:631-634`). The pass awaits the run (`:1124`), a held ticket postpones every reload (`SC/runnerPage.ts:263`, `:291`), and the supervisor watches a page timer (`server/node/scheduleRunner.cjs:748-770`). So one folder check that never answers stops every schedule until the runner's browser is restarted, and the supervisor does not notice (READ and INFERRED). Rule 1 ends this for folder requests, whether or not B1 is built.
6. **Unbounded tries multiply every side effect.** The approval log is a ring of 1,000 entries (`src/ts/process/mcp/toolAudit.ts:23`, `:455`, READ). Under r3.3 a try that fails after the log write leaves `once` and `revoked` and "the next try logs again", once a minute. If that failure persisted, the ring would be full in about 8 hours and other runs' entries, which decide "Undo is gone", would be pushed out (INFERRED; it needs the second authority read to keep failing while the first succeeds, which is unlikely). It shows the class the next round would look into.
7. **B3 replaces this step.** r3.3 section 13 and ADVISOR-r3 question 2 both say a continuing resume needs a ledger claim, Stop and counting. B1's resume is provisional. "Safe and plain" is the right bar for it, not "never loses an approval".

## Comparison of the options (brief question 2)

RAN, `adv2/run.ts`: the real lines `scheduleTimer`, `trigger` and `start` of `SC/scheduledRun.ts` (lines 1134 to 1198) and the real `utilityRuns` module, with a resume step of my own writing. All times 1:100, 10 minutes, every folder check never answers.

| Rule | 1 entry | 8 entries, 1 assistant | 8 entries, 5 assistants | 8 entries, 8 assistants |
|---|---|---|---|---|
| r3.3 (try each minute, give up at 30 s) | 7 tries, 7 left open | 19 tries, 19 open | 19, 19 open | 19, 19 open |
| r3.3 + correction (a), per assistant | 1 try, 1 open | 1 try in all, 1 open | 5 tries, **5 open** | 8 tries, **8 open** |
| r3.3 + request limit (d) | 7 tries, 0 open | 18 tries, 0 open | 18, 0 open | 18, 0 open |
| one try, claim first, give up at 30 s | 1, 1 open | 8, **8 open** | 8, 8 open | 8, 8 open |
| one try, claim first, request limit | 1, 0 open | 8, 0 open | 8, 0 open | 8, 0 open |

Passes in the one-try rows: 10 to 13 in 10 minutes, so the pass loop does not repeat. Longest time between two looks at the due slots: 0.35 to 0.97 s scaled in every row. Limits of this evidence: "left open" follows from my model of a try; what the run shows is the try count and that the real pass loop stays quiet. That Chrome frees a connection on abort is the round 3 reviewer's measurement (`g3/pool.mjs`), not repeated.

| Option | Findings it removes | Becomes unnecessary in r3.3 | Remains exposed | Rough size against r3.3 |
|---|---|---|---|---|
| **a.** No new build while an abandoned one of the same assistant is open | G3-1 for fewer than five assistants | nothing | Five or more assistants (RAN). Made page-wide instead, one dead folder stops every resume. The abandoned gate call after the claim needs the same memory. The existing fault at `:719`. Cause 1 whole | +15 to 20 lines, R20 (c) longer, +1 mutant |
| **b.** A bounded number of tries, then `refused` | The seven-day tail of G2-1 | M75 matters less | G3-1 stays: 3 tries for 8 entries is 24 requests. A count kept in memory is lost at a reload (r3.3, section 10: "The new page has no notes"), so the bound holds only per page life; a durable count needs a runner write per try. The pause rule, the order rule and the kept claim all stay | +15 lines in memory, or +40 with a stored count and one more route check; +1 mutant; product-visible |
| **c1.** One try; what cannot start ends at once (rules 3 to 8) | G2-1 by construction, G1-7 and G2-4 first half by decision, G3-2 as a load-bearing point | The rule "one try a minute", the order rule, the third end, the measurement table, the kept claim after a failed read; R20 as written, R21's first three cases, half of R15; M63, M74, M75, M76, M78; invariant 14 and S19 as written; the risk "a stuck approval is quiet" | G3-1 without (d): 8 open (RAN). A failure in the seconds after the claim spends the approval (by decision). "May have run" when the page dies between claim and dispatch (already accepted) | about -40 application lines, -150 to -250 test lines, 5 mutants fewer and about 3 new; product-visible |
| **c2.** The question goes back to waiting | as c1 before the claim | as c1 | Cannot be used after the claim (G1-3 rebuttal, accepted in round 2), so the loop must be built before the claim and outside the slot. One more runner transition on the server. A broken folder asks the user again and again | +25 server lines, +1 route or transition, P tests, more B2 work; product-visible |
| **d.** Time limit in the folder request (rule 1) | G3-1 whole, under any retry rule (RAN: 0 open) | The 30 s race, "holds nothing open", the build half of M77, R20 (c) as written | Cause 1 if used alone. Storage requests have no limit either (RAN: grep `timeout|AbortController|AbortSignal` in `storage/store/nodeHttpStore.ts`, 0 hits), but their disk also holds the schedule state, so that failure stops everything anyway. On the server a hanging file call still holds a worker thread per folder (INFERRED, Node's default pool of 4; no `UV_THREADPOOL_SIZE` in `server/`) | +15 lines in `folderBackendNode.ts` and `scheduledRunBoot.ts`, about 50 test lines, 2 mutants |
| **e.** Rewrite of the resume step | c1 is that rewrite | | | |

**What (d) changes for attended use.** Set by the runner boot only: nothing. Applied to every Node page instead: a folder request slower than the limit would show an error where it waits today. A 5 MiB write (`workspaceFs.cjs:25-38`, `WRITE_MAX`) from a phone on a weak link could then fail, and a write that meets the limit has an unknown outcome on the page while the server may still complete it. That is a product change in attended use and belongs in its own ticket, if wanted at all.

**On (e) and the gate rule.** c1 fits the MC-697 conditions by analogy: one subsystem behind the optional `pauses` seam, the routes and the stored shape unchanged, smaller than continued patching, the failure class gone. One condition does not transfer. "Keeps all working behaviour": nothing is built yet, and the one planned behaviour it drops is the product question below. If the maintainer chooses it, that choice is the approval the rule asks for, and the orchestrator may run r3.4 as a fresh Gate 1 with a fresh designer. I would not use the reset to lower the bar: see "Convergence".

A wider rewrite, a resume that runs through the ordinary ledger claim, is not available in B1. The ledger cannot claim a settled slot again (SIZING item 4), so it would change a stored format. That is B3's work.

## What to drop whatever the choice (brief question 3)

- **The one-use token**, with M14, the second half of R9, the words "while the token is armed" in invariant 2 and the arm and disarm in step 10. The resume calls `callTool` once on a loop without services and without a model (r3.3, section 10), so the approver cannot be asked twice (INFERRED from the plan). Two reviews and the earlier advisor said the same.
- **The 30 s race on the loop build**, with the abandoned build. Rule 1 replaces it.
- **Acceptance of a `once` while the folder is off**, with R20 (a)'s fixture.
- **The history inside the plan file.** Lines 687 to 768 of r3.3 are dispositions of earlier rounds. Move them to a file beside the plan.

Keep: `question` (in B1 every rise of the number comes with a changed `auth`, so it protects nothing by itself, but it costs one member and one check and B3 needs it), the Undo comparison, the revision queue, the `stopped` finish.

## Convergence, and what should change (brief question 4)

- The counts fall: 13, 6, 2 findings. The blockers do not: since round 2 each one sits in the text that the previous correction added. G2-1 is in G1-7's fix. G3-1 is in the limit that the designer added while fixing G2-1.
- Correction (a) would add a fourth memory rule. I can name its hole now (five assistants). So another round of the same kind is likely to reject again, or to accept a plan with a known gap.
- A round converges when the revision removes rules. r3.4 under the rules above is shorter in section 10 than r3.1 was.

Changes to the method:
1. **Ask the product question first.** `gates.md:100` ends: do not patch one edge case "without ... asking the maintainer about a product constraint". The question was never asked.
2. **Write section 10 as a difference from `runClaimed` and `produce`**: "as an ordinary run, except ...", with one table of exits whose columns are slot taken, claim made, entry state after, what starts the next pass.
3. **Require the budget table (rule 9).** Any wait, repeat or memory note states what it multiplies. The reviewer checks the products.
4. **Review the change, carry the rest.** The Gate 1 brief for r3.4 names the sections that changed (10, the two tables of 7, 11's new reason, S6, S19, invariant 14, tests, mutants) and carries the "checked and sound" lists of rounds 1 to 3 as accepted. A fresh `opus-reviewer` still reads the whole plan once.
5. **Stage it.** The request limit first, alone, independent of the live check. Then B1.
6. **Set a stop.** If r3.4 is rejected on the resume step again, do not write r3.5. Take "is B1 worth building" to the maintainer together with the live-check numbers.

## RECOMMENDED STRATEGY

1. Ask the maintainer questions 1 to 3 below, now. The live check does not need to finish first.
2. On "report it right away": record the ruling in `Agents/mc/pauseb1.md` (Kind: product ruling), file the request-limit issue, and dispatch a fresh designer for r3.4 with the rules above, GATE1-r3.md and this file.
3. On "keep trying": r3.4 is r3.3 with rules 1, 2, 9, 10 and 11, and with one added rule: a try that wrote an approval-log entry and did not dispatch ends the entry. Correction (a) is not used.
4. Carry into the r3.4 brief, unchanged: the accepted limitations of r3.3's risk list; premises 17, 18 and 19 as not verified; the unchecked line estimates; that the build still waits for the live check and the maintainer (MC-16410, MC-16413); that `Agents/mc/pauseb1.md` is untracked and must be in the PR.

## Maintainer questions

**1. An approved file change cannot start because the assistant's folder or the server does not answer. What should happen?**
- **Report it right away (recommended).** The runner tries for a few seconds. Then the conversation shows that the change was not made, and why. To get the change, run the task again or wait for the next scheduled run. Smallest design; the user learns of a broken folder in about a minute.
- **Try for a few minutes, then report.** Three tries a minute apart, as round 3's reviewer suggested. Keeps part of the retry rules.
- **Keep trying until the deadline.** About one try a minute until the approval expires (24 hours by default). The conversation shows nothing until then, and then says the change was not started in time. This is the plan as rejected; it needs the most rules, and rounds 2 and 3 failed in them.
- **Ask me again.** The question returns to waiting with a note that it could not start. Needs one more step on the server and more work in the answer screen (#2601).

**2. The runner page waits without limit for a folder request. This fault is in 0.1.4: a folder on a drive that stops answering holds every schedule until the runner is restarted. Fix it as its own ticket now?**
- **Yes, on the runner page only (recommended).** Its folder requests end after a limit of about 30 s. Nothing changes in the browser or on the phone.
- **Yes, on every page.** Attended use changes too: a folder request slower than the limit shows an error instead of waiting, and a large upload on a weak link could fail.
- **Only inside #2600.** It ships with B1, if B1 is built.
- **Not now.**

**3. Approve is pressed while the assistant's folder is switched off. What should the server do?**
- **Refuse it (recommended).** Nothing is stored and the question keeps waiting, so the answer screen can say that the folder is off. Such an approval could never run anyway.
- **Accept it.** As the plan has it: the approval is stored, and turning the folder on asks the user again.

## NEXT INVESTIGATION

| Observation | If A | If B |
|---|---|---|
| Maintainer answer to question 1 | "Right away": rules 1 to 14 | "Keep trying": strategy step 3. "A few minutes": rules 1 to 14 with more repeats inside the one try, not across passes. "Ask again": the designer first costs a runner-only transition from `answered` to `waiting` |
| Does releasing a ticket hold start a pass? (r3.3's table says no; I did not reopen `scheduleClaimRegistry.ts`) | No: hold before the claim, as rule 3 | Yes: send the claim without the hold and take the hold in the stretch |
| What does `callTool` answer on a loop that lacks the recorded tool? | A clean refusal before any dispatch: the explicit check only chooses the reason | Anything else: the check before `callTool` is required |
| Can a legitimate folder operation of the runner page take longer than the limit? Check `LIMITS` (`workspaceFs.cjs:25-38`: write 5 MiB, walk 5 s) and the one-at-a-time queue per folder (`:331-350`) | No: 30 s | Yes: raise the limit and state the arithmetic of a whole try |
| The live check says B1 is not built | The request-limit ticket still stands on its own | |

## DO NOT

- Do not add the abandoned-build memory of correction (a). Per assistant it leaves five or more requests open; page-wide it lets one folder stop every resume; either way the request stays open.
- Do not bound the tries with a count in the page's memory. A reload forgets it.
- Do not put a time limit on attended folder requests inside #2600. It changes what an attended user sees.
- Do not return a claimed entry to `waiting`. The server cannot know that a claimed call was not dispatched (accepted in round 2).
- Do not reopen the store, the routes, the revocation or "the page runs the call". Three rounds found the first three sound, and MC-14708 settles the fourth.
- Do not let the fresh designer re-derive section 10 from r3.3's eleven steps. Start from `runClaimed`.
- Do not start a fifth round of the same kind.

## UNCERTAINTY

- The one-try rules are direction, not a traced design. The `adv2` run models the resume with a step I wrote; it proves the pass loop's behaviour and the counts, nothing about the real gate.
- The limit of 30 s is a proposal. I did not measure a folder operation.
- A dead mount was not reproduced. That a file call on one hangs is general platform knowledge, as in round 3.
- The connection limit and its release on abort rest on `g3/pool.mjs`, which I did not run again.
- Rule 1 cures the wait at `:719` for folder requests only. I did not trace `services.open` (`SC/unattendedRun.ts:37`), which the resume does not use.
- All line and mutant counts here are rough, and the plan's own estimates were never checked.
- I did not read the live-check output files and did not wait for the check.

## Evidence

- Snapshot: RAN `git rev-parse HEAD` → `4e467adfe78c62b9661f4828165dc7a7a0e6a942`; `git status --short` → two untracked paths, `Agents/mc/pauseb1.md` and `Agents/stages/2600/`.
- Read whole: DESIGN-r3.3.md, GATE1-r1.md, GATE1-r2.md, GATE1-r3.md, ADVISOR-r3.md, INV-pageexec.md, SIZING.md, `Agents/mc/pauseb1.md`, `SC/unattendedRun.ts`, `nodeWorkspace/nodeWorkspace.ts`, `mcp/folder/folderBackendNode.ts`, and `g3/build.mjs`, `harness.ts`, `run.ts`.
- Read in part: `SC/scheduledRun.ts` 380-1234; `SC/nodeRunnerTransport.ts` 1-130; `utilityRuns.svelte.ts` 60-163; `runScope.ts` 60-137; `mcp/folder/folderConsent.ts` 600-700; `mcp/folder/folderGate.ts` 345-375; `mcp/toolAuthorize.ts` 28-48, 489-507; `abortRace.ts` 1-60; `SC/scheduledRunBoot.ts` 42-100, 325-382; `SC/scheduleGrace.ts`; `server/node/workspaceFs.cjs` 25-55, 300-350, 407-447, 1150-1200; `server/node/workspaceState.cjs` 396-464; `server/node/server.cjs` 4060-4095; `server/node/scheduleRunner.cjs` 740-775; `docs/workflow/gates.md` 94-102.
- Greps (RAN): `http2` in `server/node/*.cjs`, 0 hits. `timeout|AbortController|AbortSignal` in `storage/store/nodeHttpStore.ts` and `storage/nodeStorage.ts`, 0 hits. `UV_THREADPOOL_SIZE` in `server/` and `package.json`, 0 hits. `AUDIT_MAX_ENTRIES` in `toolAudit.ts`: lines 23, 455, 473.
- Experiment (RAN, Node v26.13.0): `adv2/build.mjs`, then `adv2/run.ts`. Output as in the first table of "Comparison". 20 rows, all listed.
- Not taken from source by me, reused from the dossier: the peer feed's connection (`server.cjs:3154`, `:3179-3213`), the hold's registry calls, the limit of six connections.
- Not run: tests, builds, `pnpm`, `p0.mjs`, LSP, any browser. No network. No key, keystore or `RISU_P0_*` variable was read. No repository file was written.

## Artifacts

- This file.
- `C:/Users/yoonc/AppData/Local/Temp/risu-b715/pauseb1/adv2/`: `build.mjs`, `run.ts`, and the generated `harness.ts` and `utilityRuns.ts`. No process of mine is left running.
