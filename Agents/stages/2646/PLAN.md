STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# #2646 Iris v2 E7: copy-import of Iris history buckets, merged switched off. Stage plan, revision 2

## Summary
- Base: worktree `C:\Projects\RisuAI\.claude\worktrees\irise7`, origin/main 00b360957, read 2026-12-23. Revision 1 is kept at `PLAN-r1.md` in this folder. Where this file says "as r1", the r1 text holds unchanged.
- Authority: DESIGN.md (#2374, rev 6) §2, §8, §12, §16, §17; MC-14719, MC-15050, MC-15056, MC-14716, MC-6896 and MC-350. New product rulings: MC-15470 (count the unreadable buckets in the notice) and MC-15471 (imports feed memory recall). Both are `Kind: product ruling`, given 2026-12-23.
- The main change answers R1-S1 with "marker on delete". The import writes only the conversation, and its `importedFrom` blocks re-import while that conversation exists. The root map `irisHistoryImports` gains `{[key]:{at}}` only when a user removes an imported conversation. It is written in the conversation writer's own removal stretch, where a torn save can only keep both. This is a recorded deviation from DESIGN §12 "Markers (S16)".
- New closure row T24 drives the real `encodeScoped` with the import landing inside a pass yield. Delete-path rows T25a to T25g are added, with mutants M27a to M27c. T12 is removed.
- One open question, O6: whether to re-import next to a damaged placeholder. The recommended option is given. Everything else is settled.

## Requirements and scope
- In scope: as r1 items 1 to 5, with these changes:
  - the pass never writes the map;
  - the conversation writer's three removal functions write it;
  - the per-pass notice also counts unreadable buckets (MC-15470), so there are 4 `en.ts` keys.
- Out of scope: as r1, except memory, which MC-15471 now settles: imports feed the built-in's recall exactly like side chats, with no code change and one C row (T28).

## Approach and stages
- **S1 Model.** As r1. In addition, `conversationModel.ts` (pure, DBState-free) gains two functions:
  - `readImportMarkers(value)` gives `{kind:'absent'}`, `{kind:'map', map}` (a plain object) or `{kind:'unreadable'}`;
  - `withRemovedImports(held, keys, at)` gives a new object with each key that is not already an own key added as `{at}`. Unknown and existing entries are kept as they are. It returns `null` when nothing is added.
- **S2 Target and display class.** As r1.
- **S3 Bucket reader.** As r1. The `unreadable` status now also feeds the notice.
- **S4 Mapping.** As r1.
- **S5 Pass** (`irisImport.ts`). As r1, with these changes:
  - Gate G: as r1. The map container must still be absent or a plain object. An unreadable container stops the pass (T16), because the deleted keys cannot be known.
  - Skip rule (step 1, repeated in the synchronous stretch after the read): a key is skipped when the map has it as an own key (a user delete), or when a readable conversation's `readImportedFrom` names it. Placeholders: see O6. The planned default is option 1, which treats a damaged placeholder as naming nothing.
  - Commit: `createConversation(...)` only, with no root write. The waiting count works as r1.
  - Counts: `waiting` (refusals) and `unreadable` (buckets read as `{status:'unreadable'}`, MC-15470).
    - Not counted: `failed` reads (retried next pass), zero-turn buckets, and `unreadable:*` copies. The lister never lists the copies (r1 S3). See Open item O7.
  - Notice: at most one `queueNotice` per pass. Its text is `irisHistoryWaiting(w)`, `irisHistoryUnreadable(u)`, or both joined by one space when both counts are above 0. Each is a full sentence.
  - Return value: `{kind, imported, waiting, unreadable}`.
- **S5b Marker on delete** (`conversationStore.ts`, new). A private `markRemovedImports(removed: Conversation[])` is called by `deleteConversation`, `deleteAllConversations` and `deleteOldest`:
  - it is called after `tombstones.add` and in the same synchronous stretch as `assign(...)`;
  - it collects the keys of removed records whose `readImportedFrom` is `general` or `entry`;
  - if there are none, it writes nothing, so an ordinary delete never creates the root key;
  - if the container is unreadable, the delete still proceeds and the container is left byte-equal (MC-350). The pass stays gated off (T16), so the missing marker causes no re-import;
  - otherwise it sets `DBState.db.irisHistoryImports = withRemovedImports(held, keys, Date.now())` when the result is not null.
  - `deleteOldest` never receives an import through its only caller: `runSendWith` takes ids from `deletionCandidates`, which excludes exempt records. The helper still runs there, so the rule holds at the writer: no removal by the writer drops a readable import without its marker.
- **Deviation from DESIGN §12 "Markers (S16)"** (`Kind: scope cut` is not applicable. This is a correction of a false design premise, recorded in the PR body and the stage handoff):
  - The design assigns the conversation and the marker together on import, "so both land in the same save".
  - That premise is false. `encodeScopedParts` reads `utilityConversations` in `encodeFront` (scoped.ts:590, then split.ts:1828) before its yields (scoped.ts:597, 690, 707/712, 714, 725). It reads the config root later, in `finishTree` → `configOf` → `configFields(db)` (scoped.ts:745, split.ts:2378, 2017).
  - Gate 1 executed the torn outcome: marker without conversation.
- **Tear direction on delete.** A save pass reads the conversations at T1 and the config at T2, with T1 < T2. A delete stretch runs at time S:
  - S < T1: both new (conversation absent, marker present).
  - T1 < S < T2: conversation present, marker present.
  - S > T2: both old (conversation present, no marker).
  - "Absent with no marker" cannot be committed. A kill after the middle case shows the conversation again: the ordinary lost delete of an uncommitted change. The marker still blocks re-import. The next pass commits "absent and marker".
  - The import itself is one unit, so a tear on import can only drop the whole import: the conversation is absent and there is no marker, and the next boot imports again.
- **S6 Triggers.** As r1.
- **S7 Root key per I9.** As r1. The map now holds only keys the user removed. O1 (silent export delete) holds a fortiori.

### Removal paths (enumeration: COMPLETE for the production writers)
The only production assignment of the list is `conversationStore.ts:assign` (line 324). A repository grep for `utilityConversations =` outside tests also finds `importTree.ts:321` (import) and `storeImport.ts:992` (a local). There are three removal callers: `deleteConversation` (675), `deleteAllConversations` (706) and `deleteOldest` (720).

| path | source | behaviour in r2 |
|---|---|---|
| History, delete one | `ConversationHistory.svelte:98` → `deleteSavedConversation` → `deleteConversation` (utilityConversation.svelte.ts:3066-3078) | marker (T25a) |
| History, delete all | `ConversationHistory.svelte:103` → `deleteAllSavedConversations` → `deleteAllConversations(counted)` (3085-3100) | marker for each counted import (T25b) |
| Delete-oldest | `runSendWith` (1911), with candidates from `deletionCandidates` (1578, 1617; conversationStore.ts:130-136, which excludes exempt records) | never an import. The helper is defensive (T25c) |
| Peer delete (fast-forward) | `conversationMerge` drops the record and takes the peer's config field through a three-way merge (prepare.ts:974-1014). `applyVerified` runs every step in one synchronous task (apply.ts:21-40) | the peer wrote its marker in its own delete. Both arrive together |
| Assistant delete, Iris off | `assistantLifecycle.ts:29` ("Conversations are never touched"); the built-in is never deleted (93); `irisToggled(false)` only switches app data off (builtinIrisReconcile.ts:100-109) | no removal |
| Full `.rtb` restore of an older backup | db replaced from the backup. `side.iris` is cleared and rewritten when restored (sideStores.ts:600-606) | the list and the map come from the same backup. Keys absent from both are imported once. The old list is gone, so no duplicate can arise (T26) |
| `.bin` import overlay | the page's list and map are kept (keep-list, r1 S7) | no change |
| Legacy boot import (no carry) | both absent | each bucket is imported once. No conversation exists, so no duplicate |
| Settings-only `.rtb` | both excluded | no change |
| Iris reset / delete-all | not in E7 (E8, MC-14719) | E8 must plan its own marker rule |

MC-350 and MC-14719: every non-user path that loses a marker also loses or replaces its conversation, so a re-import never finds a readable copy of its key. The exception is a damaged placeholder (O6).

## Expected files
- App code (coder): the r1 list, with `conversationStore.ts` now also carrying S5b.
- Locales (translator): the 7 non-English files.
- Tests, coder:
  - the r1 list;
  - `src/ts/iris/tests/irisImportSaveTear.test.ts` (new, node env, `codecFixtures` stand-ins);
  - `src/ts/process/utility/tests/conversationStore.svelte.test.ts` (rows T25a to T25f);
  - `src/ts/process/utility/assistants/tests/builtinIris.svelte.test.ts`: add `vi.mock('../../../../iris/irisImport', ...)` and assert the toggle trigger through the mock (R1-E1).
- Tests, test-warrior: the r1 list, plus `src/ts/process/utility/tests/memorySources.svelte.test.ts` (T28).
- Ownership: as r1. `builtinIris.svelte.test.ts`, `conversationStore.svelte.test.ts` and `irisImportSaveTear.test.ts` belong to the coder. `memorySources.svelte.test.ts` belongs to the test-warrior. `conversationStore.ts` joins the serialize-on-merge list.

## Invariants and compatibility
As r1, with these changes:
- **Commit order.** The import writes one unit. A removal writes the list and the map in one synchronous stretch, so a torn pass can commit only "present and marker" (see the tear direction above).
- **Pair rule (restated).** A map entry exists only for a key whose import the user removed. Every transfer path moves the list and the map together (removal table).
- **MC-15050.** Unchanged: imports are exempt from the count and never offered for deletion.
- **MC-15471.** Imports are sources for the built-in's recall (T28).
- **MC-15470.** Unreadable buckets are counted in the per-pass notice (T22b).

## Acceptance scenarios
- A1 to A3, A5 to A8: as r1. A3's notice and A5 now also count the unreadable bucket.
- A4 (restated): re-import is blocked by the conversation's `importedFrom` while it exists. After a user removal it is blocked by the map entry that the removal wrote. That includes a removal or an import that lands while a bucket read is pending.
- A9 (restated): no committed tree holds a map entry for a key whose conversation it lacks unless the user removed it, and no committed tree loses both. A torn import commits nothing; a torn removal commits both.
- A10: every user removal path marks each import it removes. An ordinary removal never creates the key.
- A11: imported turns are offered to the built-in's memory recall (MC-15471).

## Required tests
Pre-fix base: origin/main 00b360957. R rows with a base expectation are DESIGNED, NOT DEMONSTRATED until the coder shows the red. "Mutant-only" marks new behaviour with no base form; its red is the named mutant. Fixtures are synthetic. Buckets are written as `saveIrisLines` writes them, records come from `newConversationRecord`, and trees come from the real encoder (MC-329).

Rows T1 to T3e, T5a to T11, T13 to T19, T21 and T23 are as r1, with these edits:
- T2 adds: after the pass, `irisHistoryImports` is absent (M26).
- T3e: refusal gives no conversation and the map unchanged.
- T12 is removed: its claim no longer exists. Removal stretches are covered by T25a.

| id | scenario | class | pre-fix base / expected failure | fixture, file |
|---|---|---|---|---|
| T4a (restated) | import, then the real `deleteConversation(id)`: `irisHistoryImports[key]` present; a second pass imports nothing | R mutant-only (M2, M27a) | - | `irisImport.test.ts` |
| T4b | as r1 (conversation present, no map: no import) | R mutant-only (M1) | - | as r1 |
| T14 (restated) | while a bucket read is pending, either a removal writes the key or a conversation naming the key is added: no conversation for that key | R mutant-only (M17) | - | deferred `getItem` |
| T22a | as r1 T22 (one notice per pass, waiting count; none at 0) | R mutant-only (M22) | - | `queueNotice` spy |
| T22b | two unreadable buckets (non-array; unknown speaker) and one refused bucket: one notice whose text equals `irisHistoryWaiting(1) + ' ' + irisHistoryUnreadable(2)`. Unreadable only: one notice. A `failed` read, a zero-turn bucket and an `unreadable:x` copy add nothing | R mutant-only (M31, M32) | - | `irisImport.test.ts` |
| T24 | **R1-S1 closure.** `DBState.db` is `buildSmall(3)` plus the readable built-in. The pass is started with its bucket read deferred. The read is resolved inside the first `yield` of the real `encodeScoped(db, options, {modules:false, characters:'all', yield})`, and the yield awaits the pass. Then `assembleDatabase(tree.manifest, storeOf(first, tree))`: for every own key of the assembled map, the assembled conversations hold a readable record with that `importedFrom`. Live db: one conversation, no map. A second encode holds the conversation | R mutant-only (M26 = the r1 mechanism) | DESIGNED, NOT DEMONSTRATED. Gate 1's scratch probe (`g1probe/tear.test.ts`, raw assignments, scratch config without `svelteProxyPatch`) showed the torn outcome. The repository row must be run with the real config on an installed tree | `irisImportSaveTear.test.ts`; `codecFixtures` `buildSmall`, `encodeWith`, `fakeLists`, `seededEnv`, `storeOf` |
| T25a | `deleteConversation` on an `entry` import: the map holds the key with a numeric `at`, read synchronously right after the call; unknown entries are kept; an existing own entry is unchanged. On an ordinary conversation: the map stays absent | R mutant-only (M27a, M3, M28) | - | `conversationStore.svelte.test.ts` |
| T25b | `deleteAllConversations(only)` over a general import, an entry import and an ordinary record, with `only` leaving out the entry import: only the general key is marked. Without `only`: both are marked | R mutant-only (M27b, M30) | - | same |
| T25c | `deleteOldest([importId])` called directly: marked | R mutant-only (M27c) | - | same |
| T25d | container is a string, then an array: the delete proceeds and the container is byte-equal | R mutant-only (M29) | - | same |
| T25e | `importedFrom: 42` (unreadable): the delete proceeds and nothing is marked | C | the base deletes and has no map; passes before and after | same |
| T25f | through `deleteSavedConversation` (confirm yes) and `deleteAllSavedConversations`: marked | R mutant-only (M27a, M27b) | - | same |
| T25g | a removal inside an encode yield: the first tree holds the conversation and the marker (the tear direction); a second encode holds the marker without the conversation | R mutant-only (M27a) and direction guard | - | `irisImportSaveTear.test.ts` |
| T26 | full `.rtb` written over a profile with no imports, then a pass imports K, then restore: one pass gives exactly one conversation per bucket key, with no duplicate | C | passes once the pass exists | `rtbIrisHistoryImports.test.ts` (real `writeRtb`, `planRestore`, `commitRestore`) |
| T27 | a damaged placeholder plus a bucket K that no readable record names: per O6 option 1, K is imported and the placeholder is byte-equal. Option 2: nothing is imported and the return is `held` | R mutant-only | - | `irisImport.test.ts` (placeholder as `normalizeConversations` holds it) |
| T28 | `memorySourceTurns` for the built-in includes the turns of an imported conversation bound to it (MC-15471) | C | passes on any build with E2b's binding | `memorySources.svelte.test.ts` |
| T29 | `builtinIris.svelte.test.ts`: `irisToggled(true)` with `seeded` and `present` results calls the mocked `irisImportAfterSeed` once; `off` does not | R mutant-only (M10) | - | R1-E1 |

Targeted run: as r1. Add `src/ts/storage/tests/store2` for the shared fixtures, and run `pnpm check`.

## Mutants to kill
- As r1: M1, M2, M4 to M24 (M15 now concerns the pass treating an unreadable container as empty, killed by T16). M25 is withdrawn (no import marker).
- M3 is redefined.

| id | mutant | killed by |
|---|---|---|
| M3 | the removal's marker write moved behind `queueMicrotask` or an await | T25a |
| M26 | the r1 mechanism: marker assigned on import | T24, T2 |
| M27a | `deleteConversation` drops the marker write | T25a, T4a, T25g |
| M27b | `deleteAllConversations` drops it | T25b |
| M27c | `deleteOldest` drops it | T25c |
| M28 | an ordinary removal creates the root key | T25a |
| M29 | a removal overwrites an unreadable container | T25d |
| M30 | `only` ignored when marking | T25b |
| M31 | unreadable buckets not counted | T22b |
| M32 | `failed` or zero-turn buckets counted as unreadable | T22b |

## Risks and trade-offs
- As r1. R1-E3 is applied: `capIrisLines` (irisDialogue.ts:74-83) trims every bucket past 200 lines or 100,000 characters, so a leading Iris line is common in the longest and most valuable buckets. The send-side risk stays low: `anthropic.ts:298` inserts `Start`, and `google.ts:145-151` maps assistant to model with no reorder, the shape upstream sends for character chats.
- After E8 the unreadable sentence, like the waiting sentence, repeats on every boot while such a bucket exists (MC-15470 asks for a per-pass count). E8's plan should name this.
- Fast-forward: when two pages each remove a different import between syncs, both changed the config field, and the generic three-way config merge parks or asks (prepare.ts:1004-1014). This is rare and is the generic config behaviour; no special merge is planned. This is a Gate 2 (opus-reviewer) check.
- The conversation writer now writes one root key. Its other mutations are unchanged.

## Failure scenarios and changed contracts (Gate 2, opus-reviewer)
- Changed contracts: as r1, plus "conversation-writer removal writes `irisHistoryImports` in its stretch", with the commit order as restated above.
- Scenarios:
  - F1 (a torn pass on import or removal): T24, T25g.
  - F2 (re-import after a removal): T4a, T25a to T25f.
  - F15 (a duplicate after a restore): T26.
  - F16 (a duplicate beside a placeholder): T27 and O6.
  - The others are as r1. F4 means the settings restore does not mark buckets (T6).

## Round 1 disposition
- **R1-S1: ADDRESSED.** Correction (a), marker on delete (S5b), with a recorded deviation from DESIGN §12 and the reason (the encoder reads conversations before its yields and the config root after them). The tear direction on removal is stated and pinned by T25g. The closure row is T24, which kills the r1 mechanism as M26. Delete-path rows are T25a to T25f, with mutants M27a to M27c. A4, T4a, A9 and F1 are restated. T12 is removed: the narrower claim it kept (no await between two import writes) no longer has a subject.
- **R1-E1: ADDRESSED.** `builtinIris.svelte.test.ts` is listed with an `irisImport` mock (T29); the coder owns it.
- **R1-E2: ADDRESSED.** See O4.
- **R1-E3: ADDRESSED.** See Risks.
- **R1-E4: ADDRESSED.** F1 and A9 name T24 and T25g.
- **MQ-1: ANSWERED** by MC-15470 (S5, T22b, M31, M32, O4).
- **Memory reading: ANSWERED** by MC-15471 (T28).

## Premises
- P1 to P11: as r1. Status: REOPENED or INHERITED, as marked there.
- P12 REOPENED: the encoder's read order is in scoped.ts:582-597, 690-725 and 745, and split.ts:1828, 2017 and 2378.
- P13 REOPENED: removal writers and callers are as in the removal table. `deletionCandidates` excludes exempt records (conversationStore.ts:126-136).
- P14 REOPENED: the fast-forward applies its steps synchronously (apply.ts:21-40), and the config uses a three-way merge (prepare.ts:974-1014).
- P15 REOPENED:
  - placeholders are `damaged` or `duplicate`, and "never mutated by the writer, never counted and never opened" (conversationModel.ts:187-197);
  - a placeholder holds only its stored Refs (codec/conversations.ts:98-102);
  - `deleteConversation` refuses placeholders (`indexOfReadable`), and `deleteAllConversations` leaves them.
- P16 REOPENED: `memorySourceTurns` iterates `readableConversations()` (memorySources.ts:203-221).
- P17 REOPENED: the side-store restore clears and then writes (sideStores.ts:600-606). en.ts uses "Full backup" (382) and "This device keeps it, and .rtb backups include it" (4951).
- P18 INHERITED FROM GATE 1 (R1-S1 evidence): the live save reaches `encodeScopedParts` through `saveEncoder.plan` → `planScopedEncode`, with `db` live.

## Open items
- **O6 (error behaviour; MC-350 and MC-14719 do not settle it; maintainer or orchestrator).** An imported conversation that later reads as a `damaged` placeholder no longer shows its `importedFrom`. In r1 the map covered this; in r2 it does not.
  - **Option 1 (recommended).** Treat a damaged placeholder as naming nothing: the key is re-imported, and the placeholder is kept byte-equal (MC-350).
    - A readable duplicate would need the placeholder to read again later. This build never reopens it (P15). Only a newer build reading what this one cannot could do so, after a downgrade, which is unsupported (MC-350 item 2).
    - The person gets the history back.
  - **Option 2.** Hold the whole pass (`held`) while any damaged placeholder exists.
    - No duplicate is ever possible.
    - Placeholders cannot be deleted (P15), so one damaged conversation hides every unimported bucket permanently after E8.
  - Effect on the plan: S5 step 1 and T27 only.
- **O7 (Gate 1 reading).**
  - `unreadable:*` copies are not counted under MC-15470: they are copies, not buckets.
  - Their source bucket is counted when it is still unreadable. Once the sheet has rewritten it as readable, the bucket is imported.
- **O1, O2, O3:** accepted at Gate 1 round 1. O1 goes in the PR body as a known limitation: "the map alone adds no leave-out line".
- **O4:** copy (R1-E2 and MC-15470), all under `language.utility`. The other 7 locales are the translator's.
  - `irisHistoryTitle`: "Iris history"
  - `irisHistoryRemovedCharacter`: "Iris history of a removed character". It has no E7 call site, and the PR body names it as UI-1's key.
  - `irisHistoryWaiting(count)`:
    - count 1: "An Iris conversation does not fit your History limits and was not added to History. Raise the limits, or delete saved conversations, to add it at the next start."
    - otherwise: `${count} Iris conversations do not fit your History limits and were not added to History. Raise the limits, or delete saved conversations, to add them at the next start.`
  - `irisHistoryUnreadable(count)`:
    - count 1: "An Iris conversation could not be read and was not added to History. This device keeps it, and full .rtb backups include it."
    - otherwise: `${count} Iris conversations could not be read and were not added to History. This device keeps them, and full .rtb backups include them.`
- **O5:** as r1. E8 inherits T8, flipped. E8 also inherits the marker rule for any Iris reset or delete-all it adds.
- **Gate 2 grep:** callers of `setIrisImportSwitchForTests` outside `tests/` must number zero.
- **Artifacts:** `PLAN.md` (this file) and `PLAN-r1.md` (a copy of revision 1). No repository writes and no git operations.

## Gate 1 round 2 disposition (orchestrator, binding on implementation)
Gate 1 r2 verdict [EDITORIAL] (g1-r2.md); Gate 1 passed. The following corrections override any conflicting text above:
- R2-E1: O6 is answered by MC-15472 (option 1, re-import; placeholder kept byte-equal). T27 tests option 1 only; there is no `held` branch. Premise restated: a placeholder from a missing unit (treeBytes.ts `why: 'missing'`) can read again on a later boot, so a visible duplicate "Iris history" is possible; no data loss. Named as a known limitation in the PR body.
- R2-E2: the fast-forward row and A9 hold "together unless both pages changed the map; then the generic config conflict applies, and keeping this page's map re-imports the peer-removed key". Practically unreachable (single-instance desktop, one Android WebView). Known limitation in the PR body.
- R2-E3: T25f (deleteSavedConversation / deleteAllSavedConversations) goes in `src/ts/process/utility/tests/conversationPipeline.svelte.test.ts` (coder-owned), not conversationStore.svelte.test.ts.
- R2-E4: T24 additionally asserts, inside the yield after awaiting the pass, that the pass returned `imported: 1`, and that the first assembled tree lacks the conversation while the live db holds it.
