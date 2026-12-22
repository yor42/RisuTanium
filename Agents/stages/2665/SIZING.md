# Sizing r2: batch #2538 + #2665 items 4 and 5 (plugin character shape check; store2 conversation merge convergence and wait)

Intended path: `Agents/stages/2665/SIZING.md` in worktree `.claude/worktrees/store2b` (branch `claude/store2b`, base `origin/main` `26b1065e2`). The designer role has no repository Write, so this full replacement sits in %TEMP% for the orchestrator to place. Read-only sizing; `file:line` on that base. Out of scope: #2699 (both-changed conflict row), #2700 (delete-vs-edit), #2701 (unreadable/duplicate) per MC-15120 (Kind: scope cut).

r2 changes: rulings recorded (Q1 -> MC-15121 option a, Q2 -> MC-15122 option a); setChatToIndex is in (O1 decided, P12); stub nuance (P1b); V2 proxy residual named (P13); C's overlap with S3a-2 named.

## Trigger
- #2538 (open): a non-list `chats` written into a character by a plugin passes `characterListProblem`/`singleCharacterProblem` (they check entry shape and id only), and the store2 split encoder then refuses that character on every pass.
- #2665 (open) item 4 = MC-14673 (scope cut, deferred turn-id convergence), now built under MC-15121 (Kind: product ruling). Item 5 = MC-14671 (park while busy), replaced by MC-15122 (Kind: product ruling: wait, no cap).
- MC-15123 (Kind: product ruling, derived): plugin character writes are refused when chats/messages have a shape the codec refuses. It lists the paths without setChatToIndex; r2 adds a derived note covering it (PLAN, Open items).

## Load-bearing premises
P1 (REOPENED r2). The codec's character read refuses, for a non-stub character:
- `chats` that is neither absent/null nor a list (`codec/split.ts:645` -> `codec/normalize.ts:131-139`);
- a chat slot that is not a non-null non-list object after JSON conversion, holes included (`split.ts:646-649`; holes become null in `normalize.ts:84-87`, Gate 1 r1 confirmed);
- a `message` that is neither absent/null nor a list, and a message slot that is not an object, holes and null included (`codec/chat.ts:65-71`, reached from `split.ts:653`).

P1b (REOPENED r2). A cold stub (`coldstorage` truthy) is refused with `StubRefusedError` before any chat is read (`split.ts:633`; `codec/stub.ts:76-80`), and the encoder takes none of a stub's chats (`stub.ts:15-18`). A stub built by `stubFromEntry` carries one well-formed dummy chat (`stub.ts:35-41`). So a shape check on every entry is stricter than the codec only for stubs, and accepts every stub the page builds.

P2 (INHERITED FROM SIZING r1; Gate 1 r1 CONFIRMED). The save encoder runs with `skipUnsavableCharacters: true` (`store2/saveEncoder.ts:749`, `:763`); `CodecInputError` is skippable (`split.ts:80-82`). Outcome today: the character is never saved again and is reported each pass (`codec/scoped.ts:671-692`); a shared chaId or skip-off caller throws the pass (`:694-697`).

P3 (REOPENED r2). Plugin write paths:
- V2/V3 `setDatabase`/`setDatabaseLite` -> `databaseWriteProblem` -> `characterListProblem` (`plugins/characterWriteCheck.ts:140-155`; callers in `plugins.svelte.ts`, V3 wrappers `apiV3/v3.svelte.ts:1281-1290`).
- V2 `getDatabase` proxy: the `set` trap checks only a top-level assignment of `characters`/`modules` (`plugins.svelte.ts:1004-1015`); see P13.
- V2 `setChar`, V3 `setChar`/`setCharacter` -> `singleCharacterProblem` (`plugins.svelte.ts:895`; V3 via `setGatedChar`); V3 `setCharacterToIndex` -> `singleCharacterProblem` (`v3.svelte.ts:1570`).
- In `characterListProblem` the loop `continue`s for a missing or usable id (`characterWriteCheck.ts:63-65`); `singleCharacterProblem` returns null for the same (`:94-96`). A new check must sit after `isCharacterEntry` and before these exits.
- `patchDatabase` refuses chat and message container paths (`plugins/patchGuards.ts:147-173`).

P4 (INHERITED FROM SIZING r1; NOT REOPENED by Gate 1). The setter transforms tolerate a non-list `chats`, so nothing throws before the assignment (`chatAltBridge.ts:309`, `retainedCarry.ts:130-149`, `process/chatIds.ts:84`, `:119`, `:331`, `memory/supaResume.ts:235`). DESIGNED, NOT DEMONSTRATED; A-R5 red-on-base depends on it.

P5 (INHERITED FROM SIZING r1). The fast-forward runs only for kind `node` (`fastForward/index.ts:237-239`). On Node no UI produces a busy conversation or scheduled import today (`src/lib/Utility/utilityGate.ts:12-14`; `schedules/scheduledRunBoot.ts:178`, `:192-199`). B and C are pre-S4b work (D0 `Agents/stages/2395/D0-DESIGN.md:340-343`, `:539`, `:686`).

