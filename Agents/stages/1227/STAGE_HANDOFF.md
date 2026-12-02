# #1227 stage handoff: Iris visual pass

## Completed
- PR on branch `claude/1227-design` (closes #1227). Commit 1: the handle, the floating-action column below the header, the scrubber shortened while the column is shown, the Iris sheet and the proposal card, plus tests. Commit 2: the visual-novel modal chrome moved to theme tokens and 44 px controls. Commit 2 can be dropped on its own.
- Maintainer rulings: MC-7000..7004 in `Agents/mc/1227-design.md`. Direction A "Margin" for the sheet and card, an icon-only 44 px sparkle handle, the novel modal restyled (sprite and behaviour unchanged), the column moved below the header, and the scrubber starting below the column.

## Architectural decisions
- Visual only. No handler, store, text, Back-handling or `src/ts/iris` change. The only text change is that the handle drops its visible "Open Iris"; it keeps that text as its aria-label and title. No locale change.
- The sheet and card live in `.overlay-host`, so they use only the Tailwind scheme utilities, which the overlay host remaps. The handle and the column use the chat-shell `--nexus-*` tokens. No new data-part. The novel modal keeps `bg-black/60` and `bg-black/70` scrims, because reading `--nexus-shade-rgb` there would add a shared-token consumer (Gate 1 round 1 F1).
- Light-scheme contrast fixes:
  - You bubbles and Iris rows are told apart by shape and border, not by two near-equal greys.
  - Primary buttons carry a `borderc` edge.
  - Error text is `textcolor`, with a draculared rule and glyph.
  - The field edge is `borderc`.

## Tests
- The new structural and contrast tests: `src/lib/Others/irisSchemeContrast.test*.ts` and `src/lib/Others/irisChromeTokens.test.ts`, plus additions to the existing Iris, ShellFloatingButtons and layoutStacking tests. The labelled reproducers failed on the base before the fix. The details are in the PR body.

## Owed device rows (Note 9, 360 px, synthetic data; lane A schedules the single phone look)
- L1: the handle in the column, dark. The header ⋮ opens "This chat" by tap (this discharges I1-1 of #1217). The first message's controls are reachable at scroll top.
- L2: the same in the light scheme.
- L3: a long chat at the top with the scrubber visible: the thumb is clear of the handle (MC-7004).
- L4: the find bar open: the column clears both rows.
- L5: the sheet with the soft keyboard up. The composer rides above the keyboard, the focus ring shows and the newest line is visible (I1-2).
- L6: the proposal card, light and dark: Before/After, the Apply edge and the link warning.
- L7: the unsupported-model row, light.
- L8: the novel view, light and dark: controls, name tag, input with the keyboard up, the sprite unchanged.
- PC CDP: forced-colors emulation (handle ring and focus) and `html.rm` (the typing dots are static).

## Known limitations
- A column with two or more buttons still overlaps the top of the scrubber track (MC-7004).
- `chat-new-message` has no right safe-area inset, as before.
- A pack that recolours the overlay `selected` can leave `risu-on-selected` text low-contrast (pack territory, MC-3638).

## Next
- None planned. If L5 shows the newest line scrolled out when the keyboard opens, the re-pin is a behaviour fix for a separate ticket.
