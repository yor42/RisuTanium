
# #2282 comparison: bounded extraction of the run boundary (A) vs incremental host-neutral seams (B), revision 2

Design only, Tier 2. Evidence report dated 2026-12-19, revision 2 after the Gate 1 round 2 [REJECT] (`g1r2.md`). Revision 1 followed the round 1 [REJECT] (`g1.md`) and the doc-verifier corrections (`dv.md`). It informs the later tool/live-context host decision and decides nothing. Author: designer (native, fresh instance per revision). Base: worktree `C:\Projects\RisuAI\.claude\worktrees\xcomp` at 24e49c2d1 (`git status --short`: `?? Agents/stages/2282/` only); `upstream/main` at f7c9b759a.

## Revision 1 changes

| Finding (g1, dv) | Disposition | Where |
|---|---|---|
| S1: marker channel left out | ADDRESSED: E14, E16 added; P18 PARTLY ESTABLISHED; F1, follow-up 4, Q2 restated; 14-20 files marked an upper bound; store reuse named a critical contract (MC-350) | 2-5, 7-9 |
| S2: A-loop blast radius | ADDRESSED: E15; A-loop and per-adapter resume labelled roleplay and upstream (MC-2341) costs needing maintainer authorization; marker route first | 5-8 |
| S3: Q3 narrowed MC-13541 | ADDRESSED: consent asks park; code entry page-only with a named refusal; "refuse all" shown as an amendment; rationale labelled a recommendation | 8 (Q3) |
| E1: unfair to A | ADDRESSED: "A as costed here"; X4 credited to A-loop | Summary, 5 |
| E2: B-S1 overstated | ADDRESSED: page approvals already wait (MC-13415/13416); B-S1 adds an answer path without the alert store | 4 |
| C1-C3: counts | ADDRESSED: 27 lines in 6 files (19 in adapters); 18 lease lines from seven named helpers; 208 UC lines by `git grep -c` | E7-E9, P9-P10 |
| Simpler path | ADOPTED as "M-resume", first route for F1 and follow-up 4 | 5, 7, 8 |

## Revision 2 changes

| Finding (g1r2) | Disposition | Where |
|---|---|---|
| S1: "no deletion path, the store only grows" | ADDRESSED (one sub-claim REBUTTED, next row). E16 rewritten: no single-entry deletion, but an `.rtb` restore clears and replaces the store (sideStores.ts:403-418, :600-606, :656-695), and a missing entry is dropped with no error. E16 lowered HIGH to MEDIUM. P23, section 5, F1(c) and follow-up 4 updated (park or resume spanning a restore; the silent drop) | E16, P23, 5, F1(c), follow-up 4 |
| S1 sub-claim: Anthropic writes the text `undefined` | REBUTTED with source. The replacer falls through to `return ''` after its `try`/`catch` (anthropic.ts:369; same on `upstream/main`, `git show`), so `replaceAsync` (util.ts:899-905) writes `''`: the marker is removed and the pair dropped silently, as in the other 3 adapters. The `node -e` probe is right for an `undefined` replacer, which this one never returns. The silent failure stands for all 4. Next round: ACCEPTED or NOT ACCEPTED | E16 |
| E1 | ADDRESSED: "and the roleplay path (provider code)" | F1 |
| E2 | ADDRESSED: spike question (d), UI and storage cost named; P25 | F1(d), follow-up 4 |
| E3 | ADDRESSED: parser/parser.svelte.ts added (6 files) | E15, P22 |

**Does S1 change a recommendation or flip condition?** Recommendation lines 1-3, F2-F4, "would not flip" and Q1-Q3: no (M-resume helps A and B equally). F1: the condition is unchanged; only a structural M-resume failure points to A-loop. S1 changes the expected answer to (c): since a restore clears the store and a missing entry fails silently, the store is unsafe as the only copy of a parked run's completed calls, which supports the reviewer's view that a separate paused record is likely needed. Spike lead, not a decision: the record holds the full completed-call payloads and at resume writes them back under the same ids and checks presence before the re-send. Adapters stay unchanged, so a "no" to reuse does not by itself fail M-resume structurally. The record is a new persisted format with its own restore semantics (MC-350, `opus-reviewer` plan gate), as revision 1 named.

## Summary

