STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# M1 design evaluation, revision 3: provenance-aware memory eligibility (docs only)

Designer instance a9f87cde0b49190a7, 2026-12-17. Revises design-draft-r2.md (instance adc29aca6157a7ca4) after rev-g1r2.md ([REJECT]: N-1, N-2, N-3; editorial N-4, N-5) and verify-report.md (doc-verifier: 24 CONFIRMED, 1 PARTIAL, 1 UNSUPPORTED, 0 WRONG). Source read at worktree `C:\Projects\RisuAI\.claude\worktrees\m1eval`, HEAD b51df35f1 (contains the main checkout's 864dc2a8c). Read only: no repository edits, no execution, no tests, no mutants run. Paths are relative to `src/ts/` unless they start with `Agents/` or `src/lib/`. `UC` = `process/utility/utilityConversation.svelte.ts`, `CS` = `process/utility/conversations/conversationStore.ts`, `CM` = `process/utility/conversations/conversationModel.ts`, `SPEC` = `Agents/RisuTanium-Hybrid-Assistant-v2.md`, `AS` = `Agents/stages/hybrid-v2/ASSIST-SIZING.md`. Labels: READ (opened by me in this revision or r2), INFERRED, UNVERIFIED, INHERITED (from a review or earlier report, not reopened). Requirements R1-R10 are the maintainer's decision of 2026-12-17 (requirements-verbatim.md).

## Summary

- Stored shape: **S-B, a turn-level mark** (`fileCtx`) on turns of either role built after file context applies to the run that builds them. No record field. The boundary is derived from stored marks: the first marked turn, plus the user turn that opened that exchange; every later turn counts as after the boundary, marked or not. S-A (record index plus user tag) stays the documented alternative.
- New in r3 (N-1): **the mark is captured per run**, in the run's own closure and meta at the moment file context first applies to that run (before the first file result reaches the model), and both settle paths (`persistSettled`, `storedTurnAt`) read only that per-turn capture, never the open conversation's state. Opening or starting a chat stops the run and clears the open state before the aborted run settles by conversation id (UC:1779-1780, 1828-1845, 1256, 1603-1605 READ). The open-conversation flag is derived, and only decides whether the next user turn gets `'ctx'`.
- M1 ships only: the mark reader in `CM`, a pure classification module, a retrieval source list and tests. No writer, no send-path edit. Every write lands in D2-1 with its first caller, against contract tests designed here (6.3).
- One precedence: conversation exclusion, then unknown values fail closed, then the boundary. Eligibility is stated positively only.
- **Requirement 4 is not delivered by M1 or stage B1.** It is delivered only if stage B2 ships AND the maintainer allows confirmed fact extraction from later messages (Ask B2). The maintainer already decided R4; Asks B1 and B2 confirm how to realise it safely, they do not reopen it.
- Plain consequence until stage B2 ships: nothing typed after a file task is remembered automatically, and nothing written in a workspace chat ever is. A deliberate "remember this" is proposed as new B1a scope.
- Three maintainer questions: A (format), B1 (raw later messages searchable in other chats; recommend No), B2 (suggest facts from later messages with approval; recommend Yes). Workspace and legacy handling stay stated assumptions.

## Disposition of review findings

| ID | Finding (short) | Disposition | Where |
|---|---|---|---|
| g1 F-1 | Continue re-sends a file-task turn as `typed` | ACCEPTED (r2): re-sent user turn inherits the removed turn's mark from its meta (O4, D-04, md4); `prov: 'typed'` dropped | 1.2, 5, 6 |
| g1 F-2 / opus S1 | Unsaved conversation saved whole loses the watermark | ACCEPTED (r2): `storedTurnAt` copies the per-turn mark for both roles (O3, D-03); r3 adds per-state rows (D-12) | 1.2, 6 |
| g1 F-3 | P1 vs P6 contradiction | ACCEPTED: one precedence | 2.1 |
| g1 F-4 | Test and mutant gaps, ID collision | ACCEPTED: T, D, P, m, md namespaces | 6, 7 |
| g1 F-5 | R4 claimed "met" | ACCEPTED; r3 rewording under N-2 | Requirements |
| g1 F-6, F-7 | Arithmetic; atomicity | No defect; F-7 moot under S-B | 1.2 |
| opus S2 | Optional boundary input fails open | ACCEPTED: no boundary parameter; id-less view yields nothing (T06) | 3 |
| opus E1-E8 | Atomicity, placement, flip, labels, reopen, fail-closed write, live query, mutation guard | ACCEPTED (r2); E6 restated in per-run form (O6) | 1.2, 5, 6 |
| opus / adv simpler path | Carry the boundary on turns only | ACCEPTED: S-B | 1 |
| adv Root, Missed 1-7, Strategy 3-16, DO NOT 1-7 | Position carrier, `typed` tag, fail-open readers, cuts, plain cost, asks | ACCEPTED (r2) | 1-9 |
| adv N1, N2, N3, N5 | Non-tail edits; storage outside turns; R1 verbatim; old chats bound | N1 moot for S-B; N2 is O7; N3 engineering equivalence; N5 assumption L1 | 1.4, 5, 9 |
| **g1r2 N-1** | Mark state per open conversation; aborted run settles after open/new clears it | ADDRESSED. Per-run capture (`runMark` closure plus the run's meta entry), set before the first file result reaches the model; `persistSettled` and `storedTurnAt` read only the per-turn capture; the open flag is derived and decides only the next user turn's mark. Source: `stopUtility` only aborts (UC:1631-1635); open replaces turns/meta synchronously (UC:1828-1845), New clears them (UC:1779-1780, 880-899); `persistSettled` runs in the outer `finally` after an inner `finally` that may await (UC:1591, 1603-1605) and writes by `conversationId` (UC:1256). New tests D-10, D-11, D-12, D-13; mutant md8 | 1.1, 5 (O2, O3, O5, O6), 6.3, 7 |
| **g1r2 N-2** | R4 handling overrides a decision; Ask B conflates retrieval and extraction | ADDRESSED. R4 stated as not delivered by M1 or stage B1, delivered only if stage B2 ships and Ask B2 is Yes; Requirements, Summary and P6 reworded; Ask B split into B1 (retrieval, recommend No) and B2 (confirmed extraction, recommend Yes); framed as how to realise R4, not reopening it. B2-3 confirms facts from post-boundary user text, justified by R6's "potentially file-derived"; pre-boundary extraction policy left to stage B2 sizing, not tightened. Ask A wording fixed for the unmarked Design X trigger | Summary, Requirements, 2.2, 5, 9 |
| **g1r2 N-3** | Test gaps for an unmarked first file-touched turn; refused settle; m03 fixture; T10 label | ADDRESSED. D-11, D-12 (four states x two settle paths, Design X, trigger unmarked), md8-md10; M1 DIAG T16 pins that the classifier cannot see a producer's omission; D-06 states that after a restart nothing file-derived is stored and the prompt comes only from stored turns (UC:1211-1219 builds it from shown turns, which a reopen rebuilds from stored ones at UC:1836); T04 fixture spelled for m03; older-build Continue row split out of T10 as T10b DIAG. T13 limitation accepted as stated by the reviewer | 6, 7, 8 |
| g1r2 N-4 | "Only file-derived stored text" overclaim | ADDRESSED: "last pair only; later turns keep the boundary"; the re-sent unmarked user turn is user-authored and becomes eligible, stated (U5, T10b) | 1.2, 8 |
| g1r2 N-5 | "Monotonic" stated as fact; O1 signal unnamed | ADDRESSED: monotonic labelled INFERRED; the signal that tells `prepareSend` a file task is declared is an UNVERIFIED D2-1 dependency (O1) | 1.3, 5 |
| verify #26 (PARTIAL) | "Utility never imports ChroMemory" | ADDRESSED: production code only; one test mocks `process/memory/chroMemory/vectorPersist` (`process/utility/tests/runServerRestoreFixture.svelte.test.ts:124-125`); `process/utility/library/libraryImport.ts:12` imports `memory/busyActions` (not ChroMemory). Grep re-run READ | 3, Premises |
| verify #25 (UNSUPPORTED) | "No paste or attach route" | ADDRESSED: scoped to `src/lib/Utility/UtilityScreen.svelte` (grep `(?i)paste\|attach\|ondrop\|type="file"`, 0 matches, re-run READ); the broader claim (other composer components, global drop, OS share) is UNVERIFIED | 8 (U1), Premises |
| verify note (AS cite) | Decision 5 sits at AS:184 | ADDRESSED in R-c | 8 |
| verify omission | `persistGathered(conversationId)` after create/save-whole (UC:1195, 1205) | Recorded as a possible D2-1 touchpoint, INFERRED, unread: D2-1 sizing checks it stores nothing file-related outside a turn (O7) | 5 |

## Requirements and scope

| # | Requirement (verbatim source: requirements-verbatim.md, paraphrased here) | Where | Status |
|---|---|---|---|
| R1 | Preserve the file-context watermark tracking potential exposure | Derived boundary (2.1) over per-turn marks; live exposure captured per run (O2) | M1 reads it; D2-1 writes it. Behaviourally a watermark from the first marked exchange on; monotonic is INFERRED (1.3). Storage differs from a single record value: engineering equivalence, stated |
| R2 | Exclude tool calls/results, file contents, file-derived summaries, operational metadata | Retrieval text is `turn.content` only; summaries, `steps`, `error`, extras never exposed; tool arguments/results never stored (CS:234-247 READ) | M1 |
| R3 | Post-watermark assistant messages ineligible | P5 | M1 |
| R4 | Independently meaningful post-watermark user messages remain eligible for selective extraction | Stage B2 only (B2-2 isolation, B2-3 confirmation) | **Not delivered by M1 or stage B1. Delivered only if stage B2 ships AND the maintainer answers Ask B2 Yes.** Under Ask B1 (recommended No) later raw messages are never retrieved |
| R5 | Post-watermark extraction sees eligible user text in isolation | B2-2 | Stage B2 only, under Ask B2 Yes |
| R6 | Context-dependent, ambiguous or potentially file-derived candidates omitted or confirmed | B2-2 omits context-dependent ones by isolation; B2-3 confirms the rest | Stage B2 only, under Ask B2 Yes |
| R7 | Equivalent filtering on every ingestion and retrieval path | One module; B1-1..B1-3 | M1 provides; stage B1 applies |
| R8 | Compaction keeps provenance; summaries never automatic memory sources | Never exposed (P9); compaction never rewrites turns | M1 |
| R9 | Explicit user-approved memory stays available, also in workspace chats | Manual notes (B1a), outside the predicate | B1a |
| R10 | Preserve workspace isolation and assistant-scoped boundaries | Workspace chats excluded (assumption W1; stricter than "preserve", flagged); assistant scope by A1/B1 | Partly M1 |

M1 scope: mark constants and reader in `CM`; new pure module `process/utility/conversations/memoryEligibility.ts`; tests. Out of scope: every write of the mark (D2-1), every consumer (stages B1, B2), assistant scope (A1), notes (B1a).

## 1. Stored shape: S-A versus S-B

### 1.1 The two shapes

| | S-A: record index plus user tag | S-B: turn-level mark (recommended) |
|---|---|---|
| Stored | `record.fileContext = { from }`; `turn.prov = 'file-task'` on user turns | `turn.fileCtx = 'task' \| 'ctx'`. `'task'`: the user turn that declares a file task. `'ctx'`: any other turn built by a run to which file context applies. Key name and values are a proposal under Ask A |
| Boundary | `min(from, earliest 'file-task' index)` | Index of the first turn whose `fileCtx` key is present (any value); if that turn is an assistant turn, the nearest earlier user turn |
| Writer | `markFileContext` (new mutation, save-now) plus in-memory `from` for unsaved runs plus record carry in `openAsConversation` (UC:954-968 READ) | No store mutation. The mark rides in the turn object passed to the existing writers, which keep extras (`plainTurn` CS:230-232, 300, 336, 420; `boundAssistantTurn` CM:337-338 READ) |
| Live state | in-memory `from` per open conversation | **Per run**: a `runMark` value in the run's closure, mirrored on the run's turn meta (O2). **Per open conversation**: a derived flag (O5), used only to mark the next user turn |
| Hardening | set-once writer; `from` lower bound; unknown tags `never`; guard over every mutation; effective-W min; required boundary input | unknown value `never` and a boundary; guard over every mutation (T13); settle paths read only per-turn captures (md8) |

### 1.2 Evaluation

| Criterion | S-A | S-B |
|---|---|---|
| Unsaved, then saved whole (g1 F-2, opus S1) | Needs a second carry into the fresh record in `openAsConversation` | `storedTurnAt` copies the mark from each turn's meta for both roles (drops extras today, UC:829-850 READ). One path, O3, D-03, D-12 |
| Continue of a file-task turn (g1 F-1) | Copy `prov` from the removed `asked` turn (CS:412 READ) | Re-sent turn inherits the removed user turn's meta value. Index unchanged (CS:417-421 READ), class unchanged |
| Run outlives its open conversation (g1r2 N-1) | Same hazard for an in-memory `from` | Closed by per-run capture: the settle writes by conversation id (UC:1256) with the run's own `runMark`; the newly open chat is untouched (D-10, D-13) |
| Future non-tail edits, retention eviction (SPEC:93; AS:186 decision 7 READ) | Fails open: deleting turns before `from` slides post turns below it | Robust: deleting pre-boundary turns changes nothing; deleting the boundary exchange moves the boundary to the next marked turn. Residual U3 |
| Mixed older builds | Older build keeps `fileContext` through record spreads (opus CONFIRMED); its appends fall after `from` | Older-build appends are unmarked and positional rule classes them post. Older build never rewrites earlier turns (CS:327-371 READ for this build; history INFERRED via opus) |
| Older build Continue of the boundary pair | `from` survives; re-sent turn P4 | **Last pair only; later turns keep the boundary.** Continue removes only the last pair (CS:399-404, 417-421 READ via g1r2). If the boundary pair is the last pair, the boundary disappears: the removed reply and its `steps`/`error` held the stored file-derived text, the next prompt carries only stored turns after a reopen (UC:1211-1219, 1836 READ), and compaction never covers the newest user turn (CS:402-403 READ). The re-sent unmarked user turn is user-authored (the user's own file-task wording) and becomes eligible as P1: accepted, stated (U5, T10b). If marked pairs exist after the boundary, the removed pair is the last one and the boundary stays. INFERRED; the one edge where S-A is stricter |
| Requirement 1 wording | Literal field | Derived watermark; engineering equivalence, stated |
| Crash windows | Saved path SAFE (opus E1, INHERITED); unsaved path needs the record carry | Mark and text are one object in one chunk. Crash after file access and before settle stores nothing post-file (U4) |
| Design X mid-run boundary (opus E3) | `markFileContext` before the first file result; trigger flips to P5 | `runMark` and the run's meta are set before the first file result reaches the model (O2); the reply settles marked in every state (D-12); the trigger, saved unmarked, becomes P4 when the reply is stored |
| Unknown values | Two readers | One reader: any non-known present value is `never` and a boundary |
| Bytes | One record field plus a tag | One short key per post-boundary turn (conversations capped at 4 MiB by default, `conversationLimits.ts:20-42` INHERITED) |
| M1 production | about 150-200 LOC, 2 files | about 120-170 LOC, 2 files |
| D2-1 production | about 70-100 LOC in `CS`, `UC` | per-run capture + build-time stamp in `prepareSend`/`persistSettled` + `storedTurnAt` both roles + open restore + Continue inherit: about 50-70 LOC in `UC` (INFERRED) |
| Permanent invariant | I4 positional | "never strip a turn extra" (guarded by T13) |

### 1.3 Recommendation

**S-B.** Every writer keeps turn extras (READ above), the only stored user-turn builder is UC:988 and the only stored assistant builders are UC:1245 and UC:829-850 (READ; g1r2 N-5 grep confirms no regenerate or edit writer), and S-B needs no store mutation. Its derived boundary is monotonic in every history this build can produce: INFERRED, not proven. The argument: stored turns are never rewritten (CS mutations READ), so a mark can only appear on a new turn; the Design X trigger flip moves the boundary earlier by one user turn; with per-run capture (N-1) no settle can drop a mark it captured. An omitted stamp in D2-1 would break it; that is what D-12 and md5, md8-md10 guard.

### 1.4 S-A as the documented alternative

If ever chosen, it needs the full hardening list in 1.1, adv N1 answered "turn lists stay tail-append-only forever", a per-run `from` capture for the N-1 shape, and these tests in addition: `from >= turns.length` keeps its meaning; effective W ignores the `file-task` index; `markFileContext` raises `from`; set-once writer.

## 2. Eligibility definition (M1)

### 2.1 Precedence (stated once)

1. **Conversation exclusion** (positive test). Eligible only if not a placeholder (`isPlaceholder`, CM:125-127 READ), `readOnlyReason` is null (CM:142-167 READ; includes `turn-id`, unknown role or state), `record.mode === 'hybrid'` and `record.workspaceId === null`. Otherwise every turn is `excluded`.
2. **Unknown values fail closed.** A `fileCtx` key present with a value other than `'task'` or `'ctx'` (`null`, `''`, `false`, numbers, objects, other case) is `unknown-mark`, never, at any position, and is a boundary candidate in step 3.
3. **Boundary.** Let `b` be the first index whose `fileCtx` key is present. If `turns[b]` is a user turn, `B = b`; otherwise `B` = the nearest user index below `b`, or `b` when none. No marked turn: no boundary.

### 2.2 Classes

| Rule | Class | Condition (after steps 1 and 2) | Retrieval (M1, stage B1) | Later use (stage B2) |
|---|---|---|---|---|
| P1 | `pre-user` | user, `i < B` or no boundary, key absent | eligible | extraction source (policy: stage B2 sizing) |
| P2 | `pre-assistant` | assistant, `i < B` or none, `state` absent or `'done'`, key absent | eligible, attributed as assistant | attributed context, not a durable fact (SPEC:89) |
| P3 | `interrupted` | assistant, `state` `'stopped'` or `'failed'`, `i < B` or none | never | never |
| P4 | `trigger` | user at `i === B` | never | never |
| P5 | `post-assistant` | assistant, `i > B` (any state, marked or not) | never | never |
| P6 | `post-user` | user, `i > B`, value `'ctx'` or key absent | never under the recommended Ask B1 No | the only route to R4: isolation extraction (B2-2) plus confirmation of each extracted fact (B2-3), only if stage B2 ships and Ask B2 is Yes |
| P7 | `file-task` | user, `i > B`, value `'task'` | never | never |
| P8 | `unknown-mark` | step 2 | never | never |
| P9 | compaction summary | `record.compaction.summary` | never (not a turn) | never |
| P10 | `excluded` workspace | `workspaceId !== null` | never | never (W1) |
| P11 | `excluded` mode | `mode !== 'hybrid'` | never | never |
| P12 | `excluded` unreadable | placeholder or read-only | never | never |
| P13 | unsaved run | not in the store | never | never |
| P14 | manual note | deliberate entry (B1a) | eligible | is itself memory |
| P15 | legacy unmarked workspace-free Hybrid | no key anywhere | as P1/P2 (L1) | as P1/P2 |

Ask B1 Yes would change one rule: P6 becomes retrieval-eligible (and B1-2 relaxes); m12 then inverts. Quick Chat: absent (INHERITED); a future mode is excluded by the exact `'hybrid'` test.

### 2.3 Decision table by mechanism

| Mechanism | Input allowed | Chokepoint (owner) | Label |
|---|---|---|---|
| Keyword index (BM25 via `ChatUnitIndex.reconcile`) | P1, P2, P14 | filter before `reconcile` (B1-1) | INHERITED (shadow.ts:622-627, 650, 674-686; chatIndex.ts:76-141) |
| Vector embed and persist | same | same filter; prune vectors of flipped units | INHERITED (shadow.ts:578, 668-670) |
| Live query and prior query records | rule B1-2 | stage B1 | INHERITED (shadow.ts:600, 655-662) |
| Automatic extraction | P1 (stage B2 sizing); P6 only under Ask B2 Yes | stage B2 | not in M1 |
| Compaction input | unchanged: all turns of the same conversation (MC-7202 INHERITED) | none; summary is conversation context only | INHERITED |
| Prompt of the same conversation | unchanged; the mark never reaches the provider (UC:1216-1219, 690-693 READ) | none | READ |
| Manual note | user-entered, any conversation (R9) | B1a | SPEC |

## 3. M1 API

New pure module `process/utility/conversations/memoryEligibility.ts`: no imports from `process/memory/**`, no DB access, no cache, no boundary parameter.

```ts
// CM, beside readCompaction
export const FILE_CONTEXT_KEY = 'fileCtx'
export const FILE_CONTEXT_MARKS: readonly string[] = ['task', 'ctx']
/** 'absent' when the key is missing; 'unknown' for any present value this build does not know. */
export function readFileContextMark(turn: Turn): 'absent' | 'task' | 'ctx' | 'unknown'

// memoryEligibility.ts
export type TurnClass = 'excluded' | 'unknown-mark' | 'pre-user' | 'pre-assistant' | 'interrupted'
    | 'trigger' | 'post-assistant' | 'post-user' | 'file-task'
/** The boundary index B of 2.1 step 3, or null. */
export function fileContextBoundary(turns: readonly Turn[]): number | null
/** One class per stored turn; every turn 'excluded' when the conversation fails 2.1 step 1. */
export function classifyTurns(item: SavedConversation): TurnClass[]
/** pre-user and pre-assistant turns of an eligible conversation, content only, in order. */
export function retrievalSources(item: SavedConversation): SourceTurn[]
export interface SourceTurn { conversationId: string, index: number, turnId: string, role: 'user' | 'assistant', text: string }
```

- Input is the stored type only. A view from shown turns (no `id`) is read-only `turn-id` and yields nothing (T06).
- Stage B1 builds its records from `SourceTurn`. Production code under `process/utility` and `src/lib/Utility` imports nothing from `process/memory/chroMemory`, `memoryEngine` or `shadow` (grep READ); one Utility test mocks `process/memory/chroMemory/vectorPersist` (`process/utility/tests/runServerRestoreFixture.svelte.test.ts:124-125`) and `process/utility/library/libraryImport.ts:12` imports `memory/busyActions` (not ChroMemory). The new module adds no such import.
- Cut from M1: `Disposition`, `confirm`, `extractionCandidates`, `Candidate.context`, `queryContextTurns`, `EligibilityView`, `markFileContext`, `prov`.

## 4. Revised M1 ticket

| Stage | Scope | Files | LOC (INFERRED) |
|---|---|---|---|
| S1 reader and classifier | `FILE_CONTEXT_KEY`, `FILE_CONTEXT_MARKS`, `readFileContextMark` in `CM`; new `memoryEligibility.ts` | `CM`, new module | 120-170 |
| S2 tests | T01-T16 | new `process/utility/tests/memoryEligibility.test.ts`; extend `process/utility/tests/conversationStore.svelte.test.ts` (T10, T10b, T11, T13); one row in `storage/tests/store2/conversationCodec.test.ts` (T12) | 320-480 |

No `UC` or `CS` edit, no locale keys, no UI, no device row. Tier 2. Critical contract (read side only): "a stored turn at or after the boundary, or with an unknown mark, is never a retrieval source"; Gate 2 `opus-reviewer`, failure scenarios U1-U6. The write side is D2-1's critical contract ("every turn built by a run to which file context applies is stored marked, whatever state it ends in and whatever the open conversation is when it settles"). Shared files: `CM` only, so M1 can run beside A1.

## 5. Obligations carried to later stages

D2-1 (the producer; each has a designed test in 6.3):

| ID | Obligation |
|---|---|
| O1 | Design Y: when the user declares a file task, `prepareSend` builds the user turn (UC:988) with `'task'`; otherwise with `'ctx'` when the open flag (O5) is set; the shown user meta (UC:1231 today `{ id, at }`) carries the same value. **UNVERIFIED dependency:** the signal that tells `prepareSend` a file task is declared does not exist yet; D2-1 design must name it before Gate 1. |
| O2 | **Per-run capture.** At run start `runMark` = `'ctx'` if the run's user turn is marked, else unset. Design X: the run sets `runMark = 'ctx'` and writes the mark to its own meta entry before the first file result reaches the model and before any file-derived text reaches the shown turn. The capture does not depend on the run still owning the open conversation. `persistSettled` (UC:1238-1262) stamps `stored.fileCtx` from `runMark` only, for every state (`done`, `stopped`, `failed`, capped). It never reads the open conversation's state: `stopUtility` only aborts (UC:1631-1635), open replaces turns and meta synchronously (UC:1828-1845) and New clears them (UC:1779-1780, 880-899), while the aborted run settles later (outer `finally`, UC:1603-1605, after an inner `finally` that may await, UC:1591) and writes by `conversationId` (UC:1256). The UC:1154 comment is not evidence: awaits precede the request (UC:1425, 1435, 1473 READ). |
| O2a | Meta write path. `utilityConversation` is deep `$state` (UC:191 READ); `turnMeta.push(assistantMeta)` stores a proxy, and Svelte 5.57.3's proxy caches a property on its first read (`node_modules/svelte/src/internal/client/proxy.js:179-196` READ, main checkout's resolved copy), so a later write through the raw `assistantMeta` reference is not seen through `turnMeta` once anything read that key. D2-1 writes the meta mark through the open `turnMeta` entry found by id (absent after a switch: nothing to update, the run's turns left the open view) and keeps `runMark` as the authority for `persistSettled`. Whether the existing `assistantMeta.steps = runSteps` (UC:1240) has the same exposure is INFERRED, outside this ticket. |
| O3 | `storedTurnAt` (UC:829-850) copies the mark from that index's meta for both roles (user turns return `base` only today, UC:833-835), in every state; it reads only the per-turn meta of the conversation being saved, synchronously after the stale check (UC:1156-1159, 1199), never the open flag. `UtilityTurnMeta` (UC:116-121) gains the mark. Closes unsaved-then-saved-whole. |
| O4 | Continue: the re-sent user turn carries the removed user turn's meta value (`askedMeta`, UC:1622) if present (`'task'` stays `'task'`), else `'ctx'` when the open flag is set. |
| O5 | Open flag, derived, never stored: true iff an open turn meta carries a mark or the saved conversation's `fileContextBoundary` is non-null. Open copies marks into `turnMeta` (UC:1837-1841 drops them today). New starts clean. Used only by O1/O4 for the next user turn, and by one read-only accessor for stage B1. A stale flag (an aborted run settling marked after the chat was reopened) cannot make a stored turn eligible: the positional rule classes everything after that stored mark as post. |
| O6 | No file result reaches the model before `runMark` is set (it is a closure assignment that cannot fail). No separate store write exists that could fail. |
| O7 | Anything D2 stores about file access lives on a marked turn; storing it elsewhere reopens Ask A. D2-1 sizing checks `persistGathered(conversationId)` (UC:1195, 1205; unread, INFERRED touchpoint). |
| O8 | The mark never reaches a provider or summary request (role-and-content shapes, UC:1216-1219, 690-693). |

Stage B1: B1-1 classify on every reconcile, no cache. B1-2 while the open conversation has a boundary, no automatic recall query from the live message and no prior message at or after the boundary as query context (SPEC:91). B1-3 every `splitRecord`, `embedDocuments`, `embedQuery`, `packUnits`, `recordTextOf` use descends from the filtered input (INHERITED r-cm). B1-4 a future delete or eviction feature removing the first marked turn keeps later unmarked older-build turns post (U3).

Stage B2 (delivers R4, R5, R6 only under Ask B2 Yes): B2-1 extract only from settled, saved exchanges and recheck class at commit (SPEC:103). B2-2 (R5) the extractor sees one post-boundary user message alone, with no file contents, tool results, assistant text or summaries; a context-dependent message ("yes, the third one") yields no fact, which is how isolation omits R6's context-dependent candidates. B2-3 (R6) every fact extracted from post-boundary user text is shown to the user with the verbatim source message and kept only on approval, never stored as a raw message: any such message is "potentially file-derived" (pasted file text reads standalone, U2), so confirmation is R6's own condition, not an extra. Pre-boundary (P1) extraction policy is stage B2 sizing and is not tightened here.

B1a (new scope, for the maintainer at B1a sizing): a deliberate "remember this" on one's own message creates a manual note in any conversation, including workspace chats (R9).

## 6. Acceptance scenarios and tests

### 6.1 Acceptance rows

| Row | Scenario |
|---|---|
| V11-M1 canary | Seeded through the real store writers as D2-1 will call them: workspace-free Hybrid; turn 0 typed; a `'task'` user turn; a `'ctx'` reply quoting `CANARY-7f3a91`; a `'ctx'` user turn pasting the canary; a `'ctx'` "yes, the third one"; a compaction summary holding the canary; a failed turn whose error holds it. `retrievalSources` holds no canary; turn 0 is returned. |
| V11-continue | `continueCapped` with a re-sent turn carrying the removed turn's mark: same index, same class (T10). Producer side D-04. |
| V11-unsaved | `saveUnsavedWhole` keeps marks and classes (T11). Producer side D-03, D-12. |
| V11-switch | Producer side: a run that touched a file, stopped by opening or starting another chat, settles into its own conversation marked; the newly open chat gains no mark; a clean run settling after a switch into a file-context chat stays unmarked (D-10, D-13). |
| V03-M1 scope | Utility, workspace-bound, non-null non-string `workspaceId`, read-only, placeholder and id-less conversations yield nothing; workspace-free Hybrid yields its pre-boundary turns. |
| V03-legacy | No mark anywhere: done turns P1/P2; stopped or failed P3 (L1). |
| V03-mixed | Boundary then unmarked appends: all post. Older-build Continue of the boundary pair when it is the last pair: no boundary, re-sent user turn P1 (T10b, pinned limitation). |
| V04-M1 | No send-path changes in M1; existing Hybrid golden request tests unchanged. D2-1 adds D-09. |

### 6.2 Required tests (M1)

Classes: REPRO, GUARD (may pass before and after), NEW (new contract: fails on b51df35f1 only because the API is absent, so not a reproducer; its evidence is the mutant kills), DIAG. **No REPRO**: no pre-existing defect is fixed. Pre-fix base for every row: b51df35f1. Fixtures follow MC-329: built through the real store writers (`createConversation`, `appendUserTurn`, `settleAssistantTurn`, `writeRecordField`, `continueCapped`, `saveUnsavedWhole`) with the mark as a turn extra, as D2-1 will pass it; placeholders and odd record values go through the real codec as conversationCodec.test.ts does (:15-36 READ).

| ID | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T01 | Every row P1-P8, P15 | NEW | module absent | store writers |
| T02 | Precedence: excluded conversation with marks all `excluded`; unknown mark wins over position | NEW | module absent | store writers |
| T03 | Fail-closed values: present `null`, `''`, `false`, `0`, `{}`, `'TASK'`, `'future'` read `unknown` and set the boundary; absent reads `absent` | NEW | reader absent | store writers, codec round trip |
| T04 | Design X shape, spelled: `[u0 typed, a1 done unmarked, u2 unmarked trigger, a3 'ctx']` (two user turns before the first marked assistant): u0 P1, a1 P2, u2 P4, a3 P5. Second fixture `[u0 unmarked, a1 'ctx']`: u0 P4, a1 P5 | NEW | module absent | store writers |
| T05 | Mixed: unmarked turns after a boundary are post; two marked exchanges with unmarked turns between: boundary is the first | NEW | module absent | store writers (older-writer shape) |
| T06 | Exclusions, positive-only: Utility; `workspaceId` `'w'`, `{}`, `0`; placeholder; `req: ['future-token']`; turns without `id` | NEW | module absent | codec-built |
| T07 | Stopped or failed pre-boundary assistant is P3 | NEW | module absent | store writers |
| T08 | `retrievalSources` text is `content` only | NEW | module absent | compaction and failed turn holding the canary |
| T09 | No cache: classify, append a marked turn, classify again | NEW | module absent | store writers |
| T10 | Continue at the store: inherited mark keeps index and class; unmarked re-send after an earlier boundary is post | NEW | module absent | `continueCapped` after a seeded capped pair |
| T10b | Older-build Continue (unmarked re-send) removes only the last pair: when the boundary pair is last, no boundary remains and the re-sent user turn is P1; when marked pairs follow the boundary, the boundary stays | DIAG (pins accepted limitation U5; no mutant targets it) | n/a | `continueCapped` with an unmarked re-sent turn |
| T11 | `saveUnsavedWhole` keeps marks on both roles; classes as T01 | NEW | module absent | `saveUnsavedWhole` |
| T12 | Codec round trip keeps `fileCtx` on both roles | GUARD (passes before: extras carried, conversationCodec.test.ts:27-35) | n/a | real encoder |
| T13 | Every exported `CS` mutation keeps marks on surviving turns, rewrites no non-tail turn; export list closed | GUARD (passes before); does not prove `deleteOldest` neighbour marks beyond the listed calls (g1r2, accepted) | n/a | store calls |
| T14 | V11-M1 canary end to end | NEW | module absent | as V11-M1 |
| T15 | Pre-boundary pasted canary IS returned as P1 (pins U1) | DIAG | n/a | store writers |
| T16 | Unmarked file-derived reply as the first file-touched turn, trigger unmarked, no later mark: no boundary, reply P2. Pins that M1 cannot detect a producer's omission; the protection is D-11, D-12 and md5, md8-md10 | DIAG | n/a | store writers |

Every NEW and DIAG row is DESIGNED, NOT DEMONSTRATED.

### 6.3 D2-1 contract tests (designed here, owed by D2-1, all NEW unless marked, DESIGNED, NOT DEMONSTRATED)

Fixture for every row: the real `sendUtility`/`runSend` with the `hybridSend.svelte.test.ts` provider mocks; a mocked file tool returning `CANARY-7f3a91`; a test-controlled deferred so the request rejects on abort only when the test releases it (to order "switch" before "settle").

| ID | Scenario | Obligation |
|---|---|---|
| D-01 | Design Y: user turn `'task'`, reply `'ctx'`, next exchange both `'ctx'` | O1, O2 |
| D-02 | Design X: the run's meta and `runMark` are set before the request that carries the tool result; stored reply `'ctx'`; trigger P4 | O2, O6 |
| D-03 | Unsaved-then-saved-whole canary (declined, then accepted delete-oldest): saved turns of both roles carry marks; no canary in `retrievalSources` | O3 |
| D-04 | Continue: capped `'task'` turn re-sent as `'task'` at the same index; Design X capped trigger re-sent as `'ctx'` | O4 |
| D-05 | Reopen: marks in `turnMeta`, open flag set, next send marked; reopened conversation saved whole keeps marks | O5 |
| D-06 | Design X, reply refused at settle (entry-full): trigger stored unmarked, reply not stored. In the same session the open flag stays set (from the run's meta) and the next user turn is `'ctx'`. After New and reopen (restart shape): no stored mark, no boundary, trigger P1, no stored turn holds the canary, and the next request's prompt holds no canary, because the prompt is built from shown turns (UC:1211-1219) and a reopen rebuilds those from stored turns only (UC:1836). Whether an app restart keeps any unsaved in-memory turn is INFERRED (not traced) | O2, O5 |
| D-07 | No file result reaches the model before `runMark` is set (spy on the tool-result hand-off) | O6 |
| D-08 | New conversation starts clean; marks never cross conversations | O5 |
| D-09 | Mark absent from every provider and summary request | O8; GUARD after D2-1 |
| D-10 | **Stopped run, then switch, then settle.** Design X run reads the file; the test calls `openUtilityConversation` on a clean saved chat (variant: `newUtilityConversation`); then releases the abort rejection. The old conversation's stored reply is `'stopped'` and `'ctx'`, trigger P4, no canary in `retrievalSources`; the newly open chat's `turnMeta` and stored turns carry no mark | O2, O5 |
| D-11 | **Abort mid-run.** Abort after the first tool result is handed to the model and before any reply text: stored reply `'stopped'` (possibly empty) carries `'ctx'`; trigger P4 | O2 |
| D-12 | **Per-state stamp, both settle paths**, Design X with the trigger unmarked (the reply is the first file-touched turn). States: done; stopped by abort; failed (non-abort error); capped (rounds cap: `failed` with `capped: 'rounds'`, UC:1543-1550). Path (a) saved conversation, `persistSettled`; path (b) unsaved run, then saved whole through `storedTurnAt`. Eight cases: each stored reply carries `'ctx'`, trigger P4, reply P5 | O2, O3 |
| D-13 | **Clean run settles after a switch into a file-context chat.** A run with no file access in chat A; the test opens chat B, which has a boundary; A's run settles: A's stored reply has no mark | O2, O5 |

## 7. Mutants to kill

M1 (each breaks one rule; run in scratch outside the repository):

| # | Mutant | Test that must fail |
|---|---|---|
| m01 | boundary counts only user-turn marks | T04 |
| m02 | boundary does not take the opening user turn | T04, T14 |
| m03 | opening user turn searched from the start (earliest user) | T04 (first fixture: u0 becomes P4, a1 P5) |
| m04 | unmarked turn after the boundary is pre | T05, T10 |
| m05 | unknown value treated as `'ctx'` | T03 |
| m06 | falsy present value treated as absent | T03 |
| m07 | workspace test `typeof === 'string'` instead of `=== null` | T06 |
| m08 | mode check removed | T06 |
| m09 | read-only check removed | T06 |
| m10 | placeholder check removed | T06 |
| m11 | stopped or failed pre-boundary assistant eligible | T07 |
| m12 | P6 user included in `retrievalSources` | T01, T14 |
| m13 | P5 assistant included | T01, T14 |
| m14 | summary or `error` used as text | T08, T14 |
| m15 | classification cached per conversation id | T09 |
| m16 | boundary taken from the last marked turn | T05 |

D2-1 (listed now so D2-1 inherits them): md1 `storedTurnAt` drops the mark (D-03, D-12b); md2 `persistSettled` omits it (D-01, D-12a); md3 open meta drops it or the flag is not derived (D-05); md4 Continue ignores the removed value (D-04); md5 `runMark` set after the first file result (D-02, D-07, D-11); md6 flag cleared on a refused settle (D-06); md7 mark spread into prompt turns (D-09); **md8 settle reads the open conversation's state instead of `runMark`/the turn's meta (D-10 fails: reply unmarked; D-13 fails: reply marked)**; md9 stamp applied only when state is `'done'` (D-11, D-12 stopped, failed, capped rows); md10 `storedTurnAt` copies the mark for user turns only, or only for `'done'` assistant turns (D-12b rows).

## 8. Risks, trade-offs and what the design cannot cover

| # | Item | Consequence |
|---|---|---|
| U1 | User pastes file text before any file task | Eligible as P1; paste is indistinguishable from typing. `src/lib/Utility/UtilityScreen.svelte` has no paste, attach, drop or file-input handler (grep, 0 matches, READ); other composer components, a global drop handler or OS share are UNVERIFIED. Pinned by T15 |
| U2 | Pasted file text after the boundary that reads standalone | Never retrieved; in stage B2 only a confirmed extracted fact, with the source shown |
| U3 | Future delete of the boundary exchange plus older-build unmarked appends | Those appends turn pre; B1-4 |
| U4 | Design X crash after file access, before settle | Trigger stays P1 (user text written before any file access); nothing file-derived stored |
| U5 | Older build Continues the boundary pair when it is the last pair | Boundary disappears with the stored file-derived reply; the re-sent unmarked user turn (user-authored) becomes P1. Later turns keep the boundary otherwise. T10b |
| U6 | Design X reply refused at settle, then restart | The in-memory flag is lost; later turns are stored unmarked P1/P2. Nothing file-derived was stored, and the prompt after a reopen holds only stored turns (D-06) |
| U7 | An aborted run settles after its chat was reopened | The reopened flag may be stale until the next open; classification is positional on stored marks, so no stored turn becomes eligible (O5, INFERRED) |
| R-a | Continuity cost | Until stage B2 ships with Ask B2 Yes, nothing typed after a file task is remembered automatically; workspace chats never. Mitigations: a new chat starts clean; manual notes; B1a "remember this" |
| R-b | Per-turn bytes | A few bytes per post-boundary turn |
| R-c | Spec text | SPEC:91 "exclude the remainder" stays true for indexing under Ask B1 No; AS 2.2/2.5 (record watermark, compaction taint, AS:89-90; decision 5 at AS:184, decision 6 at AS:185) are superseded. Lane A amends AS after the answers |

## Rewrite alternative

Not required (the g1r2 "Simpler path" is advisory and adopted in O2/O5; no structural cause beyond it; the brief does not ask).

## 9. Maintainer decisions

The maintainer decided R1-R10 on 2026-12-17. Asks B1 and B2 present the retrieval/extraction split as the options for confirming how R4 is realised safely; they do not reopen R4. Asked (AskUserQuestion-ready, plain wording):

| Ask | Question | Options | Recommendation | Consequence | Blocks |
|---|---|---|---|---|---|
| A (format) | "When the assistant reads one of your files in a chat, the app would save a small note on its reply and on every later message in that chat, and on your own message too when you ask for a file task up front. A message that only led to a file read gets no note but is treated as the starting point. This keeps the memory rules after a restart or a full backup. Older app versions ignore the note. OK to save it?" | Save it / Don't save it | Save it | Don't save it: a chat where the assistant can read files would have to stay out of memory entirely | M1 |
| B1 (retrieval) | "After a file task in a chat, may your own later messages from that chat be searched and brought up word for word in other chats?" | No: they stay in that chat / Yes: but text you paste from the file, or messages that refer to it, can then show up in other chats | No | Yes makes later user messages searchable (rule P6) | M1 |
| B2 (extraction) | "Once the optional fact-saving feature exists, may the app suggest saving facts it finds in your later messages after a file task? Each suggestion shows you the original message, and nothing is kept until you approve it." | Yes / No | Yes: this is how requirements 4 and 6 are met safely | No: nothing you type after a file task is ever remembered automatically; only things you save yourself | stage B2 |

Stated assumptions (not asked):

| ID | Assumption | Consequence | Source |
|---|---|---|---|
| W1 | Chats tied to a workspace never feed automatic memory | Nothing in a workspace chat is remembered automatically; deliberate saves still work | SPEC:89, :228; AS:185 decision 6 |
| L1 | Chats from before this change count as clean if they have no workspace | No file access existed without a workspace (`advertisedFor.ts:31-41` READ); ask in A1 only if A1 lets old chats be bound | SPEC:81, :89; adv N5 |

Deferred to B1a sizing: "remember this" as new scope; where a note made in a workspace chat may be recalled.

## Premises

| Premise | Status |
|---|---|
| Turn and record extras; `readOnlyReason` incl. `turn-id`; `boundAssistantTurn` keeps extras | REOPENED r2 (CM:40-196, 311-354); doc-verifier CONFIRMED |
| Store mutations keep extras, no non-tail rewrite; `continueCapped` index and last-pair removal | REOPENED r2 (CS:205-468); g1r2 and verifier CONFIRMED |
| `stopUtility` only aborts; open replaces and New clears turns/meta synchronously; `persistSettled` in the outer `finally` after an inner `finally` that may await; settle by conversation id | REOPENED r3 (UC:1631-1635, 1775-1782, 880-899, 1814-1845, 1564-1605, 1238-1262) |
| `utilityConversation` is deep `$state`; Svelte 5.57.3 proxy caches a key on first read | REOPENED r3 (UC:191; `node_modules/svelte/src/internal/client/proxy.js:170-204` in the main checkout; the worktree has no node_modules of its own, so resolution walks up to it; version 5.57.3 from its package.json) |
| `storedTurnAt`, `prepareSend` user turn, shown meta push, prompt from shown turns, open rebuilds shown from stored, rounds cap states | REOPENED r3 (UC:829-850, 988, 1229-1233, 1211-1219, 1836, 1543-1550) |
| Awaits before the request; `UtilityTurnMeta` | REOPENED r2 (UC:1425, 1435, 1473, 116-121); verifier CONFIRMED |
| No tools without a workspace (this build) | REOPENED r2 (`advertisedFor.ts:31-41`); older builds INFERRED |
| Codec carries turn extras | REOPENED r2 (conversationCodec.test.ts:15-36) |
| Spec and AS rules | REOPENED r2 (SPEC:81, 89, 91, 93, 103, 228; AS:89-94, 182-186); verifier CONFIRMED |
| Production Utility code imports nothing from ChroMemory, memoryEngine or shadow; the test mock and `busyActions` import | REOPENED r3 (grep over `process/utility`; `src/lib/Utility` per verifier) |
| No paste/attach/drop handler in `UtilityScreen.svelte` | REOPENED r3 (grep, 0 matches); broader "no route" UNVERIFIED |
| Saved-path commit atomicity (S-A only); ChroMemory chokepoints; historical writers spread the record; Quick Chat absent; `conversationLimits.ts:20-42` | INHERITED |
| Signal that a file task is declared (O1) | UNVERIFIED (does not exist yet) |
| `pnpm check` type-checks test files | UNVERIFIED (not relied on) |

## Open items

1. Asks A and B1 block M1 implementation (A is the persisted-format approval; B1 fixes rule P6). Ask B2 blocks stage B2 only, but is best asked now because it decides whether R4 is delivered at all.
2. Lane A: after the answers, amend AS 2.2/2.5 so stages B1 and D2 cite S-B; record O1-O8 (with O2a), B1-1..B1-4, B2-1..B2-3, D-01..D-13 and md1-md10 in the D2 and B stage documents.
3. D2 sizing answers O7 (incl. `persistGathered`) and names the O1 signal before D2-1's Gate 1.
4. B1a "remember this" needs the maintainer's acceptance at B1a sizing.

## Gate and review record (session m1eval, 2026-12-17)

No application code was written or run; every claim is READ/INFERRED/UNVERIFIED as labelled. No MC ruling is recorded (block MC-12530..12539 unused); every default here is a proposal, not an approved decision.

| Step | Role (fresh) | Result |
|---|---|---|
| Source surveys (store format, ChroMemory paths, send/compaction) | 3 native `investigator` | Reports under session scratch; cited findings re-verified by the designer and verifier |
| Plan r1 | `designer` | Record index watermark plus `prov` tag |
| Gate 1 r1 | `adversarial-reviewer` | [REJECT]: Continue loses the file-task tag; unsaved save-whole drops the watermark; P1/P6 contradiction; test gaps |
| Critical-contract review r1 | `opus-reviewer` | [REJECT]: save-whole path drops the mark (S1); optional boundary input fails open (S2). Store commit atomicity traced SAFE for saved conversations |
| Expensive-plan challenge | `senior-advisor` | Revise: store the mark on turns of both roles instead of a record index; drop `prov: typed` and the caller-less writer; two maintainer asks |
| Plan r2 (turn-level mark S-B) | `designer` | Adopted; S-A kept as documented alternative |
| Gate 1 r2 | `adversarial-reviewer` | [REJECT]: per-run capture (N-1), R4 framing and Ask B split (N-2), test gaps (N-3) |
| Plan r3 | `designer` | All addressed |
| Gate 1 r3 | `adversarial-reviewer` | [EDITORIAL] E1-E4: name the capture seam and which step outcomes and tools count (D2-1 sizing); O3 wording (applied here); define whether workspace instructions and pinned skills count as file context (D2-1 sizing); balance Ask B1 wording (applied here) |
| Gate 2 | `doc-verifier` | 26 claims: 24 CONFIRMED, 0 WRONG, 1 PARTIAL and 1 UNSUPPORTED (both wording, fixed in r3) |

Gate 1 rejected rounds 1 and 2 and passed round 3, so the three-consecutive-reject escalation did not trigger; the `senior-advisor` challenge above was the planned expensive-plan one. The designer revised after each reject; r3 was not re-verified by a second doc-verifier pass (only the E1-E4 wording edits followed). Open for D2-1 sizing: E1 capture seam and predicate (workspace-free runs have no step hook today), E3 whether workspace instructions and pinned skills count as file context.
