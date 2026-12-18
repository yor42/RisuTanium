# Hybrid v2 D2: per-turn authorized request boundary, sizing (session d2boundary, 2026-12-18, docs only)

Status: sizing for the maintainer and lane A. No application code. Base `origin/main` `387b432b7` (worktree `.claude/worktrees/d2boundary`, clean at start). Tier 2, critical contracts: tool advertisement and the gate's advertised keys (MC-9281), run ownership and commit order, the stored turn shape (MC-350). Labels: **READ** = lines opened in this session; **INFERRED** = derived from grep or reasoning; **CITED** = taken from a named sizing document and not re-read here. A "proposal" is not a decision. Line numbers are evidence at `387b432b7`, not stable references. `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`.

Inputs: the spec `Agents/RisuTanium-Hybrid-Assistant-v2.md` (D2 items 1-6, V07, V08, V11); the untracked maintainer files in the main checkout `Agents/RisuTanium-Lane-A-Revision-Proposal.md` (cited **PROP**; section 2.3, section 4 last paragraph, section 6) and `Agents/RisuTanium-Constraints-Audit.md` (cited **AUD**; sections 3, 4, 6, 10.3, CAND-02..05, AUD-010/011/012/051/064/116); `ASSIST-SIZING.md` (**AS**) 3.3-3.6 and section 5; `PURETOOLS-SIZING.md` (**PT**); `D1-DESIGN.md` (**D1D**) sections 2, 4, 9, 11, 13; `M1-RESIZE.md` "Obligations moved"; `CAMPAIGN-MAP.md`; `TOOLS-RESEARCH.md` and `SUBAGENTS-RESEARCH.md` by their summaries only.

## Maintainer answer this sizing implements (2026-12-18, AskUserQuestion, recorded as MC-12930)

Design a per-turn authorized request boundary in D2 (CAND-02 option (b)): the same conversation moves from ordinary chat to a tool-assisted task and back; tools and gate keys are rebuilt **together** at an authorized request boundary (MC-9281: advertised set and gate flip in one synchronous block); workspace locks, existing approval guards and provider-specific streaming behaviour are preserved; the transition back to ordinary chat is tested (return to streaming). Personal LTM in tool-capable requests is allowed for eligible sources (CAND-04; this widens MC-12842, which kept the exclusion for data-reading tools). Workspace-bound chats get project-local recall (CAND-05).

## Summary

1. **The boundary already exists at every send; only the in-turn boundary is new.** `runSend` builds a fresh `ToolLoopState`, `advertisedFor` result and folder binding for every user send, in one block before any workspace text is read (`UC:1359-1420`, READ). What survives between turns is only the conversation's workspace, mode and assistant, which `isUtilityWorkspaceLocked()` freezes once the conversation has a turn (`UC:356-358`, READ). So "chat, then task, then chat" needs **no change to the workspace lock**: a workspace-free conversation can carry an ordinary turn, a file-task turn and an ordinary turn again, each with its own scope. The new mechanism is (a) a per-turn *file scope* input to the scope builder and (b) a mid-turn boundary after an approved access request.
2. **Recommended shape: one scope builder, two boundary kinds.** A pure synchronous `buildTurnScope(...)` returns `{tools, advertised, folder|grants, useStreaming}` and is the only place the owner sets `toolLoop.advertised`, `toolLoop.folder`/`grants` and the request's `useStreaming` (MC-9281 extended). Boundary kind 1 is a user send (today). Boundary kind 2 is "an access request was approved inside this reply": the in-flight provider request ends after that tool round, and the owner sends a continuation request with a scope rebuilt by the same function. The earlier advertised set is never edited in place.
3. **A D1 fact fixes most of the continuation design.** A Once grant is created *for one native run* and refused at any other run's open (D1D section 2 "Run and create scope", section 4, CITED). An approval inside a reply that creates a Once grant therefore has to be used by the same native run. So the continuation keeps the logical run (`UtilityRun`, native `folder_run_open` run, abort signal, round count and token budget) and rebuilds only the advertisement. This is AS Design X, not Y. A Continue-like new run (Y) would lose every Once grant it just obtained.
4. **Streaming is computed per request from the scope, not decided here.** Today `useStreaming: workspaceId === null` (`UC:1602`, READ). PT-1 changes it to "no tools advertised" (PT 3.1); D2-3 later replaces it with a per-format policy (CAND-03, open). D2 calls whichever rule exists at each boundary, so the request after a file task gets exactly the streaming value a turn before the task got. Facts for CAND-03 are in section 5; no recommendation is made.
5. **PT-1 changes what "return to streaming" means.** With MC-12840 (pure tools on by default in grant-free turns), an ordinary grant-free turn already sends tools and is non-streamed. V07's "begin streamed chat without tools" then holds only with the "Use built-in tools in chat" switch off, on the Custom API endpoint or an unknown format (MC-12840), or after D2-3 restores streaming for a format. The test is restated as **"the turn after the task sends the same tool set and the same `useStreaming` as the turn before it"**, run once with the switch off (streams before and after) and once on (same non-streamed value before and after).
6. **Three maintainer questions were asked and answered on 2026-12-18 (section 10), all with the recommendation:** the attachment stays until detached, the model may ask once per reply, and an approved request continues the same reply. Everything else is a design choice recorded with its alternative, or belongs to another stage's owner (CAND-03 to D2-3; CAND-05 to M1/B1).

## 1. Requirements and scope

