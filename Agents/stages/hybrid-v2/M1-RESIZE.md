STATUS: PLAN READY

# M1 re-size after the 2026-12-17 rulings, revision 2 (docs only)

Designer aa40f57e1df0f1556, 2026-12-18. Revises `M1-RESIZE.md` rev 1 after Gate 1 `[REJECT]` (`g1-review.md`: S1, S2 SUBSTANTIVE; E1-E6; advisory simpler path). Baseline: `Agents/stages/hybrid-v2/M1-PROVENANCE-EVAL.md` rev 3 ("eval"). Checkout `C:\Projects\RisuAI\.claude\worktrees\m1resize`, HEAD 932479303; read only, nothing executed. `UC` = `src/ts/process/utility/utilityConversation.svelte.ts`, `CS`/`CM` = `.../conversations/conversationStore.ts`/`conversationModel.ts`, `SPEC` = `Agents/RisuTanium-Hybrid-Assistant-v2.md`, `AS` = `Agents/stages/hybrid-v2/ASSIST-SIZING.md`, `MCX` = `Agents/Maintainer-Context.md`. Labels: REOPENED (opened in this revision at 932479303), INHERITED FROM SIZING (eval, rev 1 or g1, not reopened), INFERRED. Rows not mentioned keep the eval's text.

Binding rulings: MC-12701 (MCX:53556-53566): Ask A YES (turn-level `fileCtx` `'task'|'ctx'`); Ask B1 YES ("Only the file text itself is excluded from other chats' recall", MCX:53563); Ask B2 YES with approval and source shown. **MC-12780** (`Agents/mc/m1resize.md:1-2`, Q1): "Only on replies": this build never writes the note on a user turn; the reader still accepts `'task'` and `'ctx'` on any turn. W1 (workspace chats excluded) stays an unasked assumption. *[R 2026-12-18: W1 superseded by MC-12897 item 2 (workspace chats recall project-locally; crossing under explicit user control); see SPEC-RECONCILIATION section 6, stub M1-W]*

## Summary

- Rule: **every user-authored turn of an eligible conversation is a retrieval source**, whatever its mark (`'task'`, `'ctx'`, absent) and position, except an unknown mark value (fail closed). **Every assistant turn at or after the boundary is never a source.** Only a source turn's `content` is exposed (S1). P2/P3 unchanged.
- Boundary `b` = index of the first turn (any role) whose `fileCtx` key is present. No lookback.
- Gate 1 advisory adopted: one `user` class replaces `pre-user`/`post-user` (retrieval-equivalent); stage B2 derives pre/post from the exported `fileContextBoundary` (B2-4). Six classes.
- Q1 settled (MC-12780). Accepted consequence (E1): if a future producer bug left a reply unmarked, a note on the user message would no longer catch it; the reply-note tests guard it.
- S2 resolved by option (a): Continue reads the removed reply's mark from `lastMeta` before removal, so the re-run starts with `runMark = 'ctx'` and the boundary reappears at the same index; tainted chats stay tainted once the re-run settles (AS:186 decision 7; a refused settle or a killed run leaves the chat untainted with nothing file-derived stored, the accepted D-06 class, Gate 1 r2 E-a). D2-1 cost about 5-15 LOC plus four D-04 rows (INFERRED).
- M1: S1 about 90-140 LOC, S2 about 290-430 LOC (INFERRED). Tier 2, critical contract (read side), Gate 2 `opus-reviewer`. No open product question.

## Requirements and scope

