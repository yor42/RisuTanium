# Stage handoff: iristitle (#2917)

- Deliverable: the PR of branch `claude/iristitle`, base 66924a127. Tier 1 (display only). Decisions: MC-16300, MC-16301 (`Agents/mc/iristitle.md`).
- Architecture: the title is worked out when it is shown, by `conversationTitle` in `src/ts/process/utility/conversations/conversationTitle.ts`, from the `importedFrom` marker and the live character list. Nothing saved changes, so 0.1.4 imports are named too, there is no migration, and two open pages have nothing to race on.
- Changed: the helper and its test; History, Hybrid Home (rows and run card), Reminders settings, the three memory lists, `usedMemoryView`, `runCommands`, the delete confirm and the asking-run line; key `irisHistoryNamed` in 8 locales. `irisHistoryRemovedCharacter` now has its call site.
- `HomeRunCard` takes `titleOf` as a prop instead of importing the helper: a static import pulls `stores.svelte` into the card and its test.
- Tests: with the helper forced to the stored title, 11 new tests fail; with the fix the changed and affected suites pass. Type check, build and the full suite: see the PR's CI.
- Gate 2: round 1 `[EDITORIAL]`, no substantive finding (`gate/g2-r1.md`). F1 is the known limitation below, F2 (a test name) is fixed.
- Known limitation: a scheduled reply's notification still says "Iris history". Its title is part of the entry stored on the host and of that entry's content hash (`schedulePrepare.ts`).
- Not covered by a test: `HomeHybrid` handing `conversationTitle` to the run card, and five one-line call sites the review names.
- Next stage: none. A future rename feature must let the user's title win over the computed one (MC-16300).