- A as costed here (transport cut below the adapters, at `globalFetch`) does not own the tool loop. The loop recurses inside the four provider adapters: 7 `beginToolRound` sites and 6 `callTool` sites in 4 files. Each adapter builds a provider-shaped transcript and the request headers in its own closures. If transport is instead cut at "one request in, parsed response out", A owns the loop. That variant is A-loop, which rewrites the roleplay main send's MCP tool loop and upstream code (S2).
- An upstream mechanism already moves completed tool turns out of those closures: a `<tool_call>` marker in `formated`, backed by the `.rtb` side store `side.mcp-tool-calls`. All 4 adapters expand it back into provider tool turns. That makes "M-resume" a candidate durable pause that needs no adapter change. Still unproven: pending calls, opaque provider fields, and use of the store by Utility runs.
- A unblocks little. E1 (MC-13281/13542) never enters the JS engine. MC-13207 is a rule about record shape. An E2 headless WebView has a DOM.
- B's near-term seams are small and have precedents: an `approve` hook (2 app files), dropping a type-only edge (1 file), and `previewBody` (0 new files).
- Recommendation: B now, with A's port names as the target vocabulary. Test M-resume first at the durable-pause design. Revisit A or A-loop only at the flip conditions in section 7.
- Open questions Q1-Q3 (section 8) each have a recommended answer. None blocks anything now.

## 1. Question and scope