| # | New status |
|---|---|
| R1 | Unchanged. Watermark = first marked turn `b`; governs assistant turns only |
| R2 | Unchanged (`content` only); now in the exact contract sentence and pinned by T08 (S1) |
| R3 | Unchanged; P5 is `i >= b` |
| R4 | **Selective memory extraction: delivered only by stage B2** (B2-2, B2-3). Raw retrieval of user messages after a file task comes from the B1 ruling (MC-12701) and exceeds R4; it is not an R4 delivery. No stage claims R4 before B2 ships (E3) |
| R5 | Unchanged; B2-2 isolation, extraction only |
| R6 | Governs **extraction candidates** (B2-3). R7 ("equivalent filtering to every retrieval path") alone would carry R6 onto retrieval; the authority for not doing so is MC-12701 ("only the file text itself is excluded") and the Ask B1 Yes option text, which named pasted file text and messages referring to the file as retrievable (INHERITED FROM SIZING, g1 (6)). R7's filtering on retrieval is this classifier, applied by every B1 path |
| R7-R9 | Unchanged |
| R10 | Unchanged (W1); B1-5 adds the A1 binding *[R W1 superseded by MC-12897 item 2]* |

Eligibility of the trigger and of the file-task message (eval P4, P7: never) **extends the eval's stated B1 Yes effect**, which changed only P6 (eval 2.2 note). Authority: MC-12701 "only the file text itself is excluded" (E2); both turns hold typed text only (O9 chain below).

M1 scope unchanged: reader and constants in `CM`, new pure `process/utility/conversations/memoryEligibility.ts`, tests. No writer, no `UC`/`CS` edit.

## Approach and stages

### Precedence

1. **Conversation exclusion** (positive): not a placeholder (CM:139-141), `readOnlyReason` null (CM:156-181), `record.mode === 'hybrid'`, `record.workspaceId === null`; otherwise every turn, **user turns included**, is `excluded` (m21). *[R the `record.workspaceId === null` exclusion is superseded by MC-12897 item 2; scoped predicate is stub M1-W, not done here]*
2. **Unknown values fail closed**: a present `fileCtx` value other than `'task'`/`'ctx'` is `unknown-mark`, never, on either role, and is a boundary candidate in step 3. Precedes the role rule (m17).
3. **Boundary**: `b` = first index whose `fileCtx` key is present (any value, any role). No marked turn: no boundary.

### Classes (P9-P15 unchanged; where they name P1 or P6 read `user`)

| Rule | Class | Condition | Retrieval | Stage B2 |
|---|---|---|---|---|
| P1 | `user` | user, key absent, `'task'` or `'ctx'`, any position | eligible | B2-4: post gets B2-2 + B2-3; pre per B2 sizing |
| P2 | `pre-assistant` | assistant, `i < b` or none, state absent or `'done'`, key absent | eligible, attributed | attributed context only (SPEC:89) |
| P3 | `interrupted` | assistant, `'stopped'`/`'failed'`, `i < b` or none | never | never |
| P5 | `post-assistant` | assistant, `i >= b`, any state, known or absent mark | never | never |
| P8 | `unknown-mark` | step 2, either role | never | never |
| P4, P6, P7 | merged into P1 | | | |

`TurnClass = 'excluded' | 'unknown-mark' | 'user' | 'pre-assistant' | 'interrupted' | 'post-assistant'`. `retrievalSources` returns `user` and `pre-assistant` turns, `content` only, in order. `fileContextBoundary` returns `b` or null. `readFileContextMark`, `FILE_CONTEXT_KEY`, `FILE_CONTEXT_MARKS = ['task','ctx']`, `SourceTurn`, no cache, no boundary parameter: unchanged (eval 3). The reader accepts `'task'` though this build never writes it (MC-12780).

Simpler path ADOPTED: rev 1 kept the user split only for B2's label; B2 gets it from `fileContextBoundary` with one comparison, and Q1 skip removed the only case where split and boundary disagreed. One class and one branch fewer; m02 is killed through `fileContextBoundary`.

### Lookback (dropped)

A lookback would add to `[B, b)` only user turn `B` (eligible either way) and assistant turns strictly between, which need two consecutive stored assistant turns. This build stores one user turn then at most one assistant turn per run (UC:1251-1273; `settleAssistantTurn` only from `persistSettled` UC:1312-1336; shown turns pushed in pairs UC:1304-1307; CONFIRMED by g1 (1)). Imports (`src/ts/drive/storeImport.ts:949`, `src/ts/storage/store2/legacy/importTree.ts:305`) put whole conversation lists in place and bring only shapes some build wrote, covered by the newer-build caveat (E5, T16).