P6 (INHERITED FROM SIZING r1; Gate 1 r1 CONFIRMED). Racing imports differ only in the assistant `at = seams.now()` (`schedules/scheduleIntake.ts:400`) and `record.updatedAt = assistant.at` (`conversations/conversationStore.ts:421`). Ids, user `at`, `sched`, preset, stored assistant turn and usage are deterministic (`scheduleIntake.ts:399-400`; `conversationUsage.ts:187-201`). A repeat import answers `exists` (`conversationStore.ts:416-418`). With one shared clock millisecond the two copies are byte-identical.

P7 (REOPENED r2). The merge parks on `host.busy(id)` at a changed peer entry (`fastForward/conversationMerge.ts:204`), a peer removal (`:215`) and a peer add (`:224`). An ordinary take arms Guard B with base digests for identities `next` re-keys (`:209-213`; `guard.ts:20-21`).

P8 (INHERITED FROM SIZING r1; Gate 1 r1 CONFIRMED). Whole-run wait: `prepare` returns `waits: WaitOn`; `run` returns `deferred` with `settled = settledWhen(!waitBlocked)`, 1 s re-check, 30 s waiting line (`index.ts:194-200`, `:336-355`; `defer.ts:8-37`; `prepare.ts:130-134`, `:1606`). `waits` is declared at `prepare.ts:1231`, after the conversation step at `:1108`.

P9 (INHERITED FROM SIZING r1; Gate 1 r1 PARTIALLY CONFIRMED). A Utility send that goes on to a reply writes the conversation in the same synchronous stretch as `preparing` (`utilityConversation.svelte.ts:1797-1803`, `:1860-1878`, `:1993`).

P10 (REOPENED r2). The read fetches only conversation units whose key the acknowledged encoding does not hold (`fastForward/read.ts:159-168`). `unitBytesOf` maps every unit of mine to `base[i].key` and is used only when mine is digest-equal to base (`conversationMerge.ts:84-91`, `:208`). `checkUnit` refuses bytes whose size or CRC differ from the Ref (`codec/assemble.ts:67-69`).

P11 (INHERITED FROM SIZING r1). G12 (`storage/tests/store2/conversationFastForward.test.ts:453-460`) models both pages adding the same ids; it stays a both-added park.

P12 (REOPENED r2). `setChatToIndexImpl` writes a chat into an existing slot only, with an id-holder check and no shape check (`apiV3/v3.svelte.ts:850-877`); it refuses by `console.warn` plus `throw`, writing nothing. `patchGuards.ts:172-173` tells plugins to use setChatToIndex for chats. Existing tests: `apiV3/tests/v3IdentityFill.svelte.test.ts` (`setChatToIndexImpl` describe).

P13 (REOPENED r2). `getDatabase()` returns the live `characters` array through the proxy `get` (`plugins.svelte.ts:994-997`); nested mutation (`characters[i].chats = {}`, `characters.push(bad)`, `characters[i] = bad`) bypasses the `set` trap. The same residual exists today for ids and `pluginV2`.

## Affected subsystems
- Plugin write checks (A): `src/ts/plugins/characterWriteCheck.ts`, `src/ts/plugins/apiV3/v3.svelte.ts` (`setChatToIndexImpl`).
- store2 fast-forward (B, C): `fastForward/conversationMerge.ts`, `prepare.ts` (WaitOn), `index.ts` (`waitBlocked`); doc comments in `conversationHost.ts` and `utilityConversation.svelte.ts` (`conversationBusyHere`). Critical contract: take/wait decisions over the acknowledged encoding; a wrong take or an advanced base without a take silently loses turns.
- Not touched: storage format, migrations, locales, `scheduleIntake.ts`, Node schedule/runner/server files.

## Smallest shared-cause corrections
- A: one structural predicate mirroring P1 on raw values, iterated by index so holes count; called from `characterListProblem` and `singleCharacterProblem` (after `isCharacterEntry`, before the id exits) and, per chat, from `setChatToIndexImpl`. Exotic `toJSON`/boxed values keep the skip-and-report outcome.
- B (MC-15121): in the changed-entry branch, take the peer's copy when turn ids are equal in order and the copies differ at most in `at` of turns and `record.updatedAt` (identical copies included).
- C (MC-15122): the three busy parks become a whole-run wait; after the wait the merge decides again over the live list.

## Size and entanglement
- A: small. B: small code, critical (a take). C: small code; its effect is mostly ordering until #2699 (P9).
- S3a-2 overlap (no shared files; `.claude/worktrees/nodes3a2`, base `6191496ce`): B turns D0 T3-19/F30's "loser parks" (`D0-DESIGN.md:342`, `:518`) into a converge. C turns S3a-2's runner "still fast-forwards and parks" (`Agents/stages/2452/PLAN-S3a2-r3.md:218`, `:269`; its runner calls `startUtilityRun`, so `conversationBusyHere` is true) into a wait, then a take after the run.

## Stages (one PR, one Gate 1, one Gate 2; one coder, serial slices)
S1 (A), S2 (C), S3 (B). Gate 2 by opus-reviewer; changed contract: fast-forward take/wait decisions over the acknowledged encoding.

## Rulings
- Q1 -> MC-15121 (Kind: product ruling), option a.
- Q2 -> MC-15122 (Kind: product ruling), option a, no cap.
- O1 -> setChatToIndex in; derived note proposed in PLAN (Kind: product ruling, derived from MC-15123).
