# #1988 stage handoff (single stage)

- PR: claude/abort1988 -> main (this PR). Base origin/main 63025d4e5.
- Decisions: MC-11720 (containment only, no tree rebuild after an outside abort), MC-11721 (the two modules marks are included). Entries in `Agents/mc/abort1988.md`.

## Architecture
In `registerDbChangeEffects` (`src/ts/storage/dbChangeEffects.svelte.ts`), the preset, loadouts, plugins, pluginCustomStorage, 6a, modules slot, module reader, 6b-char and identity effects now follow the rule the 6b children already had. Each dependency-registering read runs in `try`, in the same order as before. A caught error is rethrown from a microtask. The save flag, the mark (in its own `try`) and the first-run flag run on every exit. New helper `containedSetting`. The 6b-char body became `runSelectedCharacter`, called inside a new `$effect`, so the effect tree is unchanged. The 6b-char front call stays the one deliberately uncontained throw (guard C4 keeps owner-first and shape-first observable).

## Files
- `src/ts/storage/dbChangeEffects.svelte.ts`
- `src/ts/storage/tests/chatFamilyThrows.svelte.test.ts` (C1 edited, C4 replaces the old 6b-char-mark guard, C2/C3/C5/C6/C7 added)
- `src/ts/storage/tests/settingsEffectThrows.svelte.test.ts` (new: settings S1-S5, identity I1-I3, modules MOD1-MOD4)

## Tests
- Red-before-green: 26 of 39 new or edited rows fail on base at their intended assertions. C4 and the 12 unchanged rows pass on both. Run by the implementer and independently by Gate 2.
- 6 targeted files (settingsEffectThrows, chatFamilyThrows, chatFamilyInserts, dbChangeEffects, .coverDeferral, .switchTo): 335/335. svelte-check: 0 errors.
- Mutants: the plan's set plus MM-* (A1) killed. Two accepted survivors (Gate 1 E4, E5): `charPreviousSel` placement on a front-throw path, and identity not retrying a character whose append or mark threw.
- Gate 1 and Gate 2: opus-reviewer, both [APPROVE] with no findings left open.

## Unresolved / known limitations
- Identity effect, production caller (no seed): if its first-run list read throws, the next run lists every present character. That is an extra save, never a lost one. The trigger is unrealistic and is noted in a code comment.
- An outside component effect that throws can still abort the 6b tree in the same flush. By MC-11720 no rebuild is built: the save side fails safe (narrowed pass re-reads uncovered chats, write hook, idle-net verdict MC-11570).
- Not taken (plan OI-2): tainting the snapshot when 6b-char's front throws.
- storesave PR 3 (#1958) edits the same file. The shared 6b helpers and the family code were left untouched; whichever PR lands second rebases.

## Next stage
None. #1988 is complete when this PR merges.