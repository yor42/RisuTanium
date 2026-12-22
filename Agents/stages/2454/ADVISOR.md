PROCEED WITH CHANGES: the shape is right (folder tier plus the #2457 workspace, no new store); build S4a-1 and a re-cut S3b-1 now, but S3b-2 is not build-ready: it has no rule for a run that changed files and then failed, no retry or budget rule for a tool loop, and it turns three attended "ask" fallbacks into silent unattended denials that no ruling chose.

# Senior-advisor challenge: plan r2, Node always-on S4a (#2453) and S3b (#2454)

Dispatch nodes3b4a-adv-r1, 2026-12-22. Trigger: expensive-to-reverse plan before implementation (standing use), so the dispatch is eligible. Direction only; no code, no repository write. Plan read: `C:\Projects\RisuAI\.claude\worktrees\nodes3b4a-design\Agents\stages\2454\PLAN-S3b-S4a.md` (r2, sha256 681BA824...D6CD90, identical to `%TEMP%\nodes3b4a\PLAN-S3b-S4a.r2.md`).

## Summary

- **Token: PROCEED WITH CHANGES.** 12 changes (C1-C12). No RETHINK: I found no materially simpler mechanism that meets MC-14240, MC-14693, MC-14697, MC-14762 and nodes3b4a-P1..P3. Rulings are not reopened.
- **Blocking caveat (S3b-2 only).** C1, C2 and C3 change the outbox record and the unattended decision, both expensive to reverse. They must be settled before S3b-2 is accepted as a build plan, and C1 before S3a-2 fixes its delivery seam.
- **Not blocked:** S4a-1 (with C6, C7), S3b-1's schedule half (C4). S4a-D waits for a one-hour spike (C8).
- **Maintainer questions:** 4 now (QA-1..QA-4), 2 conditional (QA-5, QA-6).
- **What I did not do.** Nothing was executed. Every behaviour statement is read from source at the worktree's base `8262c0059` or INFERRED and marked so. Docker and Chromium sandbox statements are general knowledge, not a pinned source. Sizes are judgement.

## ROOT CAUSE

The plan was designed call by call, not run by run. It specifies precisely what one tool call may do (`decideToolCall` hooks, tier cover, ceiling) and reuses the attended path so the conditions cannot drift. It does not specify what a whole unattended run is once it has side effects: what happens when it is retried, times out, exceeds a budget or is interrupted after changing files. The r2 plan has zero occurrences of "retry", "transient", "interrupted", "minutes", "tokensPerDay" or "rounds" (Grep, case-insensitive, 0 matches).

Second cause: the attended tier was built with a card as its fallback. Every condition that "keeps its card" on desktop becomes a refusal when nobody can be asked. The plan carries those conditions over as mechanism and lists one of them as a proposed limitation (L-r).

Third cause: two designs (this one and #2457) and one unplanned ticket (S3a-2) are being fixed against each other on the same day. S3b-2 rests on 14 assumed interfaces (N-1..N-14) and 7 additions to a ticket with no plan (I-3, I-6, I-9..I-11, I-15, I-16).

## MISSED INSIGHT

1. **A failed run can leave file changes with no report and no Undo button.** `produce` ends without a reply record on timeout, Stop, restore, `cap-tokens`, exhausted transient failures and a supervisor restart (`scheduledRun.ts:449-457`, `:546-583`; D0 D-5 table). The minutes cap is 1 to 15, default 5 (`scheduleLedger.ts:39`). The plan puts the tool summary and the Undo reference (P3) on the `reply` record only. D0 D-13 reserved `kind:'exception-report'` for exactly this (`D0-DESIGN.md:385-388`); r2 does not use it. L-p covers exception detail, not the changes.
2. **Retries replay tool calls.** `produce` re-runs the whole request up to `MAX_ATTEMPTS` after a transient failure, 20 s and 60 s apart, reusing one loop state created once (`scheduledRun.ts:60`, `:438`, `:546-583`). With tools, attempt 2 repeats attempt 1's calls. Hash checks make most file repeats fail safely, but the model is told "changed" or "exists" for its own earlier work, the cover count carries across attempts (`folderTier.ts:112-125`, keyed by loop state), and tokens are spent twice.
3. **The day token cap is checked at the claim and between attempts, not between tool rounds** (`scheduleClaimPort.ts:295-298`, `:339`; `scheduledRun.ts:561-564`). `replyTokens` bounds one request (max 8,000). A tool loop is several requests with a growing prompt; nothing in the plan bounds the run.
4. **Three attended fallbacks become unattended denials.** Verified at source:
   - Count: `reserveFolderCover` allows the person's per-reply limit, default 20, max 50 (`folderTier.ts:29-31`, `:118-125`; `toolAuthorize.ts:656`). Change 21 of a run is refused.
   - Size: a move or delete of a file over 5 MiB has no Undo copy, so `binding.undo` is `no-copy` and the tier never covers it (`folderGate.ts:263-280`, `:294`; `folderUndoPlan.ts:13`; `folderTier.ts:103`). Moves are Scenario A's main operation.
   - Names: any leaf with one of about 70 extensions (`.js`, `.py`, `.sh`, `.url`, `.lnk`, ...), an execute bit or a `#!` start is never covered (`folderTier.ts:39-77`).
   The plan says "Mandatory human intervention. None added." In effect, the 21st change, any file over 5 MiB and any script-named file can be changed only with a person present. Direction section 6 (last sentence) and section 9 make that a maintainer decision (MC-091).
5. **The exception summary has no reason.** The record carries `{tool, cap, outcome, n}`. The person reads "17 changes not allowed" and cannot tell limit from size from name from a switch that is off. D0 D-13 forbids adding the reason later as a plain member; it would need a second `needs` token.
6. **`gen` reaches into the wrong subsystem and has an undefined case.** `lastSeenGen` is null until the page reads a readable schedule doc (`scheduleStateNode.ts:56-57`, `:155-156`), and a restore clear on an absent doc writes nothing (D0 section 3 seam obligation 4, F28). On a server that has never used schedules the stamp is undefined and a restore does not move it. T3b-7 says a gen-less `assistant:*` row is stale; the plan does not say what an attended "Always for this assistant" writes there (INFERRED: it would never hold). The file already has the right precedent: the delete row's `epoch`, honoured only under the current turn-on of its switch (`toolGrants.ts:20-24`, `:37`, `:322`; `toolAuthorize.ts:617-636`). A10's original text asked only for a recheck before the write, for a runner that received a remote "always" (`g1-r3.md:141`); with the asker deferred (MC-14692) the runner writes no grant at all.
7. **The worktree plan is a delta whose base is not in the repository.** r2 says S4a is "unchanged from r1 §S4a.1-S4a.4". The worktree path holds r2; r1 exists only as `%TEMP%\nodes3b4a\PLAN-S3b-S4a.md` (sha256 68EDFD98...). S4a-1's whole mechanism, acceptance, tests and mutants are in a scratch file.
8. **The soak measures a build nobody runs.** The override hangs on `import.meta.env.DEV`, so the soak runs on `pnpm dev:server`, the Vite dev server in front of the Node server (`util/devServer.mjs:1`). Memory (MC-14371), reload time and "no reload during a run" are then measured on unbundled dev modules with the HMR client, while operators get `vite build` output.
9. **The run's tool scope would be assembled twice.** The attended run owner builds rounds, sinks, the pure/delegate gates, the folder and the scope inline (`utilityConversation.svelte.ts:1909-2014`). The scheduled run builds a tool-free, `readOnly:true` scope (`scheduledRun.ts:438-439`). S3b-2's "runner loop factory" is a second copy of the same rules; W2a edits the first copy for the Node folder.
10. **The Docker positive path has no evidence and the default deployment probably fails.** See C8.

## RECOMMENDED STRATEGY

### Answers to the brief's questions

- **Simplest mechanism for A-D on Node?** Yes in shape. Authority = server switch (#2457) AND tier row AND arm `auth`; each layer is ruled. Reusing the tier cover inside `decideToolCall` with a fail-closed class list is sound. What does not pay for itself: `gen` (C5), a second scope assembly (C9), a hand-written container init (C8). What is missing: C1-C3.
- **Expensive to reverse, in order.** (1) Outbox record additions: summary shape, exception rows, Undo reference, the `needs` token (C1, C3 decide them now). (2) Definition members `tools`/`onException`: database, travel in fork backups; ruled by MC-14242 and MC-14633, additive, justified now. (3) Runner-key write families: ruled (P1); feasible as one predicate, since the write route decodes the hex `file-path` to the key name (`server.cjs:2466-2474`, `:2631`). (4) The tier row stamp (C5) and #2457's switch state file. (5) Docker image layout (C8). (6) Arm `auth`: device-local, cleared on restore, cheap.
- **Build order and split.** S4a after S3a-2 and before S3b is right (D0 advisor C2). S3b-1 as cut waits for all of W1, W2a, W2b although half of it touches none of them (C4). S3b-2 should not be gated now (C10).
- **Coupling with #2457.** C4, C5, C9, C12; X-3, X-6, X-7 in the plan are correct coordination items. X-6 is cosmetic: `journaledWrite` calls `resolveHeld` on every write (`folderUndo.ts:532`), so the runner does resolve other pages' old entries; the plan should not claim the runner resolves nothing.
- **Cheaper staged path.** S3b-1a now; grants-file work inside W2a; S3b-2 re-planned after S3a-2 and W2a merge; Docker after a spike.

### Changes

| # | What | Why | Evidence | Cost |
|---|---|---|---|---|
| C1 | Give a run that changed files but produced no reply a carrier: its counts, exceptions and Undo reference reach the person. Decide the record form now (D-13's reserved kind, or a ruled limitation via QA-2) and hand it to S3a-2 with I-10 | Insight 1. Recoverability is MC-14762's reason and P3's promise; a 5-minute default timeout makes this routine, not rare | `scheduledRun.ts:449-457`, `:546-583`; `scheduleLedger.ts:39`; `D0-DESIGN.md:385-388` | 60-120 prod, 100-180 test in S3b-2; one importer notice; format decided once |
| C2 | State the run rules of a tool-bearing run: no automatic retry after a tool call has executed (or why replay is safe); where the round limit comes from; what the cover count does across attempts; whether the day token cap is checked between rounds (QA-4); what a timeout mid-loop settles as | Insights 2, 3 | `scheduledRun.ts:60`, `:438`, `:546-583`; `scheduleClaimPort.ts:295-298` | 30-80 prod; rules, tests and one question |
| C3 | Take the three denials of insight 4 to the maintainer (QA-1) instead of listing L-r as proposed. Independently: every exception row carries a reason code (no authority, files off, class, change limit, no Undo copy, runnable name, log unwritable, workspace full, workspace off), and the set-time card says the limits that stand | Insights 4, 5; direction sections 6 and 9 | `folderTier.ts:29-31`, `:39-77`, `:103`, `:118-125`; `folderGate.ts:263-294` | reason code 20-40 prod, part of the record format; copy in 8 locales |
| C4 | Re-cut S3b-1. S3b-1a: definition members, arm `auth`, guard, hash, card switches, Tauri skip, Android refusal, locales; depends only on code at base, with "File operations" visibility behind a seam until W2a. The grants-file work (C6 conditional writes, the row stamp, the settings switch, the "Always" label) moves into W2a/W2b or a ticket right after W2b | S3b-1 waits on 900-1,350 prod lines of #2457 for no technical reason; the persisted definition member gets its `opus-reviewer` pass early and small. W2a is the first ticket that makes several Node pages write the grants file and already applies the same conditional-write fix to the journal index, so its tests (W2-T5) are written once against the final row | plan build table; WS "Build tickets"; `toolGrants.ts:387` | coordination with the nodews session; 80-150 prod lines change ticket, none added |
| C5 | Do not stamp tier rows with the schedule doc's `restoreGen`. Preferred: stamp `assistant:*` rows with a server-minted epoch of the workspace switch's turn-on, as the delete row does with its switch; W1's state file carries it. Fallback if W1 cannot: no stamp, A10 discharged by the server-side clears (arms and switches) and recorded as an accepted limitation | Insight 6. The epoch is order-independent, needs no schedule doc and sits where the server already checks each call. Guards are proportional: the residual without any stamp is a grant the person did give, outliving a restore through a millisecond race, with arms and switches already cleared | `scheduleStateNode.ts:56-57`, `:155-156`; `toolGrants.ts:20-24`, `:35-37`, `:307-323`; `g1-r3.md:141` | epoch: about the same lines as `gen`, one member in W1's file; fallback: minus 40-70 prod, minus T3b-7. Behaviour difference goes to QA-6 |
| C6 | Place one self-contained plan: inline r1's S4a unit into the repository file before it is accepted or committed | Insight 7 | file hashes; r2 line 36 | editorial |
| C7 | Run the S4a soak on a production-mode bundle built under a non-release mode that compiles the override in; the dist marker scan stays the guard for release output. If the dev server is kept, label every number dev-mode and repeat memory and reload at S4b on the release bundle | Insight 8; the soak exists so S3b is built on a runner proven in the form operators run | `util/devServer.mjs:1-6`; `package.json` `build`, `dev:server`; r1 S4a.1 "Soak" | one build mode; soak procedure unchanged |
| C8 | Before S4a-D's Gate 1, run the Docker spike below. S4a-D then: names the shipped default (QA-3); adds a native row where the sandbox starts as uid 10001 (docker-check D-3 today proves build, start, caps and stop only; T4a-10 is fake streams); uses the container runtime's init instead of a Node process as PID 1, or states how orphaned Chromium children are reaped | Under Docker's default seccomp profile Chromium's sandbox generally cannot start, so the commented compose variant would exit 3 on most hosts; in the one-image form `SYS_ADMIN` also goes to the root server; Node as PID 1 does not reap adopted children across Chromium restarts | `Dockerfile` runtime stage (`CMD ["node", "server/node/server.cjs"]`); `docker-compose.yml` (no init, no security options); r1 S4a.1 "Docker form", T4a-10, T4a-13. Sandbox behaviour: general knowledge, UNVERIFIED | spike 1-2 h; S4a-D plus 20-40 lines and one CI step |
| C9 | Ask W2a to move folder resolution and scope assembly out of the run owner into one function both the attended run and the runner call (N-4 generalised). S3b-2 then passes flags | Insight 9; two copies of security-relevant gates drift | `utilityConversation.svelte.ts:1909-2014`; `scheduledRun.ts:438-439`; `advertisedFor.ts:37-64` | W2a plus 30-60 lines; S3b-2 minus about the same |
| C10 | Accept now as build plans: S4a-1, S3b-1a. Record S3b-2 as direction plus interface requests to S3a-2 and #2457. Its plan revision and Gate 1 run after S3a-2 and W2a merge | A Gate 1 pass on 21 assumed interfaces must be redone against merged code, as the plan itself says; the #2457 design file read here predates its own rulings nodews-design-P1 and MC-14768 | plan "Consumed interfaces", S3b.5, Open items; `nodews-design.md:70-74` | none now; one short revision later, already foreseen by the plan |
| C11 | S3b-2 gains a native PC row before S4b: real Chromium under the S4a override, real server, Scenarios A, C and D end to end, plus one failed run with changes (C1) | Every T3b row is a seam or fixture; the backstop widening, journal and log conditional writes on a real server would first run after the gate opens | plan S3b.4; AGENTS.md "Mocked success does not prove native behavior" | one device-free PC row |
| C12 | Pass to the nodews session: the journal's caps protect only the evicting page's own in-flight and pinned entries, so the runner can evict entries an attended page pinned for an Undo in progress; the caps are global (50 entries, 50 MiB, 30 days), so a nightly run of 20 changes leaves "Undo this reply" (P3) valid for two or three runs. Eviction is not a refusal, so authority is unaffected; P3's copy and acceptance should say Undo may no longer be available | The runner makes several writers the steady state; #2457 fixes index lost updates and cross-page resolution only | `folderUndo.ts:221-229`, `:306-326`; `folderUndoPlan.ts:14`, `:532-550` | note; per-root caps on Node would be a #2457 follow-up |

### Stage obligations

| Stage | Obligation |
|---|---|
| S3a-2 plan | Accept or answer I-3, I-6, I-9..I-11, I-15, I-16; delivery seam allows a record without reply text (C1); backstop predicate judges the decoded key name, exact for the log key and prefix for the Undo folder (P1) |
| W1 | Switch state carries a server-minted turn-on epoch if C5's preferred form is taken; runner key on `fs/*` only (already designed) |
| W2a | Grants-file conditional writes and the row stamp (C4, C5); scope assembly extracted (C9); Node branch for reply Undo's canon (X-7); C12 noted |
| S4a-1 | Plan inlined (C6); soak build mode (C7); soak still counts runner-key storage writes (P-1) |
| S4a-D | Spike result recorded; QA-3 answered; sandbox-positive native row; init (C8) |
| S3b-1a | `opus-reviewer` on the definition members and arm `auth`; base-hash golden unchanged for schedules without the members |
| S3b-2 | Plan revision after S3a-2 and W2a merge; C1, C2, C3, C11; QA-1, QA-2, QA-4 answered; trace of the sub-task tool's side effects on a page that commits nothing (QA-5 branch) |
| S4b | If C7's fallback was used: memory and reload re-measured on the release bundle |

## NEXT INVESTIGATION

| Probe | Observation | Branch |
|---|---|---|
| Docker spike (scratch, throwaway): the runtime image plus Debian `chromium`, launched headless as uid 10001 with the sandbox on, under (i) default Docker settings, (ii) a seccomp profile allowing user namespaces, (iii) `SYS_ADMIN`; amd64, and arm64 if a host is at hand | (i) starts | S4a-D as planned; drop the operator options from the readme |
| | (i) fails, (ii) starts | Ship the profile with the compose variant (QA-3 a) |
| | only (iii) starts | Ask QA-3 with that fact; the one-image form then gives the root server `SYS_ADMIN` |
| | none starts | Stop S4a-D; ask the maintainer (bare-host runner only until a later ticket) |
| Same spike: kill the Chromium tree 10 times with the entry process as PID 1 | no defunct processes | entry as designed |
| | defunct processes accumulate | runtime init in the compose variant and readme |
| Location survey before S3b-2 (code-searcher): what the sub-task tool writes (usage, records) during a run | nothing outside the loop state and the usage sink | keep `delegate` under "May use tools" |
| | store2 or byte-store writes | ask QA-5 |
| Same survey: where an attended reply stores its Undo `{ws, run}` and what an imported turn can carry (the plan's open item) | an existing turn member fits | P3 as planned |
| | a new persisted turn member is needed | name it a format change in S3b-2 (`opus-reviewer`), fork-only data |
| Read the S0 result: which build the S0 soak ran on | production bundle, gate patched | C7 as written |
| | dev server | C7's fallback wording is enough |

## DO NOT

- Do not accept S3b-2 as a build plan in this Gate 1 round. Its inputs are not merged, and C1-C3 change its record format.
- Do not let S3a-2 freeze its delivery seam before C1 is decided. A no-reply record added afterwards is a second format change.
- Do not record L-r as an accepted limitation on the designer's or my authority. It bounds Scenario A; it is the maintainer's (QA-1).
- Do not add a `--no-sandbox` path, a `SYS_ADMIN` default or a two-container form to get the Docker image running. MC-14690 and MC-14699 stand; the spike decides which operator option ships.
- Do not stamp grant rows with `restoreGen`. It ties an attended feature to schedule state and is undefined on servers without a schedule doc.
- Do not move the standing authority into a new store or a server flag to avoid the grants file. #2457's list, revoke, delete and restore paths already work on the row; a third store is a duplicate mechanism.
- Do not add a provider check anywhere in the unattended path. The plan has none; keep it so (2026-12-22 ruling).
- Do not treat fixture and seam tests as proof that the runner writes only the two admitted key families. The native count in the soak and C11's row are the evidence.
- Do not widen the scheduled run's limits in code (count, size, names) without QA-1. Lifting them is as much a product choice as keeping them.

## UNCERTAINTY

- Nothing was executed. Retry, cap and tier behaviour are read from source; their effect inside a tool loop on the runner is INFERRED, because no Node run is tool-bearing at base.
- Chromium's sandbox under Docker's default seccomp profile, `SYS_ADMIN` reaching the setuid helper, and zombie accumulation under a Node PID 1: general knowledge, not checked against a pinned source or a run. C8's spike decides.
- The null-`gen` case: the plan does not define it; "an attended Always would never hold" is my reading of T3b-7, not a traced behaviour.
- Whether `delegate` writes anything beyond the usage sink: not traced.
- Which build S0's soak used: not read; "gate patched" in the D0 advisor text suggests a production bundle.
- The #2457 design file as read is older than its own MC file (nodews-design-P1, MC-14768 section absent). Coupling statements about W1/W2a may be stale.
- The S3a-1 plan (worktree `nodes3a1`) was not read; statements about S3a-2's seams rest on D0 section 3 and section 9.
- Whether a plain move needs a pre-image copy to be undoable (which would lift the 5 MiB bound for moves) was not analysed; it is desktop #2411 territory.
- Line estimates are judgement.

## Questions for the maintainer (AskUserQuestion-ready, recommended first)

**QA-1 (product; C3).** "A scheduled run that may change files is refused, and it is reported, in three cases the current design inherits from the attended card: after 20 changes in one run (your per-reply setting, at most 50), for a file over 5 MB (moving it included), and for a file with a program or script name. Is that what you want for unattended runs?"
- "Keep these limits for now and say them on the schedule card and in the report; lift later (Recommended)": scope cut; follow-up issue "Unattended file changes: own change limit, large moves".
- "Scheduled runs get their own change limit on the schedule card, in S3b": product ruling; size and name rules stay.
- "No change-count limit for scheduled runs": product ruling.
- "Never lift: these limits are intended for unattended runs": product ruling.

**QA-2 (product; C1).** "A scheduled run can time out or be stopped after it has already changed files. Today's design then shows only the failure notice: no list of what changed and no Undo button."
- "Report it: the next open page shows what the failed run changed and offers Undo (Recommended)": product ruling.
- "Not in this ticket, build later: the failure notice only says files may have been changed": scope cut with a follow-up issue.
- "Never / not wanted".

**QA-3 (security, packaging; C8; ask after the spike, with its result).** "Chromium's sandbox usually cannot start in a container with Docker's default settings. Which does the runner image's example configuration ship?"
- "A security profile file shipped with the example, allowing only what the sandbox needs (Recommended)".
- "The broader container permission (SYS_ADMIN), documented; it also applies to the server process in the same container".
- "Not in this ticket, build later: the runner is supported on a bare host first, the Docker runner after the gate opens".
- "Never / no Docker runner".

**QA-4 (product; C2).** "A scheduled run that uses tools makes several model requests. The daily token limit is checked before a run starts, not between its tool steps, so one run can pass it."
- "Check the daily limit between tool steps and end the run with what it has done (Recommended)": product ruling.
- "Not in this ticket, build later": scope cut with a follow-up issue.
- "Never: the per-request limit and the tool-round limit are enough".

**QA-5 (scope; conditional on the survey).** "Sub-tasks inside a scheduled run turn out to need saved-data writes the runner must not make. Include them in the first build?"
- "Not in this ticket, build later (Recommended)"; "Build them in S3b-2 with the extra work"; "Never / not wanted".

**QA-6 (product; conditional on C5's preferred form).** "Should turning an assistant's workspace off and on again also end 'make file changes without asking', as the delete switch already works?"
- "Yes, it must be given again (Recommended)"; "No, it stays".

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\nodes3b4a-design`, HEAD `8262c0059`, untracked `Agents/mc/nodes3b4a-design.md`, `Agents/stages/2453/`, `Agents/stages/2454/`; application files unmodified (`git status --short`). Worktree `nodews-design`, HEAD `8262c0059`, read-only. Windows 11. No test, build, Docker or network command was run.

Read in full: plan r2; r1 lines 1-134 (S4a unit, scratch copy); `SIZING-S3b-S4a.md`; `Agents/mc/nodes3b4a-design.md`; `Agents/mc/autonomy.md`; `Agents/Direction-Autonomous-Execution-2026-12-21.md`; `Agents/stages/2395/ADVISOR.md`; `nodews-design` `Agents/stages/2457/DESIGN.md` and `Agents/mc/nodews-design.md`. Read in part: `D0-DESIGN.md:166-235`, `:293-392`, `:552-611`; Grep of `Agents/mc` for MC-14540, MC-14633..14635.

Source opened (base `8262c0059`):
- `src/ts/process/mcp/folder/folderTier.ts` (whole); `folderGate.ts:180-299`; `folderUndo.ts:176-335`, `:395-574`; `folderUndoPlan.ts` (Grep: caps, `selectCaps`, blob max).
- `src/ts/process/mcp/toolAuthorize.ts:540-839`; `toolCapability.ts:1-95`; `toolGrants.ts:20-89`, `:160-459`; `toolAudit.ts` (Grep: key, ring size, conditional write at `:513-515`).
- `src/ts/process/utility/schedules/scheduledRun.ts:425-588`; `scheduleStateNode.ts:40-99` and Grep `lastSeenGen|restoreGen`; `scheduleLedger.ts:32-41`, `scheduleClaimPort.ts:295-339` (Grep).
- `src/ts/process/utility/advertisedFor.ts` (whole); `utilityConversation.svelte.ts:1500-1530`, `:1905-2014`; Grep `authorityCeiling` in `src` outside tests: 2 lines, 2 files, COMPLETE (declared `toolLoop.ts:113`, read `folderTier.ts:84`; no run sets it).
- `server/node/server.cjs` (Grep: storage routes and `file-path` decoding, `:1895-2646`); `Dockerfile` (last 30 lines); `docker-compose.yml` (whole); `util/devServer.mjs:1-45`; `util/checkReleaseDist.mjs` (Grep `FAULT_MARKERS`, `.map`); `package.json` scripts.

Plan premises checked and found correct: `applyDelta` writes `'unconditional'` (`toolGrants.ts:387`); the tier cover awaits its log entry (`toolAuthorize.ts:660`); `folder-write` is `auditRequired` (`toolCapability.ts:63`); `authorityCeiling` is synchronous and unset; the log already writes conditionally on capable stores; the Undo keys and the log key are as named. One citation is loose: `FOLDER_TIER_ENTRY_KEYS` is declared at `toolGrants.ts:35` and used at `:244`.

Not checked: the S3a-1 plan; `SURVEY-S3b.md` and `SURVEY-S4a.md`; `g1-r1..r4.md`; the delegate sink; `ToolStepList.svelte`; store2 fast-forward; any Docker or Chromium run; the D0 design outside the ranges above.

Artifacts: this file only. No repository file written; no git or index operation.
