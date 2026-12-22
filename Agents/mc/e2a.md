# e2a decisions (#2640, Iris v2 E2a)

MC block MC-15240..MC-15249. Asked 2026-12-22 by the e2a ticket session (maintainer answers via AskUserQuestion); lane A folds these entries.

### MC-15240 — A duplicate of the built-in Iris carries the shipped Iris persona, 2026-12-22

Kind: product ruling. When the user duplicates the built-in Iris and the built-in has no persona of its own, the copy stores the installed build's Iris persona text (`BUILTIN_IRIS_PERSONA`) as its own `persona`, so it can start a Hybrid chat at once; the user can edit it afterwards. A built-in with its own persona is duplicated as today (the own persona is copied). Related: MC-15053, MC-13896.

### MC-15241 — The built-in Iris always falls back to the shipped Iris voice text, 2026-12-22

Kind: product ruling. With no persona of its own, the built-in Iris sends the installed build's Iris voice text, whatever the Iris voice setting (`acc.irisPersona`, Iris or Plain assistant) says; Reset restores that same text. The voice setting keeps its effect on the Iris sheet only. Related: MC-15053.

### MC-15242 — A `.bin` import that leaves Iris off also turns the built-in's reads off, 2026-12-22

Kind: product ruling. A `.bin` import does not carry the Iris switch, so Iris is off afterwards; the built-in's "Read app data" is then set off too, applying MC-15059 to that path (included in #2640). The record, its preset, its conversations and its other settings stay. Related: MC-15059, MC-14715.
