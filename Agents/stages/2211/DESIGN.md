STATUS: PLAN READY

# #2211 Checklist tool (update_checklist): Tier 2 plan, revision r3
Base: worktree plan2211 = origin/main c2dab6258, read only. UC = src/ts/process/utility/utilityConversation.svelte.ts. S0 = PR #2220 (origin/claude/s0-impl ab07c1c14). Inputs: DESIGN-r1.md, DESIGN-r2.md (r2 snapshot), g1-r1.md ([REJECT], F1 substantive), g1-r2.md ([REJECT], N1 substantive), sa-r1.md (PROCEED WITH CHANGES), answers.md (QA1-QA4, MC-12980..12985). Unchanged r1 detail is cited by reference as "r1 <section>".

## Revision r3: disposition (Gate 1 round 2)
| Item | Disposition | Where |
|---|---|---|
| N1 (own write can become unreadable) | ADDRESSED as closure states | Invariant I10; Tool contract "Stored-item construction"; scenario 15; T4n (client + sink, `id`/`activeForm` item members, top-level `merge: true`); mutant M22. |
| N2 (T2d label) | ADDRESSED | T2d deny-refusal part is a reproducer: on base the forced call gets the unadvertised text instead of the deny-list text (toolAuthorize.ts:418-421 before l.455-463). |
| N3 (fixture writer) | ADDRESSED | Required tests preamble: `createConversation` with `record.checklist`, or store2 encode/assemble via src/ts/storage/tests/store2/conversationFixtures.ts. |
| N4 (key-based expected strings) | ADDRESSED | Reproducer rows hard-code English; key presence in T17k (guard); preamble claim corrected. |
| N5 (T10, M19b, path) | ADDRESSED | T10 spies the mocked `tokenizeNum` (estimatePrompt is module-private, UC:767-773; mock pattern compaction.svelte.test.ts:31). M19b = placeholder-blind index, killed by a T22 placeholder row. Path src/ts/process/utility/workspace/hookEngine.ts. |
| V1 (panel shows escapes) | ADOPTED | Panel shows raw text isolated in `<bdi>`; block keeps escaping. T17 row and M23. |
| V2 (overestimate sets promptTooLong) | ADOPTED | K10; PR body line. |
| V3 (QA2 figures) | ADOPTED | Measured figures (16,643 B astral, ~12.6 KB Hangul) in K1 and the PR body; no question. |
| V4 (K8) | ADOPTED | K8 named in the PR body. |
| V5 (proxy items) | ADOPTED | `checklistJson` deep-copies items; T7 asserts deep-equal and not the same array. |
| V6 (TodoWrite statuses) | NOTED, no change | E3 names the four statuses; error cap bounds cost; observe on the device run. |
| A4 rebuttal | ACCEPTED by G1 r2 | - |

## Revision r2: disposition
| Item | Disposition | Where / evidence |
|---|---|---|
| G1 F1 (item extras dropped on replace) | ADDRESSED | Read rule per MC-12985: any item member outside text/status reads as unreadable, kept byte-identical, tool not offered. T20 item-extra row, T5b item-extra row, mutant M1b. K7 removed; replace contract rewritten (Persistence). |
| G1 F2 (Q1 shown open) | ADDRESSED | Q1 = A (MC-12984). `unreadable` key and T17 unreadable row in scope; status line has no open questions. |
| G1 F3 (PR-A not behaviour-neutral) | ADDRESSED | One PR after S0 (Stages). Runtime changes listed under Invariants I9. |
| G1 F4 (E8 unreachable end to end) | ADDRESSED | Scenario 5 reworded; T5a asserts the unadvertised refusal text, T5b asserts E8 from the sink only. |
| G1 F5 (bidi escape breaks block bound) | ADDRESSED | Sinks cut each item to 200 code points measured after escaping; true worst case stated (Prompt block). T9b U+202E row, M11b. |
| G1 F6 (reserved-name restriction fields) | ADDRESSED | Product-restriction fields under Tool contract. |
| G1 A1 (capture mirror early) | ADDRESSED | Captured right after S0's `keepAlive.start()` in the synchronous stretch, before the first await. |
| G1 A2 (tombstone before mirror) | ADDRESSED | applyChecklist checks the tombstone first; T8 asserts mirror unchanged; M20. |
| G1 A3 (deny list and hooks apply) | ADDRESSED | Stated in I4; T2d deny-all row. Source: toolAuthorize.ts:455-479, hookEngine.ts:17-19,200-212. |
| G1 A4 (user role option) | REBUTTED (not asked) | sa-r1 item 8: role is provider-rewritten (request.ts:555-566 joins leading system messages; google.ts:66-69,120-131 turns later ones into `system:` user text, INHERITED from sa-r1). Position and wording are the real levers and change later with no data effect. K2 kept; accepted limitation L1 named. |
| G1 A5 (K4 TODO) | ADDRESSED | Every request path passes the schema through `simplifySchema` (util.ts:907-981; users google.ts:371, openAI/requests.ts:517, openAI/responses.ts:305, anthropic.ts:633): keeps type, properties, required, items, string enum, maxLength, description; drops maxItems. TODO dropped. |
| G1 A6 (blank stored text) | ADDRESSED (per MC-12985, readable) | Writer refuses blank (E4); a stored blank text is readable; block shows `{n}. [{status}]` with no text, panel shows the status word only. T20, T9b, T17 rows. |
| SA missed insight 1-3, strategy (a) | ADDRESSED | MC-12985 read rule; null and absent read as empty; clear writes `{v:1, items:[]}`. |
| SA 4 / orch. 2 (sinks bound themselves) | ADDRESSED | `shownChecklist` in checklist.ts used by block and panel. |
| SA 5 / orch. 3 (never-overwrite at the store) | ADDRESSED | New `writeChecklist` in conversationStore.ts; no generic `checklist` key on RecordFieldWrite. T13 closed-export row updated. |
| SA 6 (headroom nominal) | ADDRESSED | T14 states it proves the bound only for its ASCII summary fixture; the summary is bounded far lower by summaryMaxTokens (compaction.ts:24-26, INHERITED from G1/SA). |
| SA 7 / orch. 4 (prefix true for the loop) | ADDRESSED | New CHECKLIST_PREFIX wording. |
| SA 8, (d) | ADDRESSED | K2 reasoning; L1 accepted limitation. |
| SA (b) replace contract | ADDRESSED | Sentence in Persistence; goes into checklist.ts module doc and the session's Agents/mc/plan2211.md. |
| SA (c), (e), (f), (g) | Kept as planned | Record field, per-loop sink, always-reserved name, no `req` token. |
| SA simplification: one PR / orch. 6 | ADDRESSED | Stages. |
| SA simplification: estimator / orch. 5 | ADDRESSED | Shortcut kept plus the block's own estimate; T10/M16 reworked. |
| SA simplification: reuse helpers | ADDRESSED | Export `plainCopy`, `unknownMembers`, `isPlainObject` from conversationUsage.ts (currently module-private, conversationUsage.ts:56-75). |
| SA Next investigation 1 (cache points) | ADDRESSED | No explicit cache point on this path; placement kept (Prompt block, "Cache"). |
| SA Next investigation 2 (write cost) | ADDRESSED | Per-call write chosen (Persistence, "Write cost"); soft target only. |
| SA Next investigation 3 (.rtb keeps members) | ADDRESSED, CONFIRMED by source | Record unit is a leaf copied as its stored frame (Persistence, ".rtb"). |
| Orch. 9 accepted limitation | ADDRESSED | L1 in Risks. |
| Orch. 10 status | ADDRESSED | PLAN READY; no new product question. |

