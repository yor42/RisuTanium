# Stage handoff: #942 PR1 done, next PR2 (#718 lore list drag)

- Completed: PR1 (shared Studio list-drag controller + regex list drag handle), branch `claude/718-drag`. Closes #942. PR2 stacks on it.
- Decisions: MC-5330, MC-5331, MC-5332 in `Agents/mc/718-942.md`. Handle is `tabindex=-1`, `aria-hidden`, `touch-none`; list change mid-drag ends the drag silently; only the `studioRegexMoved` key was added.
- Reusable pieces for PR2: `src/ts/studio/listDrag.svelte.ts` (`createListDrag<S,D>({scroller, resolveDrop, sameDrop, commit})`), `src/ts/windowing/layoutDrop.ts` (`dropIndexAt`, `dropLineAt`), `dragSession.ts` and `autoscroll.ts` unchanged.
- PR2 scope: lore list drag with a new `LoreMove` variant and drop into a folder; amends S7 spec 2.6, T17/T17a; opus-reviewer Gate 2; closes #718. Needs its own Tier 2 plan, Gate 1, and a Note 9 row.
- Unresolved: Note 9 touch row for PR1 is owed (lane A assigns the slot).
