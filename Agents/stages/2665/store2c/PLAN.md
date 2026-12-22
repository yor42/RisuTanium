STATUS: PLAN READY

r3 accepted at Gate 1 r3 [EDITORIAL] (`g1-r3.md`); H-a (U-R8 fixture: the peer commits before X's record goes missing; the readUnits log starts after b's boot) binds the coder. r3 changes: after Gate 1 r2 [REJECT] (`g1-r2.md`), with the mechanism unchanged. G1: a new real-run row U-R8 drives the production `heldKeys` wiring in `index.ts`, and the new mutant M-U5b must be killed by it. E-a: oracle clause (a) is worded as a scope. E-b: opaque placement wording. E-c: the duplicate-world fixture holds a canonically distinct A'. E-d: `need` is placed before placement, and its recovery claim is narrowed. Also adopted from g1-r2 non-blocking: non-throwing `heldKeys` collection, a real-host assertion in D-R6, and a soft-limit note in R7.

r2 changes: after Gate 1 r1 [REJECT] (`g1-r1.md`). The N4 tolerance is now holder-counted (F1). The V3 early checks are in S1 (F2). S3 placement is keyed by classified theirs entry, with three twin rows (F3). Oracle clause (a) covers every take, and the self-test includes Flow 2 (F4). E1-E3 are applied, and both Gate 1 non-blocking items are taken. OQ1 and OQ2 are resolved by MC-15264 and MC-15263.

Plan r3 (sizing included) for batch store2c, worktree `.claude/worktrees/store2c`, branch `claude/store2c`, base `origin/main` `bfe31ae45`. Tier 2, critical contract. Read-only designer output; `file:line` on `bfe31ae45`.