**Question (issue #2282).** Should the run/execution boundary of a Hybrid utility run be handled in one of these two ways?
- **A (bounded extraction, MC-697 shape).** A run-parameterized engine with ports for state, commit/outbox, approval, transport, credential lease and notify.
- **B (incremental, MC-697/MC-777 gate loop).** Small host-neutral seams, each landed when a consumer needs it.

Both are judged against durable pause (MC-13541), an E2 headless host (MC-13146 item 1, evidence only), the E1 key envelope (MC-13542) and records with no grant, handle or approval (MC-13207).

**Inputs.**
- SIZING.md Parts 1-2, issue #2282, and PLAN.md (#2194) sections 5.5, 5.6 and 9.
- MC-697, MC-777, MC-13146, MC-13207, MC-13281, MC-13414, MC-13415 and MC-13416.
- `g1.md`, `dv.md`, `g1r2.md`, and the spot-checks in section 9.
- MC-13541 and MC-13542 are not in the repository; their wording is taken from SIZING's header (P15).

**This report does not decide:**
- the host for tool-bearing runs;
- whether E2 is built;
- any durable-pause design, authorization model or storage location.

It leaves these rulings untouched: MC-13281, MC-13414, MC-13146 item 1, MC-13541, MC-13542, #2277 W-1 and MC-13207. Q3 marks the one answer that would amend MC-13541. No option proposes rewriting roleplay, UI, providers, memory algorithms, storage formats or workspace tools. Where one needs that, the need is stated as a cost.

## 2. Evidence summary

Labels: SRC = source read (SIZING, or REOPENED by me at 24e49c2d1); EXEC = scratch Vitest experiment (SIZING Part 2; Node or jsdom only, no native claim); INF = inferred. Counts are `git grep -c` line counts unless stated otherwise.

| # | Fact | Label | Confidence |
|---|---|---|---|
| E1 | The tool loop recurses inside the provider adapters. `beginToolRound`: anthropic.ts:1155; google.ts:808, 1048; openAI/requests.ts:809, 1084; openAI/responses.ts:458, 546. `callTool`: anthropic.ts:1188; google.ts:856, 1105; requests.ts:846, 1142; responses.ts:384 | SRC, REOPENED | HIGH |
| E2 | The in-flight transcript is provider-shaped and lives in the adapter. anthropic.ts:1160 holds `Claude3ExtendedChat[]`. requests.ts:865-882 pushes `role:'tool'` results and sets `body.messages`. The recursion at requests.ts:894 passes `body`, `headers` and `arg` | SRC, REOPENED | HIGH |
| E3 | `toolLoop.ts` holds state and gates only. Owner hooks: `onStep` :82, `onUserWait` :87, `budget` :92, `dispatchGate` :98. A sub-task asks the root's budget at :409 | SRC, REOPENED | HIGH |
| E4 | The one non-test `askToolApproval` call is toolAuthorize.ts:719. `onUserWait` observes and never decides (:710-724) | SRC, REOPENED | HIGH |
| E5 | `toolLoop.ts` imports `./request` as a type only (:8). Its closure is 18 files by value and 901 counting type edges | SRC (closure re-run by dv) | HIGH |
| E6 | `previewBody`: 29 non-test matches in 6 files (anthropic 3, google 4, requests 5, responses 1, request.ts 11, secretKey 5) | SRC, REOPENED, dv | HIGH |
| E7 | Transport is defined at `globalFetch` (globalApi.svelte.ts:1841) and `fetchNative` (:3100) in a 3967-line hub. Non-test lines in `process/request` with call syntax `(globalFetch\|fetchNative)\(`: 27 in 6 files (anthropic 8, google 3, requests 5, responses 3, request.ts 7, vertexToken 1). The 4 adapters account for 19 of them. The broader word count is 31 lines in 8 files | SRC, REOPENED (corrects C1) | HIGH |
| E8 | Credential lease: 5 `leaseArgKey` sites in request.ts. The 4 adapters have 18 lines matching `sendArgKey\|sendKeyLine\|leaseArgKey\|leaseRequestKey\|resolveRequestKey\|slotHasKey\|readKeyField` (anthropic 3, google 4, requests 7, responses 4). Run grants and handles are memory-only | SRC, REOPENED (corrects C2) | HIGH |
| E9 | State: providers have 44 `DBState`/`getDatabase` matches in 8 files (SIZING). Run state is the module singleton `utilityConversation`, in a 2355-line UC file with 208 lines that reference it (229 occurrences per SIZING), 62 of them in `runSendWith` (SIZING; unit not stated there) | SRC (208 REOPENED, corrects C3) | HIGH |
| E10 | Notify: 6 provider `alert*` sites. `RunKeepAliveDeps` already injects needs-you notices | SRC (SIZING, dv) | HIGH |
| E11 | UC import closure: 607 files by value, 825 with dynamic imports, 922 with type edges; 225 of the value closure carry a DOM or platform marker. These are static counts | SRC/scanner | Counts HIGH; "what runs" LOW |
| E12 | Main has no runner, outbox or E1 sender, and `SCHEDULE_ACTIONS` is empty | SRC (one-query absence) | HIGH |
| E13 | Schedule records carry no grant or handle. Arms are in `consent/schedule-state.json`; allowances and handles are memory-only | SRC (SIZING) | HIGH |
| E14 | **Neutral tool-turn channel.** `encodeToolCall` stores `{call:{id,name,arg},response}` in a localforage instance on `MCP_TOOL_CALLS_STORE` and returns `<tool_call>${id}\uf100${name}</tool_call>`. `decodeToolCall` reads it back by id (mcp.ts:802-836). All 4 adapters expand markers found in `formated` back into provider tool turns, with no condition on any flag: OpenAI chat at requests.ts:63-107, applied at :135; Anthropic `tool_use`/`tool_result` at anthropic.ts:316-340; Gemini `functionCall`/`functionResponse` at google.ts:160-257; Responses at responses.ts:56-69. Encoding only happens when `arg.rememberToolUsage` is set (anthropic.ts:1221, google.ts:869 and 1117, requests.ts:853 and 1149, responses.ts:387). The only non-test setter is the roleplay main send (index.svelte.ts:3077, default true at database.svelte.ts:734). Utility does not set it | SRC, REOPENED | HIGH |
| E15 | **The adapter loop is shared and comes from upstream.** `requestChatData` creates the loop state and lists MCP tools for every caller (request.ts:282-293). The roleplay main send passes `rememberToolUsage`, `subject` and `mainSend: true` (index.svelte.ts:3077-3079). On `upstream/main` (f7c9b759a), `callTool(` appears in the same 4 adapter files (anthropic 1, google 2, requests 2, responses 1). The marker (`git grep -l 'tool_call>'`) is in 6 files there: the 4 adapters, mcp.ts and parser/parser.svelte.ts. At HEAD the non-test list also has the fork's claudeMidSystem.ts | SRC/git, REOPENED | HIGH |
| E16 | **Side-store lifecycle.** `side.mcp-tool-calls` is a `forage` `.rtb` side store (sideStores.ts:100, entryNames.ts:34, rtbRestoreFinish.ts:83). The app never deletes single entries: its only instance (mcp.ts:811) calls only `setItem` (:815) and `getItem` (:831). **An `.rtb` restore clears and replaces the whole store:** forage ops have `clearsBeforeRestore: true`, `clear: () => store().clear()` (sideStores.ts:403-418); restore clears before writing (:600-606); a `clear` action (section absent or newer) or a null body clears without writing (:656-663, :684-695); `leave` clears only plugin grants (:671-678); a broken checksum leaves the store alone (rtbRestoreFinish.svelte.test.ts:139-148), a good section replaces its keys (:131). **A missing entry is dropped with no error:** `decodeToolCall` returns `undefined` (mcp.ts:831-834); OpenAI chat (requests.ts:77-78), Gemini (google.ts:177-178) and Responses (responses.ts:56-57) skip the pair; Anthropic's replacer falls through to `return ''` (anthropic.ts:316-369), so `replaceAsync` (util.ts:899-905) removes the marker. Not traced: clearing paths outside `src/ts/drive`; the Android backend (TODO(evidence)) | SRC, REOPENED (corrects revision 1; g1r2 S1) | MEDIUM: restore and missing-entry HIGH; other clearing paths and backend not traced |
| E17 | Fidelity limits of the marker. Responses are re-expanded as text only for OpenAI chat, Gemini and Responses, and as text plus image for Anthropic. The re-expanded Gemini `functionCall` part has no thought signature (google.ts:226-234), and a call whose tool is missing from the current `arg.tools` is dropped (:179-180). The marker can only represent a completed pair (it needs a `response`) | SRC, REOPENED | HIGH (provider acceptance: unknown) |
| X1 | The real `sendUtility` fails to import in Node (`window is not defined`, platform.ts:19 via runServerTools.ts:6). jsdom needs a `matchMedia` shim | EXEC | HIGH for Node/jsdom |
| X2 | jsdom plus a shim: a real turn and provider tool loop, stubbed only at `globalFetch`, ran a real checklist tool. 741 modules. Exit 1 on an unhandled module `$effect` error (parser.svelte.ts:481/505) | EXEC | HIGH for jsdom |
| X3 | With a mocked stores module, the tool call failed silently while the turn ended `done` | EXEC | HIGH (read site: TODO(evidence)) |
| X4 | E-A, an engine that owns its loop (the A-loop shape), ran in Node with 0 mocks: 87 modules. Park produced 518-byte JSON with no secret in it. A fresh engine resumed from it, and the lease was released on park and on done. The Gate 1 reviewer re-ran it with the same result | EXEC | HIGH for the toy |
| X5 | E-A reused `newToolLoop`, `beginToolRound`, `reportToolStep` and the checklist client unchanged. It reimplemented the provider recursion, authorization, turn scope, conversation writes, lease and notify | EXEC | HIGH |
| X6 | E-A covered one round trip and one call: no streaming, compaction, hooks, folder grants or multi-call rounds. It shows shape, not parity | EXEC (caveat) | stated |
| I1 | A durable pause persists the pending call, and for completed calls either the adapter transcript or markers (E14). It never persists `headers` | INF | MEDIUM |
| I2 | A headless WebView has `window`/`document`, so X1 would not occur there | INF (no native run) | MEDIUM |
| I3 | Tool effects apply when `callTool` runs, so a resume must not repeat calls that already ran | INF | MEDIUM |

## 3. Option A: bounded extraction (run-parameterized engine with six ports)

**Shape.** One to three new files (engine plus ports). `runSendWith` (about 600 lines, UC:1402-2000) moves into the engine, and its singleton references become a run-local session. The page host implements the ports with today's code.

**Cost (SIZING section 4, ranges, not promises).**
- 8-15 changed files in `process/utility` and `process/mcp`.
- 45 test files match `sendUtility`, and 25 mock the request module.

| Port | Clean cut available? | Forbidden-area contact |
|---|---|---|
| State | Partly: `conversationStore` has 2 DB functions plus hooks | Providers read `getDatabase()` (44 in 8 files) |
| Commit/outbox | Yes: `conversationStore` is the only writer | None. A paused-run record, or reuse of `side.mcp-tool-calls` (E16), is a critical persisted contract under either option (MC-350) |
| Approval | Yes: one call site (E4), and `UtilityPrompts` exists | None for tool approval. Stdio and OAuth asks stay in the alert store (Q3) |
| Transport | Only at the hub or at 19 adapter call lines (27 in `process/request`) | The hub (49 closure importers) or the providers |
| Credential lease | Only by keeping `secretKey.ts` signatures and injecting behind them | Otherwise 18 adapter lines |
| Notify | Partly: needs-you deps are already injected | 6 provider `alert*` sites |
| (Loop re-entry) | No | 7 round sites in 4 adapters, shared with roleplay and upstream (E15) |

**What A unblocks.**
- **MC-13541.**
  - A gives a place for the pause record and an answer path outside the alert store.
  - A does not give re-entry. The upper bound for re-entry through the adapters is about 14-20 files, including providers and a format (SIZING 5(i)).
  - M-resume (section 5) may avoid adapter changes entirely. It helps A and B equally.
- **E2.** A is not needed if the WebView boots (I2). It pays off only for a non-DOM host, and there the cut through the 607-file closure costs far more than the ports (X1).
- **E1 / MC-13542.** About 0. E1 is native (PLAN 5.5), and `previewBody`/`leaseRequestKey` already exist.
- **MC-13207.** No change.

**Risks.**
- R-A1: Churn. A 600-line move that 45 test files exercise, with no consumer for the new shape.
- R-A2: Neutral in name only while the cut sits below the adapters. X4 shows what neutrality would actually take: owning the loop, which is A-loop.
- R-A3: The MC-697 trigger is not met. No structural rejection exists yet.
- R-A4: The ports would be pinned before durable pause has requirements.

## 4. Option B: continued incremental host-neutral seams

**Shape.** Each seam lands with the ticket that needs it, under ordinary gates. `runSendWith` and the singleton stay as they are.

| Seam | Files (app / test) | What it gives | Evidence |
|---|---|---|---|
| B-S1: an `approve?: (request, {signal}) => Promise<ToolDecision>` hook on `ToolLoopState`, read at toolAuthorize.ts:719, defaulting to `askToolApproval`. A sub-task resolves the root's hook, as `budget` does at :409 | 2 app, 1-2 tests | Page-hosted tool approvals already wait in memory with a needs-you notice (`onUserWait`, then `await askToolApproval`; MC-13415 "they already wait", MC-13416 memory-only). B-S1 adds an answer path that does not need the alert store, which a headless or unattended host needs. Precedents: `budget`, `dispatchGate`, `onUserWait` | E3, E4. The 50 test files that mock toolApproval stay valid with the default |
| B-S2: local structural types replace the `import type` of `./request` in `toolLoop.ts` | 1 app | Type graph only (901 to about 18). Value LOW: do it when a consumer needs it, or fold it into B-S1 | E5, X5 |
| B-S3: the prepared-request seam (`previewBody` plus `resolveRequestKey`) | 0 now; B-2b adds the prepare function | The page-side preparation for E1 | E6, PLAN 5.5 |
| B-S4 (when a non-page host exists): inject `currentList`/`assign` into `conversationStore` | 1 app | Commit port for another host | SIZING 2 |
| B-S5: a schedule-record shape guard rejecting grant/handle/approval members | 3-5 | Makes MC-13207 mechanical. Check #2194's tickets first | SIZING 5(iii) |
| B-S6: move the `alertToast` dynamic import (UC:1631) behind the notify deps | 1 app | Notify cleanup | SIZING 2 |

**Cost.**
- B-S1 plus B-S2: 2-3 app files and about 2 tests.
- B-S3 is absorbed by B-2b. The others come with their consumers.
- No forbidden-area contact.

**What B unblocks.**
- **MC-13541.**
  - B-S1 lets a host without a page or alert store answer a parked tool approval.
  - Persistence across process death: try M-resume first. The adapter re-entry route costs the same under A and B, and 14-20 files is its upper bound.
- **E2.** B-S1 plus the keep-alive deps. The 6 provider alerts are a flagged cost.
- **E1.** B-S3 plus B-2b, same as A.
- **MC-13207.** B-S5.

**Risks.**
- R-B1: Drift without a target shape. Mitigation: name each seam after its A port.
- R-B2: Durable pause may be large. M-resume, if lossless, keeps it outside the adapters.
- R-B3: The singleton blocks concurrent page runs. This is latent; nothing ruled requires them.
- R-B4: Test fidelity (X3). B-S1 tests must assert the tool outcome, not only the turn state.

## 5. Hybrid: B now, A's port vocabulary recorded as seams land; named candidates

The cheap seams (B-S1, B-S3, B-S4, B-S6) are each one of A's ports. The expensive part of A has no consumer, and A does not reduce the expensive part of the real needs.

- **Rule.** Each seam is named after its A port and typed so that a later engine can take it as a parameter. No engine module is written before a flip condition in section 7 holds.
- **Candidate "M-resume" (adopted from the Gate 1 Simpler path; the first route to test).**
  - A durable pause persists a small pending-call record: call id, name, args and round count. It holds no headers, grant or handle (MC-13207, D1).
  - The run parks on the approval.
  - On resume it re-leases the key, runs the approved call, encodes it with the existing marker (E14), and re-sends the extended transcript through the unchanged adapters.
  - It needs no engine and no adapter change for any format whose marker round-trip is lossless.
  - Known gaps (E17): opaque provider fields (Gemini thought signatures, Anthropic thinking blocks before `tool_use`), responses that are text only, and the pending call itself. That call is held outside the marker until it is answered.
  - Critical contract if `side.mcp-tool-calls` is reused: Utility runs would become new writers of an existing persisted `.rtb` side store that is cleared and replaced on `.rtb` restore, and whose missing entries the adapters drop with no error (E16). Its write, GC and `.rtb` lifecycle then needs an `opus-reviewer` plan gate and MC-350 forward compatibility. A separate pending-call record is likewise a new persisted format.
  - The pending-call record is not sized here. Its size depends on the F1 spike.
- **Candidate "A-loop" (a cost, not a plan step).**
  - Lift the tool loop out of the adapters, which shrink to "one request in, a parsed response with tool calls out". E-A (X4) shows the payoff: a small serializable park state, no secret, and a lease released on park.
  - The cost is a rewrite of the roleplay main send's MCP tool loop (E15: request.ts:282-293, index.svelte.ts:3077-3079) and of upstream code in the 4 adapters, where MC-2341 port PRs land.
  - It therefore costs on the roleplay path and widens divergence on the upstream port surface. Both are outside #2282's scope and each needs the maintainer's authorization.
  - It would remove the duplication of round gates across 7 sites (E1). The same costs and authorization apply to per-adapter resume.

## 6. Side-by-side

| Criterion | A (engine plus six ports) | B (incremental seams) | Hybrid (B with A's vocabulary) |
|---|---|---|---|
| Files now | 1-3 new, 8-15 changed | 2-3 | Same as B |
| Tests touched | Up to 45 `sendUtility` files; 25 mock request | About 2 new | Same as B |
| Forbidden-area contact | Clean transport, lease, state and notify only with hub or provider changes. Loop re-entry (A-loop, per-adapter resume) rewrites the roleplay main send's tool loop and upstream adapter code (MC-2341), and needs maintainer authorization | None for near-term seams | None; A-loop is named only as an authorized-only cost |
| Durable pause | Record and answer ports; re-entry still needs M-resume or A-loop | B-S1 answer path; M-resume first; 14-20 files is the upper bound | Same as B |
| E2 headless WebView | Not needed if the WebView boots; a non-DOM host costs far more (X1) | B-S1 plus keep-alive deps | Same as B |
| E1 / MC-13542 | About 0 | B-S3 plus B-2b | Same |
| MC-13207 | Neutral | B-S5 | Same |
| Host-neutral in fact | No, unless it owns the loop (A-loop) | No, and it does not claim to be | No, but seams are typed for later |
| Reversibility | Low | High | High |
| MC-697 trigger met? | No | n/a | n/a |
| Main risk | Churn; false neutrality | Drift (R-B1) | Small |

## 7. Recommendation and flip conditions

**Recommendation (three lines).**
1. Do not extract the engine (A) now. Its expensive parts serve no current need, and it leaves the needs' expensive parts untouched.
2. Continue B, starting with the `approve` hook when the first unattended tool-approval design opens. Name each seam after its A port.
3. At the durable-pause (MC-13541) design, test M-resume first. Re-run this comparison at F1-F4.

**Evidence that would flip it toward A or A-loop.**
- **F1: M-resume fails for a format that matters.** The durable-pause spike (follow-up 4) settles four questions:
  - (a) Is the marker round-trip lossless enough for each of the 4 formats? This covers Gemini thought signatures (`google.signature.test.ts` exists), Anthropic thinking blocks, and image or non-text responses.
  - (b) Can a pending, unanswered call be held and then encoded at resume without the provider rejecting the transcript?
  - (c) May Utility runs write `side.mcp-tool-calls`, given its lifecycle (E16), or do they need their own record? This includes a park or resume that spans an `.rtb` restore, which clears and replaces the store, and the silent drop when an entry is missing (all 4 adapters drop the pair with no error, E16).
  - (d) Do the markers stay in the paused record only, or enter Utility's saved turns? Encoding appends the marker text to the turn result (requests.ts:910-913; the other adapters follow the same pattern). In the saved turns, Utility's stored content changes (it would reference a side store a restore can clear) and Utility's rendering must show or strip them. Only the roleplay message renderer turns markers into a chip today (parser.svelte.ts:843-847, called at :895); whether Utility's view uses it is not traced. That is a UI and storage cost to name at that ticket.
  - If all four answers are favourable, durable pause needs no adapter change and B stands.
  - If one format fails, the smallest fix is in that format's expansion. That is still an upstream-port-surface change (E15) and the roleplay path (provider code), and needs maintainer authorization.
  - Only if M-resume fails structurally is A-loop the candidate. It needs the maintainer's authorization for the roleplay-path cost and for the upstream port surface (MC-2341), and the 7-site duplication becomes the failure class MC-697 point 3 asks for.
- **F2: the E2 spike fails.** The fallback chosen is a non-DOM JS host. A plus a cut of the platform/alert/stores import chain is then on the table. First, take a module-load trace of one Hybrid turn (SIZING 6.1).
- **F3: a second executor in the page.** A second in-page caller has to duplicate more than the prepare/settle shell of `runSendWith`, or is blocked by the singleton.
- **F4: a Gate 1 REJECT** on a run-boundary plan, with a substantiated Simpler path that names this structure (MC-777).
- **Would not flip:** progress on E1 or B-2b, or the MC-13207 guard.

## 8. Leftovers, follow-ups and open questions

**Candidate tickets (not commitments).**
1. B-S1, the `approve` hook with root resolution, defaulting to `askToolApproval`. Tier 1-2, 2 app files. Its tests assert the tool outcome (R-B4). B-S2 may be folded in.
2. Test-harness fidelity (X3). Locate the read of `selectedCharID` in the `callTool` chain (TODO(evidence)), and audit stores-mock tests that assert on tool steps.
3. Diagnostic: the unhandled module `$effect` in parser.svelte.ts with real stores in jsdom (X2).
4. Durable-pause pre-design spike (F1). It tests M-resume (a)-(d) above, including a park or resume that spans an `.rtb` restore and the silent drop of a marker whose entry is missing (E16). It also covers I1 (never persist headers; lease again at resume), I3 (no re-execution of applied calls) and D1 (a paused record holds no grant or handle). Reusing `side.mcp-tool-calls`, or adding any pending-call record, is a critical persisted contract (MC-350): it needs an `opus-reviewer` plan gate, a decision on the record's own `.rtb` restore semantics, and a check of the store's backend on Android (E16, TODO(evidence)).
5. A runtime module trace of one Hybrid turn, only if F2 arises.
6. B-S5, the MC-13207 record-shape guard, if #2194 does not already cover it.

**Open questions for the maintainer.** Each has a recommended answer, and none blocks anything now.
- **Q1. Direction.** Adopt "B now, A's port vocabulary, M-resume first, re-compare at F1-F4" as the input to the tool/live-context host decision? **Recommended: yes.**
- **Q2. Durable pause and providers.** When MC-13541's durable pause is designed, may it change the adapters' tool loop (A-loop or per-adapter resume)? That loop is also the roleplay main send's MCP tool loop and is upstream code (E15), so either change costs on the roleplay path and on the upstream port surface (MC-2341). Or must the design first try M-resume through the existing marker? **Recommended: M-resume spike first. Any adapter change is decided with the maintainer at that ticket's Gate 1, as a roleplay and upstream cost, not now.**
- **Q3. Non-tool asks reached during an unattended or parked run.** These are stdio spawn consent (`alertConfirm`, stdioApproval.ts:148), MCP OAuth helper consent (`alertConfirm`, mcplib.ts:755) and the authorization-code entry (`alertInput`, mcplib.ts:821).
  - **Recommended:**
    - Park both consent asks through the same path as tool approvals. This is MC-13541 as worded: the run parks, sends a needs-you notice and waits for the user.
    - Keep code entry page-only. In a page-hosted run it parks with a needs-you notice and is answered in the app. In a host with no page, it is refused with a named reason ("signing in needs the app open").
  - **Rationale (a recommendation, not a reading of any MC).** Code entry needs a typed-input surface that a notification cannot provide. Parking a consent ask still waits for the user, so it is not auto-approval.
  - **Alternative:** refuse all three in unattended runs. That would amend MC-13541. Choose it if the maintainer wants a local process spawn or a sign-in never to start from an unattended run.
  - Reachability of these asks from a Hybrid run is INFERRED (SIZING 6.4).

## 9. Premises and verification status

| # | Premise (decision-critical) | Status |
|---|---|---|
| P1 | The loop is in 4 adapters (7 `beginToolRound`, 6 `callTool` sites) | REOPENED (Grep over `process/request`, tests excluded); CONFIRMED by Gate 1 and dv |
| P2 | The adapter transcript is provider-shaped, and the recursion carries `headers` | REOPENED: anthropic.ts:1150-1209, requests.ts:860-899 |
| P3 | One non-test `askToolApproval` call; `onUserWait` is observe-only | REOPENED: toolAuthorize.ts:700-729 |
| P4 | Owner hooks at toolLoop.ts :82, :87, :92, :98; root budget at :409 | REOPENED |
| P5 | `toolLoop.ts` couples to `request.ts` by type only (:8) | REOPENED; closures 18/901 re-run by dv |
| P6 | `previewBody`: 29 matches in 6 files | REOPENED, dv |
| P7 | Hub definitions at :1841 and :3100; 3967 lines | REOPENED |
| P8 | 45 `sendUtility`, 50 toolApproval mocks, 41 toolAuthorize test files | REOPENED (`git grep -l`), dv |
| P9 | UC: 2355 lines; 208 lines reference `utilityConversation.` (229 occurrences per SIZING); 62 in `runSendWith` | 2355 and 208 REOPENED; 229 and 62 INHERITED FROM SIZING |
| P10 | Transport: 27 call-syntax lines in 6 files (19 in the adapters). Lease: 18 lines with the seven named helpers. Provider `getDatabase`/`DBState`: 44 in 8 files. Provider `alert*`: 6 | Transport and lease REOPENED (corrects C1, C2). The 44 INHERITED FROM SIZING. The 6 verified by dv |
| P11 | UC closures 607/825/922; 225 with a marker | INHERITED FROM SIZING; 607 re-run by dv |
| P12 | X1-X5 | INHERITED FROM SIZING Part 2 (EXEC, Node/jsdom). X4 re-run by Gate 1 |
| P13 | E1 never enters the JS engine | INHERITED: PLAN.md 5.5 (design text) |
| P14 | No runner, outbox or E1 sender on main | INHERITED FROM SIZING; re-run by dv (one query) |
| P15 | MC-13541 and MC-13542 wording | Brief only (UNVERIFIED in the repository) |
| P16 | A headless WebView avoids X1 | INFERRED (I2) |
| P17 | Tool effects apply at call time | INFERRED (I3) |
| P18 | Whether `formated` carries tool turns for all 4 formats | PARTLY ESTABLISHED. Completed pairs: yes, through `<tool_call>` plus `side.mcp-tool-calls` (E14), while the entry survives (E16). Pending call, opaque provider fields and Utility use: unknown (E17; F1 spike) |
| P19 | `requestOpenAIResponseAPI` reachable from Utility | UNCERTAIN (SIZING 6.5); counted conservatively |
| P20 | Marker encode/decode and expansion in 4 adapters; encoding gated by `rememberToolUsage`; Utility does not set it | REOPENED: mcp.ts:802-836; requests.ts:63-138; anthropic.ts:305-340; google.ts:160-264; responses.ts:45-70; Grep `rememberToolUsage` |
| P21 | The roleplay main send uses the same adapter loop | REOPENED: request.ts:278-295; index.svelte.ts:3068-3081 |
| P22 | The adapter loop and marker are upstream code | REOPENED: `git grep -c 'callTool('` and `git grep -l 'tool_call>'` on `upstream/main` f7c9b759a (6 marker files incl. parser/parser.svelte.ts) |
| P23 | `side.mcp-tool-calls`: an `.rtb` side store; no single-entry deletion; cleared and replaced on `.rtb` restore; a missing entry dropped silently by all 4 adapters | REOPENED (corrects revision 1): sources as cited in E16, anthropic.ts:369 also checked on `upstream/main`. Other clearing paths and Android backend: TODO(evidence) |
| P24 | MC-13415 "they already wait"; MC-13416 memory-only; MC-12894 "never auto-approve"; MC-13207 scope text | REOPENED: sched2194.md:36, :41; bgdir.md:85-91, :136 |
| P25 | Encoding appends markers to the turn result; only the roleplay message renderer turns them into a chip | REOPENED: requests.ts:910-913; parser.svelte.ts:843-847, one non-test caller at :895 (Grep). Utility's use of that renderer: not traced |

## Open items

- P16 and the M-resume questions (a)-(d) each need a spike: the E2 spike under MC-13146 item 1, and follow-up 4.
- E16: the Android backend of the `mcp-tool-calls` localforage instance is not traced; needed before any design reuses the store.
- E16: clearing paths outside `src/ts/drive` (a full data reset, an account or device wipe) were not searched (g1r2 open item); needed before the store holds a parked run's state.
- The rebuttal of the S1 Anthropic sub-claim awaits the reviewer's ACCEPTED or NOT ACCEPTED.
- Q1-Q3 go to the maintainer with the recommended answers. None blocks this report.

## Artifacts

- Written: this file only. Nothing in the repository; `2282-design-result-r1.md` untouched.
- Revision 2 commands, worktree 24e49c2d1: `git rev-parse`, `git status --short`; Read of each file:line cited in the Revision 2 changes, E15, E16, F1(d), P23 and P25; Grep of the store names, `'leave'|'clear'`, `tool_call` and `parseThoughtsAndTools`; `git show` of anthropic.ts at HEAD and `upstream/main`; `git grep -l 'tool_call>'` at both. Nothing executed against the app.

## Maintainer rulings on the open questions (2026-12-19, after Gate 1 round 3 [APPROVE])

Asked by the #2282 session with AskUserQuestion; the maintainer chose the recommended option in all three. Recorded as MC-13570 to MC-13572 in `Agents/mc/xcomp.md`.

- Q1 (direction): **B now.** No engine extraction now; continue small seams named after A's ports, starting with the `approve` hook when the first unattended tool-approval design opens; re-compare at F1-F4 (MC-13570).
- Q2 (durable pause and providers): **marker (M-resume) spike first.** Any change to the adapters' tool loop is decided with the maintainer at that ticket's Gate 1, as a roleplay-path and upstream-port-surface cost (MC-13571).
- Q3 (non-tool asks in an unattended or parked run): **park both consent asks** (stdio spawn, MCP OAuth helper) through the same path as tool approvals, per MC-13541 as worded; **code entry stays page-only**: it parks in a page-hosted run and is refused with a named reason in a host with no page (MC-13572).
