# Checklist for #3046 (Gate 1 round 2, [EDITORIAL])

Binding for every coder. It wins over DESIGN.md (r3) where they differ. Every report answers each item it touches: met, not met, or amendment requested.

1. **The asked folder is checked again right before the change (E1).** In `runResume`, before `callTool`: when the entry has a `folderKey`, the `rootKey` of `folderTargetOf(loop.state, args)` must equal it. Another key, or no target, lands as unavailable and the call is not sent. An entry without a key (every server entry) is not compared.
2. **"Always" picks the opened folder by that key (E1)**, never by its name or place in the list. No such folder open: it counts as failed and nothing is set.
3. T14 gains: two remembered folders with the same name, the asked one unplugged, Allow pressed. Nothing is written in the other folder. T15 gains the same for "Always". Mutants: M36, the comparison before the call is left out (T14); M37, "Always" picks by name (T15).
4. **Kept landing and a restore (E2).** The rule is: the restore stopped before this file was cleared, then the next pass lands it; this file was cleared, whether or not the restore then landed, then the landing is forgotten and the next start shows the notice. The second case after a refused restore is a known limitation.
5. T29 keeps its third part whole: the rejected write, and "the next pass makes the change once". It is the part that is certain to catch M2.
6. Seeded entries get `folderKey` the way `build` adds it. Without it an approval reads as void.
7. Mutant M38: `endStopped` lands before it ends the run (T27).
8. On the server `build` adds no `folderKey` member at all, not even an undefined one that a compare could see.

Added after stage 1 (orchestrator):

9. **A read-only conversation is never edited.** `withdrawScheduledTurn` refuses with `read-only` when `readOnlyReason` answers one, like the card writers do. `takeBack` then answers false (the entry is left out of the pass), and the landing answers 423 before it changes anything. T10 gains the case.
10. The desktop's `finish` is built from `finishCheck`, the landing and `finishRemove`. No path calls `finishRemove` without a covered save, except for a schedule or conversation that is gone (I2).
11. The two closed lists name the new parts: `./toolPausesFile` in `scheduleModuleGraph.test.ts` (dynamic imports of the restore step) and `withdrawScheduledTurn` in `conversationStore.svelte.test.ts` (writer exports).
