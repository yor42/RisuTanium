### MC-7000 — #1227, 2026-12-03: the Iris sheet and proposal card take direction A "Margin"

Maintainer, 2026-12-03, AskUserQuestion in the #1227 session. Of three mocked directions (A "Margin", B "Companion", C "Ledger"), the Iris sheet and its proposal card take A: Iris replies as plain prose like the chat shell, the user's lines in small right-aligned bubbles, note lines on a thin side rule, and the proposal card as the one emphasised element (Before on a dashed muted rule, After on a solid rule on a lighter panel). The same pass fixes the light-scheme contrast defects (near-identical You and Iris bubbles, an invisible primary-button edge, red error text under 4.5:1, a field edge under 3:1) with theme tokens only, no new strings and no new theme parts.

### MC-7001 — #1227, 2026-12-03: the Iris handle is an icon-only 44 px sparkle button

Maintainer, 2026-12-03, AskUserQuestion in the #1227 session. The handle keeps the sparkle icon (an eye mark was rejected because it reads as a visibility toggle) and drops its visible "Open Iris" text; `language.iris.open` stays its accessible name and becomes its tooltip, so no locale changes. It is a 44 px circle in the floating-action column, styled per MC-7000; the sheet header shows the same sparkle beside the title.

### MC-7002 — #1227, 2026-12-03: the visual-novel modal keeps its sprite and behaviour and gets a chrome restyle to theme tokens

Maintainer, 2026-12-03, AskUserQuestion in the #1227 session. The optional novel view (MC-6897) is kept. Its chrome moves from hard-coded colours to theme tokens with 44 px controls; the sprite, typewriter, keys and Back handling stay as they are. The restyle is a separate commit so it can be dropped on its own.

### MC-7003 — #1227, 2026-12-03: the floating-action column moves below the chat header

Maintainer, 2026-12-03, AskUserQuestion in the #1227 session. The chat shell's floating-action column, traced from CSS to cover the header's "This chat" menu button at 360 px, moves below the header. Plugin floating buttons share the column and move with it; this is accepted as a shared-cause correction (MC-091) and confirmed on the owed Note 9 look.

### MC-7004 — #1227, 2026-12-03: the chat scrubber starts below the floating-action column while the column is shown

Maintainer, 2026-12-03, AskUserQuestion in the #1227 session. Moving the column below the header (MC-7003) puts the handle over the top of the chat scrubber's thumb range. Whenever the column is shown, the scrubber's track starts one handle row lower, so the handle never takes a tap meant for the thumb; the track is that much shorter. A column with two or more buttons still overlaps the track's top; that is a known limit.
