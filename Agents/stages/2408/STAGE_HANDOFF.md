# STAGE_HANDOFF: hybridmem S3 (#2408), "Used memory (N)" footer, resolve, forget this

Session `hybridmem-s3`, 2026-12-22, branch `claude/hybridmem-s3` from origin/main c18a58532 (S1 #2549 and S2a #2557 merged). Refs #2406, #2413, #2150. Design and rulings: `Agents/stages/2406/PLAN.md` S3, `Agents/mc/hybridmem.md` MC-14494 to MC-14498; this stage's entries: `Agents/mc/hybridmem-s3.md` (MC-14510 to MC-14512).

## Built
- `memory/memorySources.ts`: `turnStandingNow` and `noteStandingNow`, which reuse the recall source rules (asking-id and owner-on checks dropped). A left-out turn is judged only after every other rule passed; a source in a deleted workspace is gone.
- `memory/usedMemoryView.ts` (new): `resolveUsedMemory(member, askingText, place)`. The reader is the member's own owner at the chat's live place. A gone row has `origin: null`. Matched words use the ranker's tokenizer, at most 5. No excerpt.
- `lib/Utility/memory/UsedMemory.svelte` (new) and its use under each assistant reply in `UtilityScreen.svelte`: count is `items.length` of the stored member as the store kept it; rows resolve only while open; "Forget this" only on `in` rows.
- `memoryActions.ts` `forgetRecalled`: assistant turn -> `suppressSource`, casual turn -> `leaveOutChatMessage`, note -> `setNoteDisabled`. A refused write is `refusal.fullLeftOut` only when the readable list holds `MAX_SUPPRESSIONS`, otherwise `refusal.fullSize` (Gate 2 F1).
- `memoryRefusalKey.ts` (operation `forget`, `CapKind` `entries`), `memoryNotice.ts`, 8 `en.ts` keys with all 7 locales (translator).
- No `data-part` was added.

## Evidence
- Whole dirs `src/ts/themePack`, `src/lang`, `src/lib/Utility`, `src/ts/process/utility`, `src/ts/storage`: 1128 files, 28653 tests passed (before the F1 fix; the four touched test files and `localeParity` re-run green after it).
- svelte-check: 0 errors.
- Mutants killed: M40, M41a/b, M42a/b, T43, the F1 cap mapping, and the two owed N1/N6 mutants (settle path and save-whole path: the shown reply's member must equal the stored, trimmed member). M43 holds structurally (the resolver takes only the member's owner); the T68 rows pin the behaviour.
- Gate 2: opus-reviewer round 1 [REJECT] (F1: byte-cap refusal shown as the 1000-message cap), fixed; round 2 fresh opus-reviewer [EDITORIAL], F1 closed by execution. Reports are session scratch.
- Also done: the owed `refusal.fullLeftOut` key and mapping from S2a.

## Open (editorial, not fixed)
- Test gaps: next-row focus after a forget, the asking text and place wiring in `UtilityScreen`, a mutant that counts unreadable entries in `forgetCap`.
- ko/ja/zh-Hant "Note" noun follows each locale's existing term; the maintainer owns Korean.
- Matched words for Chinese, Japanese and Korean show two-character pieces (MC-14510).
- No device rows; every check is a scratch test.

## Next
S2b (#2413 rest, bind-later) starts off current origin/main once lane A reports this PR merged. It reads the S2b section of `STAGE_HANDOFF.md` in `Agents/stages/2406/`. T68's binding is covered here by `newConversationRecord({ assistantId })`.