### User turns hold no app-inserted file text (O9 chain)

Stored user `content` is the composer text: `content: text` (UC:1060); shown and prompt copies use `text` (UC:1304, 1537); Continue re-sends the **shown** user turn (UC:1692-1701), which a reopen rebuilds from the stored turn; callers pass `draft` (UtilityScreen.svelte:279, 298); the SlashSuggest writer `onaccept={(next) => { draft = next }}` (UtilityScreen.svelte:581) takes `skillSuggestValues` (:220; slashUtility.ts:87-91), skill labels only (E5); pinned skill and hook items go to `instructions` (UC:1506-1509, 1526-1528). Grep for paste/attach/drop/file-input/mention over `src/lib/Utility`: 0 (rev 1, g1).

### Stages and sizing

| Stage | Scope | Files | LOC (INFERRED) |
|---|---|---|---|
| S1 | constants and `readFileContextMark` in `CM`; `memoryEligibility.ts`: steps 1-3, six classes, `retrievalSources`, `fileContextBoundary` | `CM`, new module | 90-140 |
| S2 | T01-T17 minus T10b | new `process/utility/tests/memoryEligibility.test.ts`; extend `process/utility/tests/conversationStore.svelte.test.ts` (T10, T11, T13); one row in `storage/tests/store2/conversationCodec.test.ts` (T12) | 290-430 |

Tier 2 (critical contract, read side); Gate 2 `opus-reviewer` with the contract below. No locale keys, UI or device row. Not blocked.

## Expected files

`src/ts/process/utility/conversations/conversationModel.ts` (edit), `src/ts/process/utility/conversations/memoryEligibility.ts` (new), `src/ts/process/utility/tests/memoryEligibility.test.ts` (new), `src/ts/process/utility/tests/conversationStore.svelte.test.ts` (extend), `src/ts/storage/tests/store2/conversationCodec.test.ts` (one row).

## Invariants and compatibility

**M1 critical contract (exact):** "File text never becomes a retrieval source: an assistant turn at or after the boundary, any turn with an unknown mark, and any turn of a non-eligible conversation are never sources; user-authored turns of an eligible conversation are; and only the `content` of a source turn is exposed, never its error, steps, compaction summary or any other field."

Failure scenario (m13, m17, m18, m03, m14b/c, m21): a reply quoting a file, or a step summary naming its path (stored step summaries carry normalized file-tool paths, CS:239-252), reaches `ChatUnitIndex.reconcile` and the vector store in stage B1, possibly through a remote embedding endpoint, is persisted and recalled into other chats of the same assistant until B1's prune runs (B1-1).

Not detectable (accepted): (1) a producer omitting a reply mark (T16; D-11, D-12, md2, md5, md8-md10); under MC-12780 no user-turn mark backs it up (U10). (2) File text a user pastes or retypes (ruling; T15, T17). (3) File-derived text from a build that writes no marks (L1). (4) App-inserted file text in a user turn with a known or absent mark (O9 forbids it). *[R (3) L1 stays OPEN (CAND-07, SPEC-RECONCILIATION QA-2); it now also covers legacy workspace chats]* *[Ruled by MC-13231 (charter D2): ask once at first enablement; unmarked older chats are not ingested until the user chooses inclusion]*

Compatibility unchanged from the eval: no stored shape change in M1; turn extras travel through codec and every `CS` mutation (`plainTurn` CS:235-237, `addWhole` CS:305, `continueCapped` CS:425; T12, T13 GUARD); older builds ignore the key; MC-175/MC-223: no `.bin` field; MC-350: no migration, unknown values fail closed.

## Acceptance scenarios

