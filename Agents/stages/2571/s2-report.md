STATUS: SLICE 2 DONE (not reviewed)

## Summary
Core of #2571 implemented inside the grant: `conversationMerge.ts` (new), `prepare.ts` (host seam type, `conversationParams`, call where the old `conversations` park was), `advancePrevious.ts` (no throw, registers pages/records/chunks as `previousOfTree` does, carries named `uck:`), tests and fixtures. No git writes. Real host (`index.ts`) untouched, so it has no `conversations` member and parks (G11).

## Files changed (all CRLF)
- src/ts/storage/store2/fastForward/conversationMerge.ts (new): `mergeConversations` (T read and re-emit check, held rule, row table, T-walk order, guard B entries, `conversationsStep` with apply/undo/verify/after).
- src/ts/storage/store2/fastForward/prepare.ts: `ConversationFastForwardHost` (busy, tombstoned, taken, dropped), `FastForwardHost.conversations?`, `PrepareInput.conversationParams?` (tests only), merge call.
- src/ts/storage/store2/fastForward/advancePrevious.ts: throw removed; `registerConversations` for a changed page list; blanket copy of conversation units only when the list is unchanged; doc comment updated.
- src/ts/storage/tests/store2/ffFixtures.ts: `ConversationHostState`/`conversationHostState`, `testHost` getter `conversations` (from `state.conversations`), and a conversation section (chain builders, `leanTarget`, `repaged`, `attempt`, `takeHead`, `heldWorld`, `peerEditsY`, `peerRebootEdits`, `OPS`, `advanceDifferences`), shared by the two new suites.
- src/ts/storage/tests/store2/conversationFastForward.test.ts (new): R1-R4, R6, R7, R10, R11, R12, R13, R14, R15, R16 (i-iv), R17, G1, G2a/b, G3a/b/d, G4 (+ removal variant), G5, G6, G9-G16 (G13 twice), 37 tests.
- src/ts/storage/tests/store2/conversationAdvanceDifferential.test.ts (new): D1 (seeded chain of 25 histories x 3 peer commits; held-placeholder world, before and after own commit).
- src/ts/storage/tests/store2/conversationGc.test.ts: T10 test 1 inverted to R8, test 3 inverted to R9 (ready with the seam, park `conversations` without), one new G (refuses a changed page the read did not bring); comment updated.
Slice 1 files (assemble.ts, conversations.ts, read.ts, ffRead.test.ts) are Slice 1's pre-existing edits, untouched by me.

## Red (unmodified source = HEAD + Slice 1)
Run over the new tests + conversationGc before any source change: 39 failed / 5 passed (44). Every failure is `CodecAssembleError: The saved Utility conversations changed...` thrown by `advancePrevious` (R1-R4, R7, R8, R9, R10-R17, D1, all G rows because the harness calls advancePrevious as the real loop does), except R6 which came out `park` instead of `applied`. The 5 passes are the unchanged conversationGc tests. Setup never failed before that throw. (Later additions after that run: the G4 removal variant and the G2a record+chunk change; both were red/green-checked through mutants M4 and M11.)

## Green
- `node node_modules/vitest/vitest.mjs run` over conversationFastForward, conversationAdvanceDifferential, conversationGc, conversationCodec, conversationBoot and all 52 `ff*.test.ts`: 57 files, 729 passed, 5 skipped (pre-existing skips), 0 failed. ffRead is in the `ff*` set.
- `svelte-check --tsconfig ./tsconfig.json` (NODE_OPTIONS 8 GB): 0 ERRORS, 9 warnings, all pre-existing and outside my files.

## Mutants (scratch via a script that rewrote the three source files and restored them byte-for-byte; tree rechecked afterwards, only the grant changed)
Killed: M1 (G1,G2b), M2 (G3a,G3b,G16), M3 (G5), M4 (G4 removal variant), M5 (R1,R2,R8,D1...), M6 (R1...), M8 (R2,R4,R11...), M9 (R3 only), M10 (R1,R12,D1...), M11 (G2a), M12 (G6,G12), M13 (R1,R2,R7,R10), M15 (R10,R13,G3b), M16 (R11), M17 (D1 held, R13), M18 (G9,R7), M19 (G10), M22 (G11,R9), M27 (G14), M28 (R2,R14,R17,R16i,R15), M29 (R14,R17,R16), M30 (R14,R17,R16), M31 (R1,R12,D1...), M32 (G13 both), M35 (G3a,G16), M36 (G16 only), M37 (G15), M38 (R16 i), M39 (R16 iv).
Surviving: M14 diagnostic ("verify always true") survives by design (verify only guards a failed apply; no test fakes one). M26 not run (diagnostic).
Not in Slice 2: M7 (Slice 1), M20-M24, M33, M34, M40-M42 (Slice 3 host/consent/view).
Plan's M25 was folded into M17 (the "never requested" claim cannot be asserted at source level, see deviations).

## Deviations and findings (decision-relevant)
1. **Unchanged units of a taken conversation come from this page, not the peer's source.** Slice 1's read does not fetch a record or chunk whose key the old encoding already names, so assembling a taken conversation from the peer's source alone fails when only a chunk changed (R1 failed on this). `mergeConversations` re-encodes this page's conversation (digest-equal to the old units, so byte-identical) and uses those bytes for the unchanged keys; `assembleConversationEntry` still checks every unit against the peer's Ref. Not in the plan text; consistent with Slice 1.
2. **Twin ids park always:** an id this page lists twice (readable plus placeholder, or two placeholders) parks, instead of the plan's "park only when T touched the readable twin". Safe direction; G3d passes either way.
3. **G rows are "parks before" only in the weak sense:** they exercise `advancePrevious` + `prepareFastForward` like the loop, so pre-fix they fail with the throw (G14 in the plan says it also parks pre-fix at `prepareFastForward` level; mine goes through advance first).
4. **R13 "X keys never requested":** the harness cannot observe requests (the advance asks the source for held keys and gets undefined, which is the harmless path). R13 asserts instead that both takes succeed over a source that never holds X's units, that `uck:` identities are carried and `uc:X`/`uct:X:0` are not registered (M17 kills it), and the next plan is unchanged. The real read side is covered by Slice 1's ffRead.
5. **Held record+chunk entry and D1 expectation:** when a record is held by its key, `previousOfTree` registers nothing for the entry; the advance skips the whole entry (records and chunks), so D1's rule (ii) for chunks applies only when the record is registered (documented in `advanceDifferences`).
6. R6 runs the real save loop over `mergeWorld` with the `testHost` seam; the commit key stays after the take (checked 150 ms), `saved` stays 0, every page/record/chunk the committed manifest names is in the store.
7. Pages are read with `readUnit` status `ok` only; a stale-version page parks (the re-emit check would also park it).
8. D1 and the shared builders live in `ffFixtures.ts` (in the grant) so both new suites use one set; `ffFixtures.ts` gained imports of codec/format/prepare modules (no behavior change for existing suites; all `ff*` suites green).

## Open items for review
- `mergeConversations` runs `host.busy`/`host.tombstoned` in the same synchronous task as the apply (I3); nothing awaits inside.
- The guard names changed `uc:`/`uct:` identities and every identity of a dropped id; `ucp:` pages are not guarded (plan says the same).
- Amendment requests: none. Anything else needed: none.
