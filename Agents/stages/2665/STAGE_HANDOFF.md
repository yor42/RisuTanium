# Stage handoff: #2538 + #2665 items 4 and 5 (store2b)

Branch `claude/store2b` off `origin/main` `26b1065e2`. Tier 2, critical (persisted read/write lifecycle, dirty tracking). Plan `PLAN.md` r2, sizing `SIZING.md`. Rulings: `Agents/mc/store2b.md` (MC-15120..MC-15125).

## Outcome
- A (#2538): `characterWriteCheck.ts` refuses a character or chat write whose `chats`/`message` shape the store2 codec refuses (setDatabase/Lite, V2 proxy assignment of `characters`, setChar/setCharacter, setCharacterToIndex, setChatToIndex). The shape check runs before an archived target is restored. Nested mutation through the V2 `getDatabase` proxy stays unchecked (known limitation, as for ids and `pluginV2`).
- C (#2665 item 5, MC-15122): a conversation busy here (live run or preparing) now makes the fast-forward wait on the existing whole-run wait, no cap; `conversationMerge.ts`, `prepare.ts` (`WaitOn.conversations`), `index.ts` (`waitBlocked`). A run that wrote the conversation still parks as both-changed (#2699).
- B (#2665 item 4, MC-15121): both-changed copies with equal turn ids in order that differ only in turn `at` and record `updatedAt` (identical included) converge to the peer's copy.
- No format change, migration, locale key or Node schedule/runner file.

## Left out (MC-15120, MC-15125)
#2699 conflict row, #2700 delete-vs-edit, #2701 unreadable/duplicate; #2709 small follow-ups; #2710 live check.

## Gates
Gate 1 r1 [REJECT] (F1 identical copies parked), r2 [EDITORIAL]. Gate 2 r1 [REJECT] (F1 archived-target ordering untested, fixed test-only), r2 [APPROVE]. Reports `g1-r*.md`, `g2-r*.md`, slice reports `s1-report.md`, `s23-report.md`, `fix1-report.md`.

## Evidence
Red before green: S1 97 failed then 290 pass; S2+S3 18 of 59 failed on base then pass; mutants killed (M-B1a equivalent). svelte-check 0 errors per coder; CI is the full run. Two `ffPresetInUse.test.ts` failures and two G8 timeouts in a whole-plugins run are reported as pre-existing; CI decides.

## Notes for others
- S3a-2 (#2452): B turns "loser parks" into a converge; C makes a runner's own live run wait instead of park (R4 in PLAN). No shared files.
- B and C are unreachable from the Node UI until S4b (#2455); they are covered by module-driven tests only. D1: a converge under a marked pass ends as a saved pass with no commit (checked by reading for the real port).
- R8: a park that refused a preparing send via `cannotSaveNow` becomes a wait.