| Row | Status | Scenario |
|---|---|---|
| V11-M1 canary | CHANGED | Bound, workspace-free Hybrid chat through real store writers: typed turn 0; file-task user turn unmarked (MC-12780); `'ctx'` done reply quoting `CANARY-7f3a91`; typed user turn; `'ctx'` done reply repeating it; `'stopped'` post reply holding it; failed post reply whose `error` holds it; post reply whose step summary names `CANARY-7f3a91.txt`; compaction summary holding it. `retrievalSources` holds no canary; every user turn returned |
| V11-M1 extras | NEW (S1) | Pre-boundary assistant turn (state `'done'`, and absent) with canary-free `content`, `error` holding the canary and a step summary naming `CANARY-7f3a91.txt`: returned with `text === content` exactly |
| V11-M1 paste | UNCHANGED (rev 1) | Post-boundary user turn pasting the canary (absent, `'ctx'`, `'task'`) returned; `'future'` not |
| V11-continue | CHANGED (S2) | Store level: (i) Continue with an earlier boundary keeps `b`; (ii) Continue of the boundary pair leaves `b` null until the re-run settles. Re-marking is D2-1's duty (D-04) |
| V03-mixed | CHANGED | Boundary then unmarked appends (older build, or this build under md4): assistant turns post, user turns eligible |
| V11-unsaved, V11-switch, V03-M1 scope, V03-legacy, V04-M1 | UNCHANGED | eval 6.1 |

## Required tests

Pre-fix base for every row: 932479303 (grep `fileCtx|memoryEligibility|FILE_CONTEXT` over `src`: 0; g1 CONFIRMED). Classes as eval 6.2: NEW (fails at base only because the API is absent, so not a reproducer; evidence is the mutant kills), GUARD, DIAG. **No REPRO** (no pre-existing defect). Fixtures per MC-329: real store writers, mark as a turn extra, odd values through the real codec. Every NEW and DIAG row is DESIGNED, NOT DEMONSTRATED.

| ID | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T01 | Every rule P1, P2, P3, P5, P8, P15; user turns with absent, `'task'`, `'ctx'` before and after `b` are `user` and returned | NEW | module absent | store writers |
| T02 | Excluded conversations (workspace-bound, non-Hybrid) with marks: every turn `excluded`; **each fixture holds user turns, asserted**; unknown on a user turn beats eligibility and position | NEW | module absent | store writers |
| T03 | `null`, `''`, `false`, `0`, `{}`, `'TASK'`, `'future'` on both roles read `unknown`, never, set `b` (`[u0 'future', a1]`: a1 post); absent reads `absent` | NEW | reader absent | store writers, codec round trip |
| T04 | (a) Design X `[u0, a1 done, u2 trigger, a3 'ctx', u4, a5 'ctx']`: u0/u2/u4 `user`, a1 P2, a3/a5 P5, `fileContextBoundary === 3`; (b) `[u0 'task', a1 'ctx']`: boundary 0, u0 `user`, a1 P5; (c) `[u0, a1 'ctx']`: boundary 1; (b)/(c) equal `retrievalSources` | NEW | module absent | store writers |
| T05 | Unmarked assistant after `b` post; unmarked user after `b` `user`; two marked exchanges, boundary is the first; `[u0 'ctx', a1]`: a1 P5 | NEW | module absent | store writers (older-writer shape) |
| T06 | Conversation exclusions per eval 6.2 (placeholder, read-only tiers, Utility mode); **each fixture holds user turns, asserted `excluded`** | NEW | module absent | as eval |
| T07, T09 | UNCHANGED (eval 6.2) | NEW | module absent | as eval |
| T08 | CHANGED (S1): eval compaction row plus V11-M1 extras via `settleAssistantTurn`. Precondition asserts the stored turn still holds the canary in `error` and `steps` (store hooks installed with a redactor that leaves it, since `scrubStoredError` returns `'[redacted]'` without hooks, CS:259-265; step through `storedStep` with `redacted` set, CS:244-252). Store-accepted shape (CS:268-277) that this build's runner does not write (it sets `error` only on failed turns); pins R2 against any producer | NEW | module absent | `settleAssistantTurn` |
| T10 | CHANGED (S2): `continueCapped` (i) `[u0, a1 'ctx', u2, a3 'ctx' failed capped]`: after removal `b === 1`, re-sent u2' `user`, a later unmarked settle P5; (ii) `[u0, a1 done, u2, a3 'ctx' failed capped]`: after removal boundary null, remaining turns eligible (the store fact D-04 covers) | NEW | module absent | seeded capped pair |
| T10b | DROPPED: an unmarked re-run after a boundary-pair Continue (older build, or md4) exposes nothing: the pair leaves store and shown turns, the prompt is `priorShown` (UC:1285-1293), compaction never covers the newest user turn (CS:403-408), instructions and hooks are workspace-only (UC:1497-1533, INHERITED FROM SIZING via g1); a re-read is captured by Design X/Y. D-04 guards D2-1 | - | - | - |
| T11 | Unchanged semantics; classes per T01 | NEW | module absent | `saveUnsavedWhole` |
| T12, T13 | UNCHANGED | GUARD (pass before and after) | n/a | as eval |
| T14 | V11-M1 canary end to end | NEW | module absent | as V11-M1 |
| T15 | Pre-boundary pasted canary returned (U1) | DIAG | n/a | store writers |
| T16 | Producer omission invisible to M1 | DIAG | n/a | store writers |
| T17 | V11-M1 paste | NEW (pins B1 ruling) | module absent | store writers |

