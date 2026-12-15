# MC entries from the #1682 stage 4 (module-manager data import) ticket session

Block MC-12130..12139. Source: the #1682 stage 4 ticket session, 2026-12-15. Authority: MC-9965, MC-9966, MC-9969.7, .11, .12, MC-11893, MC-12060..12069, MC-12080..12087. Shape evidence: scratch `%TEMP%\risu-b715\1682\s4\shape.md` (read-only static reading of module-manager v2.2.3; two decision-critical offsets checked again by the orchestrator).

### MC-12130 — #1682 stage 4: on a name or persona conflict the app's value wins, 2026-12-15

When a module-manager preset name already exists among the fork's module presets (ignoring case), or a persona already has a fork module set, the import keeps the fork's value and counts the skipped item in its report.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-9969.11, MC-12063.

### MC-12131 — #1682 stage 4: module-manager's device defaults are copied only where the fork has none, 2026-12-15

module-manager's phone and PC default presets become the fork's phone and PC defaults only when the fork has no default for that device kind and the named preset was imported. A fork default is never replaced.

Amended the same day after the senior-advisor challenge (AskUserQuestion): module-manager switched by device only when both defaults were set, so the import copies the defaults only when module-manager had both, each still only where the fork has none. A lone default is skipped and counted.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-11892, MC-12066.

### MC-12132 — #1682 stage 4: persona modules module-manager copied into characters stay, 2026-12-15

The import does not change any character's module list. module-manager's record of the persona modules it copied into characters (`personaInjectedToChar`) can list ids a character also had on its own, so removing them could drop real data.

- Tag: maintainer decision (AskUserQuestion; persisted data). Related: MC-12080, MC-9966.

### MC-12133 — #1682 stage 4: the import is offered on the Modules page and runs from the Data row, 2026-12-15

When module-manager data is found, the Modules settings page offers the import once (Import or Not now, remembered per source, MC-9969.7). The manual "Import plugin data" row in Settings > Data runs it too.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-9969.7, MC-9969.8, MC-11898.

### MC-12134 — #1682 stage 4: producer shapes the import reads, 2026-12-15

From the static reading of module-manager v2.2.3 (no execution): a preset value is an array of `{id, enabled, globalEnabled}`, but the active preset can be stored as `{moduleStates, globalEnabledIds}`, and the import reads both; the fork preset takes the globally enabled ids. Persona sets are keyed by persona id with module id values. Hidden modules are full module objects without the `enabled` key. Asset folders carry only `id`, `name` and `order`, nesting is a `/` path inside `name`, and the import shows it as "Parent / Child". Modules match by id. Older plugin versions are not evidenced.

- Tag: orchestrator reading of evidence (no maintainer decision). Related: MC-9969.12.

### MC-12135 — #1682 stage 4: a hidden module's stale id leaves the global enabled list, 2026-12-15

When the import adds a hidden module as a row, it removes that module's id from the global enabled list in the same step, and Undo puts it back. Character and chat module lists stay unchanged (MC-12132); the report counts hidden modules a character or chat still turns on.

Amended the same day (AskUserQuestion): the count covers loaded characters, chats and persona sets, including namespace matches. Archived characters are not loaded and not checked, and the report says so.

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-12132, MC-12134.

### MC-12136 — #1682 stage 4: Undo keeps imported items edited since, 2026-12-15

The import's Undo removes only imported rows, presets and persona sets that are unchanged since the import, and its note names the ones it kept (the stage 1 plugin-import rule, not the module-file import rule MC-2571).

- Tag: maintainer decision (AskUserQuestion; product). Related: MC-9969.7, MC-11898.

### MC-12137 — #1682 stage 4: module-manager lists an imported hidden module twice, accepted, 2026-12-15

The import leaves module-manager's hidden list in place (MC-9966), so while module-manager still runs, or after a `.bin` goes to upstream, module-manager lists each imported hidden module twice. Accepted as a known limitation; the import note tells the user to turn module-manager off.

- Tag: maintainer decision (AskUserQuestion; accepted limitation). Related: MC-9966, MC-175.

### MC-12138 — #1682 stage 4: imported hidden modules with low-level access get no prompt, 2026-12-15

A hidden module with low-level access becomes a module row without the module-file import's low-level access prompt. It is the user's own stored module, it stays off, and a `.bin` restore carries such modules without a prompt too.

Amended the same day (AskUserQuestion): "it stays off" holds only when nothing names the module's id or namespace. A hidden module with low-level access that a loaded character, chat, persona set, the global list or the integration string would turn on at once is skipped and named in the report; the others import without a prompt.

- Tag: maintainer decision (AskUserQuestion; security-adjacent). Related: MC-12135.

### MC-12139 — #1682 stage 4: orchestrator readings for the import plan, 2026-12-15

Not maintainer decisions; recorded at plan time (designer recommendations adopted by the orchestrator). A fork preset leaves out modules the same module-manager preset marks hidden, as the plugin's own apply does. Only a leaf empty folder is created, never empty intermediate parents. Whichever import filed an asset first counts as the app's value for the other (a full run does AssetGod first; the Modules page offer can run module-manager first). Persona ids that no persona holds are skipped and counted. Preset names over 50 units are skipped and counted, not cut. An empty module-manager preset is skipped and counted, since the plugin treats it as "capture the current state" and as a default it would turn every module off. A row whose save cannot be confirmed stays in memory and the run stops without marking done, so a rerun finishes it (MC-9969.7). Editor `_id` keys inside imported module bodies are kept as module-manager left them. For the MC-12138 skip, the modules a copied device default preset names count as turning the module on, since the next launch would apply that default without a prompt (Gate 1 round 2 E6; the stricter of the two options).

- Tag: orchestrator reading (implementation choice inside MC-12130..12138). Related: MC-9969.11, MC-12063, MC-12087.