| # | Requirement | Source |
|---|---|---|
| R1 | One conversation holds ordinary turns and tool-assisted turns in any order; the record keeps one workspace choice, one mode and one assistant | MC-12930; MC-3374; workspace lock kept |
| R2 | Tools and gate keys are built together at an authorized request boundary, in one synchronous block, from one snapshot; a set already advertised is never mutated in place | MC-12930, MC-9281, spec D2 item 4 |
| R3 | Grant acquisition, tool advertisement and per-operation approval stay separate checks; a grant never bypasses the approval card (MC-3375) or the floor | spec D2 last paragraph; D1D section 3 |
| R4 | A call the model invented before the boundary (a name outside that request's advertised set) is refused `unadvertised` and never replayed after the boundary | spec D2 item 4; `toolAuthorize.ts:418-438` (READ) |
| R5 | Streaming per request follows the current provider-specific rule; the turn after a task returns to the pre-task value; a mutation is never retried to recover from a stream failure | MC-12930; spec D2 item 5; MC-9293 (CITED by AUD) |
| R6 | Stop, revoke, restore, page reset, assistant removal or conversation switch invalidates pending approvals and picker cards; closing a card grants nothing; committed effects are reported | spec D2 item 6; D1D section 9 |
| R7 | Personal LTM may ride a tool-capable request for eligible sources; the memory filter and budget are re-evaluated at each boundary | MC-12930 (CAND-04); spec D2 item 4 |
| R8 | Workspace locks, the per-workspace approval guards, "no personal grants in a bound workspace" and the existing caps are unchanged | MC-12930; lane A summary of Q4 (AUD 10.3); MC-1009, MC-7170 |
| R9 | No grant, handle, claim or canonical path enters the database, `.rtb` or `.bin`; the stored turn gains no new field beyond M1's ruled `fileCtx` note | MC-12540; MC-12701; MC-350 |

**In scope:** workspace-free Hybrid conversations on Windows desktop (the D1 platform), with the boundary machinery written mode-agnostic. **Out of scope:** workspace-bound runs (unchanged; they already advertise their set every turn); the Utility entry point (Q8 included Utility; staged later as D2-U, section 7); D3 cross-root plans; D4; B1 retrieval itself; CAND-03's streaming decision; RP and Iris (no access through this campaign).

## 2. What locks today, and its recorded provenance

| What | Mechanism (READ) | Provenance | Kept? |
|---|---|---|---|
| Workspace, mode and assistant choice | `isUtilityWorkspaceLocked()` = turns > 0, or a live run, or a send being checked (`UC:356-358`); `setUtilityWorkspace` `UC:364-374`, `setUtilityAssistant` `UC:385-397`, `setUtilityMode` `UC:436-451` all refuse while locked; only New unlocks | "one workspace or none" is MC-3374 (maintainer). The lock after the first turn has no MC text: D8, unknown provenance (AUD-012). Mode switch only on an empty conversation is MC-7888 (AUD-064). Assistant "written once with the record and never changed" is the A1 record contract (`conversationModel.ts` `assistantId` comment, READ; MC-12550 ff.) | **Kept** (MC-12930). Now also a ruling: the maintainer's 2026-12-18 answer names "workspace locks are preserved", which supplies the missing authority for the workspace part. Mode and assistant locks are kept as unchanged behaviour (no request to lift them) |
| Stored workspace and assistant on the record | `newConversationRecord({mode, workspaceId, ..., assistantId})` at first send (`UC:1258-1262`); `ConversationRecord.workspaceId`, `assistantId` "written once" | A1 contract (MC-12550..12558); MC-350 | Kept |
| Tool set per run | `advertisedFor(...)` then `toolLoop.advertised = advertised`, folder set beside it (`UC:1415-1420`); comment "fixed here, before any workspace text is read" (`UC:1359-1364`) | MC-9281 (orchestrator ruling: run owner sets `folder` and `advertised` in the same synchronous block) | Extended (section 4) |
| No tools without a workspace | `advertisedFor` returns `{tools: [], advertised: new Set()}` for `workspace === null` (`advertisedFor.ts`, READ) | Utility: MC-3374, MC-7213 (maintainer). Hybrid: MC-7193, no maintainer attribution (D8, AUD-010 lead V11). Superseded for granted folders by MC-12540 and for pure tools by MC-12840 | Superseded; D2 adds the grant input |
| Non-streamed workspace runs | `useStreaming: workspaceId === null` (`UC:1602`); the user's Streaming setting gates it again (`request.ts:707`, READ) | MC-3412 (maintainer, "in this ticket"); its premise is outdated for three formats (AUD 10.3) | Not decided here: CAND-03 (section 5) |
| Run allowance ("this reply") | keyed by the `ToolLoopState` object in `heldRun` (`UC:298-304`); ended in the run's `finally` (`UC:1638-1648`) | MC-7851 | Kept for the logical reply across the continuation (section 4.3) |

What the lock already protects that the boundary must not weaken: a stored conversation names one workspace whose instructions, hooks, skills and servers applied to every turn; grants keyed `${mode}:${conversationId}` (`UC:1369`) stay meaningful for the whole conversation.

## 3. Mechanism options (CAND-02) and the chosen one

| Option | What it is | Status |
|---|---|---|
| (a) keep the lock; grants only through MC-12540's narrow path | file tools only in a chat started with a grant | not chosen (MC-12930) |
| **(b) per-turn authorized request boundary in the same conversation** | each request's scope is built from the turn's file scope; an approved access request inside a reply starts a continuation request with a rebuilt scope | **chosen (MC-12930)** |
| (c) attach a workspace mid-conversation with a fresh advertised snapshot | lifts the workspace lock | not chosen: the maintainer kept workspace locks |
| (d) a task sub-run inside the conversation | a child run with its own transcript, summary returned to the parent | not chosen for D2; SR S2 (read-only sub-run, ruled Q-S1) stays a separate later feature |

Within (b), the continuation after an in-reply approval has two shapes (AS 3.3):

| | Design X: same logical run, new advertisement | Design Y: new run like Continue |
|---|---|---|
| Native run | same `folder_run_open` run, so a Once grant created during the reply is usable | a new native run; the Once grant just created is refused `bad-handle` at open (D1D section 2) |
| Rounds and caps | the 25-round budget, error cap and token budget continue | reset unless copied |
| "This reply" allowance | can stay with the reply | ends (MC-7851, as Continue) |
| Transcript | one assistant turn, steps from both requests | Continue removes the pair and resends (`UC:1688-1701`, `UC:1245-1256`); one turn, but compaction and cap prompts re-run |
| Cost | a "yield" stop in the tool loop and a continuation prompt | reuses `continueUtility`, but needs Once re-issue |

**Recommendation (design choice, for Gate 1 and a `senior-advisor` challenge in D2-2's plan): Design X.** The Once binding is decisive. Design X keeps the **same `ToolLoopState` object** and assigns a new `advertised` Set and grants between requests (never editing the old Set): the allowance, audit run id, run server clients and Iris sinks are `WeakMap`s keyed by that object, so a fresh object with copied counters (AS 3.3) would silently drop them (designer r1 correction 2). If the maintainer answers Q3 with "end the reply" (section 10), neither shape is built and the boundary is only kind 1.

## 4. The proposed boundary

### 4.1 Turn scope

A new pure module `src/ts/process/utility/turnScope.ts` exports `buildTurnScope(input)`:

- inputs: mode, `workspace` (`{id}` or null), the workspace-run inputs it has today (folder, skills, scripts, servers), PT-1's `pure` set (when present), the turn's **file scope** (D1-3's `ToolLoopGrants` entries for the grants attached to this turn, or none), whether the request-access tool is offered (Q2), and the streaming rule's inputs (format, user setting);
- output: `{tools, advertised, folder?, grants?, useStreaming}`; `advertised` is exactly the `advertisedToolKey` set of `tools` (today's `advertisedFor` contract);
- a workspace-bound input never takes grants (R8; "no personal grants inside a bound workspace"); a workspace-free input never takes workspace, folder, script, skill or server tools (today's rule, MC-7193/MC-12540).

`advertisedFor` stays as the tool-list half (D2-1 adds its grant input; PT-1 adds `pure`). `buildTurnScope` adds the streaming value and is the one function the owner applies. The owner builds the scope and sets `toolLoop.advertised` and `toolLoop.folder`/`toolLoop.grants` **in one synchronous block with no await between building and applying** (R2); the request, sent later after the instruction and compaction awaits, passes the `tools` and `useStreaming` of that same captured scope (designer r1 correction 3). The rule is pinned by S0 (12.5: a structural guard scoped to `UC` and `turnScope.ts`, Iris excluded) and by a mutant that moves an await into the block.

### 4.2 Boundary kind 1: each user send

The file scope of a send is the conversation's **attachment** at the moment the send is checked: the grants the user attached through the trusted UI (an Attach folder action or an existing grant chosen in the access manager, D1-4). Its lifetime is Q1. The attachment is transient module state beside `utilityPin` (`UC:252-276`, the existing pattern for per-run state that is never saved), cleared by New, opening another conversation, delete, assistant removal and page reset. It never enters the record (R9, AS decision 14 recommends transient). A turn sent with no attachment gets the ordinary scope (PT-1's pure set or nothing), so the reply after a task returns to the ordinary tool set and streaming value (R5).

### 4.3 Boundary kind 2: an approved request inside a reply (only if Q2 and Q3 allow it)

1. The model calls the request-access tool (name proposal `request_folder_access`, client `internal:access`; class: an existing `free` row, because a new class value would make configs written by this build unreadable by earlier ones, and the picker card inside the client is the consent; section 12.1). Its arguments are a purpose string (untrusted, shown as plain text, capped) and the rights asked. It never takes a path.
2. The gate runs the call like any other advertised tool. The tool shows the picker card (full screen; compact view hands off to the full UI, C3). The card shows the assistant, the model and provider that will receive file data, the rights asked, the durations, and Cancel. It is bound to the live run id, conversation id, assistant id and a nonce. The user can narrow rights or shorten the duration. A Once grant is created with the run's native run id (`folder_grant_create(..., run)`, D1D section 2).
3. **Denial or Cancel:** the tool returns a bounded refusal text ("The user did not grant folder access."), discloses no path or rule, and the reply continues in the same request. No further request card opens in this reply (R6, spec D2 item 3). A denial revokes nothing.
4. **Approval:** the tool returns a short result ("Access granted; the folder tools are available in the next step."), and sets a `boundary` flag on the loop state. The loop dispatches no further call of that round and sends no follow-up (calls after the access call are dropped and must be re-issued in the continuation, so no effect runs that the continuation cannot see; designer r1 correction 1), and ends the provider request. On non-streamed paths the pre-yield text of that request is lost; the steps still show (section 12.1). This is a new non-error end ("yield"), distinct from `capped` (`toolLoop.ts:16-22,194-206`).
5. The owner rebuilds the scope through `buildTurnScope` (4.1) from the run-start attachment snapshot plus the approved grant, intersected with the run's handle entries (Attach and Detach are disabled while a run is live, section 12.2), re-estimates the prompt size (R7; no compaction), and sends a continuation request under the same `UtilityRun`, signal, native run, round count, token budget and allowance. Its prompt is the first request's prompt plus one app-authored note naming the granted label and rights and the names and outcomes of the first request's calls (never the canonical path, arguments or results). Neither the first request's visible text nor its provider-native tool-call messages are replayed; on streamed paths the model therefore does not see its shown pre-yield text and may repeat it (accepted limitation, section 12.2). The continuation's `useStreaming` comes from the rebuilt scope.
6. The assistant turn is one transcript entry: text of both requests in order, steps of both in call order (`runSteps`, `UC:1309`), one `persistSettled` (`UC:1312-1336`). The `fileCtx` mark follows M1's obligations (O2: the reply is `'ctx'` once file scope applied).
7. At most one kind-2 boundary per reply in the first release (design choice; the user can still attach another folder for the next turn). The 25-round cap counts both requests.

### 4.4 What the boundary never does

It does not change the record's workspace, mode or assistant. It does not keep a grant beyond its D1 duration because a turn ended. It does not let an approval card outlive its run: Stop, New, conversation switch, run end, page reset and restore cancel open cards, and a late answer grants nothing (the claim is single-use with a 10-minute TTL and `folder_grant_create` refuses an unknown run, D1D section 2). It does not read a file before the user's approval.

## 5. Streaming facts for CAND-03 (no decision here)

| Format | Tool rounds while streaming | Source |
|---|---|---|
| OpenAI-compatible chat | a tool round begins inside the streaming reader branch | `request/openAI/requests.ts` (AUD 10.3, VERIFY correction 4; CITED) |
| OpenAI Responses | streaming-path tool round, then `endStreamForGate` | `responses.ts` (CITED) |
| Google | streaming-branch tool round | `google.ts` (CITED) |
| Anthropic | follow-up round requests are sent with `body.stream = false` (`anthropic.ts:1245`, READ); the only tool round is after the streaming branch (CITED). Whether a first request may stream when tools are advertised is not traced here | READ + CITED |
| Vertex, Custom API, unknown | untraced; MC-12840 already sends no pure tools to the Custom API endpoint and unknown formats | AUD; MC-12840 |
| User setting | `targ.useStreaming = forceStreaming ? true : db.useStreaming && arg.useStreaming` (`request.ts:707`, READ); `escape` forces false (`request.ts:298-300`, READ) | READ |

D2 obligations independent of CAND-03: compute `useStreaming` per request inside `buildTurnScope`; never retry a mutating call after a stream failure (the gate's arguments binding already refuses a re-sent changed-file write, CITED; a test pins "no second `folder_write` IPC after a stream error"); keep the continuation request's streaming value its own (a streamed first request may be followed by a non-streamed continuation on Anthropic). D2-3 owns the policy helper and the per-format proof rows.

## 6. Dependencies

| Needs | For | State on `387b432b7` |
|---|---|---|
| PT-1 | the workspace-free tool run shape: `pure` input to `advertisedFor`, step hook and error cap outside the workspace block, `useStreaming: tools.length === 0` | in flight on `claude/pt1` (no commits on that branch at this base). D2 code starts after PT-1 merges; `turnScope.ts` takes PT-1's rule as its first streaming rule |
| D1-1a | native Session/Once grants, `folder_run_open`, Once bound to a run, codes | not merged |
| D1-1b | Remember (persisted grants) | not merged; D2 works with Session/Once without it |
| D1-2 | TS grant store, page reset, invalidation hooks (restore, import, assistant removal) | not merged |
| D1-3 | `ToolLoopGrants`, grant-keyed gate, folder client aliases, undo and audit for grant runs | not merged; **hard prerequisite** for any file scope |
| D1-4 | access manager UI (the trusted place to attach an existing grant; shows and revokes Session grants) | not merged; **D2-1 starts after D1-4 merges** (`D1-DESIGN.md:308`: nothing user-reachable creates a grant before D1-4) |
| M1 | `fileCtx` reader and classifier merged (#2200); D2-1 writes the marks (O2, O2a, O3, O5-O9) | reader merged; writers owed by D2-1 |
| A1 | assistant binding on the record, delete cascade hook | merged (#2166), A2 merged (#2199) |
| B1 | the recall block that R7 re-evaluates | not built; D2 provides the hook and a stub-provider test |
| C3 | compact-view hand-off for approval and picker cards | not built; D2-2 uses the full UI only |

**Amendments owed elsewhere (not D2 code):** M1's `isEligibleConversation` excludes every workspace-bound conversation (`memoryEligibility.ts`, READ: `item.record.workspaceId === null`); CAND-05 (project-local recall) changes that for B1, owner M1/B1 sizing. M1-RESIZE B1-2 still says "SPEC:91 stays"; MC-12842 narrowed it and MC-12930 lifts it for eligible sources, owner B1 sizing.

## 7. Stages, files and sizes (INFERRED; the designer's plan replaces these with exact lists)

| Stage | Content | Main files | Depends | Tier, review |
|---|---|---|---|---|
| **D2-0** seam | `turnScope.ts` (pure) and the owner's single apply block; no behaviour change (the same tools, keys and streaming as PT-1 for every existing case) | `utility/turnScope.ts`+, `UC`, tests | PT-1 merged | Tier 2 (critical contract MC-9281); `opus-reviewer` Gate 2; about 2 production files, 150-250 LOC |
| **D2-1** file-task turn | attachment state (Q1), Attach folder action through the native picker, file scope into `buildTurnScope`, D1-3 grants on the loop, M1 mark writers O2-O9, step display for grant runs, invalidation of the attachment | `UC`, `turnScope.ts`, `advertisedFor.ts`, Hybrid screen, `utilityPromptHost.ts`, `src/lang/*` + `localeParity` | D2-0, D1-3, D1-4 merged | Tier 2 critical; designer, Gate 1 `opus-reviewer`, Gate 2 `opus-reviewer`; about 6-9 files, 500-900 LOC |
| **D2-2** in-reply request | `request_folder_access` tool and class, picker card with nonce, denial path, loop "yield" end, Design X continuation, one-per-reply rule, card invalidation | `mcp/accessclient.ts`+, `toolCapability.ts`, `toolLoop.ts`, `UC`, `utilityQuestions.svelte.ts`, `src/lang/*` | D2-1; Q2 and Q3; P6a and P6b on D1-1a's merged TS twin (K1) | Tier 2 critical; `senior-advisor` on Design X; `adversarial-reviewer` on cancellation races; `opus-reviewer` Gate 2; about 6-8 files, 500-800 LOC |
| **D2-3** streaming policy | `canStreamWithTools(format)` used by `buildTurnScope`; per-format proof rows | `turnScope.ts`, request files only if a format needs a fix | D2-0; CAND-03 ruling | Tier 1-2; device rows |
| **D2-U** Utility entry | the same boundary for workspace-free Utility (subject kind `UtilityTask`, Q8) | Utility screen, `UC` | D2-1 | Tier 1-2 |
| D1-5 run rows | V07, V08 on Windows with a mock provider, then a real provider on synthetic data | `Agents/Findings-*` | D2-1, D2-2 | device-runner |

Shared files to serialize: `UC` (PT-1, D2-*, S0, M1 writers), `advertisedFor.ts` (PT-1, D2-1), `toolLoop.ts` and `toolAuthorize.ts` (D1-3, D2-2), `utilityQuestions.svelte.ts`, the Hybrid screen, `src/lang/*`.

## 8. Acceptance tests

Unit and integration (Vitest, mock provider capturing the outbound request body including `tools` and tool-call arguments):

| ID | Scenario | Pass condition |
|---|---|---|
| T1 (V07) | switch off: ordinary turn, attach, file turn, detach, ordinary turn | turn 1 and 3 requests equal in `tools` (empty) and `useStreaming` (true when the user setting is on); turn 2 carries exactly the grant tools and their keys; `advertised` equals the key set of `tools` in every request |
| T2 (V07) | switch on (PT-1 default) | turn 1 and 3 equal (pure set, same `useStreaming`); turn 2 = pure set plus grant tools |
| T3 (V07) | deny once, then approve a new request (kind 2) | the denial returns the bounded text and no second card opens in that reply; the next reply's approval yields; the continuation request carries the rebuilt set; one stored assistant turn with steps of both requests; `runId` and native run id unchanged |
| T4 (R4) | the model invents a folder call before approval in the same round as the request | not executed before or after the boundary; no folder IPC. A name outside the request's `tools` is answered by the provider loop ("No tool found" / `refusedToolContent`) before the gate; a name inside `tools` but outside `advertised` is refused `unadvertised` (designer r1 correction 5) |
| T5 (R2) | S0 (12.5, scoped to `UC` and `turnScope.ts`) and mutant: a second Utility/Hybrid writer of `toolLoop.advertised`, or an await inside the apply block | test fails |
| T6 (V08) | Stop, New, conversation switch, revoke, page reset, restore while the card is open, during preview, queued and executing | no grant created from a late answer; no mutation starts after invalidation; a committed write is reported in the step list |
| T7 (R5) | stream error after a mutating call | no second mutating IPC; the turn fails with the step recorded |
| T8 (R8) | workspace-bound conversation with an attachment attempt | Attach not offered; `buildTurnScope` ignores grants for a workspace input (unit) |
| T9 (R9) | store round trip of a file-task turn and of the conversation | the record has no new key; turns carry only `fileCtx` and steps; codec test unchanged otherwise |
| T10 (scenario 2, memory continuity) | Korean preference, file task with a unique marker in the file, second Korean preference; with a stub recall provider | both preferences are sources (M1 classifier: user turns); the marker appears in no source, no recall block and no extracted candidate; the file-task reply is `'ctx'` |
| T11 (scenario 3, preference-aware task) | a recalled preference ("sort by year") with a stub recall provider; file task to organize synthetic files | the preference text is in the file-task request's prompt; the grant rights and the approval prompts are unchanged; the outbound `folder_move` arguments are inspected and match the preview card |
| T12 (scenario 5, persistence) | restart, deletion, restore of a conversation with a file task; a legacy record without marks; a record with an unknown mark; a stale picker answer after restart | no grant or attachment restored; legacy record runnable; unknown mark read-only per M1; late answer grants nothing |

Mutants (to be pinned by the designer): advertised set built before the grants are bound; continuation reuses the old `tools`; attachment survives New; denial opens a second card; continuation resets `rounds`; `useStreaming` taken from the first request.

Device rows (D1-5, Windows 11, synthetic folders): V07 and V08 with a mock provider, streaming on, then one real provider per traced format on synthetic data (MC-1666 style data only). Android and web: Attach hidden, folder tools absent (regression guard, V12).

## 9. Restriction checks (MC-8040, AUD-116) and accepted-risk records

Each restriction this plan keeps or adds, with the principle check "does it block genuine use because of a potential risk, and is there a less restrictive alternative" (PROP 2.1):

| Restriction | Kept or new | Genuine use it blocks | Less restrictive alternative | Disposition |
|---|---|---|---|---|
| Workspace lock after the first turn | kept | starting a project workflow mid-chat | option (c) | maintainer ruling MC-12930; record below |
| Mode and assistant lock | kept | switching assistant mid-chat | none asked for | unchanged behaviour; no new authority claimed |
| No personal grants inside a bound workspace | kept | using a personal folder beside a project | allow with overlap check | maintainer answer (Q4, lane A paraphrase, AUD 10.3); not reopened |
| One in-reply access request per reply | maintainer ruling | a task needing a second folder mid-reply | allow N per reply | MC-12932 ("Yes, 1 per reply"); the user can attach more before the next turn; no use is blocked, only deferred one turn |
| Access tool only in turns that already advertise tools | maintainer ruling | asking for access in a tool-free chat turn (switch off) | offer it in every turn, which ends MC-12840's tool-free turn | MC-12932 "tool-enabled", reading accepted by Gate 1 r1; Attach works in any Hybrid turn |
| Calls after the access call in the yield round are not run | new (security) | a model batching a folder call with the request | run them | their results could not reach the model (nothing is replayed); the model re-issues them in the continuation |
| Attach and the access tool only in workspace-free Hybrid with an assistant, on desktop | new (scope) | Utility without an assistant, Android, web | D2-U for Utility | D1 grants exist on desktop only; workspace-free Utility follows in D2-U |
| Attach and Detach disabled while a run is live | new (design) | changing the folder mid-reply | let the continuation read the live chip | a run's scope is its start snapshot plus approvals inside it (section 12.2); the change applies from the next turn; Stop ends the run at once |
| Model card offers Once and Session, no Remember | maintainer ruling | a persisted grant from a model request | offer Remember | MC-12935; Remember stays in Attach and D1-4 |
| No path argument on the request tool | new (security) | the model naming the folder | none safe: a model-named path bypasses the trusted picker | security boundary (spec D2 item 2), not product policy |
| Continuation never replays earlier calls | new (security) | none | none | security boundary (spec D2 item 4) |
| Attachment transient, not saved | new (design) | reopening a chat with the folder still attached | save it (record change, MC-350) | the grant itself persists per its duration; only the per-chat attachment resets |

Accepted-risk records. The governance package that would define this format is a proposal (PROP 2.3) and not yet adopted, so this uses its six fields as a draft:

**AR-D2-1 Workspace lock kept**
- Decision and owner: maintainer, 2026-12-18 AskUserQuestion, "workspace locks ... are preserved" (MC-12930); scope Utility and Hybrid conversations.
- Intended behaviour: a conversation keeps one workspace or none; workspace-free chats reach files through D1 grants per turn.
- Residual risk: a user who wants project instructions, skills or hooks mid-chat starts New and loses the chat context in that thread.
- Invariants: a record's `workspaceId` never changes after the first turn; tested by the existing lock tests plus T8.
- Reopen triggers: a request to bind mid-chat, a changed trust boundary for workspace tools, or a maintainer request.
- Review trigger: none (not temporary).

**AR-D2-2 Model-initiated access cards**
- Decision and owner: maintainer, 2026-12-18 AskUserQuestion, Q2 answer "Yes, 1 per reply" (MC-12932); card details MC-12934 (a Session grant joins the chat's chip, Once does not), MC-12935 (Once by default and Session, no Remember), MC-12936 (asked rights pre-ticked and narrowable).
- Intended behaviour: a tool-enabled workspace-free reply may open one picker card; the user decides in trusted UI.
- Residual risk: injected text (a pasted document, a later fetched page, #2167) can make the model open a card, which a user may approve without reading; the card names the model and provider that would receive the files. Because asked rights arrive pre-ticked (MC-12936), an injected request for Create, Modify, Move or Delete reaches the card already ticked; each change still passes MC-3375's per-change cards, and Read is locked on with any write right (D-07).
- Invariants: no path argument; one card per reply; a denial or create error ends cards for the reply; card bound to run, conversation, assistant and nonce and re-checked after the create; asked rights narrowable, never widened; no Remember on the model card; T3, T3e, T4, T6, C3.
- Reopen triggers: an unattended or background caller of the tool (SR S2/S3), a fetched-content path reaching tool calls without fresh approval (#2167 Q5), or a card that can be approved without user input.
- Review trigger: when #2167's web fetch ships.

## 10. Questions for the maintainer (asked 2026-12-18 with AskUserQuestion; all three answered with the recommendation, MC-12931..12933)

**Answers:** Q1 (a) until detached or the grant ends (MC-12931); Q2 (a) yes, one card per reply in any tool-enabled workspace-free turn (MC-12932); Q3 (a) the same reply continues (MC-12933). Consequences: the attachment is a sticky per-conversation chip in memory (4.2); D2-2 is built with the request tool and Design X continuation (4.3); AR-D2-2 is now an accepted risk with decision source MC-12932.


- **Q1. Attachment lifetime.** After the user attaches a folder, which turns carry the folder tools? (a) **Until the user detaches it or the grant ends (Recommended: follow-ups such as "now move the PDFs" work without re-attaching; the chip shows it is on)**; (b) one turn only: every file turn re-attaches, the next turn returns to chat automatically; (c) until the end of the reply that used it, plus a one-tap re-attach.
- **Q2. May the model ask for folder access?** (a) **Yes: in any tool-enabled workspace-free turn, one card per reply, a denial ends requests for that reply (Recommended: the spec's flow; the user still decides in the system picker)**; (b) only in a turn that already has a folder attached (to add rights or another folder); (c) no tool: the model may only say in text that the user can attach a folder.
- **Q3. What happens after the user approves a request inside a reply?** (a) **The same reply continues with the folder tools (Recommended: one message, one logical turn; costs a loop "yield" and a continuation request)**; (b) the reply ends with a note and the user sends again (cheaper; two turns in the transcript; with (b) D2-2 shrinks to the card and denial).

## 11. Not checked

`anthropic.ts` first-request streaming with tools (the designer found no `tool_use` handling in the streaming branch; moot under PT-1's rule; D2-3 owns it); Vertex and Custom API paths; `utilityQuestions.svelte.ts` and the Hybrid screen components; PT-1's actual diff (not yet pushed); D1-1a's in-flight diff (session d11a) beyond `D1-DESIGN.md`; `toolLoop.ts` internals for a non-error early end (the "yield" may need provider-file changes, to be traced by the designer); B1 sizing documents beyond MEMQC headings. No test, build or device run happened.

## 12. Plan and required tests (designer, r2)

Designer r2, 2026-12-18, base `387b432b7` (`claude/pt1`, `claude/d11a`: no commits beyond it). Revises r1 after Gate 1 r1 `[REJECT]` (F1-F5, E1-E8) under the orchestrator's binding arbitration; dispositions are in `%TEMP%\d2boundary\design-r2-report.md`. Rulings applied: MC-12930..12936. This section is the plan; where it differs from sections 4.1-4.3 and 8, this section wins.

### 12.1 The yield trace and what it fixes

**The yield needs no provider-file change** (Gate 1 r1 CONFIRMED). All seven Utility-reachable loops (OpenAI chat non-streamed/streamed, Responses both, Google both, Anthropic non-streamed) ask `toolBlockGate(arg)` before each call and before the follow-up and map a non-`go` answer through `gateResult`/`endStreamForGate` (`openAI/requests.ts:826-828, 890-905, 1122-1124, 1186-1219`; `responses.ts:373-375, 471-485, 560-563, 574-595`; `google.ts:847-849, 922, 934-936, 1097-1099, 1171, 1199-1201`; `anthropic.ts:1181-1184, 1237-1240`); a round's calls run one after another. In `toolLoop.ts`:

- `ToolLoopGate` gains `'yield'`; `toolBlockGate` returns it when `toolLoop.boundary === 'yield'`, after the `aborted` and `cap` checks (Stop and the cap win); `beginToolRound` unchanged.
- `gateResult('yield')` returns `{ type: 'success', result: '' }` (the non-cap branch today returns `abortedResult()`, `toolLoop.ts:315-317`); `endStreamForGate(controller, 'yield')` closes (`toolLoop.ts:320-327`). Utility and Hybrid call `requestChatDataMain` directly (`UC:8, 1595`), so `requestChatData`'s blank-reply resend never sees it.
- Streamed loops keep the round's text (cumulative chunks, `requests.ts:1233-1245`; `readStream`, `UC:519-522`); non-streamed loops lose request 1's text (`requests.ts:902-905`, `responses.ts:482-485`, `anthropic.ts:1247`). Accepted; the steps show.
- Calls after the access call in the yield round are not dispatched (as for Stop and the cap): their results could not reach the model, since request 2 replays no provider messages.
- **Same `ToolLoopState` object for request 2** (allowance, audit run id, run server clients and Iris sinks are `WeakMap`s keyed by it: `toolAllowance.svelte.ts:20`, `toolAudit.ts:100`, `runServerClients.ts:42`, `irisProposalSink.ts:11`). The swap of `advertised`/`folder`/`grants` happens only after request 1 has settled; a yield is not an abort, so no call of request 1 is still running (`mcp.ts:376-390` abandons a client call only on abort, and no continuation follows an abort).
- The access tool takes an existing `free` row: a prompting class would add the generic approval card in front of the picker card, and a new class value is validated by `workspaceConfig.ts:847`, `hookRules.ts:301`, `toolGrants.ts:210`. `toolAuthorize.ts` is not edited.

**Simpler path (Gate 1 r1, single immutable `scope` object): rejected for D2.** The trace is not small: besides the one `UC` writer, `advertised`/`folder` are read in five production files (`toolAuthorize.ts:418, 425, 444, 487-488, 507-508`; `folderclient.ts:461`; `toolAudit.ts:239`; `workspaceStdio.ts:293`; `hookEngine.ts:18`), Iris writes its own set (`irisSession.svelte.ts:297`), about 35 mcp, utility and Iris test files build loop states with these fields (grep), and D1-3 adds `grants` readers in the folder client, gate, undo and audit. A `readonly scope` would touch all of them across D1-3's files. What it would buy is already held: `applyTurnScope` assigns all three synchronously, and the only swap point has no call in flight (above). S0 stays a scoped structural guard (12.5) beside the behavioural I1 check at every request.

### 12.2 Stages

**D2-0 seam (no behaviour change; after PT-1 merges).** New `src/ts/process/utility/turnScope.ts`: `buildTurnScope(input) -> {tools, advertised, folder, grants?, useStreaming}` (pure; wraps `advertisedFor` with PT-1's `pure` input) and `applyTurnScope(toolLoop, scope)` (synchronous; the only Utility/Hybrid writer of `advertised`, `folder`, later `grants`). Streaming comes from `streamingPolicy(tools)`, default PT-1's `tools.length === 0`; `TurnScopeInput.streamingPolicy?` is D2-3's only interface. `UC`: the block at `UC:1415-1420` becomes build plus apply at the same position (before any workspace text is read, `UC:1359-1364`); the request takes `scope.tools` and `scope.useStreaming` (`UC:1599, 1602`).

**D2-1 file-task turn (after D2-0, D1-3 and D1-4 merged; F5: `D1-DESIGN.md:308` "nothing user-reachable creates a grant before D1-4").**
- New `src/ts/process/utility/folderAttachment.svelte.ts`: transient `{conversationId, grantIds[]}` (pattern `utilityPin`, `UC:252-276`); `attach(conversationId, id)`, `detach`, `snapshotFor(conversationId)`, `clear`. Cleared where the pin is (`UC:372, 959, 1938`) and by D1-2's grant events (12.8 R-D1-2). Never in the record. The UI may Attach or Detach only while no run is live or being prepared: the predicate is `runId !== null || preparing`, not `isUtilityWorkspaceLocked()` itself, which is also true whenever the conversation has turns (`UC:356-358`, N2); owner writes (MC-12934 join, D1-2 events) are allowed any time.
- `UC` run start (workspace-free Hybrid with an assistant, desktop): snapshot the attachment. When it is non-empty **or the access tool will be offered**, open the native run eagerly through D1-2/D1-3's TS API (`folder_run_open`, subject `{kind: Assistant, id}`, the snapshot's ids, possibly none). The open is awaited to completion, never raced against the signal, and its run id is stored in a run-local variable before any abort check, so the run's `finally` always closes it (beside `endAllowance`, `UC:1638-1648`). **Open failure (Gate 1 r2 N1):** the open sits in its own `try`/`catch` inside the run; a rejected or thrown open (`run-limit`, IPC or transport error) leaves no run id, offers no access tool and no grant tools, leaves the attachment unchanged for later turns (the failure is transient; MC-12931's chip stays) and shows one "folder access unavailable for this reply" notice while `runId === run.id` (the `UC:1409` pattern) when the attachment was non-empty, and the turn proceeds with the ordinary scope (PT-1's pure set or nothing) and that scope's streaming value; nothing is closed. The access tool is offered only when the open succeeded. Grants refused at open leave the scope and the attachment, with one notice. `buildTurnScope` receives the run's handle entries as `grants`.
- `advertisedFor.ts`: `grants?` input; folder tools with D1-3's alias, only those some attached grant's rights allow (D1D section 3), keyed `internal:folder`; ignored for a workspace input (R8).
- M1 writers (M1-RESIZE "Obligations moved"): `UtilityTurnMeta` gains the mark; `runMark = 'ctx'` at run start when the open flag is set (O5), the run has a non-empty file scope (O2(2)), or `again` carries the removed reply's key (O2(3), from `lastMeta` in `continueUtility`); meta written through the open `turnMeta` entry found by id (O2a); `persistSettled` stamps `stored.fileCtx` from `runMark` in every state (O2); `storedTurnAt` copies the mark for assistant turns in every state (O3); open copies marks into meta (O5); user turns never marked (O9); the mark never reaches a request (O8); nothing else about file access is stored (O7).
- UI: new `src/lib/Utility/FolderAttachChip.svelte` (Attach, chip, Detach; disabled during a run), new `src/lib/Utility/FolderAccessCard.svelte`, edit `UtilityScreen.svelte`. The card picks through `folder_grant_pick`, names the assistant, the model and its provider, and enforces D1's D-07: Read is ticked and locked while any of Create, Modify, Move or Delete is ticked. Attach variant: Discover and Read pre-ticked (MC-12936), durations Session plus Remember once D1-1b/D1-4 offer it.

**D2-2 in-reply request (after D2-1; MC-12932..12936).** **Hard preconditions (F4), handed to the D1-1a owner:** (P6a) `folder_run_open` accepts an empty or attachment-only grant list; (P6b) `folder_grant_create` with `run` returns a handle for Once **and** Session. D2-2 coding starts only after D1-1a's merged TS twin (`T/folderBackend.ts`) shows both; test K1 pins them. **Fallback if either is refused:** a Session grant from the card serves from the next turn only (the reply ends after the card with a note), and Once is not offered where no run can hold it. The fallback departs from MC-12933, so it goes to the maintainer before it is built.
- New `src/ts/process/mcp/accessclient.ts`: `internal:access`, tool `request_folder_access` `{purpose: string, rights: Right[]}`, no path property, unknown keys ignored, purpose clipped and bidi-escaped, never throws (`Error` text on bad arguments). It calls `toolLoop.requestAccess` (absent: bounded refusal) and tags the step `ran` (granted), `denied` (declined) or `refused` (second ask, create error).
- `mcp.ts` factory case; `toolCapability.ts` row `'internal:access': rows('free', ['request_folder_access'])`; `toolLoop.ts`: `boundary?: 'yield'`, `requestAccess?`, the gate changes of 12.1.
- `turnScope.ts`: `offerAccessRequest`, true only when the scope already advertises tools (Gate 1 r1 accepted this reading of MC-12932), workspace-free Hybrid with an assistant, desktop.
- `UC` owner closure `toolLoop.requestAccess`: one card per reply; a nonce; `UtilityPrompts.pickFolderAccess` with the run's signal (`DECLINING_PROMPTS` answers Cancel). Card: asked rights pre-ticked and narrowable (MC-12936), D-07 lock, Approve disabled while no right is ticked (an ask with empty or only unknown `rights` shows a card with nothing ticked; N6), durations Once (default) and Session, no Remember (MC-12935). After the card it checks the signal, `runId`, open conversation, `assistantAcceptsWork` and nonce, then awaits `folder_grant_create(claim, subject, rights, duration, run)`. **After the create, or its error, it checks the signal and run again first** (F1, N4); on a dead run it does nothing more, and shows no create-error toast: no boundary, no chip (a Once grant dies at the run close in `finally`; a Session grant already created stays visible and revocable in D1-4). On success: keep the entry; for Session join the chip of **the run's own** `conversationId` (MC-12934), only while that conversation is open; never for Once; set `toolLoop.boundary = 'yield'`. On a create error (`overlap`, `claim-gone`, `not-saved`, `invalid`, ...): one toast with D1's UI text, tool text "Folder access was not granted.", outcome `refused`; the card is spent for the reply.
- `UC` after `settleTurn`: **at most two requests per reply.** On `boundary === 'yield'` with the turn `done` and the run live: clear the flag; set `runMark = 'ctx'` and write the meta (O2 Design X capture, before any file result reaches the model, O6); scope = **run-start snapshot plus the approved entry, intersected with the run's handle entries** (F3), `offerAccessRequest: false`; a grant revoked during request 1 still holds its handle entry, so request 2 advertises it and its calls are refused natively (`grant-expired`, T3a); grant ids named by a D1-2 revoke notification (12.8 R-D1-2) are also dropped when known (N3); apply synchronously; prompt = request 1's prompt plus one app-authored system note (granted alias and rights; names and outcomes of request 1's calls; "calls after the request were not run"; no path, tool arguments or results); re-estimate size (may set `promptTooLong`; never compacts, `UC:1534-1536`); send under the same run, signal, loop, usage sink and budget. `settleTurn`/`readStream` take a prefix so the turn reads "request 1 text, blank line, request 2 text". One `persistSettled`. A yield in request 2 is ignored. Accepted limitation (E1): on streamed paths the model never sees its shown pre-yield text and may repeat it.
- `utilityQuestions.svelte.ts` implements `pickFolderAccess` with the card's model variant (purpose as plain text, "asked by the assistant").

**D2-U obligation (E8):** `suppressesInterceptors(mode, workspaceId)` keeps body interceptors on a workspace-free Utility run (`UC:1370-1376`); D2-U, which brings file tools and file text to that run, must suppress them there (MC-3378's reason).

### 12.3 Invariants

I1 each request's `advertised` equals the `advertisedToolKey` set of its `tools`, in both requests. I2 only `applyTurnScope` writes `advertised`, `folder`, `grants` for Utility/Hybrid, synchronously with the build. I3 a sent Set is never mutated. I4 a workspace input never takes grants; a grant-free workspace-free input never takes folder, workspace, script or server tools. I5 the turn after a task carries the pre-task tools and `useStreaming`. I6 the attachment is never persisted, is cleared on New, open, delete, workspace change and D1-2 grant events, and cannot be changed by the UI during a run. I7 one card per reply; a denial, a second ask or a create error opens no card and revokes nothing. I8 no path input. I9 a card answer creates a grant only for the live run, open conversation, bound assistant and its nonce; after the create nothing happens on a dead run. I10 one `ToolLoopState`, `UtilityRun` and native run per reply; exactly one `folder_run_open` and one close per opened run; one `persistSettled`; rounds and budget shared. I11 after a yield nothing more is dispatched and no follow-up is sent; Stop and the cap win. I12 nothing of request 1's provider messages or calls is replayed. I13 at most two requests; a failure never continues; no mutating IPC repeats after a stream error. I14 M1 O2-O9. I15 Hybrid request 2 is covered by the run's interceptor suppression (same signal). I16 request 2 advertises only grants the run holds handles for (a grant revoked natively may still be advertised and is refused natively, N3). I17 Session approvals join only the run's own conversation's chip; Once never joins. I18 the card never sends Create, Modify, Move or Delete without Read; the model variant never offers Remember.

### 12.4 Locale (MC-058)

D2-0 none. D2-1: `en.ts` keys for Attach, Detach, chip label, the "access ended" notice, the "folder access unavailable for this reply" notice and the card (title, assistant/model/provider lines, Choose folder, Approve, Cancel; rights and durations reuse D1-4's keys, which D2-1 now follows). D2-2: model-variant heading and purpose label; create-error toasts reuse D1's texts. Each PR carries all 7 non-English locales (cn, de, es, ja, ko, vi, zh-Hant) from the translator and passes `src/lang/localeParity.test.ts`; `ui-copy` applies. Model-facing texts stay English constants.

### 12.5 Required tests

Classes: **R** regression reproducer, DESIGNED, NOT DEMONSTRATED; **G** compatibility guard (passes before and after); **N** new behaviour (fails before only at import; evidence is its mutant kills); **S** structural guard.

| ID | Stage | Scenario | Class, base, expected pre-fix failure | File |
|---|---|---|---|---|
| Y1 | D2-2 | a call in a two-call round sets `boundary = 'yield'`: second call not dispatched, no follow-up, no alert; non-streamed `success`, streamed closes and keeps the round's text; loops A1, O1, O2, R1, R2, G1, G2 (`toolAnswer(kind, n, blocks)`, `chain(...)` already emit several calls per round, `toolLoopBound.svelte.test.ts:221, 248`) | **R** on `387b432b7`: the plain property is ignored, the second call dispatches and the follow-up is sent (count assertions) | `src/ts/process/tests/toolLoopYield.svelte.test.ts`+ |
| Y2 | D2-2 | Stop during the yielding call: aborted wins; cap and yield: cap wins | N | same |
| S0 | D2-0 | in `UC` and `turnScope.ts` only, `advertised`, `folder`, `grants` are assigned only inside `applyTurnScope`; Iris (`irisSession.svelte.ts`) excluded: its own run owner and loop, never a Utility/Hybrid loop | S (fails before D2-0 by design; scoped, evadable by aliasing, so I1 below carries the behaviour) | `utility/tests/turnScope.test.ts`+ |
| E0 | D2-0 | `buildTurnScope` matrix equals PT-1's `advertisedFor` plus streaming rule; I1 asserted on every captured request in all UC tests below | N | same |
| G0 | D2-0 | `hybridSend.svelte.test.ts`, `utilityWorkspaceRun.svelte.test.ts`, `advertisedFor.test.ts`, script and server listing tests unchanged | G | existing |
| T1 | D2-1 | V07 switch off: chat, attach, file turn, detach, chat: turns 1 and 3 `tools: []`, streamed; turn 2 contains the grant tools (asserted as a subset, so D2-2's access tool does not break it, E7), not streamed | N | `utility/tests/hybridFileTurn.svelte.test.ts`+ |
| T2 | D2-1 | switch on: turns 1 and 3 equal (pure set, same `useStreaming`); turn 2 adds the grant tools | N | same |
| T2b | D2-1 | sticky (MC-12931): turn 3 without detach still carries it; refused at open: dropped with the notice | N | same |
| T8 | D2-1 | workspace input with grants: no grant tools (unit); Attach hidden in workspace-bound or unbound chats, Android, web (V12) | N; G (platform) | `turnScope.test.ts`, `hybridFileTurn` |
| T9 | D2-1 | store round trip: record keys unchanged; assistant turn has `fileCtx` and steps only | N | `hybridFileTurn` |
| M1w | D2-1 | M1 D-01, D-03, D-04(i)-(iv), D-06 | N | `utility/tests/fileCtxWriters.svelte.test.ts`+ |
| A1t | D2-1 | cleared by New, open, delete, workspace change, D1-2 events; Attach and Detach refused while a run is live or being prepared | N | `utility/tests/folderAttachment.svelte.test.ts`+ |
| R1t | D2-1/2 | run opened when an attachment exists or the access tool is offered (empty list); closed on done, stop, fail, cap; Stop while `folder_run_open` is pending: closed once when it resolves; open rejects with `run-limit`: the reply is `done` with the ordinary tools, no `request_folder_access`, no grant tools, no close call, `useStreaming` equal to an ordinary turn's; with an attachment: one "unavailable" notice and the attachment still present for the next turn (fake IPC open/close pairs) | N | `hybridFileTurn` |
| C3 | D2-1/2 | card: Attach pre-ticks Discover and Read; model card pre-ticks the asked rights, each untickable; asked `["create"]` arrives with Read ticked and locked; Remember absent on the model card, Once default; Approve disabled with no right ticked, in the model variant (ask with `rights: []`) and the Attach variant (Discover and Read both unticked) | N | `src/lib/Utility/tests/folderAccessCard.svelte.test.ts`+ |
| T3 | D2-2 | deny once (bounded text, no second card); next reply approve Session: yield; request 2 carries the rebuilt set without `request_folder_access`, same `toolLoop` object, `runId`, native run; one stored turn with steps of both and text "request 1 + request 2"; each request's usage counted once; the chip shows the grant and turn 3 carries it; approve Once: no chip, turn 3's tools and `useStreaming` equal turn 1's | N | `utility/tests/hybridAccessRequest.svelte.test.ts`+ |
| T3r | D2-2 | 20 rounds before the yield: capped at 25 in total; an allowance from request 1 covers request 2 | N | same |
| T3s | D2-2 | injected `streamingPolicy`: request 1 streamed, request 2 not | N | same |
| T3a | D2-2 | Attach during request 1 refused, so request 2 excludes it; a grant revoked during request 1 stays out of the chip; with the R-D1-2 notification it is absent from request 2's `tools`; without it (native-only revoke) it is advertised and its call refused `grant-expired` | N | same |
| T3e | D2-2 | Stop during a create that then fails `bad-handle`: no toast (N4); create errors (`overlap`, `invalid`): toast, tool text "Folder access was not granted.", no yield, no second card | N | same |
| T4 | D2-2 | invented folder calls before and after the access call in one round: not dispatched, no folder IPC, not replayed; request 2 `formated` = request 1's plus the note | N | same |
| T6 | D2-2 | V08: Stop, New, switch, revoke-all, restore, assistant removal with the card open, after the pick, after approval before request 2, during a write preview; **Stop while `folder_grant_create` is pending: nothing joins any chip, no request 2, the run closes once**; **switch during the create: the grant joins no chip of the newly open chat**; stale nonce refused | N | same |
| T7 | D2-2 | stream error in request 2 after a `folder_write`: no second write IPC, turn failed, step kept | N | same |
| T10 | D2-1/2 | M1 classifier: preference turns are sources, the file marker is in none, the reply is `'ctx'` with an attachment and with a mid-reply approval | N | `hybridAccessRequest`, `fileCtxWriters` |
| K1 | D2-2 | against D1-1a's merged TS twin and its fake: `folder_run_open` with `grants: []` returns a run; `folder_grant_create` with `run` returns a handle for `once` and `session` | N (contract; gates D2-2 coding) | `utility/tests/accessRunContract.test.ts`+ |
| C1 | D2-2 | `toolCapability.test.ts` (`:54, :162, :202`) gains `internal:access` as `free` | N (edited) | existing |
| C2 | D2-2 | access client: no path in the schema, `path` ignored, bad arguments give `Error` text, never throws | N | `mcp/tests/accessclient.test.ts`+ |
| L | D2-1, D2-2 | `localeParity` | G | existing |

T11 and the stub-recall half of T10 move to B1 (request 2 reuses request 1's `assemble`, so B1's block rides both; T4's prefix equality is the guard). T12 = T9, A1t, T6 and M1's unknown-mark tests (G).

### 12.6 Mutants to kill

D2-0: `applyTurnScope` drops the last key (E0, G0); `useStreaming` hard-coded to `workspaceId === null` (E0); a second `advertised` writer in `UC` (S0); `folder` not applied (G0 `utilityWorkspaceRun`).
D2-1: `grants` not applied (T1: refused `no-folder`); attachment survives New or open-other (A1t); UI Attach allowed during a run (A1t); grants for a workspace input (T8); run not closed on Stop (R1t); run open raced against the signal (R1t pending row); open failure fails the turn (R1t `run-limit` row); access tool offered without an open run (R1t `run-limit` row); refused grant kept (R1t, T2b); grant tools streamed with the switch off (T1); attachment in the record (T9); write tools for a read-only grant (`advertisedFor.test.ts`); M1 md4, md10 (M1w); a marked user turn (M1w, T9); Attach without Read locked for a write right (C3).
D2-2: `gateResult('yield')` = `abortedResult()` (Y1 A1, O1, R1, G1); `endStreamForGate` errors on yield (Y1 O2, R2, G2); gate ignores yield (Y1); yield before abort (Y2); request 2 reuses old `tools` (T3); new `ToolLoopState` (T3, T3r); `rounds` reset (T3r); `useStreaming` from request 1 (T3s); denial opens a second card (T3); access tool in request 2 (T3); flag not cleared (T3); a third request (T3); **rebuild reads the live attachment** (T3a); toast before the dead-run re-check (T3e); Approve enabled with no right ticked (C3); **no re-check after the create** (T6 pending-create rows); **chip join keyed to the open conversation instead of the run's** (T6 switch row); **Once joins the chip** (T3); **Remember on the model card** (C3); **asked rights not pre-ticked** (C3); **write right without Read sent to create** (C3); create error yields or opens a second card (T3e); late answer after Stop creates a grant (T6); nonce unchecked (T6); `path` honoured (C2); replay of request 1's messages or calls (T4); a second `folder_run_open` (T3, R1t); two `persistSettled` (T3); no `runMark` at the boundary (T10); continuation after a Stop between the requests (T6); compaction before request 2 (T3); prefix dropped (T3).

### 12.7 Gate 2 contract per stage

D2-0 (`opus-reviewer`): MC-9281: build and apply synchronous, one Utility/Hybrid writer, the request uses the applied scope, no behaviour change. D2-1 (Gate 1 and 2 `opus-reviewer`): grant advertisement and gate keys (I1, I4), the eager native run open and its close in `finally` (I10), the stored turn shape (`fileCtx` only, MC-350, O2-O9), attachment never persisted and frozen during a run (I6). D2-2 (`senior-advisor` on Design X before coding; `adversarial-reviewer` on card, create and Stop races; `opus-reviewer` Gate 2): run ownership and commit order across the yield (I10, I11, I13, I16), the yield on all seven loops, card binding, post-create re-check and chip keying (I7, I9, I17), D-07 and duration set (I18), no replay (I12), K1 green on the merged twin.

### 12.8 Open items and requirements on other owners

Product: none open. Q-D2a..c answered (MC-12934..12936); applied in 12.2 and tested by T3, C3, T6.
- **To the D1-1a owner (hard preconditions for D2-2):** P6a and P6b of 12.2; K1 runs against the merged twin.
- **R-D1-2 (D2-owned requirement on D1-2):** one TS notification when grants end in this page (revoke, revoke-subject, revoke-all, restore and import clears, assistant removal, page reset), carrying the grant ids or "all", so the attachment drops them and an open card closes. The native refusal (`grant-expired`, `bad-handle`, `claim-gone`) is the guard; this re-check is defence in depth.
- PT-1 merges first (D2-0 copies its rule); D1-4 merges before D2-1 (F5).
- Sections 4.1, 7 and 8 T5 were aligned with 12.2 and 12.5 after Gate 1 r2 (N5).

## 13. Gate 1 record

- r1 (opus-reviewer, 2026-12-18): [REJECT], F1-F5 substantive, E1-E8 editorial; arbitration given to the designer, all closed in r2 (single-scope simpler path rebutted and accepted).
- r2 (fresh opus-reviewer): [REJECT], N1 substantive (eager `folder_run_open` had no failure path), N2-N6 editorial; the mechanism was reconsidered and kept, N1 closed by degrading a failed open to the ordinary scope and offering the access tool only when the open succeeded.
- r3 (fresh opus-reviewer, incremental): [EDITORIAL], a pass; N1-N6 closed against source; E-r3-1..4 (attachment kept and a distinct notice on open failure, T3a split, Approve-disabled assertion moved to C3, `useStreaming` in R1t) applied by the session after the verdict.
- Reports are session scratch, not repository evidence; this record states their verdicts. Gate 2 contracts per stage are in 12.7.