## Mutants to kill

| # | Status | Mutant | Test that must fail |
|---|---|---|---|
| m01 | UNCHANGED | boundary counts only user-turn marks | T04a, T04c |
| m02 | CHANGED | lookback: boundary = nearest user index below the first key. **Retrieval-equivalent in every shape this build stores** (moves only user turns); kept because B2-4 reads the boundary | T04a (`=== 3`), T04c (`=== 1`) |
| m03 | UNCHANGED | assistant at `i === b` classed pre | T04a, T04c, T14 |
| m04 | UNCHANGED | unmarked assistant after `b` is pre | T05, T10(i) |
| m05-m11 | UNCHANGED | eval 7 | eval 7 |
| m12 | INVERTED | user turns at or after `b` omitted from `retrievalSources` | T01, T17 |
| m13 | UNCHANGED | `post-assistant` included | T01, T14 |
| m14a | SPLIT (S1) | compaction summary used as text | T08, T14 |
| m14b | NEW (S1) | `error` appended to or used as source text | T08 only |
| m14c | NEW (S1) | step summaries appended to or used as source text | T08 only |
| m15, m16 | UNCHANGED | eval 7 | T09; T05 |
| m17 | UNCHANGED | role check before the unknown-mark check | T02, T03, T17 (`'future'`) |
| m18 | UNCHANGED | only known values set `b` | T03 |
| m19 | UNCHANGED | a known mark on a user turn makes it never | T01, T04b, T17 |
| m20 | UNCHANGED | boundary ignores user-turn marks | T05, T04b (`=== 0`) |
| m21 | NEW (E6) | user turns eligible before the conversation exclusion | T02, T06 |

## Risks and trade-offs

| # | Status |
|---|---|
| U1, U2 | Paste before and after the boundary retrieved raw (B1 ruling; U2 REVERSED); in B2 only a confirmed fact with source shown; T15, T17 |
| U3 | Narrowed to assistant turns (B1-4) |
| U4, U6, U7 | Unchanged (trigger eligible is now the rule; U6/U7 are D2-1) |
| U5 | CHANGED: an older build's Continue of the boundary pair removes the boundary; no exposure (T10b argument); older builds have no workspace-free tools (advertisedFor.ts:31-34). In this build prevented by O2(3), guarded by D-04 |
| U8, U9 | Post-boundary user text embedded, may reach a remote embedding endpoint in B1 (already sent to the chat provider); non-standalone messages add ranking noise. Accepted under B1 Yes |
| U10 | NEW (E1): no user-turn backstop for a missing reply mark. The maintainer answered a Q1 text that lacked this fact (MC-12780 records it). If a future producer bug left a reply unmarked, a note on the user message would no longer catch it; the reply-note tests guard it |
| U11 | NEW: a B2 that forgets B2-4 treats all user text as pre-boundary; B2 sizing owns its tests |
| R-a | Shrinks: post-file-task user messages searchable once B1 ships; workspace chats never |
| R-c | Superseded for user turns: SPEC:91 "Exclude the entire exchange from automatic extraction and retrieval" (user half, retrieval; extraction stays gated by B2-2/B2-3) and "exclude the remainder of that conversation from automatic indexing"; MEMQC sec 4 item 2; AS:184-185 decisions 5-6. AS:186 decision 7 **kept** for assistant turns by O2(3) *[R extended 2026-12-18: SPEC:89 'workspace chats' superseded by MC-12897 item 2]* |

