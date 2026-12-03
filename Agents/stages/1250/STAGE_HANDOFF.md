# #1250 stage handoff: Iris layout and text defects after the design pass

## Completed
- Branch `claude/1250-iris-layout`, closes #1250. Items 1 to 7 of the issue; ruling MC-7050 in `Agents/mc/1250-iris-layout.md`.
- Item 1: `ShellFloatingButtons` publishes the column's measured height; `ChatShell` exposes it as `--chat-floating-height` and the transcript padding and scroll padding grow by it while the column exists (fallback one handle). The scrubber is unchanged.
- Item 2: `src/lib/Others/irisListPin.ts` re-pins the sheet list to its end when its box shrinks (or the visual viewport resizes) while the reader rests at the end; a reader scrolled up is not moved.
- Item 3: the Iris sheet and novel roots use `z-[calc(var(--pattern-z-layer)-1)]`, the layer of the shell controls, and win the tie by DOM order (`.overlay-host` follows the chat surface). AlertComp (60) and toasts stay above.
- Item 4: `proposalAppliedStudioOff` and `proposalPartialStudioOff` name Settings > Accessibility and "Studio (preview)" in all 8 locales. Korean is a provisional proposal for the maintainer.
- Item 5: the novel sprite wrapper is bounded by the root (`top-0 bottom-55`, `max-h-full`), art unchanged. The wrapper is `pointer-events-none`, so a tap on the sprite now advances the dialogue.
- Item 6: the I0 dialog's "Show all" moved out of the scrolling body to a row above it; wording and focus unchanged.
- Item 7: `Agents/stages/1220/STAGE_HANDOFF.md` says "Index tab".

## Known limitations
- The z tie is won by DOM order; a theme pack that isolates the shell cannot break it from outside, but a pack restyling the shell root with `isolation` would hide the shell controls under the sheet (that is the intended order) and not the reverse.
- Other `.overlay-host` popups (z-50) still draw under the shell controls (same cause, not in this ticket).
- `Agents/mc/1236-i2.md` and `Agents/stages/1236/STAGE_HANDOFF.md` still say "Display & Audio" (closed records, left as is).
- The re-pin relies on the list box shrinking (Android WebView adjustResize) or a visual viewport resize.

## Owed device rows (Note 9, 360 px and real 411 px, synthetic data; no Tab S9, no Fold 7)
- L1/L2: first message's "More actions" tappable at scroll top, dark and light, with the handle only and with two plugin buttons; `elementFromPoint` at its centre returns the button.
- L3/L4: scrubber thumb clear of the handle; find bar open clears both rows.
- L5: sheet with the soft keyboard up, list pinned before: newest line visible; scrolled up before: stays.
- L7: unsupported-model row, no overlap with Jump to latest or the handle.
- L8: novel view with the keyboard up: sprite head in view; handle and Jump to latest not drawn over it.
- I0: "Show all" reachable without scrolling past Allow/Deny.
- Studio off: Apply outcome reads "Settings > Accessibility".
