STATUS: PLAN READY

# #2641 Iris v2 E3b: suggestion cards in Hybrid runs. Stage plan, revision 2

Intended path: `Agents/stages/2641/PLAN.md` in the e3b worktree; this copy is `%TEMP%/risu-e3b/plan-r2.md` and the Orchestrator places it. It replaces revision 1 after Gate 1 round 1 `[REJECT]` (`%TEMP%/risu-e3b/g1-r1.md`).

Base: origin/main 79978f89d. Authority: issue #2641; `Agents/stages/2374/DESIGN.md` rev 6 sections 1-3, 7, 14, 16, 17; MC-14711, MC-14714, MC-14717, MC-15051, MC-14368, MC-14640/MC-15052; **MC-15210** (`Kind: scope cut`: minimal card list, Open chip and `app_open_character` ship here; UI-1 #2647 keeps the side chat, VN theme and visual design). Docs only; the designer writes no code. Labels: **REOPENED** = read in source at 79978f89d; **INHERITED** = taken from the design or the sizing.

## Summary
- Engine as design section 7 items 1-10 and section 3, with revision 1's five source-forced refinements.
- F1: `character-id` resolution moves to new `appdata/appDataOwner.ts`; `irisTarget.ts` stays type-only (T5, T-ID unchanged). F2: `applyHybridCard` defines `isLive` and the full outcome map; `discarded` writes nothing (T13b/T13c).
- F3-F7 handled; four non-blocking improvements adopted; review-keying simpler path not adopted. Q1 resolved by MC-15210 (option A); no open product question.

## Round 1 disposition
| finding | disposition | where in this plan |
|---|---|---|
| F1 `irisTarget.ts` must stay type-only | ADDRESSED. Resolution lives in new `appDataOwner.ts:characterIdLookup(loop)`; `irisTarget.ts` adds the `IrisCharacterLookup` type, a `WeakMap` registry and an optional `ctx` parameter, no import. irisTarget T5 and T-ID unchanged. | Step 5b; Expected files; I11; T18; mutants M-F1a..c |
| F2 live check across awaits; `discarded` unmapped | ADDRESSED. `isLive` = key in `applying` && `!utilityRunLive(conversationId)` && the stored item is still the same pending item, read by the applier in its sync block. Full outcome map; `discarded` and `wrong-character` write nothing. | Step 8b; T13, T13b, T13c; mutants M-F2a..c |
| F3 refused-settle risk text | ADDRESSED. Reworded as an accepted limitation: no notice, the turn and cards are not stored, the model was told they were shown. | Risks R2 |
| F4 assistant copy | ADDRESSED. Hybrid cards pass `persona="plain"`; the stale `[Note]` uses the existing `assistantProposalStale`; the other note lines are already assistant-neutral. No new key. | Step 8c, step 9 |
| F5 `regexText` shared by module and preset | ADDRESSED. The name line is added only for character `customscript` rows with no `comment`; module and preset output unchanged; no existing exact-string row changes. | Step 1; T24; R5 |
| F6 equivalent mutant | ADDRESSED. Reworded as "drop `persisted` from `propose`" (T1 unsaved case kills it). | Mutants |
| F7 duplicate `n`; continue on a capped turn | ADDRESSED. Duplicate `n` reads `newer` (reminder rule); `continueCapped` dropping the turn's cards is an accepted limitation (reminder precedent). | Step 2; T16c; Risks R7 |
| NB1 `stillAllowed` in the sink | ADOPTED. | Step 4; T3b |
| NB2 themePack targeted check | ADOPTED as a required targeted run. | Required tests row TP |
| NB3 load `irisCardNote` only when needed | ADOPTED. | Step 8c; T14b |
| NB4 redact propose texts on app-data runs | ADOPTED (one call through the same redactor). | Step 5c; T23b |
| Simpler path: key the review record by card key | NOT ADOPTED in this revision; considered on merits. Gate 1 marks it advisory and non-blocking and calls the cache plus one-validator re-check coherent. Re-keying changes E4's merged `irisReview.svelte.ts` consumption contract (`takeReviewConfirmation(p)` by object, P7) and the sheet's keying, which widens this PR into E4 and the sheet. The rebuild on every read would still run parse and snapshot, so the CPU cost is the same. Left for the Orchestrator to raise if Gate 1 round 2 finds the cache still carries a defect. | Risks R1 |
| Q1 | RESOLVED by MC-15210 (option A). | Steps 9-10; T26, T27 |

