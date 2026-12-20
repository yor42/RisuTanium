### MC-13880 — MC-7887 is superseded for the Hybrid voice work
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (Hybrid voice tracker #2373, tickets #2366-#2372): MC-7887 ("the first Hybrid has no TTS") is superseded for the Hybrid voice work.

### MC-13881 — Hybrid voice follows the proposal's own rules; MC-204 stays for roleplay characters
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2373): for Hybrid voice the proposal's own rules in `Agents/Hybrid-Voice-Proposal.md` win: revised-prefix, continue, and speech-safe projection. MC-204 items 2, 4 and 5 (CBS parse, continuation-only, speak-from-first-change) stay for roleplay characters only. Hybrid persona text stays literal (MC-7889).

### MC-13882 — a user-defined speech connection may need a new provider or slot kind
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (ticket #2368): a user-defined speech connection may need a new ConnectionProvider or slot kind, which is a persisted-format change (MC-175 round-trip). The #2368 session first verifies how upstream `.bin` and `.rtb` treat an unknown provider and asks the maintainer before any format change. The maintainer accepts keeping speech connections device-local and out of `.bin` as the alternative.

### MC-13883 — Iris v2 becomes the built-in default assistant on the Hybrid assistant engine
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2377): Iris becomes the built-in default assistant on the Hybrid assistant engine, and the old read-only sheet is retired after parity, with history kept (MC-6896). Edits by Iris or other assistants are propose-then-apply; creating or deleting a character also needs user approval. The built-in workspace is a virtual read/write view of app data through typed tools, never raw files, keys or credentials. Design goal: integrate the backend with Hybrid chat to cut complexity. A community plugin (a local plugin) serves as inspiration for ideas only (MC-027).

### MC-13884 — Hybrid voice conflict list item (d) approved
Maintainer ruling, answered via AskUserQuestion, 2026-12-20 (tracker #2373): item (d) of the Hybrid voice conflict list is approved.
