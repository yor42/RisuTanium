# Implementation checklist for #2983 (wins over plan-r1.md)

From Gate 1 round 1 (`gate1-r1.md`, `[EDITORIAL]`):

1. **E1.** The entry bound (2N plus kept moves) has one exception: a redo that ended as a mark. Name it in the code comment where the bound is stated. T14 check 3 allows one more entry per such mark, or leaves the check out for a run after one.
2. **E2.** "Never more than today" holds for one pass on the same history, not over time. Comments and test titles say "in one pass".
3. **E3.** The shared slot covers one move of a file. Moves in a chain (b to c, then a to b) have different `undoOf` lists and can take one more slot. One sentence in the helper's comment; no code for it.
4. **E4.** The wiki's Limits sentence is rewritten, not followed by a second one: 50 changes are counted, a change and its Undo count as one, and the copies can take up to about 100 MiB in total. The server readme gets its sentence as planned.
5. **T14** gets one more setting with a much lower bytes limit, so the condition on all copies is reached often (M4).

General:
6. The prototype and the reviewer's copy are references. The shipped code has no test switches, and it is written in the style of the file around it.
7. Comments state invariants and consequences, no history of the investigation, no line numbers.
8. `folderUndoRoom.test.ts`: remove every `console.log`, give the tests names that say the expected behaviour.