## Obligations moved

**D2-1** (producer; replies only):

| ID | Status |
|---|---|
| O1 | DROPPED (MC-12780) |
| O2 | CHANGED: `runMark = 'ctx'` at run start when (1) the open flag (O5) is set, (2) the run starts in file mode (Design Y), or (3) the run is a Continue whose removed reply carries a `fileCtx` key, any value (read in `continueUtility` from `lastMeta` before `runSend`, passed with `again`). Design X capture unchanged |
| O2a, O6-O8 | UNCHANGED |
| O3 | CHANGED: `storedTurnAt` (UC:888-909) copies the mark for assistant turns only, every state (the capped reply is failed) |
| O4 | DROPPED as user inheritance; its Continue duty moves to O2(3) |
| O5 | CHANGED (E4): derived from marks on open turn meta or the saved boundary; consumed by O2(1), no longer by O1/O4. For Continue it is computed after the pair is removed (UC:1241, 1296-1299; closure state from UC:1309), so it is false when the pair held the only mark; O2(3) covers that |
| O9 | UNCHANGED (rev 1): no producer places app-inserted file content in a user turn's `content`; one that must uses a value outside `'task'`/`'ctx'` after a format ask |

S2 choice **(a)**: it keeps AS:186 decision 7 (a chat with a marked reply stays tainted across Continue), and safety rests on a positional rule pinned by tests instead of (b)'s three code facts (`priorShown` cut, compaction scope, workspace-only instructions) that a later change could break silently. Cost (INFERRED): `UtilityTurnMeta` (UC:118-122) gains the mark (already needed by O3/O5), `again` (UC:1212) one field, `continueUtility` reads `lastMeta` (UC:1695), `runSend` seeds `runMark`: about 5-15 LOC plus 40-70 LOC of D-04 tests. A re-run that never re-reads is marked anyway (safe direction, accepted).

Q1 LOC claim restated: rev 1's "O1, O4 dropped, about 10-20 LOC less" is withdrawn. Replies-only saves the O1 stamp, the user half of O3 and the D-12b user rows; the Continue plumbing stays, moved to reply-mark inheritance. Net about 0-10 LOC (INFERRED), not material.

D-tests: D-01 (user unmarked, replies `'ctx'`); D-02 (trigger P1); D-03 (no user turn written with a mark; no assistant canary in sources); **D-04**: (i) saved, earlier boundary: re-run reply `'ctx'`, `b` unchanged; (ii) saved, boundary pair removed: re-run reply `'ctx'` by O2(3), `b` at the same index; (iii) unsaved, boundary pair: mark read from meta before the splice, a later `saveUnsavedWhole` stores it (O3); (iv) unmarked capped pair, no boundary, no re-read: re-run reply unmarked. D-06 ("next run's reply `'ctx'`"); D-10-D-12 (trigger P1; D-12b user rows dropped); D-05, D-07-D-09, D-13 UNCHANGED.

md-mutants: md1-md3, md5-md9 UNCHANGED. **md4**: "Continue does not carry the removed reply's mark", killed by D-04(ii), (iii). **md10**: "`storedTurnAt` copies the mark only for `'done'` assistant turns", killed by D-04(iii) and the eval's unsaved row.

