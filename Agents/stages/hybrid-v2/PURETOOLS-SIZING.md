# Hybrid v2: pure built-in tools in grant-free Hybrid turns, sizing (session puretools, 2026-12-18, docs only)

Status: sizing for the maintainer and lane A. No application code. Base `origin/main` `4de9325ef` (worktree `.claude/worktrees/puretools`, clean). Labels: **READ** = lines opened in this session; **INFERRED** = derived from grep or reasoning; **EXT** = general platform knowledge. A "proposal" is not a decision.

Inputs: maintainer rulings of 2026-12-17 (given in the staging prompt; to be recorded by lane A or in `Agents/mc/puretools.md` once confirmed): **Q-T0 YES**, grant-free and workspace-free Hybrid turns offer read-only built-ins and a reminder, and those turns become non-streamed (amends MC-12540); **Q-B3/Q-B4**, the timer tool is a reminder plus tool-free scheduled runs (the scheduled model run needs a service-hosted headless WebView or a native run loop on Android, a separate architecture design); **Q-S1..S4**, a read-only sub-run first, no grants, shared cap, preset and model only. Research read: `TOOLS-RESEARCH.md` (PR #2187, cited **TR**), `SUBAGENTS-RESEARCH.md` (PR #2188, **SR**), `ASSIST-SIZING.md` (**AS**), `D1-DESIGN.md` stage table, `M1-RESIZE.md`.

## Maintainer answers (2026-12-18, AskUserQuestion; recorded as MC-12840..12842)

Q-P1 scope the LTM rule to tools that read or send data (pure local tools keep recall; needed before B1). Q-P2 **both modes**: workspace-free Utility runs also offer the pure tools and also become non-streamed (not the recommendation; Utility copies of the empty-tool tests change too). Q-P3 a device-local "Use built-in tools in chat" switch, default on. Q-P4 tools off by default for the Custom API endpoint and unknown formats, on elsewhere, fallback models of another format tool-free. Q-P5 first set adds **unit conversion** to `current_time`, `calculate`, `roll_dice`. Q-P6 `current_time` tool plus a one-line date and zone in the system prompt as its own tiny slice. Q-P7 PT-1 now, parallel to D1. The body below was written before the answers; where it says Hybrid only or three tools, these answers win (consequences in section 8).

## Summary

1. **Yes: the pure-tool part splits cleanly out of D2-1 and can ship before D1-3.** AS:164 bundles it with D1's grants and M1's setter. Pure tools need exactly three things from that bundle (the workspace-free advertisement, the step display and the error cap), and none of them touches the D1 grant store, `ToolLoopFolder`, the gate's folder branch, native Rust or the M1 marker. Everything else in D2-1 (grant-keyed `ToolLoopFolder`, the per-turn file-mode flag, Attach folder, the M1 setter call) stays in D2-1 and gets smaller.
2. **First slice PT-1: about 6 production files, 350 to 550 LOC plus tests (INFERRED), Tier 2.** It adds one built-in client with three pure tools (`current_time`, `calculate`, `roll_dice`), advertises them in workspace-free Hybrid runs, moves the step hook and error cap out of the workspace-only block, and flips streaming off when any tool is advertised. It has no dependency on D1, M1, A1 or D2-3.
3. **The reminder is a separate, later slice PT-R.** It is not a pure function: it needs native Android scheduling, a native-readable copy and a new persisted list (SR S1, TR C4/C5). PT-1 gives it its reachability (a tool it can ride on); nothing in PT-1 blocks or pre-builds it.
4. **The non-streamed change is a sharp edge, bigger than "workspace-free turns stream" suggests.** With the ruled default every grant-free Hybrid turn carries tools, so every ordinary Hybrid chat stops streaming, not only chats that use a tool. The user sees the whole reply arrive at once after a "working" state, the same as a workspace run today (INFERRED; needs a PC and a Note 9 row). Streaming returns per provider format only through D2-3's `canStreamWithTools(format)` helper, which is not part of PT-1.
5. **Four findings the earlier documents did not state** (details in sections 2, 4 and 6):
   - Providers send tool schemas whenever `tools` is non-empty and no model-capability gate exists (`openAI/requests.ts:510`, `anthropic.ts:628`, READ; a grep for tool-support flags found none). A default-on tool set can make every chat fail on a model or endpoint that rejects tool schemas (local llama.cpp, many custom endpoints). A static format allowlist does not protect them: `reverse_proxy` and llama.cpp are `OpenAICompatible`, and the real format of a custom endpoint is applied only at request time from `db.customAPIFormat` (`request.ts:715-718`); fallback models of other formats also reuse the same `tools` (`request.ts:281,312-424`) (Gate 1 F1, READ by the reviewer). Q-P4.
   - The campaign rule "Do not send personal LTM in a tool-enabled request by default" (SPEC:91, `Agents/RisuTanium-Hybrid-Assistant-v2.md`, present in the main checkout only; kept by M1-RESIZE B1-2) would, read literally, switch off Hybrid long-term-memory recall on every workspace-free turn once pure tools are always advertised. Q-P1 needs a ruling before B1 is built; PT-1 does not itself touch memory.
   - The existing `rollDice` has no bound on the dice count or sides (`dice.ts:41-60`, READ: `for (i < count)` over a model-supplied integer; no cap on matches, sides or output). This is an existing defect: `internal:dice` is already importable and runs as a `free` tool in RP chat (`mcp.ts:717`). A model-supplied or injected `99999999999d6` freezes the page. PT-1 either fixes `dice.ts` for both uses (smaller than duplicating) or the pure client does not share the function; either way the caps in 3.2 apply.
   - Android: a non-streamed Hybrid run registers keep-alive only for the HTTP call, a streamed one registers nothing (SR 1.6, `globalApi.svelte.ts:1839`; cited from SR, not re-read). Flipping to non-streamed therefore does not make hidden runs worse, but it also does not fix them: SR slice S0 is still the fix and stays independent.
6. **Seven product questions remain (section 6)**, each with a recommendation. None blocks starting PT-1's design. Q-P4 (non-tool models) and Q-P3 (switch) must be answered before PT-1 merges; Q-P1 (memory rule) must be answered before B1 or MEMQC is built (nothing in PT-1 code reads it; no LTM block exists in the Hybrid prompt yet).

## 1. What exists today (READ unless marked)

| Fact | Where |
|---|---|
| A run without a workspace is advertised an empty set, and the gate refuses any call outside the advertised set as `unadvertised` | `src/ts/process/utility/advertisedFor.ts:31-34`; `src/ts/process/mcp/toolAuthorize.ts:418-421` |
| The request passes that set and streams only without a workspace: `tools`, `toolLoop`, `useStreaming: workspaceId === null` | `src/ts/process/utility/utilityConversation.svelte.ts:1595-1614` (cited `UC`) |
| `tools` is used as given when it is an array; only `undefined` triggers `getTools()` (the RP module list). The empty array today, and the pure array later, must stay an array | `src/ts/process/request/request.ts:283-293` |
| The step hook and the consecutive-error cap are set only inside `if (workspaceId !== null)`; the cap's turn text and the `capped = 'errors'` marking run for every run | `UC:1486-1496`, `UC:1616-1625`; `toolLoop.ts:194-206` |
| The token budget, the 25-round cap, the abort signal and `toolLoop.conversation` are set for every run, so they already cover a workspace-free tool run | `UC:1348-1369`, `UC:1446-1460`; `toolLoop.ts:9` |
| `free` and `read` classes return GO with no prompt and no workspace needed; an unlisted name is `unknown` and prompts. A class row is the only risk declaration; `classifyTool` derives from it | `toolAuthorize.ts:496-498`; `toolCapability.ts:57-59,94-188,204-227`; `toolPermission.ts:15-27` |
| Built-in clients are a factory switch by URL; the workspace, folder and iris clients are in the switch but not in the user-facing "Import MCP" list, the dice client is in both | `mcp.ts:118-168`, `mcp.ts:711-724` |
| `ToolStepList` and the live region show whatever is in `utilityConversation.steps`, for both modes, with no workspace condition. A stored step keeps only name, redacted summary, outcome and via; the redacted summary is empty except for workspace file tools, so a tool argument is never persisted | `src/lib/Utility/UtilityScreen.svelte:180-186,512`; `toolLoop.ts:171-217`; TR 1.2 |
| One UI (`UtilityScreen`) serves Utility and Hybrid, so a step display fix lands for both | grep of `getUtilitySteps`: `UtilityScreen.svelte` only |
| Tests that pin today's behaviour and must be edited, not weakened: `hybridSend.svelte.test.ts:173-174,287-290` (`tools` is `[]`, streams), `utilityConversation.test.ts:509-513`, `advertisedFor.test.ts` (6 empty-set assertions), the Hybrid copies of `utilityScriptListing.svelte.test.ts:123-129` and `utilityServerListing.svelte.test.ts:148,169-174` (Gate 1 F3). The Utility copies (`utilityWorkspaceRun.svelte.test.ts:136-140` and the Utility rows above) stay unchanged under Q-P2(a) and are the guard for "Utility unchanged" | listed by grep |
| Compaction and summary requests build their own request with `tools: []` and `useStreaming: false`; they are unaffected | `compaction.svelte.test.ts:234-235`; `UC:1559` |

## 2. Can the part be split from D2-1? The dependency analysis

D2-1 as sized (AS:164): "workspace-free tool-enabled non-streamed turn: grant-keyed `ToolLoopFolder`, `advertisedFor`/gate/folderclient/undo/audit accept a grant owner, step display and error cap for workspace-free runs, per-turn file-mode flag, Attach folder action, calls M1 setter". Splitting it by concern:

| D2-1 element | Needed by pure tools? | Depends on | Disposition |
|---|---|---|---|
| Workspace-free advertisement of a tool set | **Yes** | nothing | PT-1: a new `pure` input to `advertisedFor` |
| Step display for workspace-free runs (`onStep` outside the workspace block) | **Yes** | nothing; UI already unconditional | PT-1 |
| Error cap for workspace-free runs (`maxConsecutiveErrors` outside the block) | **Yes** | nothing | PT-1 |
| Non-streamed flip when tools are advertised | **Yes** | nothing in code; D2-3 later refines per format | PT-1, as `useStreaming: tools.length === 0` |
| Grant-keyed `ToolLoopFolder`, gate/folderclient/undo/audit owner key | No | D1-3 | D2-1 |
| Per-turn file-mode flag, Attach folder, `runMark` / M1 setter | No | D1, M1 | D2-1 |
| `canStreamWithTools(format)` per-provider streaming policy | No (an optimization) | D2-1 or PT-1 | D2-3 |

**Shared files and ordering (INFERRED from AS:168 and D1-DESIGN section 13):**

| File | PT-1 edit | Other tickets touching it | Rule |
|---|---|---|---|
| `src/ts/process/utility/utilityConversation.svelte.ts` | `advertisedFor` call gets `pure`; `useStreaming`; move `onStep` and `maxConsecutiveErrors` out of the workspace branch | D2-1, D2-2, D2-3, M1/B1 producers, SR S0 | One writer at a time; PT-1 is small, land it first |
| `src/ts/process/utility/advertisedFor.ts` | `pure` input, two branches | D2-1 (grant owner key) | PT-1 first; D2-1 rebases and adds its own input |
| `src/ts/process/mcp/mcp.ts` | one factory case | none planned | free |
| `src/ts/process/mcp/toolCapability.ts` | one `internal:` table | D1-3 does not edit the table | free |
| `toolLoop.ts`, `toolAuthorize.ts`, `folderGate.ts`, `folderclient.ts`, `toolAudit.ts`, Rust | **none** | D1-3, D2-1 | PT-1 can run in parallel with D1-1a through D1-3 |

So PT-1 does not need to wait for D1-3 and does not block it. It must **land before D2-1 starts coding**, so that D2-1 builds on a workspace-free tool run that already has its step hook and error cap, and AS:164 is amended to drop those two items. M1's marking is unaffected: M1 marks file text, and a pure tool result is not file text (rule in section 4, "admission rule").

**No dependency on A1.** A pure tool is per run, with no assistant-scoped state. (A later per-assistant switch, Q-P3, would depend on A1.)

## 3. Slice proposal

| Slice | Content | Depends on | Tier and reviews |
|---|---|---|---|
| **PT-0** records | Record the 2026-12-17 rulings (MC entries via lane A); amend AS:164 (D2-1 loses advertisement, step display, error cap), amend D1-DESIGN R(1) and MC-12540 wording ("no grant = no file tools", not "tool-free"), decide Q-P1 on SPEC:91 | the questions below | docs only, no CI |
| **PT-1** pure tool plumbing and first three tools | files in 3.1; `current_time`, `calculate`, `roll_dice` | Q-P1, Q-P2, Q-P4 answered; nothing else | Tier 2 (new default-on behaviour on every Hybrid turn, streaming default changes); Gate 1 `adversarial-reviewer` on the plan; Gate 2 `opus-reviewer` on one named contract: "a run without a workspace can advertise and run only the pure client's tools; a forged workspace, folder, script or server call is still refused `unadvertised`" |
| **PT-2** more pure tools | JSON/CSV query and regex with a time bound (TR C12), unit conversion table | PT-1 | Tier 1 to 2; the ReDoS bound is the review focus |
| **PT-3** pure tools in workspace-bound Hybrid runs | one rule for both run kinds, with a name-collision rule against script and server tools | PT-1, a collision rule | Tier 1 to 2; optional. Not in PT-1 because provider lookup is by name (`openAI/requests.ts:836`, `anthropic.ts:1185`) while routing is by (name, URL), so a server tool named `calculate` would be ambiguous |
| **PT-R** reminder | native notification, native copy of due reminders, boot-receiver decision, new persisted list, set-time approval card, tap opens the conversation, no model call | PT-1 (reachability); SR S1; Q-B3 ruling; alarm decisions (TR Q1, Q6) | Tier 2 critical; its own sizing and `opus-reviewer`. Desktop fires only while the app runs |
| **PT-S** scheduled tool-free model runs | service-hosted headless WebView or native run loop | Q-B4 ruling | architecture design ticket, separate; not sized here |
| D2-3 later | `canStreamWithTools(format)` | PT-1 | restores streaming for OpenAI chat, Responses, Google after proof (AS:189 decision 10) |

**Suggested order:** PT-0 and the questions; PT-1 in parallel with D1-1a..D1-3; PT-2 after PT-1; PT-R once its sizing and the Android alarm decisions exist; D2-1 after D1-3 and PT-1. PT-1 and SR's S0 are independent and either order works; if S0 lands first, the non-streamed flip is invisible to a hidden app.

### 3.1 PT-1 exact files

| File | Change | New or edit |
|---|---|---|
| `src/ts/process/mcp/pureclient.ts` | `PureClient extends MCPClientLike` (`internal:pure`, template: `dice.ts`), `PURE_TOOLS` definitions (name, description, `inputSchema`) and the three pure functions, or the functions in a sibling `pureTools.ts` if the file grows | new |
| `src/ts/process/mcp/mcp.ts` | one `case 'internal:pure'` in the client factory; not added to the user-facing import list | edit |
| `src/ts/process/mcp/toolCapability.ts` | `'internal:pure': rows('free', ['current_time', 'calculate', 'roll_dice'])` | edit |
| `src/ts/process/utility/advertisedFor.ts` | input `pure?: readonly AdvertisedTool[]`; the `workspace === null` branch returns the pure tools (the caller passes them only for Hybrid, per Q-P2) with `mcpURL: 'internal:pure'` and the matching advertised keys | edit |
| `src/ts/process/utility/utilityConversation.svelte.ts` | pass `pure` (Hybrid, no workspace); `useStreaming: tools.length === 0` (a workspace run always has tools, so this equals today's rule there); hoist `onStep` and `maxConsecutiveErrors` out of `if (workspaceId !== null)` | edit |
| `src/ts/process/mcp/dice.ts` | only if the dice fix is shared (3.2) | edit |
| `src/ts/process/mcp/tests/toolCapability.test.ts` | its real-client list (iterates real clients, fails on an unclassified name) gains the pure client | edit |
| Tests | below | new and edit |
| `src/lang/*` | **none** if no string is added: the step list shows the tool name raw like every other tool. A setting or notice (Q-P3, Q-P4) adds keys, all 7 non-English locales and `localeParity` (MC-058) | conditional |

No change to `toolLoop.ts`, `toolAuthorize.ts`, `toolAudit.ts`, the conversation store codec (a stored step already has this shape for workspace runs; INFERRED, to be proven by a store round trip test), the backup paths or any native file. No new persisted format: MC-350, MC-774 and the `.bin` leave-out are untouched.

### 3.2 The minimum first tool set (from TR section 3)

Selected because each is **pure**: it reads no file, no network, no device state and no stored user data, runs in microseconds on the page, has no side effect and needs no consent beyond the class table's `free`.

| Tool | TR card | Behaviour | Required bounds |
|---|---|---|---|
| `current_time` | C1 | Optional IANA timezone argument; returns ISO local time, offset, weekday and the zone via `Intl`. Locale comes from the page, not the os plugin | unknown zone returns an error text; no I/O |
| `calculate` | C2 | Arithmetic expression: `+ - * / % ^`, parentheses, a short function list (`sqrt`, `round`, `min`, `max`, ...). A small recursive-descent parser, **no `eval`, no `Function`, no CBS `calc`** (its grammar was not reviewed as tool input, TR C2) | length cap, nesting depth cap, result finite and magnitude cap, no identifier lookup (so `constructor` and `__proto__` are plain errors) |
| `roll_dice` | C22 | Notation like `2d6+3`, optional `count` of rolls | caps on dice count, sides (finite, positive integers), total rolls, number of `NdM` matches and output length; fix in `dice.ts` for both uses or a fresh implementation |

**Not in the first set:** unit conversion (table to review, PT-2), JSON/CSV/regex (needs a backtracking bound, PT-2), ad-hoc Lua eval (`code-run` prompts, TR Q9), web search and fetch (#2167), notes (fold into B1), clipboard (button, not a tool, TR Q3), choice card (UI work, TR C24), notification send (consent, TR Q5), anything that reads the library, files or location. The copy button on result cards (C7) is a UI slice with no dependency on this sizing.

**Error contract (Gate 1 F2).** A pure client never throws on bad arguments, including `args` undefined, null or a non-object (`dice.ts:29` throws on null today). It returns text starting `Error` (the error-cap counter and the step outcome `error` key on that, `mcp.ts:468-487`). A throw is fatal outside the OpenAI chat path: the Anthropic non-streamed tool loop has no catch (`anthropic.ts:1166-1200`), so a throw would fail the whole turn instead of giving the model a recoverable tool error. Tests assert the `error` outcome and no throw, with one on the Anthropic path.

### 3.3 Admission rule for any later pure tool (proposal for PT-0)

A built-in is "pure" and may be advertised in a grant-free run only if all of: (a) it reads no file, workspace, library, memory, network, clipboard or device state; (b) it writes nothing outside the reply; (c) it is deterministic or only reads the clock and a random source; (d) its inputs have hard bounds and its result has a size cap; (e) it is a `free` row in the class table. A tool that fails (a) is a context producer: it needs M1 marking (file text) or the web design (#2167) first. This rule is also what keeps SPEC:91 and the M1 contract intact (Q-P1).

### 3.4 Non-streamed change and its UX

- **What changes:** with a non-empty `tools`, `useStreaming` is false, so the provider returns one reply after any tool rounds (`UC:1602`; `request.ts:707`). Today's grant-free chat streams token by token when the user's Streaming setting is on.
- **What the user sees (INFERRED from the workspace-run behaviour; no PC or device run in this session):** the reply appears at once; during the wait the screen shows the existing running state and live region ("working", then one line per tool step). Latency to first visible text grows from first token to full reply, plus one more round trip when a tool is called. For short Hybrid replies the difference is small; for long ones it is the full generation time.
- **Anthropic-format streaming:** the streaming branch (`anthropic.ts:971-1100`) only enqueues text, and tool rounds are handled in the non-streamed branch (`:1151-1185`), so Anthropic could not stream with tools today even without the ruling (INFERRED from the lines read, the branch was not read in full). OpenAI chat, Responses and Google do have an in-stream tool loop (AS:126), so D2-3 can give them streaming back; the helper must default to non-streamed for unknown and custom formats (AS decision 10).
- **Stop, Continue, usage, cost:** unchanged. The abort signal, the 25-round cap with the Continue flow, the token cap prompt and the usage meter already run for every run (section 1). A tool round costs one more provider request and the schema tokens ride every request (Q-P3).
- **Keep-alive on Android:** see summary item 5; PT-1 neither fixes nor worsens hidden-run survival.
- **What PT-1 deliberately does not add:** a "Tools: on" indicator or toggle (Q-P3), per-format streaming restoration (D2-3), any new string.

### 3.5 Tests and mutants (required with PT-1)

Regression reproducers (fail on the pre-PT-1 base): PT-T1 (Hybrid row), PT-T2 to PT-T5, PT-T10. PT-T6 to PT-T9 test new code that does not exist on the base, so they are new-behaviour tests, not reproducers. Rows marked guard may pass before and after.

| ID | Test | Proves |
|---|---|---|
| PT-T1 | `advertisedFor({mode:'hybrid', workspace:null, pure})` returns exactly the three pure tools and keys; `mode:'utility'` with no `pure` input stays empty, streamed and without a step hook effect, and a workspace-bound call is unchanged (guards, per Q-P2; the step-hook and error-cap hoist touches every workspace-free run, Utility included, harmlessly because no tools means no steps) | advertisement rule |
| PT-T2 | with the pure set advertised, a forged `list_files`, `folder_read`, script and `wsmcp:` call is refused `unadvertised` and never reaches a client; the key is (name, url): `internal:pure` with a workspace tool name and `internal:workspace` with a pure tool name are both refused (`toolLoop.ts:220-222`) | the security contract above |
| PT-T3 | a pure call runs with no prompt and no workspace, writes one `ran` step to `utilityConversation.steps`, and the stored turn keeps name, outcome and an empty `redacted`; a store round trip of a step from a workspace-free turn is required (not left INFERRED). `redacted` is empty because `redactedStepSummary` allowlists two URLs (`toolLoop.ts:171-187`); `summary` carries the raw arguments up to 120 code points, is display only and is never stored | step display, storage rule |
| PT-T4 | five consecutive failing `calculate` calls end the turn with `capped = 'errors'` and the error-cap text; a `ran` step resets the count | error cap workspace-free |
| PT-T5 | `hybridSend`: `arg.tools` is the pure set and `useStreaming` is false; with `tools` empty (feature off per Q-P4) it still streams (guard) | non-streamed flip, return to streaming |
| PT-T6 | class table: every `PURE_TOOLS` name is `free`, `classifyTool` returns `free`, and a tool added without a row is `unknown` (extend `toolCapability.test.ts`) | no unclassified tool |
| PT-T7 | `calculate`: no `eval` reachability (`constructor`, `__proto__`, `this`, template strings are errors), depth and length caps, `9^9^9`, division by zero, non-finite results | parser safety |
| PT-T8 | `roll_dice`: count and sides caps, malformed notation, `0d6`, negative counts | the unbounded loop finding |
| PT-T9 | `current_time`: fixed clock, valid zone, DST edge, invalid zone | correctness |
| PT-T10 | round cap: 25 tool rounds in a workspace-free turn gives `capped = 'rounds'` and Continue works | caps for the new run kind |

Mutants to kill: drop the `tools.length === 0` condition (stream stays on with tools); keep `onStep` inside the workspace block; keep `maxConsecutiveErrors` inside it; drop a class row (falls to `unknown`, prompts); drop the `pure` branch in `advertisedFor`; admit a workspace tool in the pure branch; remove the `calculate` depth cap; remove the dice count cap. Existing tests that must be edited, not deleted: `hybridSend.svelte.test.ts:173-174,287-290`, `utilityConversation.test.ts:509-513`, `advertisedFor.test.ts`. Runs: targeted vitest, the mutants, `pnpm check`; CI is the full run.

**Device rows (PC first, then a Note 9 on synthetic data, never the Fold 7):** streamed chat before and non-streamed after, with the same provider; a tool call round trip showing the step row; Stop during a tool round; a model that rejects tool schemas (Q-P4); Android hidden app during a non-streamed reply (SR S0 interplay). They need a real provider key for the real-provider rows; a mock provider covers the rest.

**Tier:** Tier 2. It changes the default behaviour and the streaming of every Hybrid turn and adds a built-in client plus a risk-table row, but adds no persisted format, no native code and no new consent. It is not a critical contract by the permitted triggers except the one named for `opus-reviewer` (the advertisement and refusal invariant); filename adjacency does not count.

## 4. Interactions

- **M1 / B1:** pure results are not file text, so `runMark` is untouched and a pure tool never marks a turn. Steps do not store arguments, so the M1 canary stays clean. The admission rule keeps that true. SPEC:91 is the open point (Q-P1).
- **D1 / D2-1:** after PT-1, D2-1's `advertisedFor` input becomes `pure` plus a grant folder set, only in file-mode turns, which fits AS 3.3's "normal turns carry no file tools". A file-mode turn is non-streamed by the same `tools.length === 0` rule, so AS decision 10's default is already in place.
- **SR:** the read-only sub-run (S2, ruled Q-S1) later adds an internal delegate tool; it needs the workspace-free run owner shape and the step hook that PT-1 supplies, which is a second reason to land PT-1 first. S0 (Android keep-alive) is independent.
- **TR open items that PT-1 touches:** "how a workspace run behaves on a model that rejects tool schemas (not checked)" becomes a PT-1 acceptance row (Q-P4).
- **Plugins and hooks:** Hybrid suppresses body interceptors for every run already (`UC:1374-1376`, `suppressesInterceptors`); workspace hooks and instructions are workspace-only. No change.

## 5. Risks and trade-offs

| Risk | Effect | Mitigation |
|---|---|---|
| Models or endpoints that reject tool schemas fail every Hybrid turn | a regression for those users on the ruled default | Q-P4: custom and unknown formats decided from `db.customAPIFormat`, a user switch, and a rule for fallback models |
| Every turn pays schema tokens (about 3 small tools, order of a few hundred tokens, INFERRED) and loses streaming | slower perceived replies, small cost | keep the set small (the three), measure on the Note 9, D2-3 restores streaming per format |
| Prompt-cache prefix change on providers that cache the tool block (EXT) | first request after enabling is uncached | none needed; the set is static, so the prefix stays stable after |
| A model loops on failing tools | wasted rounds | the error cap of 5 and the 25-round cap, both now active |
| Calculator or dice abuse by an injected prompt | page freeze or huge output | hard caps and PT-T7/T8; the tools read no user data, so injection cannot exfiltrate through them |
| SPEC:91 read literally | LTM off on every turn once B1 exists | Q-P1, before B1 |
| The tool-schema tokens are not in the prompt-size estimate (`estimatePrompt`), as in workspace runs today | the 80 percent compaction trigger is slightly late | negligible for three tools |

## 6. Questions for the maintainer (AskUserQuestion; recommendations are proposals)

- **Q-P1. Memory rule scope.** SPEC:91 says no personal LTM in a tool-enabled request by default. With pure tools on every grant-free Hybrid turn, does that rule still apply? (a) **Scope it to tools that can read or send data (files, workspace, library, network, devices): a request whose only tools are pure and local keeps LTM recall (Recommended: pure tools cannot leak memory and the rule would otherwise disable B1 on every turn)**; (b) literal: any tool-enabled turn drops LTM; (c) give the user a per-conversation switch.
- **Q-P2. Which modes.** Q-T0 names Hybrid. Do workspace-free **Utility** runs also offer the pure tools? (a) **Hybrid only (Recommended: Utility is the task-preset mode and keeps its streaming)**; (b) both.
- **Q-P3. Visible control.** Every Hybrid turn stops streaming, and Q-P4 may need a switch anyway. (a) **A device-local "Use built-in tools in chat" switch, default on (Recommended: it is also the escape for endpoints that reject tool schemas, so it is the one setting Q-P4 needs; adds strings in 7 locales and `localeParity`)**; (b) no switch, with D2-3 restoring streaming per format; (c) a per-assistant switch (needs A1).
- **Q-P4. Models that reject tool schemas.** No provider sends a capability check; a format allowlist alone cannot tell a local server from a hosted OpenAI one (Gate 1 F1). (a) **Tools off by default for the Custom API endpoint (`reverse_proxy`, decided from `db.customAPIFormat` at request time) and for unknown formats, on elsewhere, with the Q-P3 switch as the escape; fallback models of another format run tool-free (Recommended: protects the likely failures with little code)**; (b) always advertise and show the provider's error (users on local models get a broken Hybrid until they find the switch); (c) retry once without tools after a schema error, per model for the session (matching error text is fragile across providers).
- **Q-P5. First tool set.** (a) **`current_time`, `calculate`, `roll_dice` (Recommended: smallest set that proves the plumbing)**; (b) also unit conversion; (c) only `current_time`.
- **Q-P6. Date and time form (TR Q2, restated for Q-T0 YES).** (a) **The tool, plus a one-line date and zone in the Hybrid system prompt as its own tiny slice that keeps streaming on tool-free formats (Recommended: the model cannot skip the prompt line, the tool covers other zones and arithmetic)**; (b) tool only; (c) prompt text only (no tool in the set).
- **Q-P7. Slice order.** (a) **PT-1 now in parallel with D1, reminder PT-R sized after (Recommended)**; (b) PT-1 only after D1-3 and D2-1 (slower, no gain); (c) fold PT-1 back into D2-1.

## 8. Consequences of the maintainer answers (supersede earlier text)

- **Q-P2 both modes.** `advertisedFor` gets the pure set for `mode` utility or hybrid when `workspace === null` and the switch allows it. PT-T1's Utility guard becomes a Utility positive row; the Utility copies of the empty-tool and streaming tests (`utilityWorkspaceRun.svelte.test.ts:136-140`, `utilityConversation.test.ts:509-513`) join the must-edit list. The Home run card and Utility screen need no change (one UI). The streaming loss now also hits Utility chats.
- **Q-P3/Q-P4 switch.** PT-1 gains a device-local boolean (default on) read per send, a Settings or screen control and strings in all 7 locales with `localeParity`, written by the translator (MC-058) and reviewed under the `ui-copy` skill. The switch is device-local state, not a database or `.bin`/`.rtb` field (to be confirmed at Gate 1 round 2: where device-local flags live). The send resolves the effective format from `db.customAPIFormat` for the Custom API endpoint; a fallback model whose format differs runs tool-free *[Amended 2026-12-18 (PT-0, from the #2204 stage handoff): the fallback concern is moot on this path; `reverse_proxy` always runs tool-free]*. This adds roughly 3 files (a small resolver, a settings row, `src/lang/*`) and a Settings test: PT-1 grows to about 9 production files and 450 to 700 LOC (INFERRED). If that is too large for one PR, split **PT-1a** (plumbing, tools, caps, switch default on, Custom API off) from **PT-1b** (the visible switch and locales); PT-1a must not merge without PT-1b's escape for local-model users unless the Custom API default-off covers them, which lane A decides.
- **Q-P5 unit conversion.** PT-1 gains a fourth tool `convert_units` (length, mass, volume, temperature, time, speed, data size; a fixed table, no currency, no network), with the same caps and error contract; it leaves PT-2. About 60 to 100 LOC plus table tests (INFERRED). PT-2 is then JSON/CSV/regex helpers only.
- **Q-P6.** A separate small slice **PT-P** adds one system-prompt line with date, time and zone to Hybrid and Utility prompts (`taskPreset.ts`, `assembleUtilityPrompt`); it keeps streaming on turns whose format is tool-free, changes the prompt-cache prefix (EXT) and has its own tests; it has no dependency on PT-1.
- **Q-P1.** The B1 stage and MEMQC amend SPEC:91 to the data-reading wording; PT-0 records it. Nothing in PT-1 code changes.
- **Q-P7.** Order as in section 3: PT-1 parallel to D1, D2-1 after D1-3 and PT-1.

## 7. Evidence, gates, open items

Commands and reads: `git fetch origin main`, `git worktree add .claude/worktrees/puretools -b claude/puretools origin/main` (`4de9325ef`); reads of `advertisedFor.ts`, `utilityConversation.svelte.ts:1330-1660`, `toolLoop.ts:1-110,190-240`, `toolAuthorize.ts:400-620`, `toolCapability.ts:36-230`, `toolPermission.ts:15-27`, `mcp.ts:112-190,590-660,706-745`, `dice.ts`, `request.ts:278-320,698-714`, `anthropic.ts:1060-1104`, `UtilityScreen.svelte:172-196,500-512`; greps for tool-support flags, `getUtilitySteps`, tests asserting the empty set and streaming; doc reads listed under Inputs. No test, build or device run happened.

Not checked: the store codec's handling of `steps` on a workspace-free conversation (INFERRED to match the workspace case); `getModelInfo(...).format` as the allowlist key (INFERRED from `UC:1541`); the actual token size of three tool schemas; whether `UtilityScreen` shows a running state with empty content on a non-streamed turn; Anthropic streamed-tool handling end to end; provider behaviour on tool-schema rejection per format.

Gate 1 round 1 (`adversarial-reviewer`, dispatch puretools-g1-r1, report `%TEMP%\puretools\GATE1.md`, scratch not committed): token [REJECT], in substance ACCEPT-WITH-CHANGES; the split from D2-1, the PT-1 ordering, the section 1 facts (about 20 re-read), the non-streamed UX and the Tier 2 plus `opus-reviewer` choice were CONFIRMED. One SUBSTANTIVE finding and six changes, all applied in this revision: F1 Q-P4 allowlist does not protect custom and local endpoints (Q-P4 and Q-P3 rewritten, summary item 5); F2 the pure client never throws, returns `Error` text (3.2); F3 more existing tests to edit (section 1, 3.1); F4 dice refinement, existing defect, extra caps (summary, 3.2); F5 Q-P1 is a B1 prerequisite, not a PT-1 one (summary item 6, risks); F6 Utility guard row (PT-T1); F7 citations and PT-T2/T3 additions; reproducer versus new-behaviour labels (3.5). The reviewer's advisory simplification (no `pure` input, a constant like `WORKSPACE_TOOLS`) is not taken because the Q-P3 switch needs the caller to withhold the set. Section 8 (consequences of the maintainer answers) was written after the review and has not been reviewed: the PT-1 plan review (Gate 1 of the ticket itself) owns it.
