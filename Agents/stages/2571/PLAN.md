STATUS: PLAN READY

## Summary
r4 of `Agents/stages/2571/PLAN.md` for #2571 (Tier 2; critical: dirty dependencies, persisted read/write/GC), revised under adv2 (PROCEED-WITH-CHANGES, B1-B4) after g1-r3 [REJECT] (F1, E1-E4); MC-14665..14674 and the MC-14672 addendum bind. r3 amendments are folded in.
Mechanism kept: read every peer page plus changed units, advance `previous`, decide per id with a digest proof that mine is unchanged.
New: the list is built by walking T (MC-14674) under a stated fixpoint (C1-C4); a page re-emit check parks writer-parameter drift; held items compare by canonical entry; delete-all and delete-oldest honour only what was confirmed; an outside-db inventory. No format change, migration, new string or open product question. All tests DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
- Take a peer add, remove, append or record change for an id this page did not change (MC-14665). Park `conversations` for: both changed (14666), delete vs edit (14667), a held item T does not name identically (14668), a busy id on any row (14671), a tombstoned peer-add (14672), a repeated or unreadable peer entry (14670), page drift (B3), no host seam.
- Order (MC-14674, amends 14668's wording): T's order for every id T holds; a mine-only id stays after its predecessor in M.
- After a take the open view reloads (14669; busy parks, so the busy skip never applies). After a drop the view closes and the id is tombstoned (14672).
- Consent (14672 addendum): delete-all deletes only counted ids; delete-oldest only doomed conversations unchanged since its prompt; a confirmed single delete deletes X as it is now.
- A park ends only when the person answers Reload or Save mine (`saveLoop.ts:1178-1203`): 14671's "until idle" means "until answered, as today".
- Out: deferred parts of 14666/14667/14670/14671/14673 (scope cuts, follow-ups by lane A); `.bin`/`.rtb` (MC-175/223); format (MC-350). D0 L-l narrowed, not ended. Merge before S4b.

## Approach and stages
### Terms
B: `old.units` holds `uc:<id>`; B-keys are it and `uct:<id>:k`. T: peer entries in page and entry order. M: `normalizeConversations(db)`. Touched: T lacks the id or its keys differ from the B-keys. P: `{...DEFAULT_CONVERSATION_PARAMS, ...input.conversationParams}`; `PrepareInput.conversationParams?` is tests-only like `fresh`, never set by `index.ts:282-285`.

### Prepare (new `fastForward/conversationMerge.ts`, called where `prepare.ts:1087-1091` parks; skipped when page keys are equal)
1. No `host.conversations`: park. Repeated id in T: park.
2. Re-emit check (B3, C4): normalize each T entry to `{id, record, chunks}`, regroup with `groupConversationPages(entries, P.pageEntries, P.pageCapBytes)`; park unless page count and each `canonicalJson({v:1, conversations})` equal T's page bodies. That is what `emitConversations` writes (`conversations.ts:269-274`), so a page version or entry field this build does not write parks too.
3. Held items (C3): untouched iff T holds the id and `canonicalJson(item.entry) === canonicalJson(T entry)` (emit writes `item.entry` verbatim, `conversations.ts:246`; `storedEntryOf` copies Refs, `assemble.ts:256-259`). Else park, including a held X whose readable twin T touched.
4. Readable and absent items (`busy`, `tombstoned` read in the same synchronous task, I3):

| B | T | M | Result |
|---|---|---|---|
| has | untouched | readable or absent | keep mine (absent = local delete) |
| has | changed | readable, digest-equal, not busy | take; guard changed identities |
| has | changed | differs, busy or absent | park |
| has | removed | readable, digest-equal, not busy | drop; guard all B identities |
| has | removed | differs or busy | park |
| has | removed | absent | no-op |
| none | added | absent, not tombstoned, not busy | append (take) |
| none | added | present, tombstoned or busy | park |
| none | none | readable | mine-only |
| has, touched | any | a B unit has no digest | park |

Digest-equal: mine re-encoded with the writer's body helpers at `P.chunkCapBytes` equals old's digests.

5. Order (MC-14674, adv2 construction):
   - R = T's ids in order minus local deletes (B has, T untouched, M absent). Peer-removed ids are not in T.
   - Content: taken/appended assembled from T; untouched = M's live object (readable or held), same reference.
   - `anchor(m)` for mine-only m = nearest earlier M item whose id is in R, walking back past dropped, locally deleted and mine-only ids (removed-predecessor rule).
   - m sits directly after its anchor; mine-only ids sharing an anchor keep M order and precede the next R id, even one the peer inserted after the same anchor (tie rule). No anchor: head, before R[0].
   - Build: head group, then per r in R: r, its group. Not `mergeChatList` (`units.ts:138-194` places before the successor: [A,N,M] where 14674 gives [A,M,N]).
   - O1: no mine-only id, local delete or own change gives exactly T. O2: no writer reorders the list (SIZING), so committed ids keep relative order.
6. `conversationsStep`: `apply` assigns one new array (kept objects by reference, never `structuredClone`d; taken/appended fresh); undo as `fieldStep`. `verify`: length, id order equals the build, kept items `===` their M object, JSON of each taken and appended index. `after`: each id in its own try/catch, all `dropped(id)` first, then `taken(id)`.
7. Guard B: each `uct:<id>:k` whose key differs from or is absent in `next` (shrink), a changed `uc:<id>`, every B identity of a dropped id.

### Fixpoint (adv2; enforcement)
With no own change since `old`, the next plan is `unchanged` (`scoped.ts:1001`, `saveLoop.ts:2193`) when: C1 taken units and every `ucp:i` carry digests in `next` (read fetches all pages and changed units; advance registers `ucp:i` with its body); C2 a taken id re-encodes to T's bytes (I2; cap drift hits guard B `ff-revert`); C3 canonical-entry rule, else park; C4 re-emit check, else park.

### Read (`read.ts`)
When page keys differ: load and `checkUnit` every page; fetch each first-holder record or chunk key except (a) equal to old's `uc:`/`uct:` key, (b) old holds `uck:<key>`. Park mapping `:161-175`.

### advancePrevious
Remove the throw (`:99-101`). Same keys: blanket copy. Changed keys, mirroring `previousOfTree.ts:285-296`: register `ucp:i` with its body; skip a repeated id and a record neither unchanged under `uc:` nor in source; else register `uc:`/`uct:`. Carry each old `uck:<key>` a peer page still names (accepted deviation); drop the rest (GC marks from manifests).

### Host
- `prepare.ts:55-80`: `conversations?: ConversationFastForwardHost` (`busy`, `tombstoned`, `taken`, `dropped`).
- `conversationStore.ts`: export `tombstoneConversation(id)`.
- `utilityConversation.svelte.ts`: `conversationBusyHere(id)` copies `busyOn`; `forgetConversationDeletedElsewhere(id)`: tombstone, then `abortConversationRuns`, then `clearOpenConversation()` if open.
- New `fastForward/conversationHost.ts`: `conversationHostOf(load)` maps the four (`taken` to `reloadOpenConversation`); a rejected load gives undefined. `index.ts` `loadRealHost` sets `conversations` after `Promise.all` (accepted deviation).

### Consent across an await (B2)
- Delete-all (`utilityConversation.svelte.ts:2789-2805`): capture `ids` from `targets` before the confirm; after Yes abort and clear for those ids only and call `deleteAllConversations(ids)`. `conversationStore.ts:578-587` gains optional `only`: when given, only readable conversations in it are tombstoned and removed.
- Delete-oldest (`:1269-1270` type, `:1407` default, `:1459-1498` prompt, `:1763-1764` apply): `GoSend.deleteIds` becomes `deleteSeen: Conversation[]`, the candidates shown at the prompt; apply calls `deleteOldest` with the ids whose `getSavedConversation(id) === seen`. A take or write gives a new object (copy on write; Svelte `proxy()` returns an existing proxy as is, `svelte/src/internal/client/proxy.js:40-48`; `DBState = $state(...)`, `stores.svelte.ts:126`), so a mismatch only skips; a skipped id falls to the next send's ask. `deleteOldest` (`:589-601`) unchanged.
- Single delete (`:2774-2787`): unchanged, deletes by id (H7).

## Expected files (three Sonnet slices in series; disjoint exact grants; no locale files)
Under `src/ts/`.
- **Slice 1** (read side; advance still throws; read-side park reasons may move to `structure`, updated here): `storage/store2/codec/conversations.ts` (body helpers), `storage/store2/codec/assemble.ts` (`assembleConversationEntry`), `storage/store2/fastForward/read.ts`, `storage/tests/store2/ffRead.test.ts`. Run: ffRead, conversationCodec, conversationGc.
- **Slice 2** (core; real host lacks `conversations`, so parks): `storage/store2/fastForward/advancePrevious.ts`, `storage/store2/fastForward/prepare.ts`, new `storage/store2/fastForward/conversationMerge.ts`, `storage/tests/store2/conversationGc.test.ts`, `storage/tests/store2/ffFixtures.ts` (`testHost` spies, busy/tombstoned sets), new `storage/tests/store2/conversationFastForward.test.ts`, new `storage/tests/store2/conversationAdvanceDifferential.test.ts`. Run: those, ffRead, `ff*` suites.
- **Slice 3** (host, consent, loop): `process/utility/conversations/conversationStore.ts`, `process/utility/utilityConversation.svelte.ts`, `process/utility/tests/conversationStore.svelte.test.ts` (only `'tombstoneConversation'` added to the T13 list, E1), new `storage/store2/fastForward/conversationHost.ts`, `storage/store2/fastForward/index.ts`, new `process/utility/tests/peerConversationDrop.svelte.test.ts`, new `storage/tests/store2/conversationHost.test.ts`, new `storage/tests/store2/conversationFastForwardLoop.test.ts`. Run: those, conversationPipeline, hybridSend, utilityConversation, compaction, tokenCap, utilityRunActivity, `pnpm check`.

## Invariants and compatibility
- I1. After advance, `uc`/`uct`/`ucp` identity, key and digest equal `previousOfTree` over the full peer tree, except (i) an unchanged key keeps old's record (missing digest stays missing); (ii) any record or chunk identity whose key old holds as `uck:` (record: no `uc:`/`uct:`; chunk: `uct:` without digest); (iii) named `uck:` carried, others dropped. No identity of a removed id remains.
- I2 taken id re-encodes to peer bytes. I3 a park writes nothing; prepare, apply, `after` run in one synchronous task (`index.ts:278-405`; only await `:298` re-prepares). I4 held kept only when T names its canonical entry. I5 dropped id tombstoned before any other effect. I6 no format, key, manifest, `.bin`, `.rtb` change. I7 fixpoint C1-C4 (O1). I8 no delete removes an id not shown or counted at its confirm.

## Outside-db state inventory (B4)
| State | Owner | Take interaction | Rule | Test |
|---|---|---|---|---|
| Tombstones | `conversationStore.ts` set | dropped id; add of tombstoned id | tombstone first; add parks | H1, G10, G15 |
| Open view | `utilityConversation.svelte.ts` | taken/dropped open id | reload; clear on drop | R7, H2 |
| Runs/preparing | `busyOn` (`scheduleIntake.ts`), `utilityRuns` | any row on a busy id | park | G9, G14, H4 |
| Held placeholders | db items, boot placeholder keys, encoder `uck:` | T names/changes/removes held id | canonical entry or park; carry named `uck:` | G3a-d, G16, R10, R13 |
| Delete confirms | `utilityConversation.svelte.ts` | take during dialog | counted ids; unchanged objects; single by id | H5-H7 |
| Guard B | `createFastForward`, `guard.ts` | arms taken/dropped identities; 5 min, pinned in a park | revert parks `ff-revert` | R3, R4, R11 |
| Park state | `saveLoop.ts` | blocks takes until answered | unchanged | G7/G8 |
| Writer params | `conversations.ts` constants; tests-only overrides (store, encoder, prepare) | drift across builds | re-emit check parks; cap drift hits guard B | G13 |
| GC | `gc/mark.ts` (from manifests) | `next` names only T identities and named `uck:` | commit CAS on current T | R6 |
| Byte memos | `conversationStore.ts` WeakMaps | taken objects new | kept identity | R1 |
| Host load | `index.ts` `realHost`, `conversationHostOf` | load failure | parks conversation changes for page lifetime | H3, G11 |

## Acceptance scenarios
A1 peer appends to A, mine unchanged: ready, kept references, next plan `unchanged`. A2 T order, mine-only after anchor. A3 peer removes B: dropped, guarded. A4 mine changed B, peer A: A taken, B written. A5 every park row parks. A6 read fetches all pages and changed units, never `uck:`-held keys. A7 loop applies, no commit follows, closure complete. A8 hooks only for taken/dropped ids, isolated. A9 dropped open id clears view; send does not re-create. A10 untouched placeholder plus peer change elsewhere after own commit: ready. A11 busy parks. A12 tombstoned add parks. A13 concurrent adds: one commit per add. A14 page drift parks. A15 deletes honour their confirm.

## Required tests
Pre-fix base HEAD 16462eb4e. CF = `conversationFixtures`, `conversationParams:{pageEntries:2}` given to encode and prepare; RS = manifest, peer units, all pages; next = `advancePrevious(old, RS)`; PH (MC-329) = `assembleDatabase` with boot `placeholders`, own commit `encodeScoped({previous})`; MC = >128 KiB turns. Peer trees come from the real writer.

| id | scenario | class | pre-fix base, expected failure | fixture |
|---|---|---|---|---|
| R1 | A1, `plan.unchanged === true` | reproducer | advance throws `CodecAssembleError` | CF, RS, `applyVerified`, `planScopedEncode` |
| R2 | A2, taken non-last id keeps T position | reproducer | throws | CF |
| R3 | A3 + guard entries (sole M9 killer) | reproducer | throws | CF |
| R4 | A4, guard check null | reproducer | throws | CF, `createGuardB` |
| R5 | A6, edit on page 1 | reproducer | record key not requested | `ffWorld`, 66 conversations, `readUnits` spy |
| R6 | A7 + direct walk of committed page keys | reproducer | park | `mergeWorld`, `peerCommits` |
| R7 | A8 | reproducer | park, no call | CF, `runAfter` |
| R8/R9 | T10 tests 1 and 3 inverted | reproducer | throws / park `conversations` | existing |
| R10 | A10 | reproducer | throws | PH, own commit |
| R11 | shrink 2 chunks to 1, guard holds `uct:A:1` | reproducer | throws | MC |
| R12 | append adds a chunk, next plan `unchanged` | reproducer | throws | MC |
| R13 | peer edits Y twice; X keys never requested | reproducer | throws | `ffWorld`, PH |
| R14 | T0=[A]; Q adds M unsaved; P adds N, commits first; to quiescence: Q commits [A,M,N] once, P `unchanged`, 2 commits total, key still after 20 idle ticks each | reproducer | parks; against r3 P recommits | two seam pages (Open items) |
| R15 | seeded property: peer inserts anywhere, removes, appends, record changes, re-flow; M = B: `unchanged` | reproducer | throws | CF, `planScopedEncode` |
| R16 | (i) M=[A,X,M1,M2,B], T=[A,N,B]: [A,M1,M2,N,B]; (ii) M=[M,A], T=[N,A]: [M,N,A]; (iii) M=[A,M1,M2,B], T=[A,N,B]: run together; (iv) B=[A,Y], M=[A], T=[A,Y,N]: [A,N] | reproducer | throws | CF |
| R17 | three pages, both pending while receiving | reproducer | parks | as R14 |
| D1 | seeded differential incl. peer-held entry; chained advance equals `previousOfTree(full)`; digests compared only where old holds no `uck:` for the key; (i)-(iii) as named sets | reproducer | throws | memory backend |
| G1, G2a/b, G6, G12 | both changed; delete vs edit; both created; both import | guard, before and after | n/a | CF |
| G3a-d | held A changed / removed; placeholder removed after own commit; readable A with held twin | guard | n/a | PH over present keys |
| G4, G5, G7/G8 | `uct` without digest; repeated id; T10 test 2, codec and boot suites | guard | n/a | as r2 |
| G9, G10, G11 | busy(A) parks, busy(B) ready; tombstoned add; no host | guard | n/a | CF |
| G13 | P wrote `pageEntries:2`; prepare without the param parks `conversations`, with it ready | guard (parks before and after) | n/a | CF |
| G14 | busy(A), peer removes A, mine digest-equal: `prepareFastForward` parks `conversations` (also pre-fix), no `dropped`; not asserted via `createFastForward().run` (pre-fix reason `prepare`) | guard | n/a | CF |
| G15 | `dropped` throws for X; later dropped Y and taken Z still called | guard (new rule) | n/a | CF, spies |
| G16 | held X; T entry same id and record Ref, one chunk key differs: park | guard | n/a | PH; peer edits a turn, record unchanged |
| H1-H4 | forget(A) then save is `absent`; open A cleared, send does not re-create; loader catch; busy cases | guard (new rule) | n/a | as r2 |
| H5 | delete-all pending; Z added as the step writes; Yes: returns 2, Z kept, not tombstoned | reproducer | HEAD returns 3, deletes Z | pipeline harness, deferred confirm |
| H6 | delete-oldest pending; X replaced by fresh object, Y untouched; Yes: X kept, Y deleted | reproducer | HEAD deletes X | deferred `confirmDeleteOldest` |
| H7 | single delete pending; X replaced; Yes: X deleted, tombstoned | guard, before and after | n/a | pipeline harness |

H5/H6 write the take as the step does (new array, kept by reference, fresh changed object); R1's `===` check binds that to the real step. "The run keeps its reply" is asserted only live.

## Mutants to kill
Carried: M1 (G1, G2b), M2 (G3c), M3 (G5), M4 (G4), M5 (R8, D1), M6 (R1), M7 (R5), M8 (R2), M9 (R3), M10 (R1), M11 (G2a), M12 (G6), M13 (R7), M15 (R10, G3c), M16 (R11), M17 (R13), M18 (G9), M19 (G10), M20 (H1), M21 (H2), M22 (G11), M23 (H3), M24 (H4), M25 (R13), M27 busy on change row only (G14); definitions as r2.
New: M28 peer-added appended at end (R14, R15, R16 i); M29 mine-only appended at end (R16 i); M30 insert before successor (R16 i); M31 `ucp:` without digest (R14, R15); M32 no re-emit check (G13); M33 delete-all re-reads the list (H5); M34 delete-oldest ignores changed objects (H6); M35 held compared by id only (G3a, G16); M36 held compared by id and record Ref only (G16); M37 `after` without per-id catch (G15); M38 anchor = immediate M predecessor, head when not in R (R16 i); M39 local delete kept in R (R16 iv).
Diagnostic only: M14 `verify` always true; M26 `verify` skips appended indexes.

## Live check
DV-2571-1 after implementation by a device/PC subagent (`live-checks.md`): two PC browser pages (kind 'node', `index.ts:222`), PR-head dist on a scratch Node server, own port, synthetic data, CDP. (1) Q idle on X, P appends: Q shows it, no park, no commit by either for 60 s. (2) Q streaming in X, P appends: park. (3) Q streaming in X, P deletes X: park, reply stays. (4) Q idle on Y, P deletes Y, Q sends: view clears, no Y on server. (5) both create within one save window: commits stop after two. Ceiling 10 conversations, 25 min. Evidence: screenshots, CDP log, commit keys.

## Risks and trade-offs
- I1 is the critical contract (D1, R15). Cap drift gives an `ff-revert` prompt, not a loop (INFERRED). Read ~150 B per entry, at most 4096 pages; the re-emit check is one canonical pass over read pages.
- Still park (14670): repeated peer id; wanted unit missing or damaged; before the first own commit a placeholder whose record was missing at boot; a malformed held item for the page lifetime.
- Host load failure parks conversation changes for the page lifetime (g1 non-blocking 1 not adopted: safe direction; follow-up candidate). Racing imports park (14673). A delete-oldest skip can leave the list one over its count until the next send asks.

## Finding dispositions
- g1-r3 F1: ADDRESSED (MC-14674, T-walk, R14-R17, M28-M31, M38, M39). E1: ADDRESSED (Slice 3 grant). E2: ADDRESSED (G14, levels stated). E3: ADDRESSED (G15, M37). E4: ADDRESSED (option 2 in D1).
- adv2 B1: ADDRESSED (fixpoint, order). B2: ADDRESSED (consent, H5-H7, M33/M34). B3: ADDRESSED (re-emit check, G13, M32; the prepare-level park kills M32 without a two-loop run). B4: ADDRESSED (inventory). Canonical entry: ADDRESSED (M35/M36). MQ1: settled by the addendum.
- Carried: `uck:` carry and isolated loader ACCEPTED (g1-r2/r3); adv paramsOf NOT ADOPTED for production (the prepare param is tests-only, shared by CF and G13).

## Premises
- REOPENED (r4): `codec/conversations.ts` (whole), `assemble.ts:250-324`, `prepare.ts:25-204, 1076-1119`, `index.ts:150-410`, `guard.ts`, `scoped.ts:990, 1001`, `saveLoop.ts:2193`, `conversationStore.ts:38-137, 540-601`, `utilityConversation.svelte.ts:1262-1275, 1440-1499, 1740-1774, 2765-2806`, svelte `proxy.js:40-48`, `stores.svelte.ts:126`, `ffFixtures.ts:500-604`, `lineFixtures.ts:64-110`, `conversationGc.test.ts:120-175`. Greps: `deleteIds` 5 hits, one file (COMPLETE); delete-function callers (COMPLETE); `conversationParams` non-test only `conversations.ts:202`, `types.ts:420` (PARTIAL, time limit); `src/lib/Utility` non-test: 0 store-writer calls, 0 `utilityConversations =` (COMPLETE).
- INHERITED (REOPENED r2, rechecked g1-r3): `read.ts`, `advancePrevious.ts`, `apply.ts`, `previousOfTree.ts:180-305`, `busyOn`, `reloadOpenConversation`, `closureVerify.ts`.
- INHERITED FROM SIZING: boot reads all units; no writer reorders the list; writers copy on write.
- INFERRED: convergence traces; take-during-dialog reachability; identity survival through the step (failure only skips a delete).

## Open items
- R14/R17 harness: `bootPageOver` forbids two live booted pages (`ffFixtures.ts:551-555`), so R14 drives two seam pages (`peerPage` committer and frozen encoder, `readPeerTree`, `advancePrevious`, `prepareFastForward`, `applyVerified`). Whether the frozen encoder exposes `acknowledged`/`fastForward` is unverified; if not, the Slice 3 coder returns BLOCKED and the Orchestrator decides (DV step 5 covers real loops).
- Reactive writers via `utilityConversation` functions in `src/lib/Utility` effects are untraced; DV step 1 closes it.
- The addendum's MC ID is lane A's at fold. No new decision proposed. Artifact: this file only.

## r5 amendments (Gate 1 r4 findings, `g1-r4.md`)
- **F1 (substantive).** After a take of the open idle conversation X, every record-derived view mirror equals the merged saved record: `turns`, `turnMeta`, `steps`, `usage`, `cap`, `compaction`, `createdAt` (already refreshed) **and `checklist` and `lastPrompt`**. Implementation: extend `reloadOpenConversation` (`utilityConversation.svelte.ts:2681-2698`) to derive both exactly as `openUtilityConversation` does (`:2743, 2745-2748`: `checklistMirror(readChecklist(record.checklist))`, `lastPrompt` null when the record has none). This is still "the existing reload" of MC-14669 and is strictly more correct for scheduled delivery. Slice 3 grant. Reproducer **H8** (fails on r4): X open and idle, peer record with changed `checklist` and `lastPrompt`; fire `taken(X)` (or run step plus `runAfter`); assert both mirrors equal the merged record. Mutant **M32** "reload without the checklist and last-prompt refresh", killed by H8. The inventory row "Open view" lists all seven record-derived mirrors and the rule "equal the merged record after a take".
- **E1.** R14/R17 use the codec-level route: "Q commits" is `encodeScoped(db, {previous})` over Q's db with Q's acknowledged encoding; "P takes" is `advancePrevious`, `prepareFastForward`, `applyVerified`, `planScopedEncode(...).unchanged`, commits counted by hand (pattern `conversationGc.test.ts:118-124`). `mergeWorld` is optional. No frozen-encoder dependency; a coder never stops BLOCKED for it.
- **E2.** The C4 re-emit check compares, per page i, `encodeUnit(UNIT_TYPE.utilityConversationPage, {v:1, conversations: regrouped[i]})` (entries built with the writer's `refTuple`/`chunkRefTuple` helpers) against the page's raw source bytes (or their digest), never the parsed body. Extra guard row next to G13: a T entry with an unknown field parks.
- **E3.** `pnpm check` is in every slice's Run list (types change in Slices 1 and 2).
- **E4.** H5..H7 live in `src/ts/process/utility/tests/peerConversationDrop.svelte.test.ts` (new, in Slice 3's grant) with its own harness; `conversationPipeline.svelte.test.ts` stays run-only.
- **E5.** Risk wording: with `deleteSeen`, every delete-oldest candidate whose object changed during the dialog is skipped and peer adds raise the count, so the list can end several entries over its count until the next send asks; the existing ask handles it.

## r6 amendments (Gate 1 r5 findings, `g1-r5.md`; supersede the field lists of r5 where they differ)
- **Class-level closure (F1 and the inventory).** Patching mirrors one by one produced a new finding every round (checklist, last prompt, `readOnly`). `reloadOpenConversation` is therefore extended to **re-derive the whole record-derived part of the open view through the same code `openUtilityConversation` uses** (extract a shared function, called by both; `utilityConversation.svelte.ts:2681-2698` and `:2743-2748`): `createdAt`, `turns`, `turnMeta`, `usage`, `cap`, `compaction`, `checklist`, `lastPrompt` and **`readOnly`** (`readOnlyReason(target) ?? (assistantGone ? 'assistant' : null) ?? (workspace gone ? 'workspace' : null)`). Run-derived `steps` stays cleared as today. **Kept on purpose:** `mode`, `workspaceId`, `assistantId` (no writer changes them after creation; `utilityBusyEntry.svelte.test.ts:215-221` asserts it); `presetName` (display only); `instructions`, `serverNotices`, `compactionNote`, `promptTooLong` (transient display of this page's last run); `queuedHookContext` is **dropped on take** as open and clear do (`:2725`, `:1147`) so a queued context from an older reply never joins a request that now includes the peer's turns.
- **Tests.** **H8** (checklist and lastPrompt) and **H9** (peer record gains `req: ['future']` or a turn with `state: 'queued'`; after `taken(X)` the view's `readOnly` is non-null and `sendUtility` answers `'read-only'`). **H10 (class test):** for X open and idle, after `taken(X)` every record-derived field of the view deep-equals the view produced by a fresh `openUtilityConversation(X)` over the merged record; a field added to the view later fails it. Mutants **M40** (reload without the checklist/lastPrompt refresh, killed by H8), **M41** (reload without the `readOnly` refresh, killed by H9), **M42** (take keeps `queuedHookContext`, killed by an H10 extra assertion). The mutant M32 stays "no re-emit check (G13)".
- **E2.** The inventory row "Open view" lists exactly the sets above (record-derived, re-derived; run-derived, cleared; kept, with reasons).
- **E4.** Slice 3's Run list adds `src/ts/process/utility/tests/utilityBusyEntry.svelte.test.ts` and the schedule suites that reach `reloadOpenConversation` (`scheduledRun.ts:388, 399, 608`; `scheduleIntake.ts:642`). Each new test ID has its file inside its slice's grant: H8, H9, H10 in `src/ts/process/utility/tests/peerConversationDrop.svelte.test.ts` (Slice 3); R13, R14, R17 in `src/ts/storage/tests/store2/conversationFastForward.test.ts` (Slice 2, codec-level route); R5 builds its conversations inside `ffRead.test.ts` (Slice 1, not via `ffWorld`). Where a body sentence still says "one over its count" the r5 E5 wording governs.

## r7 notes (Gate 1 r6 [EDITORIAL], `g1-r6.md`; Gate 1 passed)
- **E1.** The `queuedHookContext` drop sits inside `reloadOpenConversation` (the variable is module-private), so scheduled delivery drops it too (`scheduleIntake.ts:405`, `scheduledRun.ts:388, 399, 608`); only this page's own runs queue context and a scheduled run builds its own prompt, so this is intended.
- **E2.** H10 leaves X (New, `:2603-2605`), reopens it, and compares against the snapshot taken after `taken(X)`; it compares the whole view minus a named exclusion list (run-derived, transient and kept fields incl. `presetName`) and the fixture's peer change touches every record member the derivation reads (`usage`, `cap`, `checklist`, `compaction`, `lastPrompt`, turns, a `req` token). The claim is "guards the current set and the shared function's use by both paths", not "any future field". M42 is observed through the next request as in `conversationHooks.svelte.test.ts:409-480`.
- **E3.** The "Open view" inventory row also names as kept: `utilitySelection.presetId`, `utilityPin.skill`, the per-conversation server allowance, `heldRun` (null when idle), speech epoch, and `conversationId`, `runId`, `activity`, `preparing`, `compacting` (identity, or unreachable because busy parks).