**Stage B1**: B1-1, B1-3 UNCHANGED. B1-2 (rev 1): live message and prior user turns may serve as query context; assistant text at or after the open conversation's boundary, or while its open flag is set, never; SPEC:91 "Do not send personal LTM in a tool-enabled request by default" stays. B1-4 narrowed to assistant turns. B1-5 (rev 1): scope via `readAssistantBinding` (CM:111-117), only `kind: 'bound'` with the asking assistant's id (SPEC:89 "unbound chats"). *[MC-13232 (charter D3) rules this: an unbound chat neither queries nor feeds any assistant's cross-chat memory and is never assigned to the default assistant implicitly]* *[R the kept SPEC:91 line is superseded: narrowed by MC-12842, removed by MC-12897 item 1]*

**Stage B2**: B2-1..B2-3 UNCHANGED. **B2-4 NEW**: B2 derives a user turn's position as `i >= fileContextBoundary(turns)`; post-boundary candidates get B2-2 and B2-3; pre-boundary policy is B2 sizing.

## Changes to M1-PROVENANCE-EVAL.md conclusions (delta from rev 1)

Rev 1's table stands except: six classes (P1 `user`); contract sentence adds content-only; R4 "retrieval part" withdrawn; O1, O4 DROPPED, O2, O3, O5 CHANGED (no Q1 branch); D-04, md4, md10 restated; T02, T06, T08, T10 CHANGED; m14 split, m21 NEW, m02 CHANGED; U5 CHANGED, U10, U11 NEW; R-c extended; B2-4 NEW; LOC revised.

## Rewrite alternative

Not required: the verdict names no structural cause ("No bounded rewrite would remove a failure class here"); its optional class merge is adopted.

## Finding dispositions

| Finding | Disposition |
|---|---|
| S1 | ADDRESSED: carriers on a pre-boundary P2 turn with `text === content` and a stored-canary precondition (T08); m14 split, error and step halves T08 only; content-only in the contract sentence |
| S2 | ADDRESSED, option (a): O2(3); D-04 four rows; md4, md10, O2, O4, O5 restated; T10(ii), V11-continue, T10b and V03-mixed reworded (shape producible by this build only under md4); cost stated; Q1 LOC claim withdrawn |
| E1 | ADDRESSED: MC-12780 records the missing backstop fact; consequence stated in Summary, Invariants and U10 |
| E2 | ADDRESSED: MC-12701 cited (MCX:53556-53566), stated as an extension of the eval's B1 Yes effect; R-c extended to SPEC:91 "Exclude the entire exchange" |
| E3 | ADDRESSED: R4 B2 only; raw retrieval from the B1 ruling exceeds R4; R7 and the B1 option text named for R6 |
| E4 | ADDRESSED: O5 CHANGED, tied to the S2 timing |
| E5 | ADDRESSED: UtilityScreen.svelte:581 added; "shown"; clause on both import paths |
| E6 | ADDRESSED: m21 on T02/T06 with user turns required; m02 stated retrieval-equivalent |
| Simpler path | ADOPTED (B2-4, U11) |

## Premises

| Premise | Status |
|---|---|
| MC-12701, MC-12780 text | REOPENED (MCX:53556-53566; `Agents/mc/m1resize.md:1-2`) |
| Continue reads shown turns and meta; `runSend` removes the pair before the run closure exists; meta has no mark today | REOPENED (UC:118-122, 1212, 1241, 1250-1252, 1285-1299, 1309, 1688-1701) |
| `continueCapped` removes only the last pair; compaction never covers the newest user turn | REOPENED (CS:403-410) |
| Stored error scrubbed (`'[redacted]'` without hooks); steps keep `redacted` paths; done turns not stripped of either | REOPENED (CS:239-277) |
| SPEC:89, 91; AS:184-187 | REOPENED |
| SlashSuggest writer and source; import paths | REOPENED (UtilityScreen.svelte:220, 581; slashUtility.ts:87-91; storeImport.ts:949; importTree.ts:305) |
| Typed-text user content; one user then at most one assistant turn per run; no tools without a workspace; module absent at base | INHERITED FROM SIZING (rev 1, CONFIRMED by g1) |
| Workspace-only instructions and hooks (UC:1497-1533); `error` only on failed turns (UC:495-497, 1617-1619); B1 option text | INHERITED FROM SIZING (g1, eval 9) |
| Per-run capture, proxy caching, settle order, codec carry, limits, ChroMemory chokepoints | INHERITED FROM SIZING (eval r3) |
| D2-1 will not inline file text into user turns | INFERRED; enforced as O9 |

## Open items

1. No product question open. Q1 settled (MC-12780); W1 an unasked assumption. *[R W1 superseded by MC-12897 item 2]*
2. Lane A: amend SPEC:91, AS decisions 5-6 and MEMQC sec 4 per R-c; record O1-O9, B1-1..B1-5, B2-1..B2-4, D-01..D-13, md1-md10 as restated in the D2 and B stage documents. AS:164 "calls M1 setter" is stale.
3. D2-1 sizing owes E1 (capture seam), E3 (workspace instructions and pinned skills as file context) and whether a Continue of a Design Y run regains file access (tooling, not marking).
4. B2 sizing owns B2-4 tests (U11).

Artifacts: this file only.

## Gate 1 record (session m1resize, 2026-12-18)

| Round | Reviewer (fresh) | Result |
|---|---|---|
| Plan r1 | `designer` | Q1 asked; MC-12780 recorded (replies only) |
| Gate 1 r1 | `opus-reviewer` | [REJECT]: S1 (m14 carriers unreachable), S2 (Continue of the boundary pair); E1-E6 |
| Plan r2 | `designer` | S1, S2 (option a), E1-E6 answered |
| Gate 1 r2 | `opus-reviewer` | [EDITORIAL] E-a..E-e; no substantive finding; 34 cites sampled correct |

Editorial points applied or carried: E-a applied in the Summary (tainted-once-settled wording). E-b carried to B2 sizing: under MC-12780 the file-task message is the unmarked user turn at `b - 1`; whether B2 gives it post treatment (B2-2/B2-3) is a B2 sizing question, M1 retrieval is identical. E-c carried to the implementation brief: the contract sentence reads "a source's `text` is the turn's `content` alone; no other field (error, steps, compaction summary, extras) contributes to it"; `SourceTurn` keeps its `conversationId`, `index`, `turnId`, `role` metadata. E-d carried to D2-1: add D-04(v) (removed reply carries `'future'`, re-run reply is `'ctx'`), keep the "open copies marks into `turnMeta`" clause in O5 and a reopen-then-Continue variant in D-04(ii). Full reports: the two Gate 1 files were session scratch; this section is the durable record. No application code was written or run.

## Reconciliation addendum (2026-12-18)

Appended by the spec reconciliation (`SPEC-RECONCILIATION.md` sections 4 and 6); nothing above was deleted, and inline `[R ...]` tags mark the affected lines.

- W1 (all workspace chats excluded) is superseded by MC-12897 item 2: workspace chats recall project-locally by default, with explicit user control over personal context entering a workspace and anything leaving it. The classifier change is ticket stub M1-W (SPEC-RECONCILIATION section 6), not made here; until its prerequisites (a reply-mark producer for workspace runs, CAND-07) are met, workspace chats stay out of automatic recall.
- B1-2's kept SPEC:91 omission is superseded: MC-12842 narrowed it to data tools and MC-12897 item 1 allows eligible personal LTM in tool-capable requests (MC-12897 item 1 records that reading; SPEC-RECONCILIATION QA-1 is a confirm-only note).
- L1 (legacy unmarked chats, accepted residual 3) stays OPEN (CAND-07, QA-2); As a consequence of MC-12897 item 2 (reconciliation reading, not stated in the entry) it now also covers legacy workspace chats. This L1 is not MC-12702's shell/spawn L1. *[Ruled 2026-12-18 by MC-13231 (charter D2): ask once at first enablement; not ingested until the user chooses inclusion; inclusion within the assistant, project and source boundaries]*
- Ask B2's approval is required only for post-file extraction (MC-12897 item 3).
