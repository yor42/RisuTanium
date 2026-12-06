# MC entries, #1403 slash stage S5, 2026-12-06 (block 8440..8449)

Source: the #1403 S5 ticket session's AskUserQuestion answers of 2026-12-06, asked on the open items of the designer's S5 stage addendum (`Agents/stages/slash/S5-PLAN.md`). Every answer was the option the session recommended.

### MC-8440 — #1403: a failure inside a custom command puts the line back from the custom and names what ran inside it, 2026-12-06

When a command inside a custom command's expansion fails after earlier commands of that expansion already ran (for example `/c` stored as `/send a | /preset zz`, and `/preset zz` fails), the message box gets the typed line back from the custom on (`/c ...`), and the notice names what already ran inside it ("Already ran: /c (/send)"). The stored expansion text never appears in the draft. Sending again repeats what already ran, and the notice says so. This extends the R28 partial put-back (top-level segments only) to expansions. Chosen over putting back the rest of the custom's own stored text (exposes the stored commands and runs them as a typed line, not as `/c`) and over putting back from the custom with no extra naming. Confidence: high (maintainer answer, the session's recommended option).

### MC-8441 — #1403: the Slash commands editor is a second view on the settings shell's Shortcuts page, 2026-12-06

In the new settings shell, the custom slash command editor is a second view, "Slash commands", on the Shortcuts page beside the hotkeys; the shell's page count and order stay as specified. The legacy settings screen gets its own menu entry for the editor. Chosen over a new thirteenth page after Shortcuts (changes the specified page order) and over a view on the Input page. Confidence: high (maintainer answer, the session's recommended option).

### MC-8442 — #1403: an unknown command inside a custom command fails the custom with a toast and puts the line back, 2026-12-06

When a custom command's expansion contains a command that does not exist (for example `/c` stored as `/sned hi`), typing `/c` is a failure of the custom under the failure rule (R13 "not found"): a toast names `/c` and the unknown command, the message box gets the typed line back from `/c`, and nothing is posted. From a trigger line the toast shows and the line stops, as any failure in a trigger line does. If earlier commands inside the custom already ran, MC-8440 applies. A command inside the custom that returns nothing for another reason (a declined trigger ask, the chat gone, Stop) stays silent. Chosen over consuming the line silently, as an unknown command after a writing command does today. Confidence: high (maintainer answer, the session's recommended option).