## Summary
- N1 (#2709): a converge also arms Guard B with mine's pre-take unit digests where they differ from base and `next`. Today the converge arms base digests only (`conversationMerge.ts:283-288`).
- N2 (#2709): a test-side conversation oracle in `ffFixtures.ts`. Every taken id must encode with nothing to write over `next`; placeholders keep their references; ids this page changed and kept stay mine.
- N4 (MC-15264): a refused chats shape is accepted only one-for-one against holders of the same id that are already broken on this page. It applies on every V2/V3 character write path; `setChatToIndex` stays strict.
- #2700 (MC-15260, MC-15263), three flows:
  - Flow 1: the peer deleted, this page changed. Keep mine; the next commit carries it.
  - Flow 2: this page deleted, the peer changed. Take the peer's copy (missing units through `need`) and lift the tombstone.
  - Flow 1b: the peer adds an id this page tombstoned. Take it and lift the tombstone.
  - Any busy conversation waits (MC-15122).
- #2701 (MC-15261): every theirs entry is classified as PRIMARY or OPAQUE.
  - An OPAQUE entry (placeholder or duplicate) is matched by canonical stored entry and kept by reference, in the peer's order. Only unmatched opaque entries park.
  - The read skips units the page's placeholders name.
- One PR, serial slices S1 N4, S2 N1+N2, S3 #2701, S4 #2700. No format change, migration, locale key or `server.cjs`. Gate 2 by opus-reviewer.

## Requirements and scope
- In: #2709 N1, N2, N4 (MC-15264); #2700 (MC-15260, MC-15263); #2701 (MC-15261). All are Kind: product ruling. MC-15122 governs every busy case.
- Out:
  - #2699, the conflict row (MC-15262, scope cut). Both-changed still parks, except the MC-15121 converge.
  - #2710 live check, `server.cjs` (PR #2714), storage format, locales.
  - MC-15125 (scope cut) is background; this batch builds what it deferred under #2709.

## Approach and stages
S1 (N4; `characterWriteCheck.ts`, `apiV3/v3.svelte.ts`):
- Add `brokenHolderCounts(live)`: per `idKey`, live entries with a present id that fail `characterChatsProblem`, plus total live holders per key. It mirrors `unusableIdCounts` (`:37-46`).
- `characterListProblem` (`:103-129`): when an incoming entry fails `characterChatsProblem`, accept it only if (i) its id is present, (ii) the remaining broken count for its key is above 0 (then decrement), and (iii) after the loop, for every key that used the tolerance, the incoming total holder count is at most the live total. Otherwise refuse with the existing problem text.
  - This refuses `[.., a, a]` and `[.., a, a-wellformed]` over one broken `a`. A shared id disables the skip and throws the pass (`scoped.ts:442-461`, `:671`, `:694-697`; `codecScoped.test.ts:735-745`).
- Add `replacementChatsProblem(incoming, replaced, where)`. It returns `characterChatsProblem(incoming)` unless `replaced` is a character with the same present `idKey` that also fails it. A slot replace keeps the holder count.
  - `singleCharacterProblem` (`:148-151`) uses it.
  - V3 `setGatedChar` (`v3.svelte.ts:1159-1162`, serving setChar and setCharacter, `:1202`, `:1739`) and `setCharacterToIndex` (`:1577-1580`) call it with the slot they target: `selected` (read at `:1164`) and `slotBefore` (`:1583`). Move those two reads above the check; the check stays before any restore (MC-15124).
  - An archived placeholder carries a well-formed dummy chat, so the write is still refused there and nothing is restored.
- `setChatToIndex` is unchanged. Update the header doc (`:6-19`).

S2 (N1 + N2):
- Converge branch (`conversationMerge.ts:266-282`), after `:284-288`. For each unit mine encodes, the record `uc:<id>` and each sealed chunk `uct:<id>:k` (bytes built as in `matchingUnitBytesOf`), push `{kind:'unit', identity, digest: mineDigest}` when mineDigest differs from base at that position (or the position is past base) and from `next.units.get(identity)?.digest`.
- New `expectConversationOracle(chain, run, mineBefore)` in `ffFixtures.ts`, using `planOver(db, run.next, chain.params)`:
  - (a) Scope: every PRIMARY id that was taken (unchanged, peer add, converge, Flow 2 or Flow 1b; the live object is not mine's pre-apply object), or that mine had not changed (digest-equal to `old`). For those ids `written` holds no `uc:<id>` or `uct:<id>:*`. Ids this page changed and kept are left to (c).
  - (b) Every placeholder object is the same reference, and the placeholder count is unchanged.
  - (c) Every id this page changed that was not taken is still present as mine's object.

S3 (#2701):
- Mine:
  - Held items leave the id loop (`:192-203`, `:237-244`).
  - The empty-id park (`:195-197`) and the held-duplicate park (`:198-201`) go.
  - A readable duplicate still fails the codec read (`conversations.ts:82-84`) and parks.
- Classify each theirs entry in page order:
  1. PRIMARY if it is the first occurrence of its id and that id is readable here.
  2. Else OPAQUE-MATCHED if its canonical `storedEntryOf` equals an unconsumed mine-held entry (multiset); record the mine index.
  3. Else PRIMARY if it is the first occurrence.
  4. Else OPAQUE-UNMATCHED.
  - This replaces the theirs-duplicate park (`:162-168`).
  - Park on any OPAQUE-UNMATCHED entry, or on any mine-held entry left unconsumed (MC-14668).
- Id loop:
  - Ids are base `uc:` ∪ PRIMARY ids ∪ readable ids, and the loop considers PRIMARY entries only.
  - An id with no PRIMARY entry and no readable item but opaque on either side goes to `continue` before the digest park (`:253-255`). That keeps G4b and avoids parking a boot-base `uc:X` registered from a placeholder (`previousOfTree.ts:285-296`).
- Placement (F3; Gate 1 simpler path):
  - `order` becomes the list of classified theirs entries.
  - An OPAQUE-MATCHED entry is positioned in the peer's order, as mine's object at the recorded held index (`{kind:'kept', index: heldIndex}`). `localDeletes`, `taken`, `waitIds` and the kept lookup apply only to PRIMARY entries, by id (unique among PRIMARY).
  - The PRIMARY kept lookup uses `readableAt` only. Today it uses `readableAt ?? heldAt` (`:350`).
  - The anchor of a mine-only readable item is the nearest earlier mine item placed through the peer's order, readable or held (replacing `:320-329`, MC-14674).
- Read:
  - `readPeerTree(backend, key, old, heldKeys?)` (`read.ts:188`) does not fetch a record or chunk whose key is in `heldKeys`, as with `uck:` (`:165`).
  - `index.ts:252-254` passes the keys the page's placeholders name, at both calls. They come through a helper exported from `codec/conversations.ts` that reuses `heldUnitsOf` (`:124-138`). The helper reads `port.getDatabase()` without throwing: a malformed list gives an empty set, never a park before the read.
- Byte for byte: the held object stays by reference, the writer re-emits `item.entry` and carries its units by key (`conversations.ts:254-268`), and `advancePrevious` carries old `uck:` units still named (`:109-113`) and skips unread ones (`:59-61`, `:99-103`). Nothing is assembled, fetched or re-encoded.

S4 (#2700):
- Flow 1 (`:289-301`): busy waits; digest-equal is dropped (both unchanged). Changed: add to `mineOnly` and place it after its predecessor; no drop, hook or guard entry. This replaces the park at `:294-296`. `next` lacks the id, so the next plan writes it (`saveLoop.ts:2097-2131` re-plans after an applied fast-forward; `split.ts:1891-1899` encodes conversations every pass).
- Flow 2 (`:256-258`, mine absent, theirs changed): the digest-less park (`:253-255`) stays first; busy waits. Else take: `taken`, base-digest guard entries as at `:284-288`, and the id added to `restored`.
- Flow 1b (`:302-310`): mine absent and tombstoned. Busy waits; else take and add to `restored` (MC-15263). `mine !== undefined` still parks (G6, G12).
- `need` (Gate 1 non-blocking, adopted): after the take decisions, any unit of a taken PRIMARY entry that is neither in `target.source` nor offered from mine becomes `{kind:'need', units}`. `need` returns after the id-loop parks and waits and before placement, so placement parks (`:340-346`) are decided on the re-run. Precedence: park, wait, need, ok. `prepare.ts:1116-1127` holds them and adds them to `needUnits` before `:1615`, and `index.ts:297-334` reads and decides again. For unchanged, Flow 2 and Flow 1b takes, this also recovers a unit skipped by a stale `heldKeys` or `cached` tree (`index.ts:249-251`). A converge assembles inside the id loop (`:271`), so a missing unit there still parks, safely.
- Seam:
  - `ConversationFastForwardHost.restored(id)` (`prepare.ts:57-69`) maps in `conversationHost.ts` to a new `untombstoneConversation(id)` in `conversationStore.ts`, beside `:609-611`, wired at `index.ts:139-144`.
  - Hooks run dropped, then restored, then taken: `getSavedConversation` is tombstone-gated (`:78-84`), and `taken` reloads an open view (MC-14669).

## Expected files
- S1: `src/ts/plugins/characterWriteCheck.ts`, `src/ts/plugins/apiV3/v3.svelte.ts`. Tests: `src/ts/plugins/tests/characterWriteCheck.test.ts`, `src/ts/plugins/tests/pluginCharacterIdSetters.svelte.test.ts`, `src/ts/plugins/apiV3/tests/v3CharacterIdSetters.svelte.test.ts`, `src/ts/storage/tests/store2/codecScoped.test.ts`.
- S2: `src/ts/storage/store2/fastForward/conversationMerge.ts`. Tests: `src/ts/storage/tests/store2/conversationFastForward.test.ts`, `src/ts/storage/tests/store2/ffFixtures.ts`.
- S3: `conversationMerge.ts`, `fastForward/read.ts`, `fastForward/index.ts`, `src/ts/storage/store2/codec/conversations.ts` (helper export). Tests: `conversationFastForward.test.ts`, `ffRead.test.ts`, `ffFixtures.ts`.
- S4: `conversationMerge.ts`, `fastForward/prepare.ts`, `fastForward/conversationHost.ts`, `fastForward/index.ts`, `src/ts/process/utility/conversations/conversationStore.ts`.
  - Tests: `conversationFastForward.test.ts`, `conversationFastForwardLoop.test.ts`.
  - `ffFixtures.ts` gains `restored` in `conversationHostState` and a new helper `attemptReading` that serves a `need` from the full source.
  - Also `peerConversationDrop.svelte.test.ts`, only if a row asserts the tombstone park.

## Invariants and compatibility
- I1: no stored-format change or migration. Utility conversations are fork-only store2/`.rtb` data (MC-774). `.bin` is untouched (MC-175, MC-223). Android data is read in place (MC-350).
- I2: a take installs only the peer's assembled copy. A kept item is mine's object. The base advances only to `next`.
- I3: an opaque entry is never assembled, fetched, re-encoded or dropped, and is placed only by its own classified entry.
- I4: Guard B entries are a superset of today's, and none equals `next`'s digest at the same identity.
- I5: dirty dependencies are unchanged: one array assigned through `Reflect.set` (`:380`), and hooks run after the encoder moves (`index.ts:417-424`).
- I6: a plugin write never adds a holder of an id it is tolerated for. Every other refused shape is still refused.

## Acceptance scenarios
- SN1: after a converge, a write of mine's pre-take copy hits Guard B; a later edit does not.
- SN2: the oracle holds on every take row and fails on a deliberately wrong apply, a Flow 2 world included.
- SN4: on a page with a broken `a` and a well-formed `b`, these are accepted:
  - V2 `setDatabase(getDatabase())`, Lite and a snapshot round trip;
  - V2 setChar of a copy of `a`;
  - V3 setChar and setCharacterToIndex of a copy of `a`.
  These are refused: a broken `c` (new id), a broken `b`, `[.., a, a]` and `[.., a, a-wellformed]`. A save pass skips `a`, keeps its saved copy and saves the rest.
- SU1: a page with readable A, a duplicate placeholder A' or a damaged X takes peer changes elsewhere. The placeholder keeps its reference and its place in the peer's order.
- SU2: before this page's own commit, a placeholder whose record is missing does not park a peer edit elsewhere.
- SU3: a twin A is deleted here, taken from the peer, or restored, and A' stays.
- SU4: the peer removes, changes or adds an opaque entry: park.
- SD1: Flow 1 keeps A, and the next commit writes it; the other page re-takes it.
- SD2: Flow 2 takes A (single- or multi-chunk) and lifts the tombstone; `getSavedConversation(A)` is defined.
- SD3: when busy, it waits, then decides.
- SD4: both-changed, both-added and digest-less units still park.

## Required tests
Pre-fix base `bfe31ae45`. Every R row is DESIGNED, NOT DEMONSTRATED. "Oracle" means `expectConversationOracle` passes in that row.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| N4-R1 | SN4: V2 nested `characters[0].chats = {}` (`plugins.svelte.ts:994-997`), then `setDatabase(getDatabase())` and Lite | regression | rejects "characters[0].chats must be a list"; expect resolve | S11 harness |
| N4-R2 | SN4 snapshot round trip | regression | rejects; expect resolve | same |
| N4-R3 | SN4 V2 setChar; V3 setChar and setCharacterToIndex of a copy | regression | throws "character.chats must be a list."; expect written | `pluginCharacterIdSetters`, `v3CharacterIdSetters` |
| N4-R4 | SN4 `[.., a, a]` and `[.., a, a-wellformed]` refused, page unchanged | guard; refused pre and post (MC-15123 refuses on base) | n/a | broken `a`, well-formed `b` |
| N4-G1 | SN4 broken `c` and broken `b` refused, on the E2 page | guard, pre/post | n/a | same page |
| N4-G2 | save pass skips `characters[1].chats = {}` with `saved:true`; the other edit lands | guard, pre/post | n/a | own builder in `codecScoped` (E1), not OFFENDERS |
| N1-R1 | SN1 converge, mine's pre-take copy put back, `planOver`, `createGuardB` armed: `check` hits `uc:X` | regression | `check` null | B-R1 racing pair (real `importScheduledPair`, MC-329) |
| N1-G1 | SN1 no hit for the unchanged plan or a later append | guard, pre/post | n/a | same |
| N2-S | SN2 self-test, R1 world and a Flow 2 world: overwrite the taken copy after apply; oracle throws | diagnostic (R1 half pre/post; Flow 2 half post only) | n/a | R1, D-R2 worlds |
| U-R1 | SU1 duplicate world, peer edits B; oracle | regression | park (`:164-166`, `:198-201`); expect taken:B, A' same ref | real producer: commit, via `encodeOver`, a list whose `duplicate` placeholder A' names other units (another conversation's units re-labelled id A, so it is canonically distinct from A's entry, not G3d's shape); boot via `dbAt` |
| U-R2 | SU2 boot base, record-missing X, peer edits Y, real `readPeerTree` | regression | read park `structure`; expect X record not requested, then taken:Y | `ffRead` memory backend without X's record |
| U-R8 | SU2 on the real path: `createFastForward(...).run` (loop world as in `conversationFastForwardLoop.test.ts`) over a memory backend without X's record. The page boots with X as a `damaged` placeholder (`assemble.ts:282-287`; `uc:X` unregistered, `previousOfTree.ts:289-290`); the peer edits Y and commits | regression | run parks `structure` (`read.ts:165-166`, `:175-179`); expect `applied`, Y taken, placeholder X the same object, X's record key never requested from the backend (spy on `readUnits`) | loop world; backend `readUnits` spy, as in `ffRead.test.ts:190` |
| U-R3 | SU1 peer inserts N before A'; oracle | regression | park; expect peer order | duplicate world |
| U-R4 | SU1 this page adds M after A' | regression | park; expect M right after A' | duplicate world |
| U-R5 | SU3 (i) this page deleted A, peer edits B; oracle, list length, A' ref | regression | park (`:198-201`) | duplicate world, `remove(A)` |
| U-R6 | SU3 (ii) peer edits twin A; A_new once, A' kept; oracle | regression | park | duplicate world |
| U-R7 | SU3 (iii) Flow 2 with twin: deleted A here, peer edits A; restored and taken, A' kept; oracle | regression | park | duplicate world plus tombstone |
| U-G1 | SU4 peer removes A': park | guard (parks pre/post) | n/a | duplicate world |
| U-G2 | G3a, G3b, G3d, G5, G16 unchanged | guard, pre/post | n/a | existing |
| U-G3 | boot base, chunk-damaged X, peer edits Y: taken | guard, pre/post | n/a | G3b second-half world |
| U-G4 | `ffRead` R5 structure park (`:233-260`) and too-new unchanged | guard, pre/post | n/a | existing |
| D-R1 | SD1 (G2b flipped): no events, A same ref, `written` has `uc:A` | regression | park | G2b world |
| D-R2 | SD2 (G2a flipped): `restored:A`, `taken:A`; oracle | regression | park | G2a world plus tombstone |
| D-R3 | SD2 multi-chunk append: `need` names the unchanged chunks, then taken; A's turns equal the peer's assembled A; oracle | regression | park | 3-chunk `seedChain`, `attemptReading` |
| D-R4 | Flow 1b (G10 flipped): taken and restored; oracle | regression | park | G10 world |
| D-R5 | SD1+SD2 loop: P edits A, Q deletes and commits; both end idle with P's A, bounded commit count | regression | P parks | `conversationFastForwardLoop` |
| D-R6 | SD2 page seam: after the take, `getSavedConversation(A)` defined, view not reopened; one variant through `loadRealHost` covers the `index.ts:139-144` mapping | regression | park, A absent | loop file, L2 style |
| D-R7 | SD3 deleted here with a live run, peer edited: wait, then take | regression | park | C-R2 style, fake timers |
| D-G1 | SD3 peer removed, mine edited, busy: wait | guard, pre/post | n/a | G14 variant |
| D-G2 | SD4 G1, G6, G12, G4 a/b, R3 as today; G4 variant (deleted here, digest-less unit, peer edited) parks | guard, pre/post | n/a | existing plus variant |
| D-G3 | hook order: dropped, restored, taken (G15 extended) | new-path guard | n/a | G15 world plus a tombstoned add |

These rows flip by design: G2a, G2b and G10. G5 still parks. The flips are listed in the slice report.

## Mutants to kill
- M-N4a, any live broken character tolerates: N4-G1. M-N4b, reference-equal only: N4-R2. M-N4c, no check that the live entry is broken: N4-G1 (broken `b`). M-N4d, the broken count dropped: N4-R4 `[a, a]`. M-N4e, the total-holder clause dropped: N4-R4 `[a, a-wellformed]`. M-N4f, the V3 early check left strict: N4-R3 V3 rows.
- M-N1a, no mine-digest entries: N1-R1. M-N1b, entries equal to `next` is EQUIVALENT, because `written` holds only non-reused units (`scoped.ts:995-1000`).
- M-U1, the theirs duplicate parks: U-R1. M-U2, canonical match before primary-by-readable: G3d. M-U3, an unconsumed held entry does not park: U-G1. M-U4, OPAQUE-UNMATCHED dropped: G5. M-U5, `heldKeys` ignored inside `readPeerTree`: U-R2. M-U5b, the `index.ts` calls pass no `heldKeys` or an empty set: U-R8. M-U6, the opaque `continue` removed: U-G3. M-U7, a matched entry placed at mine's index: U-R3. M-U8, `localDeletes`/`taken` applied to opaque entries: U-R5 to U-R7.
- M-D1, Flow 1 not placed: D-R1. M-D2, Flow 1 kept even when digest-equal: R3. M-D3, no tombstone lift: D-R2, D-R6. M-D4, Flow 2 without the busy check: D-R7. M-D5, park instead of `need`: D-R3. M-D6, Flow 1b still parks: D-R4. M-D7, Flow 2 before the digest-less park: D-G2 variant. M-D8, `need` serves the wrong chunk: D-R3 content assertion and oracle.
- Mutants run in %TEMP% scratch copies.

## Risks and trade-offs
- R1: Flow 1 leaves the edit volatile until the next commit. It was not durable before either, because the peer's head already lacks it. D-R5 shows the commit follows.
- R2: Guard B has no "absent" entry. After a Flow 2 take, a stale writer that assigns a list without A is not caught. Today's peer adds have the same residual. A follow-up is proposed (Kind: scope cut).
- R3: lifting a tombstone lets late run writes land. The busy wait covers a live run (`utilityConversation.svelte.ts:2966-2969`), but not a run this page aborted by its own delete that is still unwinding (Gate 2 r1 F1): Flow 2 and Flow 1b also wait while the id has any run entry, aborted included, until `run.end()` (fix1-report.md). That covers the settle; the aborted run's late usage writes (estimated or reported, sub-tasks included) and, if the view was reopened, its last-prompt record may land in the restored copy (MC-15265, MC-15266, known limitation; Gate 2 r2 F2, r3 E-r3-1). Apply, encoder move and hooks run in one synchronous stretch (`index.ts:397-424`).
- R4: N4 keeps a broken character broken. The codec skips it each pass and keeps its saved copy, and the holder count keeps that skip possible (it never makes the id shared).
- R5 (known limitation): two duplicate variants park where a finer rule could merge. In one, the duplicate is an exact copy of the first entry and this page deleted the readable twin. In the other, the peer deleted the readable twin and kept A'. Both park safely and lose nothing.
- R7: after a Flow 2 restore, a conversation removed by delete-oldest comes back (MC-15260), so the list can sit above the count or total limit until the next prompt. The same over-cap class exists today for peer adds. One PR-body line.
- R6: none of this is reachable from the Node UI until S4b (#2455). Evidence is module-driven; #2710 owns the live check.

## Premises
- P1 REOPENED: converge guard entries are base digests only (`conversationMerge.ts:283-288`). The guard matches per identity (`guard.ts:73-77`). `written` holds non-reused units (`scoped.ts:995-1000`, `saveLoop.ts:2205`). CONFIRMED.
- P2 REOPENED: duplicate parks are at `:164-166` and `:198-201`. Boot placeholders come from `assemble.ts:274-302`. The read fetches first holders (`read.ts:154-158`). Placement is id-keyed (`:317`, `:332`, `:335`, `:350`). CONFIRMED.
- P3 REOPENED: a boot base lacks `uck:` keys and leaves a record-missing placeholder unregistered (`previousOfTree.ts:285-296`), so the read parks `structure` (`read.ts:163-179`). CONFIRMED; U-R2 demonstrates it.
- P4 REOPENED: delete-versus-edit parks at `:257-258` and `:294-296`, and the tombstoned add at `:303-305`. A local delete tombstones the id and keeps placeholders (`conversationStore.ts:595-603`). CONFIRMED.
- P5 REOPENED: `need` re-decides after `readEntityUnits` (`prepare.ts:1615-1616`, `index.ts:297-334`, `read.ts:68-101`). CONFIRMED; D-R3 demonstrates it.
- P6 REOPENED: the V3 early chats checks run at `v3.svelte.ts:1159-1162` and `:1577-1580`, before the restore. A shared id disables the skip (`scoped.ts:442-461`, `:671`, `:694-697`). CONFIRMED (Gate 1 executed `codecScoped.test.ts:735-745`).
- P7 REOPENED: the save pass skips a refused character and carries its saved copy (`scoped.ts:671-692`). CONFIRMED.
- P8 INHERITED, Gate 1 checked: after an applied fast-forward the attempt re-plans (`saveLoop.ts:2097-2131`). D-R5 decides.
- R-OQ1 RESOLVED: MC-15264 option (a), Kind: product ruling.
- R-OQ2 RESOLVED: MC-15263, Kind: product ruling. It replaces the tombstoned-add park clause of MC-14672; busy still waits.

## Finding dispositions
- F1 ADDRESSED: a holder-counted tolerance (S1); N4-R4; M-N4d and M-N4e. The old R5 sentence is corrected (R4).
- F2 ADDRESSED: `v3.svelte.ts` is in S1, with `replacementChatsProblem` judged against `selected` and `slotBefore`, before the restore; N4-R3 V3 rows; M-N4f.
- F3 ADDRESSED: placement is keyed by classified entry, and opaque entries are always `kept` (S3); U-R5 to U-R7; M-U8.
- F4 ADDRESSED: oracle clause (a) covers every take; D-R3 asserts content; N2-S includes a Flow 2 world; D-R2, D-R3, D-R4 and U-R7 call the oracle.
- E1 ADDRESSED (N4-G2 has its own builder). E2 ADDRESSED (the page is stated in N4-G1 and SN4). E3 ADDRESSED (`attemptReading` is new; the oracle takes `chain.params`).
- r2 G1 ADDRESSED: row U-R8 through the real run, and mutant M-U5b. E-a ADDRESSED (oracle (a) scope). E-b ADDRESSED (S3 wording). E-c ADDRESSED (U-R1 fixture, reused by U-R3..R7). E-d ADDRESSED (where `need` sits; the converge caveat). r2 non-blocking items adopted: non-throwing `heldKeys`, D-R6 `loadRealHost`, and the R7 note.
- Non-blocking items: the wider `need` is ADOPTED (S4). The classification-only parks are named as limitation R5.

## Open items
- O1: a production conversation oracle (push into `prepare.ts` `oracle`, a trip parks it, `index.ts:403-416`) is not proposed; this plan uses the test-side oracle as briefed.
- O2: the R2 follow-up issue, if the session wants it (proposed Kind: scope cut).
- Gate 2 needs executed red-before-green for every R row, especially U-R2, U-R5..R8, D-R3, D-R5 and D-R6.

Artifacts: this file only.