## Requirements and scope
In: steps 1-10. Out: side chat, VN theme, visual card design (UI-1 #2647, MC-15210); create/delete cards (E5); grants (E9); wider writes (E6); scheduled-run notes; any plugin refusal (MC-15052). No new root key, so I9 does not apply.

## Approach and stages (one PR; order = implementation order)
1. **Read names leaf (item 3).** + `src/ts/iris/irisReadNames.ts`: `loreReadName` and `regexReadName` move here, importing only `pickHashRand` (`src/ts/hashRand.ts`) and a local record guard; `irisListProposal.ts` re-exports them. `appDataText.ts`: the character `regex` branch of `partText` calls a character-only variant that adds a leading `name: <regexReadName>` line **only when the row has no non-empty `comment`** (a named row is already addressed by its `comment`, which equals `regexReadName`). Module and preset `regex` reads keep `regexText` unchanged (proposals address characters only). Read text only; nothing persisted.
2. **Persisted member leaf.** + `conversations/irisCards.ts`, importing types, `canonicalJson` and `utf8Length` only (`conversationModel.ts` imports it statically).
   - `IRIS_CARDS_KEY = 'irisCards'`.
   - `readIrisCardShapes(turn)` gives `none | newer | items`. Each item is pending, decided or `unknown` (unknown `tool` or `k`, or a malformed item). **A duplicate `n`, a non-integer `n` or a `v` other than 1 reads `newer` for the whole member** (same rule as `reminderCards.ts:readReminderCards`), so no writer can address an ambiguous `n`. Never throws.
   - `irisCardsMember(items)` numbers `n` 1..k, every item `pending`.
   - `decidedItem(pending, outcome, at)` drops `args`, `fp` and every extra member (MC-15051); `parts` computed from `args`.
   - `irisCardReserve(turn)` = items x `IRIS_CARD_RESERVE_BYTES` (128); `pendingCount(conversation)`.
   - `conversationModel.ts:boundAssistantTurn` and `usedMemory.ts:fitUsedMemory` add `irisCardReserve` beside `reminderCardReserve`.
   - Format: new turn extra `{v:1, items}` (design section 3); older builds carry it as an unknown extra (reminderCards precedent).
3. **Facts and fingerprint.** + `src/ts/iris/irisCardFacts.ts`: `beforeFactsOf(p)` and `fpOf(p)`, `Sha256` from `sha256Core`, types only otherwise. Before facts: a field's `before` and `language`; a list target's `json` and the greeting `snapshot`; the script's `mode`, `lowLevel` and each change's `beforeRow`.
4. **Sink (item 5).** `irisProposalSink.ts`: the type becomes `(proposal, origin?: {tool, args}) => boolean`; the sheet's sink ignores `origin`. `irisclient.ts:propose`, `irisListTools.ts:propose` and `irisScriptTools.ts:proposeScript` pass `{tool, args}`.
   + `src/ts/iris/irisCardSink.ts:createIrisCardSink({limit, storedPending, turnBytesLimit, signal, allowed})` returns `{sink, items()}`. It refuses when: no `origin`; the signal is aborted; **`allowed()` is not true (the run's `stillAllowed(loop)`, NB1)**; `storedPending + items.length >= limit`; or this run's canonical card bytes plus the new item exceed `floor(turnBudget/2)` (text tells the model to suggest less). Stored item: `{state:'pending', tool, target:{k:'character', id: chaId}, args: JSON copy of args minus id, fp}`.
5. **Advertising and admission (items 1, 2, 4, 10).**
   a. `advertisedFor.ts` gains `propose?: boolean`, honoured only when `appData === true && readOnly !== true`; it appends `hybridIrisTools()` with `mcpURL: IRIS_URL` and `app_open_character` (step 10). `irisclient.ts:hybridIrisTools()` is sync, never imports risuaccess, and returns copies of `iris-read-skill` (description carries `irisSkillIndex()`), the five propose tools and the two fallback reads (`iris-read-lorebook-entries`, `iris-read-triggers`). Every "read X first" sentence names only `app_read` parts or those two reads (T25).
   b. **Target and character-id resolution (F1).**
      - `irisTarget.ts` stays type-only. It adds `export type IrisCharacterLookup = (chaId: string) => character | null`, a `WeakMap<ToolLoopState, IrisCharacterLookup>` with `registerIrisCharacterLookup(loop, lookup)`, and `resolveIrisTargetCharacter(target, ctx?: {toolLoop?})`. A `character` target resolves as today. A `character-id` target resolves through the lookup registered on `ctx.toolLoop`; with no lookup it returns null, as today. No import is added.
      - + `src/ts/process/mcp/appdata/appDataOwner.ts:characterIdLookup(loop)`: reads `DBState.db.characters` at call time, finds the slot whose `chaId` matches, and returns it only when `appDataAdmit.ts:admitItem(slot, slots, scopeOf(loop))` is non-null (listable: character, not a group, not trashed, sole holder; and in scope) and the slot has no non-empty string `coldstorage` (the test `loadAdmitted` uses). It also exports `appDataRedactorFor(owner)` (`buildRedactor(DBState.db, owner)`) for 5c. It is loaded only by dynamic import (I7).
      - The seven handler call sites (`irisclient.ts` x3, `irisListTools.ts` x2, `irisScriptTools.ts` x2) pass their `ctx` to `resolveIrisTargetCharacter`.
      - Only app-data loops ever register a lookup (5c), so a `character-id` target on any other loop still resolves to null: irisTarget T-ID and T5 stay unchanged and green.
   c. **`IrisClient.callTool` on an app-data loop** (`isAppDataRun(loop)`):
      1. `await import('./appdata/appDataOwner')`;
      2. then refuse unless `interceptorsSuppressed(loop.signal) && stillAllowed(loop)` and the name is in the Hybrid set (so `risu-get-*` and `iris-read-creator-notes` are refused, T22);
      3. call `appDataRun.ts:currentTargetOf(loop)` once: it runs the `initialTargetHeld` latch (which clears a dropped initial registration) and returns `irisTargetOf`. The handlers' existing `irisTargetOf(ctx)` then reads the current target, so no handler gains a target parameter;
      4. register `characterIdLookup(loop)` once per loop;
      5. dispatch. The two fallback reads refuse `isRestrictedCharacter` and their text, **and on app-data loops the propose success/refusal text too (NB4)**, pass through `appDataRedactorFor(owner)`.
   d. `toolCapability.ts`: no change (all eight names and `app_open_character` have rows, P6).
6. **Run wiring.** `utilityConversation.svelte.ts:runSendWith` sets `const propose = appDataInput !== null && persisted`, read once before the scope is built. It passes `propose` to `buildTurnScope`. In the same synchronous step as `applyTurnScope` and `registerAppDataRun`, only when `propose`, it creates and registers the card sink with `limit = readIrisCardLimit(db)`, `storedPending`, `allowed: () => stillAllowed(toolLoop)`. `persistSettled` writes `stored[IRIS_CARDS_KEY] = irisCardsMember(sink.items())` beside the reminder member.
7. **Outcome writer (item 6).** `conversationStore.ts:writeIrisCardOutcome(conversationId, turnId, n, decided, expected)` is the twin of `writeReminderCardOutcome`. Refusals: absent, read-only, no-turn, newer, no-card, not-pending, and **not the expected item** (`canonicalJson` of the stored pending item differs from `expected`). It works on a JSON copy of the member: only item n is replaced, every other item, unknown ones included, carried unchanged in content. It assigns through `assign` (copy-on-write; existing dirty path) and requests no save. `irisApply.ts:prepareFieldChanges` gains the `IRIS_PROPOSAL_FIELDS` path re-check (S11 second line; T5b).
8. **Live reader, apply, notes (items 7, 8, section 3).** All load by dynamic import (I7).
   a. + `irisCardLive.ts:readIrisCard(conversationId, turnId, n)` gives `unknown | unusable | not-resident | changed | live`. As revision 1: dispatch by `tool` first; `live` runs the tool's parse and snapshot against the resolved sole holder and requires `fpOf(fresh) === item.fp`; a stored `id` is deleted before parse; a cache hit is served only when a fresh parse and snapshot still gives the stored `fp` (mismatch reads `changed` and evicts); key `conversationId|turnId|n|canonicalJson(item)` with a `WeakMap` item→key; only `live` is cached; evicted on decide, on delete (both delete paths) and when the open conversation changes.
   b. + `irisCardApply.ts:applyHybridCard(conversationId, turnId, n, deps?)` and `discardHybridCard`. `deps` passes through to `applyIrisProposal` (test seam, same shape as `IrisApplyDeps`).
      - Synchronous entry: refuse (no-op) when the key is in `applying`, when `utilityRunLive(conversationId)`, or when the item is not pending. Target classification: the selected sole holder proceeds; one non-group, non-trashed holder (resident or stub) that is not selected gives `not-open` and the card stays pending (MC-14711); anything else settles `unusable`. Then `expected = canonicalJson(item)` and the key joins `applying`.
      - **`isLive = () => applying.has(key) && !utilityRunLive(conversationId) && storedPendingItemEquals(conversationId, turnId, n, expected)`**. `applyIrisProposal` reads it in its synchronous block after `loadService`/`whenReady` and before the first write (P12), so a run started during those awaits stops the write.
      - **Outcome map:** `applied` → decided `applied`; `partial` → `partial`; `stale` → `stale`; `failed`, or a throw from the import → `failed` (sheet precedent `settledCard`, P13); **`wrong-character` → nothing written, still pending, shown as `not-open`; `discarded` → nothing written, still pending (the card stays as it was, `args` and `fp` kept, no `[Note]`)**.
      - A decided outcome is written through `writeIrisCardOutcome(..., expected)`, then one save is requested. `applying` is cleared in `finally`.
      - Write order: character first (Studio History marks), conversation second. A crash between them leaves a pending card whose `fp` no longer matches, so it reads `changed` (safe).
      - Discard writes `discarded`, `stale` (from `changed`) or `unusable`; it is a no-op while that card's key is in `applying` (reminder precedent).
   c. + `conversations/irisCardNote.ts:irisCardNotes(...)`, the same shape as `reminderNote.ts:reminderNotes` (`byTurn`, `afterSummary`, at most 3 lines). Lines are `[Note] ...` with `noteApplied`, `noteDiscarded`, **`assistantProposalStale`** (F4), `proposalPartial`, `proposalFailed`; the name is read live from the target and passed through `noteName`; labels from `parts` via `irisProposal.ts:labelOf`, exported as `irisFieldLabel`. `runSendWith` loads the module **only when some prior turn holds an `irisCards` member (NB3)**, once before `assemble`; `assemble` merges its lines after the same turn's reminder lines in the map `promptTurnsAfter` consumes. Summary requests never carry them (`priorShown`).
9. **Minimal card list (MC-15210).** + `src/lib/Utility/IrisTurnCards.svelte`, mounted in `UtilityScreen.svelte` beside `ReminderCard`, under the same saved, non-streaming condition. A `live` card renders the existing `IrisProposalCard` with **`persona="plain"`** (title `assistantProposalTitle`, F4) through an `IrisCard` adapter, keyed `{#each ... (live)}`, so E4's tick, escaped text and Show more come with it; proposed text is never rendered as markup (I10). Every other state is one text line with its actions; `not-open` and `not-resident` get the Open chip, which calls `changeChar` only on tap (MC-13892). Manager help text and the Iris limits hint widen (MC-14717). New `data-part` literals: `utility-iris-cards`, `utility-iris-card-state`, `utility-iris-card-open`, `utility-iris-card-discard`; no `areaParts.ts` registration (P9, confirmed by Gate 1). Colors `textcolor2`, `borderc`, `darkbg`, `darkbutton`.
10. **`app_open_character`.** `advertisedFor` adds it exactly with the propose set (MC-15210).

## Expected files
Edited: `src/ts/process/utility/advertisedFor.ts`, `src/ts/process/mcp/irisclient.ts`, `src/ts/iris/irisListTools.ts`, `src/ts/iris/irisScriptTools.ts`, `src/ts/iris/irisProposalSink.ts`, `src/ts/iris/irisProposal.ts` (export label), `src/ts/iris/irisListProposal.ts` (re-export), `src/ts/iris/irisApply.ts`, `src/ts/iris/irisTarget.ts` (type, registry, optional `ctx`; no import), `src/ts/process/mcp/appdata/appDataRun.ts` (`currentTargetOf`), `src/ts/process/mcp/appdata/appDataText.ts`, `src/ts/process/utility/utilityConversation.svelte.ts`, `conversations/conversationModel.ts`, `conversations/usedMemory.ts`, `conversations/conversationStore.ts`, `src/lang/*` (8), `src/lib/Utility/UtilityScreen.svelte`.

New (+): `src/ts/iris/irisReadNames.ts`, `src/ts/iris/irisCardFacts.ts`, `src/ts/iris/irisCardSink.ts`, `src/ts/process/mcp/appdata/appDataOwner.ts`, `conversations/irisCards.ts`, `conversations/irisCardNote.ts`, `src/ts/iris/irisCardLive.ts`, `src/ts/iris/irisCardApply.ts`, `src/lib/Utility/IrisTurnCards.svelte`, plus tests.

Unchanged by design: `toolCapability.ts`, `turnScope.ts`, `src/ts/iris/tests/irisTarget.test.ts` (T5 and T-ID must stay green unedited), `areaParts.ts`, `src/styles.css`, `irisReview.svelte.ts`.

Serialize-on-merge (section 16): `runSendWith` with H-P3, E2b, E9; `conversationStore.ts` with E2b, E9; `src/lang/*` with every stage.

## Invariants and compatibility
- **I1:** the only character write is `applyHybridCard` from a tap.
- **I2:** no capability row added. **I3:** propose only when `appData && !readOnly && persisted`. **I4:** no plugin refusal.
- **I5:** `irisCards` is `v:1`; a newer, unknown or duplicate-`n` member is read-only and carried byte-equal; unknown items survive sibling writes.
- **I6:** applies through Studio History; conversation writes through `assign`.
- **I7:** `irisCards.ts`, `irisCardFacts.ts`, `irisCardSink.ts`, `irisReadNames.ts` are Node-loadable leaves (`utilityConversationNodeLoad.test.ts` stays green); `appDataOwner`, live, apply and note load dynamically.
- **I8:** all 8 locales. **I9:** n/a. **I10:** escaped text only.
- **I11 (F1):** `irisTarget.ts` imports types only; a `character-id` target resolves only on a loop with a registered lookup, and only app-data loops register one.
- **I12 (F2):** no non-user cause decides a card: a run going live, a peer replacing the item, or a wrong character leaves it pending with `args` and `fp`.
- **MC-14714:** no advertised tool on any run shape has `internal:risuai` (T17).
- **MC-350:** a build without E3b keeps the member as an unknown turn extra. `.rtb` and store2 frames carry it (T16b). `.bin`: no change to which roots export.

## Acceptance scenarios
- **A1:** an opted-in, saved, foreground run proposes; a card is stored pending.
- **A2:** revocation (before or during the propose), a dropped target or a bad target refuses the proposal.
- **A3:** a stored card reads in the correct state after reload, edit, trash or stub.
- **A4:** Apply follows MC-14711, the tick and double-tap rules, and never writes once a run has started (F2).
- **A5:** a decided item keeps labels and outcome only; the next request carries its `[Note]` in assistant-neutral wording.
- **A6:** limits: count and half budget. **A7:** MC-14714 over every shape. **A8:** fallback reads and propose texts are redacted on app-data loops; fallback reads refuse private characters.
- **A9:** UI states, the plain persona and the chip.

## Required tests
Pre-fix base 79978f89d for every R row. "DESIGNED, NOT DEMONSTRATED" = the base failure is a claim until a coder runs it there. "mutant-only" = new module with no base behaviour; the named mutant is the evidence.

| id | scenario | class | pre-fix base and expected failure | fixture / file |
|---|---|---|---|---|
| T1 | opted-in saved run advertises the 8 Iris tools and `app_open_character`; unsaved, opted-out, readOnly, sub and plugin runs do not | R | DESIGNED, NOT DEMONSTRATED: the opted-in set lacks `iris-propose-character-edit` | `hybridAppDataRun.svelte.test.ts`; `advertisedForAppData.test.ts` |
| T2 | propose stores `{tool,target,args,fp}`, no `id` in args; field unchanged | R | as T1 (no Hybrid sink, item absent) | real character, same harness |
| T3 | switch off before the call: propose refused, sink not called | R | DESIGNED, NOT DEMONSTRATED: base `IrisClient.callTool` on a `registerAppDataRun(allowed:()=>false)` loop with a sink spy calls the spy | `irisClient.test.ts` |
| T3b | sink called after `allowed` turns false: refused, nothing stored | R | mutant-only | `irisCardSink.test.ts` |
| T4 | `targetHeld` false, no read between: refused | R | DESIGNED, NOT DEMONSTRATED: base reads `irisTargetOf` directly; spy called | `irisClient.test.ts` |
| T5 | stored args with `lowLevelAccess` or an op outside the set: `unusable`, Apply refused | R | mutant-only | member through store2 codec frames as `reminderCardsCompat.test.ts` builds them (MC-329); `irisCardLive.test.ts` |
| T5b | forged field change with a path outside `IRIS_PROPOSAL_FIELDS`: `failed`, field unchanged | R | DESIGNED, NOT DEMONSTRATED: base writes `change.path` (forged `before` equals live) | `irisApply.svelte.test.ts` |
| T6 | stored item with extra `addedHosts:[]` and a link in args: warning shows | R | mutant-only | as T5 |
| T7 | live edit: `changed` after reload, and on a cached hit with no reload; Apply refused | R | mutant-only | store2 round trip |
| T8 | resident but not selected: `not-open`, pending; after selecting, Apply succeeds | R | mutant-only | `irisCardApply.svelte.test.ts` |
| T9 | stub after reload: `not-resident` with chip; Apply gives `not-open`; after open, applies | R | mutant-only | `src/ts/process/tests/coldStubFixture.ts` |
| T10 | script card: tick on the cached object applies; no tick is refused; after reload, refused | R | mutant-only | script fixture |
| T11 | limit 3 with 3 pending earlier: 4th refused | R | mutant-only | `irisCardSink.test.ts` |
| T12 | 256 KiB: 150 KiB item refused; 16 KiB: 4 KiB item stored; decided ≤ pending + reserve per tool's minimal args | R | mutant-only | same; `conversationModel` bound |
| T13 | Apply while `utilityRunLive` is refused; a double tap writes once | R | mutant-only | `irisCardApply.svelte.test.ts` |
| T13b | (F2) Apply with no run live; a run starts while the injected `loadService().whenReady` is pending: character unchanged, item still pending with `args` and `fp`, no `[Note]`, `applying` cleared | R | mutant-only | `deps` seam with a deferred `whenReady`; `startUtilityRun(conversationId)` during the wait |
| T13c | (F2) the turn's member is replaced by a peer (different item at n) during the same await: nothing written to the character or the new item | R | mutant-only | same seam; replace the conversation through the store |
| T14 | decided keeps `parts`/`outcome`, drops `args`/`fp`/extras; next request carries its `[Note]` after the turn's reminder line | R | mutant-only | `hybridAppDataRun` request capture |
| T14b | a send whose prior turns hold no `irisCards` does not load `irisCardNote` | C | guard for NB3; mutant-only in effect | `vi.mock` factory spy on the module |
| T15 | a card made in English reads with Korean labels after a language switch | C | new behaviour, guard | locale switch |
| T16 | unknown-tool item carried byte-equal through a sibling outcome write | R | mutant-only | hand-built item |
| T16b | `irisCards` member (pending, decided, newer) survives store2 frames | C | passes on base too (extras ride turns) | `irisCardsCompat.test.ts`, codec as R-T47 |
| T16c | (F7) a member with two items sharing `n` reads `newer`; `writeIrisCardOutcome` refuses; bytes unchanged | R | mutant-only | hand-built member |
| T17 | MC-14714 table over utility/hybrid × workspace/none × appData × propose × readOnly × plugin; a forged `risu-set-*` call is refused | C | passes before and after | extend the fake risuaccess in `pureToolsRun.svelte.test.ts`, `subRun.svelte.test.ts` |
| T18 | (F1) on an app-data loop: a valid in-scope `character-id` target proposes; trashed, twin, cold-stub and listable-but-out-of-`scopeOf` targets are refused | R | DESIGNED, NOT DEMONSTRATED: base refuses every `character-id`, so the valid case fails | `irisClient.test.ts` with `registerAppDataRun` |
| T-ID, T5 (irisTarget) | non-app-data `character-id` refused; `irisTarget.ts` type-only | C | pass before and after, unedited | existing `irisTarget.test.ts` |
| T19 | two script cards: apply 1, tick and apply 2 with no reload; background card keeps its tick | R | mutant-only | two script proposals |
| T20 | rename via card 1: card 2 stays `live`; stored `id:<old>` reads `live` | R | mutant-only | two field cards |
| T21 | target trashed after propose: `unusable`, Discard only | R | mutant-only | - |
| T22 | app-data loop: `IrisClient` refuses `risu-get-*` and `iris-read-creator-notes` | R | DESIGNED, NOT DEMONSTRATED: base reaches `RisuAccessClient` (vi.mock spy called) | `irisClient.test.ts` |
| T23 | `iris-read-lorebook-entries` on an app-data loop redacts a configured key; private character refused | R | DESIGNED, NOT DEMONSTRATED: base returns raw text | same; secret as `appDataRedact.test.ts` |
| T23b | (NB4) a list propose refusal naming a row whose name holds a configured key is redacted on an app-data loop; the same call on a sheet loop is unchanged | R | DESIGNED, NOT DEMONSTRATED: base returns the raw name in "entry N is named ..." | same |
| T24 | (F5) `app_read` of an unnamed character regex row carries `name: Unnamed <hash>` equal to `regexReadName`; a propose with that name snapshots; a named row and module/preset regex reads are byte-equal to base | R (+C for the unchanged reads) | DESIGNED, NOT DEMONSTRATED: base has no name line; the unchanged-read assertions pass before and after | `appDataText.test.ts` (existing line-42 expectation unedited) |
| T25 | every tool name in a Hybrid description is advertised | R | mutant-only | `advertisedForAppData.test.ts` |
| T26 | `IrisTurnCards`: states; plain persona title; chip calls `changeChar` only on click; live card keyed by object; proposed `<img onerror>` text creates no element | R / C | mutant-only / C for I10 (passes; `IrisProposalCard` escapes) | `// @vitest-environment jsdom`; `IrisTurnCards.svelte.test.ts` |
| T27 | `app_open_character` advertised exactly with propose | R | mutant-only | `advertisedForAppData.test.ts` |
| TP | (NB2) targeted run of `src/ts/themePack` (`stateAttributes`, `overlayVocabulary`, escape census) with the new component | C | passes before; must pass after | existing |
| D1 | is a stored item read twice through `DBState.db` `===`? (section 3 [U]) | D | records only; the content key does not depend on it | unit, no repo writes |
| L | `localeParity` | C | passes after the translator | existing |

## Mutants to kill
Design list, each with its killing row: honour propose under readOnly (T1); drop `stillAllowed` in `IrisClient` (T3); read `irisTargetOf` without the latch (T4); snapshot without parse (T5); spread stored members (T6); skip `fp` (T7); serve a hit without the re-check (T7); `not-open` settles refused (T8); require residency for `not-open` (T9); cache `not-resident` (T9); confirmation by coordinates (T10); count this run only (T11); drop the size check or let the cap reach 0 (T12); drop the entry `utilityRunLive` check (T13); keep `args` on decided (T14); drop unknown items (T16); add a risuaccess write tool (T17); accept a trashed holder (T18); key the cache by object or rebuild all items (T19); keep `id` in args (T20); show gone as `changed` (T21).

Added in revision 1: drop the path re-check (T5b); serve `risu-get-*` on an app-data loop (T22); unredacted fallback read (T23); omit or misname the regex name line (T24); reuse the sheet descriptions (T25); replace the reminder note line instead of merging (T14); `irisCardReserve` returns 0 (T12); chip opens without a tap (T26); **drop `persisted` from `propose` (T1 unsaved case; F6 rewording)**.

Added in revision 2:
- **M-F1a** the lookup ignores `scopeOf` (T18 out-of-scope case).
- **M-F1b** the lookup accepts a cold stub (T18 cold case).
- **M-F1c** register the lookup on every loop, not only app-data loops (irisTarget T-ID fails).
- **M-F2a** `isLive` checks only `applying` (`utilityRunLive` read only at entry) (T13b).
- **M-F2b** map `discarded` to a decided `discarded` (T13b: item no longer pending).
- **M-F2c** drop the stored-item check from `isLive` (T13c).
- **M-F7** `readIrisCardShapes` accepts a duplicate `n` (T16c).
- **M-NB1** the sink ignores `allowed` (T3b).
- **M-NB3** load `irisCardNote` on every send (T14b).
- **M-NB4** propose text skips the redactor on app-data loops (T23b).
- **M-F4** `persona` left at the default (T26 title assertion).
- **M-F5** add the name line to every regex row (T24 named-row and module/preset byte-equal assertions).

## Risks and trade-offs
- **R1** The hit re-check re-runs parse and snapshot on each read: CPU per card render, not per frame. Accepted to keep one validator. The review-keying simpler path would remove the cache but cost an E4 and sheet re-key; not adopted (disposition table).
- **R2 (F3, accepted limitation)** If `settleAssistantTurn` refuses in `persistSettled`, the turn and its cards are not stored and no notice is set at that point; the model was already told the suggestion was shown. Rare: the entry guard counts chunk refs against `ENTRY_MAX_BYTES`, so cards barely change its likelihood.
- **R3** `[Note]` text is in the UI language (sheet wording, INHERITED), unlike the English reminder notes.
- **R4** The Open chip may take the user off the Utility screen; the cards persist.
- **R5 (F5)** E1 read output changes only for unnamed character regex rows; no existing exact-string row changes.
- **R6** Scheduled runs do not carry Iris notes; the next foreground request does.
- **R7 (F7, accepted limitation, reminder precedent)** `continueCapped` replaces the capped assistant turn, so its `irisCards` (pending and decided) go with it, as reminder cards already do.
- **R8** `failed` (including an import throw) decides the card like the sheet does, dropping `args`. On Android the chunk is local, so an import throw is rare.

## Premises
- **P1-P10 REOPENED in revision 1, confirmed by Gate 1** (plugin runs tool-free; registration order; `app_read` indices and names; note join; unchecked `change.path`; capability rows; E4 review exports; store additions; Utility parts are screen `other`; sink signature).
- **P11 REOPENED:** `irisTarget.ts` imports types only, enforced by `irisTarget.test.ts` "T5 the target module imports types only"; T-ID expects `character-id` refused on a loop with no app-data registration. `resolveIrisTargetCharacter` has seven call sites (`irisclient.ts` 3, `irisListTools.ts` 2, `irisScriptTools.ts` 2), each with `ctx` in hand.
- **P12 REOPENED:** `irisApply.ts:applyIrisProposal` awaits `deps.loadService()` and `service.whenReady(owner)`, then reads `isLive()` in its synchronous block and returns `{kind:'discarded'}` when false; `wrong-character` follows from `cardTargetIsOpenAndSole`.
- **P13 REOPENED:** `irisSession.svelte.ts:settledCard` maps `null`/`failed` to refused with `proposalFailed`, `discarded` to no settle, and stale by persona (`assistantProposalStale` exists in `en.ts`).
- **P14 REOPENED:** `appDataText.ts:regexText` serves character, module and preset regex reads; every existing regex fixture in `src/ts/process/mcp/appdata/tests` has a non-empty `comment`; `regexReadName` returns `comment` when non-empty.
- **P15 REOPENED:** `reminderCards.ts:readReminderCards` reads a duplicate `n` as `newer`.
- **P16 REOPENED:** `conversationStore.ts:continueCapped` keeps `turns.slice(0, -2)` plus a plain user turn, dropping the capped turn's extras.
- **P17 REOPENED:** `IrisProposalCard.svelte` takes `persona` (default `"iris"`) and titles with `assistantProposalTitle` for `"plain"`.
- **P18 REOPENED:** `appDataAdmit.ts:listable` = character, not group, not trashed, sole chaId holder; `admitItem` adds the scope check; `appDataRun.ts:scopeOf` and `appDataRun.ts` import no DB value; `loadAdmitted` treats a non-empty string `coldstorage` as a stub; `utilityRuns.svelte.ts` exports `utilityRunLive` and `startUtilityRun`.
- **INHERITED:** the format and read states (section 3); the half-budget cap; `readIrisCardLimit`; the sheet note wording; `.rtb` carrying turn extras; the T10 "no tick is refused" rule.

## Open items
- **Q1 RESOLVED** by MC-15210 (option A). No open product question.
- **Keys** (in `language.iris` unless noted; draft English follows `ui-copy.md`, checked at Gate 2): `hybridCardOpenToApply` "Open this character to apply the suggestion."; `hybridCardOpen` "Open"; `hybridCardChanged` "Changed since it was suggested"; `hybridCardUnusable` "This suggestion can no longer be applied"; `hybridCardNotResident` "Open the character to see this suggestion"; `hybridCardNewer` "This suggestion needs a newer version of the app". Reworded: `assistantReadsAppDataHelp` (adds "It can also suggest changes to the open character, which you apply yourself.") and top-level `settingsShellInputIrisLimitsHint` (the limit also counts an assistant chat's waiting suggestions). The translator writes the 7 locales (MC-058). If list and script `parts` labels lack title keys, the coder adds one or two and says so.
- **Artifacts:** this file; revision 1 artifacts unchanged (`%TEMP%/risu-e3b/issue.txt`, `ui1.json`, `diff1.txt`). No repository writes.