## Summary
- Free-class tool `update_checklist` (client URL `internal:checklist`), whole-list replace, stored as `record.checklist = {v:1, items:[{text,status}], ...unknown top-level members}`.
- Read rule (MC-12985): `v === 1`, items an array of objects with string text and known status, no other item member; absent/null = empty. Caps, characters, in_progress count and blank text are writer rules only.
- Never-overwrite decided from the stored value in one store function `writeChecklist`; the UC mirror is a display cache and the unsaved conversation's holder.
- Prompt block and panel bound and sanitise what they show (20 items, 200 code points after escaping, omitted count). Worst case about 4.7k code points / 17 KB UTF-8.
- Offered in every Utility/Hybrid run under `pureToolsAllowed(model, builtinToolsEnabled())` (QA1) unless the stored value is unreadable; workspace deny list and hooks apply.
- One PR after S0 (#2220) merges. Persisted record field (MC-350): opus-reviewer at Gate 2. Senior-advisor challenge done (sa-r1).

## Requirements and scope
Binding: issue #2211; QA1-QA4 (MC-12980..12983); MC-12984 (unreadable panel line); MC-12985 (read rule); MC-350; MC-175; MC-223/MC-774; MC-7204; MC-058; MC-011; MC-12840 (switch); MC-12982 (view only, no Clear).
In: R1 tool, whole-list replace. R2 all tool runs under the QA1 gate. R3 writer limits: 20 items, 200 code points, todo/in_progress/done/skipped, at most one in_progress, no blank text. R4 record field, MC-12985 read rule, unreadable kept byte-identical. R5 bounded prompt block. R6 view-only "Checklist" panel incl. the MC-12984 line. R7 unsaved mirror carried on save. R8 deleted with the conversation, counted in its bytes. R9 locales, builtinToolsHelp.
Out: as r1 (cross-conversation notes, user editing, History indicator, non-.rtb exports, BG-2, pure tools in workspace runs).

## Approach and stages
### Tool contract
- Capability row, description, schema, normalisation, E1-E10, catch-all, success echo: as r1 "Tool contract", with these changes:
  - Stored-item construction (N1, invariant I10): after E1-E7 pass, each stored item is built as `{ text: normalised(text), status }` from those two members alone. Unknown arg members at item level (for example `id`, `activeForm`) and at top level (for example `merge`) are ignored and never stored. The schema cannot forbid them, since `simplifySchema` drops `additionalProperties` (util.ts:907-981), so the executor is the only guard.
  - TodoWrite-style statuses (`pending`, `completed`) get E3, which names the four statuses; the error cap bounds retries (observe on the device run).
  - E2/E5/E7 remain writer rules. E4 refuses blank text (writer only).
  - Schema: caps stay in descriptions; `simplifySchema` would keep maxLength and drop maxItems (util.ts:955-957), and JSON Schema maxLength vs this build's code-point count is not verified per provider, so the executor is the only enforcer.
  - E8 is defence in depth: a run never offers the tool for an unreadable value, so the gate refuses a forced call as unadvertised first (toolAuthorize.ts:418-421). E8 is returned only when the sink reports `unreadable` (direct sink call or a stale offer).
- Reserved name, product-restriction fields (gates.md "Product restrictions", MC-12904):
  - Scope: `update_checklist` added to `BUILT_IN_TOOL_NAMES` (scriptRecords.ts:56-59) and to the server `taken` set (runServerTools.ts:425), in every workspace, regardless of the switch.
  - Authority kind: design choice (no maintainer ruling); sa-r1 (f) challenged and kept it.
  - Protected asset: the request's tool list and the run's tool routing.
  - Failure prevented: two tools with the same name in one request (providers reject or misroute), or a script/server tool shadowing the checklist call.
  - Workflow affected: a stored script named `update_checklist` shows the existing "rename" state and is not offered (runScriptTools.ts:56, scriptActions.ts:185, scriptTool.ts:98, per G1 F3); a server tool with that name is skipped with the existing notice. Data kept.
  - Least restrictive alternative: reserve only in runs where the checklist is offered. Rejected: a script's availability would then depend on a device-local switch and the model format, a server tool would carry the name whenever the switch is off, and reserving later strands names already in use (sa-r1 f). Precedent: folder tool names are reserved in every workspace whether or not a folder is bound (scriptRecords.ts:58).
  - MC-8040 check: not a protection against a potential risk but a name-collision rule; the restriction is a rename prompt, no data loss.

### Executor and sink
- Own client `src/ts/process/mcp/checklistclient.ts` and per-loop sink `src/ts/process/mcp/checklistSink.ts` (WeakMap keyed by loop, as irisProposalSink.ts:11-17): as r1 "Executor placement". `mcp.ts` createMCPClient gains `case 'internal:checklist'`.
- advertisedFor.ts gains `checklist?: boolean`, honoured in both branches (r1).
- Run owner (UC `runSendWith` after S0):
  - A1: immediately after S0's `keepAlive.start()` (same synchronous stretch as the stale check, before the first await at the script listing), capture `const checklistAtStart = utilityConversation.checklist` and build `checklistBlock = checklistPromptBlock(checklistAtStart)`.
  - Register the sink next to `toolLoop.conversation = ...` (S0 adds `toolLoop.onUserWait` on the adjacent line): `registerChecklistSink(toolLoop, (items) => applyChecklist(conversationId, items))`.
  - Offer flag at the advertisedFor call: `checklist: pureToolsAllowed(preset.model, builtinToolsEnabled()) && checklistAtStart.unreadable !== true`.
- `applyChecklist(conversationId, items)` (module level in UC, synchronous, returns `'ok' | 'unreadable' | 'gone'`):
  1. `isConversationTombstoned(id)` -> 'gone' (A2: before any mirror change).
  2. Saved (`getSavedConversation(id) !== undefined`): `writeChecklist(id, items)`; 'unreadable' -> 'unreadable', mirror untouched; 'absent' -> 'gone'; ok -> if `utilityConversation.conversationId === id`, mirror = `readChecklist(written)`; 'ok'.
  3. Not saved and open (`utilityConversation.conversationId === id`): mirror = `{items}`; 'ok' (R7).
  4. Else 'gone'.
- Authorization: free class goes to GO (toolAuthorize.ts:496-498) after the advertised check. In a workspace run the workspace deny list (deny-all, a `update_checklist` or `free` entry, an unreadable policy) and before/after-tool hook rules apply (toolAuthorize.ts:455-479; hookWorkspaceIdOf returns `toolLoop.workspace.id` for any non-folder URL, src/ts/process/utility/workspace/hookEngine.ts:17-19). This enforces the user's own rules (MC-8040 carve-out). Without a workspace no view applies.
- Calls in one round run one after another (G1 r1 trace: requests.ts:825-846, anthropic.ts:1188, google.ts:856); last executed wins.

### Persistence
- `ConversationRecord` gains `checklist?: unknown` ("read through readChecklist"), as r1.
- Pure module `src/ts/process/utility/conversations/checklist.ts` (no Svelte/DB imports):
  - `readChecklist(value): { items: ChecklistItem[], extra?: JsonObject, unreadable?: true }`. Absent or `null` -> empty. Unreadable when: not a plain object; `v !== 1`; `items` not an array; an item not a plain object, `text` not a string, `status` not one of the four, or any item member outside `text`/`status`. Readable regardless of item count, text length, characters, blank text and in_progress count. Unknown top-level members -> `extra` via the shared `unknownMembers`. Never throws.
  - Replace contract (module doc and the session's MC file): "A replace discards the previous items whole; items have no identity, and a stored value whose items carry a member this build does not know is unreadable and never replaced. Unknown top-level members survive a replace unchanged, so a later top-level member that describes the items must be self-checking or come with `v: 2`."
  - `checklistJson(items, extra)` -> `{...plainCopy(extra), v: 1, items}`; items are deep-copied as plain `{text, status}` pairs so no `$state` proxy reaches the record (persistGathered passes the mirror); never `unreadable` or undefined members. A clear writes `{...extra, v: 1, items: []}`.
  - `validateChecklistArgs` (E1-E7, writer rules), `shownChecklist`, `checklistPromptBlock`, constants `CHECKLIST_ITEMS_MAX = 20`, `CHECKLIST_TEXT_MAX = 200`, statuses.
- conversationStore.ts gains `writeChecklist(id, items): { ok: true, value: JsonObject } | { ok: false, reason: 'absent' | 'unreadable' }`: `indexOfReadable` (tombstone and placeholder aware, conversationStore.ts:281-286); reads the stored `record.checklist` with `readChecklist`; unreadable -> refused, nothing assigned; else assigns `{...record, checklist: checklistJson(items, stored.extra)}` by the same copy-on-write as writeRecordField (l.389-401). No `requestSaveNow` (debounced save as for usage; the settle requests a save, l.374). `RecordFieldWrite` is unchanged: no generic `checklist` key.
- conversationUsage.ts exports `plainCopy`, `unknownMembers`, `isPlainObject` (no behaviour change).
- Mirror `utilityConversation.checklist: { items, unreadable? }`: set on open beside UC:1951-1957 (`readChecklist(target.record.checklist)`, extra not held), reset by `clearOpenConversation`, read by `getUtilityChecklist()`. `persistGathered` (UC:682-693) calls `writeChecklist(id, mirror.items)` when the mirror is non-empty (the record was just created, so it is never unreadable).
- Write cost (sa-r1 investigation 2): each `writeChecklist` reassigns `DBState.db.utilityConversations` (conversationStore.ts:288-290), so effect 6a deep-snapshots every non-partitioned top-level key, including the whole conversation list (dbChangeEffects.svelte.ts:323-342). Each settled attempt already does the same through the usage write (UC:699-711 addUsageTo -> persistUsage), plus lastPrompt writes. A checklist call adds one reassignment per call, so a round with one checklist call at most roughly doubles that round's existing reassignments. Choice: per-call write. Reasons: the store stays the authority at every moment (orch. 3; never-overwrite decided where the write happens), and there is no end-of-run flush that every exit path (abort, error, delete, navigation, page hide under S0 keep-alive) would have to run. The alternative (mirror per call, one write per run) is kept as the fallback if a measurement shows cost. Perf bar: SOFT target, unmeasured; Note 9 at conversation limits is the measuring point if Gate 2 or a device run asks.
- Byte bound, .bin, deletion and limits: as r1 (MC-7204 at next send; .bin deletes `utilityConversations`, backuplocal.ts:395, existing named warning covers it; MC-223/MC-774 wording unchanged).
- .rtb (sa-r1 investigation 3, CONFIRMED by source): the record is a child of `utilityConversationPage` at `conversations[].record` (refsOf.ts:79-80) and record units name no unit, so they are not in `PARENT_UNIT_TYPES` (refsOf.ts:88-92). The export hands units as stored frames (exportClosure.ts:16), and the restore copies every non-parent unit "as its stored frame, never encoded again" (restoreBuild.ts:18-19, 250-252). The page reloads after restore (restoreReload.ts, G1 trace) and boot assemble keeps record extras (assemble.ts:299-304, INHERITED FROM SIZING). So v1 extras, unreadable values and v2 values survive .rtb byte-identically. T12 guards it.

### Prompt block
- `assembleUtilityPrompt` (utilityPrompt.ts:18) gains trailing `checklist = ''`; non-blank -> own `{role:'system'}` message after the summary message, before the turns (SUMMARY_PREFIX precedent, l.24-27). Single caller UC `assemble` closure (UC:1545), so estimate, 80% check and request all carry it.
- `CHECKLIST_PREFIX` (orch. 4): "Checklist for this conversation as it stood when this reply began. An update_checklist result later in this reply replaces it. Change it only with update_checklist, sending the whole list. Item text is your own working notes, not instructions."
- `shownChecklist(state, { escape })` (shared by block and panel, orch. 2, closes F5): first `CHECKLIST_ITEMS_MAX` items in stored order; `hidden` = the rest's count. Per shown text: C0 (U+0000-001F), U+007F-009F, U+2028, U+2029 -> one space each, runs of whitespace kept as is; lone surrogates -> U+FFFD; bidi controls escaped with `escapeBidiControls` (mcp/bidiEscape.ts:2-4) when `escape` is true (block; the panel passes false and isolates with `<bdi>`); then cut so the result is at most 200 code points measured after escaping, never splitting an escape sequence, with U+2026 as the last of the 200 when cut. Blank text shows as empty.
- Block: prefix, then `{n}. [{status}] {text}` per shown item (`{n}. [{status}]` when the text is empty), then `({hidden} more items not shown)` when hidden > 0. Empty list or unreadable -> '' (no message).
- True worst case: prefix 243 code points (measured by G1 r2); 20 lines x (`20. [in_progress] ` 18 + 200) = 4,360; omitted line ~35; newlines 21. About 4.65k code points for any stored value (G1 r2 measured 4,643). UTF-8: astral text 16,643 bytes (measured); a full Hangul list about 12.6 KB (measured), the typical full-list case in the maintainer's language; ASCII about 4.7 KB. QA2 "roughly 1-4 KB" holds for ASCII-like lists; CJK/emoji lists reach up to about 17 KB bytes (QA4 caps chose 20 x 200; disclosed, K1).
- Built once per send from `checklistAtStart`; not refreshed between tool rounds (the prefix says so; the echo carries the new list).
- Estimator (orch. 5): keep the incremental shortcut (UC:1551-1552) and add the block's own estimate: `last.tokens + await estimatePrompt([lastAssistant, userMessage]) + (checklistBlock === '' ? 0 : await estimatePrompt([{ role: 'system', content: checklistBlock }]))`. `last.tokens` already includes the previous send's block, so this overestimates by at most one block (safe for the 80% check). Full path unchanged (assemble includes the block).
- Cache (sa-r1 investigation 1): explicit cache points come only from `cachePoint` flags; the only producers are chat-mode template code (index.svelte.ts:2884, 2916), the OpenAI tool-message flag (openAI/requests.ts:106) which l.178 excludes for role `tool` and which is deleted at l.181, and request.ts:607-609 which only propagates an existing flag. `grep cachePoint|cache_control` in src/ts/process/utility: 0 matches. So Utility/Hybrid requests set no provider cache point; no change needed. Provider-side automatic prefix caching (not controlled here, not verified) would lose the turns after the block on the next send after a list change; within one send's tool loop the block is constant. Kept after the summary; moving it is a later, data-free change (sa-r1 item 8).
- Compaction: summary request carries turns only (r1). M1 memory: never a source (r1, T19).

### UI
- `src/lib/Utility/ChecklistPanel.svelte` on UtilityScreen.svelte between the turns and `<InstructionSources>`, both modes: as r1 "UI", reading `shownChecklist(mirror, { escape: false })`: raw text inside `<bdi class="break-words">` (plain interpolation, never `{@html}`), so legitimate RTL marks render instead of showing as `\u200f`; controls collapsed, 20-item bound and 200-code-point cut as in the block. Additions: blank text -> status word only; the first in_progress item only gets `aria-current="step"` (a readable stored value may hold more than one); `hidden > 0` -> one line `utility.checklist.more`; progress counts all stored items; unreadable -> the MC-12984 line.
- en.ts `utility.checklist`: `title`, `progress` ("{done} of {total} done"), `status.{todo,inProgress,done,skipped}`, `unreadable` ("Can't show this checklist. It was saved by a newer version of the app."), `more` ("{count} more not shown"). New copy follows ui-copy (MC-5574..5576); translator writes 7 locales (MC-058). builtinToolsHelp as r1.

### Stages
One PR after S0 (#2220) merges, rebased on post-S0 main (G1 F3: the reserved name and capability rows change runtime; I1 spans module and callers; MC-011 no release pressure).
| Group | Files | Size (INFERRED) |
|---|---|---|
| New production | conversations/checklist.ts, mcp/checklistclient.ts, mcp/checklistSink.ts, src/lib/Utility/ChecklistPanel.svelte | ~300-360 |
| Edited production | conversationModel.ts, conversationStore.ts (writeChecklist), conversationUsage.ts (exports), toolCapability.ts, mcp.ts, advertisedFor.ts, workspace/scriptRecords.ts, runServerTools.ts, utilityPrompt.ts, UC, UtilityScreen.svelte | ~150-220 |
| Locales | en.ts + 7 | ~90 |
| Tests | see Expected files | ~850-1,050 |
S0-touched files edited: UC (`runSendWith`: capture after `keepAlive.start()`, sink beside `toolLoop.onUserWait`/`toolLoop.conversation`, offer flag at advertisedFor, block in `assemble`, estimator; module-level `applyChecklist`, mirror, open, clear, persistGathered) and the 8 locale files (S0 adds keys there). Not touched: toolLoop.ts, toolAuthorize.ts. D2-0 `applyTurnScope` absent on main; if it lands first, assign `advertised` through it.

## Expected files
Tests (edit unless new): new src/ts/process/utility/tests/checklist.test.ts; new src/ts/process/mcp/tests/checklistClient.test.ts; new src/lib/Utility/tests/UtilityScreen.checklist.svelte.test.ts; conversationStore.svelte.test.ts (writeChecklist rows, T11 rows, T13 mark-guard steps and closed export list + `writeChecklist`); toolCapability.test.ts (l.175 table, l.215 classifiedInternalUrls pin); advertisedFor.test.ts; utilityPrompt.test.ts; runServerTools.svelte.test.ts; workspace/tests/scriptReservedNames.test.ts; storage/tests/store2/{conversationCodec,conversationBoot,conversationRtb,conversationImport,conversationLimits}.test.ts; drive/tests/binExportConversations.svelte.test.ts; pureToolsRun.svelte.test.ts; utilityConversation.test.ts; hybridSend.svelte.test.ts; utilityScriptListing, utilityServerListing, utilityWorkspaceRun svelte tests; memoryEligibility.test.ts; BuiltinToolsToggle.svelte.test.ts if its text assertion changes; localeParity.test.ts (run only). Enumeration PARTIAL (r1: 43 tool-list assertions across 9 utility test files by grep); the coder runs src/ts/process/utility/tests and src/ts/process/mcp/tests and updates each full tool list.

## Invariants and compatibility
- I1 A stored value `readChecklist` marks unreadable is never written over: the only writer is `writeChecklist`, which decides from the stored value. Open never writes; persistGathered writes only to a just-created record (MC-350, MC-12985).
- I2 Every other mutation keeps `record.checklist` (spread): turns, Continue, compaction, usage, cap, lastPrompt.
- I3 PureClient and `PURE_TOOLS` unchanged.
- I4 Offered only under `pureToolsAllowed` and a readable value; sink registered by the run owner only. In workspace runs the deny list and hooks apply.
- I5 Copy-on-write; `writeChecklist` is synchronous.
- I6 No codec/schema/.rtb/.bin/import change (MC-774, MC-175).
- I7 Older builds keep the field as an extra; this build keeps v2 and any unreadable value.
- I8 Prompt and panel safety does not depend on the reader: both bound and sanitise through `shownChecklist` (block escapes bidi controls; panel isolates with `<bdi>`).
- I9 Runtime changes beyond the tool: the reserved name (scripts "rename", server tool skipped), the `internal:checklist` capability row and `classifiedInternalUrls` member (read by toolAudit.ts:166, toolGrants.ts:147, per G1 F3).
- I10 (N1) Every value this build writes is readable by `readChecklist`: the executor builds each stored item from `text` and `status` alone; unknown arg members at item and top level are ignored and never stored; `checklistJson` writes only the stored top-level extras, `v` and those items.

## Acceptance scenarios
1. Workspace-free saved Hybrid run (switch on, OpenAI-compatible): 4 pure tools + update_checklist; model sets 3 items; panel updates live; after reload the record holds `{v:1, items}`.
2. Workspace run with switch on offers it after workspace/folder tools; switch off or Custom API: absent in both run kinds; a deny-all workspace offers it and refuses the call with the deny-list text, record unchanged.
3. Each invalid case returns its exact E1-E7 text; record and mirror unchanged; step `error`; five in a row cap the turn.
4. Next send carries the checklist system message after the summary, prefix as specified, bidi escaped; an emptied list sends none.
5. Stored value unreadable under MC-12985 (`v:2`, an item member outside text/status, unknown status, garbage): tool not offered; a forced call is refused with the unadvertised text before any client runs; the panel shows the MC-12984 line; the sink alone returns E8 (defence in depth); stored value byte-identical after run and save.
6. Two calls in one round: stored value and mirror = later list; each echo its own.
7. Unsaved (delete-oldest declined): list in memory and shown; saved whole later -> record has it.
8. Deleted from the store mid-run: E9; mirror unchanged; not resurrected.
9. New clears the panel; opening another conversation shows its list.
10. .rtb round trip and import keep the field incl. unknown top-level members and unreadable values byte-identical; .bin omits it with the existing warning.
11. Worst-case record (max summary, usage, checklist) <= HARD_UNIT_BYTES for the ASCII-summary fixture.
12. Scripts and server tools cannot take `update_checklist`.
13. Checklist never in M1 memory sources.
14. Stored v1 value outside writer limits (25 items, a 300-code-point text, two in_progress, a blank text, U+0007, 200 x U+202E): readable; tool offered; block and panel show 20 items each <= 200 code points after escaping plus the omitted count; a valid replace writes 20-or-fewer items and keeps top-level extras.
15. A call whose items carry `id`/`activeForm` and whose args carry top-level `merge: true` stores only `{text, status}` items; the value stays readable, the panel shows it, and the next run still offers the tool.

## Required tests
Every reproducer: DESIGNED, NOT DEMONSTRATED. Pre-fix base: post-S0 main (c2dab6258 + #2220). Reproducer failures on base are assertion failures through existing exports, never import errors; reproducer rows therefore hard-code their expected English strings (reading `language.utility.checklist.*` would throw on base before any assertion), and key presence is a separate guard row (T17k). Tests of new modules or new functions cannot run on base: classed as guards of the new rule, evidence = the mutants they kill. Stored-value fixtures are built like the producer (MC-329): readable values by `createConversation` then `writeChecklist` (or a run); hand-made unreadable or newer-build values, which no producer of this build writes, by `createConversation` with `record: { ...newConversationRecord(...), checklist: X }` (addWhole copies the record, conversationStore.ts:305) or by store2 encode/assemble through src/ts/storage/tests/store2/conversationFixtures.ts. `writeRecordField` cannot write `checklist` (RecordFieldWrite, conversationStore.ts:378-382).

| id | scen. | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T1 | 1 | reproducer | tools = 4 pure names, no update_checklist | pureToolsRun harness, OpenAI-compatible, switch on |
| T2 | 2 | reproducer (on rows); compat guard (off, Custom API: pass before and after) | workspace run lacks the tool | utilityWorkspaceRun harness; `xcustom:::`; setBuiltinToolsEnabled(false) |
| T2d | 2 | reproducer (offered assertion and deny refusal) | tool absent from list; the forced call gets the unadvertised text instead of the deny-list text (advertised check toolAuthorize.ts:418-421 runs before the deny read l.455-463) | workspace policy denyAllTools; forced call -> `denyListedToolContent('update_checklist')`; record unchanged |
| T3 | 1 | reproducer | call refused unadvertised; no record.checklist | mocked provider call then text; record, echo, step outcome; no confirm asked |
| T4 | 3 | reproducer | refusal text is the unadvertised one | 21 items; 200 vs 201 emoji; blank; status 'blocked'; two in_progress; U+0007; lone surrogate; `[]` args |
| T4n | 15 | reproducer | call refused unadvertised; nothing stored | UC run through client and sink: items `{id:'1', text:'Read files', status:'in_progress', activeForm:'Reading files'}` and `{id:'2', text:'Write notes', status:'todo', activeForm:'Writing notes'}`, top-level `merge: true`; asserts stored items deep-equal `[{text:'Read files',status:'in_progress'},{text:'Write notes',status:'todo'}]`, stored has no `merge`, `readChecklist(stored).unreadable` undefined, mirror deep-equals stored, the next run's tool list still has update_checklist; kills M22 |
| T5a | 5 | reproducer (panel row); compat guard (not-offered and unadvertised-text assertions pass on base) | no MC-12984 line rendered | stored v2, item-extra, unknown-status values; asserts tool list lacks update_checklist, forced call result equals `refusedToolContent('update_checklist')`, panel text equals the hard-coded "Can't show this checklist. It was saved by a newer version of the app." |
| T5b | 5 | compat guard (run-and-save part passes on base); new-function rows | n/a; kills M1, M1b | same three values: `applyChecklist`/sink returns 'unreadable' and client echo equals E8; `writeChecklist` returns unreadable; canonicalJson of the stored record unchanged after run and save |
| T5c | 14 | reproducer | no panel, no block | stored over-limit v1 value (scenario 14) + top-level extra |
| T6 | 6 | reproducer | both calls unadvertised | two calls in one round; mirror deep-equals stored |
| T7 | 7 | reproducer | no mirror/field | delete-oldest declined at 200, then accepted; stored items deep-equal the mirror and are not the same array |
| T8 | 8 | reproducer | unadvertised text instead of E9 | `deleteConversation(id)` inside the mocked request before the tool round; asserts E9, mirror unchanged, id absent |
| T9 | 4 | reproducer | 6th arg ignored: no checklist message | utilityPrompt.test.ts (order, blank -> none, exact prefix) + UC run row with a bidi item + post-compaction row |
| T9b | 4,14 | guard of new rule (new function) | n/a; kills M11, M11b, M11c | `checklistPromptBlock`/`shownChecklist` table: 25 items -> 20 + "(5 more items not shown)"; 200 x U+202E -> <= 200 code points, no split escape; U+2028 and U+0007 collapsed; blank -> `{n}. [todo]`; total <= 4,700 code points for the worst fixture |
| T10 | 4 | guard of new rule (no block exists on base) | n/a; kills M16 | stored lastPrompt + checklist; spy the mocked `tokenizeNum` (estimatePrompt is module-private, UC:767-773; mock pattern compaction.svelte.test.ts:31): shortcut taken (no tokenize of the full history) and one call whose content is exactly the block; lastPrompt chosen so shortcut + delta < 80% but + block >= 80% -> compaction runs |
| T11 | I2 | compat guard (passes on base) | n/a | conversationStore tests: every mutation keeps the field; writeChecklist added to the T13 mark-guard steps; closed export list + `writeChecklist` |
| T12 | 10 | compat guard (passes on base) | n/a | conversationCodec, conversationBoot, conversationRtb (restore copies the record frame), conversationImport T40: v1 + top-level extra, item-extra value, v2 |
| T13 | 10 | compat guard (passes on base) | n/a | binExportConversations: .bin lacks utilityConversations; confirm = existing settingsShellDataLeaveOutConversations(1,0,false) |
| T14 | 11 | compat guard (passes on base) | n/a; kills M4b | conversationLimits `d` pattern: HARD_SUMMARY_BYTES ASCII summary, 17 usage rows, 20 x 200 4-byte chars; record unit <= HARD_UNIT_BYTES; comment states the bound holds for this fixture only |
| T15 | 12 | reproducer (server row); compat guard (set pin) | server tool update_checklist offered | runServerTools fixture; scriptReservedNames pin |
| T16 | 1 | reproducer | classified unknown | toolCapability table + classifyCapability + classifiedInternalUrls pin |
| T17 | 1,5,9,14 | reproducer | UtilityScreen renders no ol | li per item, hard-coded English status words, first in_progress aria-current, `<b>x</b>` literal, U+202E item raw inside `<bdi>`, blank -> status only, "5 more not shown" line, hidden when empty, live update, New clears, open shows other list, hard-coded unreadable line |
| T17k | R6,R9 | compat guard of new keys (fails on base by a missing key, not a reproducer) | n/a | en `utility.checklist` has title, progress, status.{todo,inProgress,done,skipped}, unreadable, more |
| T18 | R9 | compat guard | n/a | localeParity |
| T19 | 13 | compat guard (passes on base) | n/a | memoryEligibility: token only in checklist absent from sources |
| T20 | R4 | guard of v1 read rule (new module) | n/a; kills M1b, M2, M21, M14 | readChecklist: absent/null -> empty; v2, items non-array, item non-object, text non-string, unknown status, item member outside text/status -> unreadable; 25 items, 300 cp, blank, two in_progress, controls -> readable; top-level extra kept incl. own `__proto__`; checklistJson has no unreadable/undefined |
| T21 | R1 | guard (new module) | n/a | checklistClient: no sink E10, 'gone' E9, 'unreadable' E8, throwing sink catch-all, never rejects |
| T22 | I1 | guard (new store function) | n/a; kills M1, M14, M19b | writeChecklist: unreadable stored -> refused, list identity unchanged; absent/tombstoned -> absent; an id held only by a placeholder -> absent, placeholder unchanged; readable -> written with top-level extras; clear -> `{v:1, items:[]}` + extras; turns untouched |

## Mutants to kill
M1 writeChecklist ignores `unreadable` -> T5b, T22. M1b reader accepts an item member outside text/status -> T20, T5b (item-extra row). M2 reader marks over-limit v1 (21 items) unreadable -> T20, T5c. M3 executor allows two in_progress -> T4. M4 UTF-16 length -> T4 (emoji row). M4a items cap 21 -> T4. M4b CHECKLIST_TEXT_MAX 20000 -> T14. M5 merge/append -> T6, T3. M6 mirror not refreshed from the written value -> T6, T3. M7 offered only without workspace -> T2. M8 workspace branch ignores the gate -> T2 off row. M9 capability row removed -> T16, T3. M10 block not passed to assemble -> T9. M11 bidi escape dropped in the block -> T9b, T9. M11b cut measured before escaping -> T9b. M11c no item bound in shownChecklist -> T9b, T5c. M12 dropped from persistGathered -> T7. M13 clear does not reset mirror -> T17. M14 top-level extra dropped -> T20, T22. M15 reserved name removed from `taken` -> T15. M16 block estimate not added to the shortcut -> T10. M17 mirror only, no write -> T3. M18 offered while unreadable -> T5a. M19 tombstone unchecked in applyChecklist -> T8. M19b writeChecklist uses a placeholder-blind index (findIndex by id only) -> T22 placeholder row. M20 mirror replaced before the tombstone check -> T8. M21 null read as unreadable -> T20. M22 every projection removed: the executor and `checklistJson` both copy item arg members into stored items (for example `{...item, text}`) -> T4n; a mutant at either site alone is equivalent because the other site still projects to `{text, status}` (Gate 1 r3 E1). M23 panel `<bdi>` isolation dropped -> T17. Run in %TEMP% scratch copies with `node vitest.mjs`. Not mutant-tested: A1 capture position (ordering only; no reachable leak today since switching aborts the run, G1 r1).

## Risks and trade-offs
- K1 Token cost up to about 4.65k code points per request while a list exists (measured: 16,643 bytes astral, about 12.6 KB for a full Hangul list); bounded by the sink for any stored value. Figures go in the PR body.
- K2 Model text replayed in a system-role message after the summary (summary precedent). Role is not a stable property (providers join or rewrite it); mitigations are position, the data label, single-line bounded items and bidi escaping.
- K3 Chatty models spend rounds (cap 25) and fill the step list; invalid calls hit the error cap.
- K5 A user script or server tool named `update_checklist` stops being offered (rename state / skip notice); data kept.
- K6 Waits for S0; edits S0's run body and locales after it merges.
- K8 A readable stored list above the writer limits shows 20 items; the model's next replace may drop items it was not shown (a replace by the list's owner; a later build can protect with `v: 2`, sa-r1). Named in the PR body.
- K10 The shortcut's overestimate (at most one block) can set the informational promptTooLong notice when no compaction target exists (UC:1590-1591); the send continues. One line in the PR body.
- K9 Per-call write adds one deep snapshot per checklist call (soft target, unmeasured).
- L1 Accepted limitation for the PR: with a view-only panel and no Clear (MC-12982), a wrong or injected item is removed only by the model or by deleting the conversation.
- Reversibility: fork-only, versioned, never in .bin, inert for older builds. The one-way part is the first reader's strictness, now lenient on writer limits (MC-12985).

## Premises
- REOPENED (this round): conversationStore.ts:270-401 and its test l.455-499; conversationUsage.ts:52-81; UC:636-725, 1225-1294, 1360-1429, 1530-1609, 1940-1960; S0 diff g1-s0diff.txt (UC hunks, runSendWith, keepAlive.start, onUserWait); dbChangeEffects.svelte.ts:135-161, 296-342; toolAuthorize.ts:155-160, 410-504; src/ts/process/utility/workspace/hookEngine.ts:17-19, 200-212; r3: UC:767-773 (estimatePrompt), tokenizeNum mock grep in utility tests, conversationFixtures.ts presence; utilityPrompt.ts (whole); mcp/bidiEscape.ts; util.ts:907-981 and its four callers; scriptRecords.ts:55-59; runServerTools.ts:423-431; cachePoint/cache_control grep in src/ts/process and src (non-test); anthropic.ts:150-223; openAI/requests.ts:90-110, 170-182; restoreBuild.ts:10-28, 225-264; rows.ts (whole); refsOf.ts:55, 79-92; rtbExport.ts:1-46; exportConversations.ts grep; gates.md:210-216.
- INHERITED FROM SIZING: codec keeps record extras (schema.ts:876-881, assemble.ts:299-304, codec/conversations.ts:261); one live run per conversation; `unknown` capability strictness; .bin delete (backuplocal.ts:393-396).
- INHERITED (Gate 1 r1 / sa-r1 traces, not reopened): serial tool calls per round; raceAbort starts no work after abort (abortRace.ts:126-133); store deleteConversation does not abort (conversationStore.ts:440-448); storeImport keeps extras (storeImport.ts:784-787); restoreReload; provider role rewriting (request.ts:555-566, google.ts:66-69,120-131); summaryMaxTokens bound; script rename sites.
- UNVERIFIED: provider-side automatic prefix caching behaviour; per-provider maxLength semantics; write cost on device.

## Open items
- No open product question. QA2 "roughly 1-4 KB": QA4's caps govern; the measured figures (K1) go in the PR body, with K8, K10 and L1.
- New copy `utility.checklist.more` and the prefix/description strings go through ui-copy review; translator for 7 locales (MC-058).
- The PR's session writes the replace-contract sentence and MC-12985 reference into its own Agents/mc/plan2211.md (designer writes no repository file).
- Confirm S0 (#2220) merged before implementation starts.

## Artifacts
This file only (DESIGN.md revised in place to r3; DESIGN-r1.md and DESIGN-r2.md untouched); scratch script %TEMP%/risu-b715/plan2211/scratch-r3/apply.js. No repository writes, no git operations.
