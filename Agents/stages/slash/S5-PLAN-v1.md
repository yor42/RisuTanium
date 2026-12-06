STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Slash S5 stage plan addendum v1 (#1403), designer, 2026-12-06

## Summary
- A delta on Gate-1-accepted PLAN.md v4 S5 (format v1, I1-I15, T5.1-T5.20, M5.1-M5.23, R-g/R-h/R-i) plus A2 and A6, built on the S3b exports (STAGE_HANDOFF top section). Base: origin/main 1eb44fbd0, worktree `slash-s5`, clean. Every citation is on this base.
- Storage, `.rtb`, `.bin` and import premises are unchanged from P1/P2 (lines moved only). The 14-step `perKind` chain gets a 15th step.
- Four gaps the re-read found: (1) the fork's settings shell (`SettingsSurface.svelte` picks `SettingsShell` when eligible) needs a page registry entry and a branch, not only `Settings.svelte`; (2) the autocomplete row reads only `descKey`, so `SlashSuggest.svelte` must render a custom description; (3) `FailKey` and `CommandLine` live in `commandShortcuts.ts`; (4) R28 put-back is undefined for a failure inside an expansion, and an inner follow-up would make the composer walk back over a custom that already ran.
- The expansion runs its segments through `runCommand` on the same `line`, `ctx`, `recursion` and `shared` (A2), never through a nested `processMultiCommand`. A nested call would count as a second open line, so a `/new` inside an expansion could not switch (MC-8373).
- Two product questions (Q1 put-back inside an expansion, Q2 where the editor sits in the settings shell). Only the rows named there depend on them.
- Three coder dispatches, one writer at a time: A engine (Opus), B persistence/export/import (Opus), C editor/suggest/settings (Sonnet), then the translator and one Gate 2 (opus-reviewer).
- All tests: DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
In scope: PLAN.md S5 as written (format v1, container/record rules, validation, duplicates, editor writes and UI, expansion kinds, slots, limits, R16, R22, storage) plus A2, A6, the gaps above, and the answers to Q1/Q2.
Out of scope (unchanged from PLAN): Utility customs (`surfaces` reserved), aliases, per-character/module customs (R3), REQ token (R9), the pre-existing unknown-`/x` `refuseGeneration` gap, names containing `"`.

## Approach and stages
Only the delta from PLAN.md S5 is spelled out here.

**E1 Format and pure model (`src/ts/process/customCommands.ts`, new; no UI or app imports).**
- Format note and `type CustomCommandRecord = {v: 1, id?: string, name: string, expansion: string, description?: string, surfaces?: ('chat'|'utility')[]}`. `Database.slashCommands?: CustomCommandRecord[]` in `database.svelte.ts`, with a doc comment in the style of `utilityMcpServers` (config-root, never in a `.bin`, carried by the full `.rtb`, unreadable kept).
- `readCustoms(stored: unknown): CustomView[]` returns `[]` for any non-array value (I13, M5.14). Each view holds `{raw, index, readable, valid, active, name: string|null, description: string|null, kind: 'text'|'command'|null, badge}`. `readable` means `v === 1` and string `name` and `expansion`. `description` is a string or null (M5.22). Badge order: unreadable > invalid > shadowed > duplicate > utility-only.
- `BUILTIN_NAMES`: every `names` member of `BUILTIN_COMMANDS` on every surface. R8 refuses built-in names and aliases, so a custom named `compact` or `skill` is shadowed even though those built-ins are Utility-only.
- `activeCustoms(stored, surface)`: the active views in stored order, first valid wins (I3). On `'utility'` it returns `[]` in v1 (T5.18).
- `findActiveCustom(stored, name, slashed)`: null unless `slashed` (R29, M5.20). Compares `name.toLowerCase()` with the active names (R20 G8: lookup is case-insensitive). Built-ins match first in `commandParser` and stay case-sensitive, so `/Send` falls through to unknown exactly as on base: a stored `send` is shadowed.
- `validate(fields, list, self)`: PLAN rules. The command-name token is the first non-empty token of `segment.split(' ')` after an optional `/`, the same cut `commandParser` makes, so `/send\n{{arg}}` is refused. Names must be unique, case-insensitive, against every object entry that has a string `name`, unreadable ones included (R-i, M5.40). There is a 100-entry cap on array length.
- `kindOf(stored)`: `stored.trimStart().startsWith('/') ? 'command' : 'text'` (M5.6).
- `fillSlots(text, rawArg)`: one regex pass `/\{\{arg([1-9])?\}\}/g`. `{{arg}}` is `rawArg` (leading space trimmed). `{{argN}}` is `cutSlashArgs(rawArg)[N-1] ?? ''`. Note that S4's cut drops an explicit `""`, which shifts later positions (documented). Substituted values are never scanned again (M5.24).
- Editor writers, all pure over the live array, returning a new array or a refusal: `addCustom`, `editCustom`, `renameUnreadable`, `removeCustom`. Each finds its element by string `id`, else by `===` against the live (proxy) elements, as `removeServerRecord` does (`mcpServerModel.svelte.ts:464-509`). A miss returns `'changed'` (M5.41).
  - Edit writes `{...original, name, expansion}`. Description: a non-empty field sets the string; an empty field deletes the key when the original was a string or absent, and keeps a non-string original (PLAN "treated as absent and kept"; M5.35).
  - Rename writes `{...original, name}` (R30, M5.15). A non-object entry can only be removed.
- `customHelp(stored)`: `\n# /name` plus `\n- description` (string only) for each active custom, after the built-ins (R20 G10).

**E2 Engine (`command.ts`, `runShared.ts`, `commandShortcuts.ts`, `commandRegistry.ts`).**
- `RunShared` gains `expansions: number` and `depth: number`, both 0 in `createRunShared` (`runShared.ts:57-58`).
- `commandRegistry.ts`: export `customCommandEntry(name)`, which builds `{id: 'custom:'+name, names: [name], origin: 'custom', upstream: false, surfaces: ['chat'], writes: true, triggerAsk: true, quotedNamed: [], args: [{name: 'text', optional: true}], descKey: 'slashDescCustom'}`. It is only for `noteWrite` and the R22 ask, never added to `BUILTIN_COMMANDS`.
- `runCommand` (`command.ts:274-336`): after `commandParser` and with `entry === null`, `const custom = findActiveCustom(DBState.db.slashCommands, commandName, slashed)`. If one is found: `ctx.noteWrite?.()` (synchronous, before any await; I2), then `return runCustom(custom, rawArg, pipe, ctx, line, index, recursion)`. The built-in lookup stays first (M5.1).
- `runCustom`:
  1. `const shared = line.shared`.
  2. If `shared.depth >= 3 || shared.expansions >= 16`, fail with `slashFailCustomLimit(name)` through the same `fail` closure the shortcut branch builds (R13: toast, `failedAt ??= index`, `false`). So depth 3 and 16 expansions are allowed; the 4th level and the 17th expansion fail (M5.3, M5.29).
  3. Otherwise `shared.expansions++; shared.depth++; try {...} finally { shared.depth-- }` (M5.4, M5.28).
  - Text kind: `runTextCustom` (R22, below).
  - Command kind: `splitCommandLine(stored)` on the stored text first (M5.5). Each segment is `fillSegment` (the name token and its leading `/` kept, slots filled only in the text after the name token), then `await runCommand(filled, innerPipe, ctx, line, index, recursion)`. The inner pipe starts as the outer `pipe`. The first `false` returns `false`, and the last inner pipe is returned.
  - The same `ctx` carries `source`, `signal`, `ownsWindow`, `lowLevelAccess`, `triggerSource` and `noteWrite`. The same `line` carries `subject`, `hint`, `ownsWindow`, `shared` and `switchTo` (A2, M5.7, M5.30). Every inner command reports the outer segment `index` to `fail`, follow-ups and `failedAt` (M5.27).
  - Inner commands go through `runCommand`, not `processCommand`, so they never push `line.ran`. `processCommand` pushes `/name` once for a custom segment that returned non-false, even if it deferred a follow-up (M5.25).
- `runTextCustom` (R22; PLAN: own path, never `/multisend`):
  1. A trigger-run line asks: `const yes = await askTrigger(customCommandEntry(name), '/name ' + rawArg.trim(), {shared, from: ctx.triggerSource, subject: line.subject, signal})`, the same closure the shortcut branch uses (`command.ts:328-333`); a no gives a silent `false` (M5.32).
  2. Resolve `line.subject`. Compute `generates = sendRefusalIn(key) === null && (line.ownsWindow === true || !composerWindowFor(key))` before the push, as at `command.ts:508-509` (M5.31).
  3. Push `{role: 'user', data: fillSlots(stored, rawArg)}`, call `subject.mark()`, then `if (generates) await sendChat(-1, {origin, originHint: line.hint, signal})`. There is no `clear`, no `|||` split and no `refuseGeneration` (M5.18). Return `''`.
  - Reading of PLAN "no wait": the line awaits `sendChat` as a one-segment `/multisend` does (R22 "behaves as a one-segment /multisend"), and no reply is queued for later. Gate 1 to confirm this reading.
- `?` handler (`command.ts:590-593`): `generatedHelp(BUILTIN_COMMANDS) + customHelp(DBState.db.slashCommands)`. `alertMd` renders through `ParseMarkdown` (`AlertComp.svelte:519-523`).
- `export function composerTextExpansion(draft, stored): string | null` in `command.ts` (it already has `splitCommandLine` and `commandParser`, and `customCommands.ts` must not import `command.ts`). It returns the filled text only when the draft is exactly one segment whose command has no built-in entry and is an active **text** custom. Otherwise it returns null.
- `commandShortcuts.ts`: `FailKey` gains `slashFailCustomLimit`. Under Q1 option A, `CommandLine` gains `ranInside: string[]`.

**E3 Composer (`composerActions.svelte.ts`, R16 and put-back).**
- Replace the peek test at `:307`:
  - `const draft = composerDrafts.peek(origin).messageInput; const textExpansion = draft.startsWith('/') ? composerTextExpansion(draft, DBState.db.slashCommands) : null`.
  - Ask `refuseGeneration` when `!draft.startsWith('/') || textExpansion !== null` (M5.17). A refusal ends the work handle and takes nothing, so the typed line stays (M5.36).
  - Peek, refuse and take stay in one synchronous stretch, as today (`:307-326`).
- After the take: `let workingText = textExpansion ?? takenMessageInput`. The slash branch condition becomes `textExpansion === null && workingText.startsWith('/')`, so a substituted expansion that starts with `/` is sent as text (T5.4).
  - A later `'refused'` exit puts back `textToPutBack(record)`, which is the typed line.
  - An empty expansion (`{{arg}}` with no argument) takes the existing empty-send path, as typed empty text does (R-s5b).
- Put-back (`:403-438`): `putBackSegments` excludes every index with a `ran` entry other than `/setinput`. Before S5 no index is both ran and deferred, so existing lines behave the same. With S5, a custom that ran and deferred an inner follow-up is never walked back over (M5.26). Under Q1 option A, `line.ranInside` names are appended to `slashNoticeRan`.

**E4 Persistence, export, import (B).**
- `settingsFields.ts:189-215`: add `'slashCommands'` to `EXCLUDED_BY_NAME` with a comment line (N4, M5.23).
- `backuplocal.ts`:
  - `delete plain.slashCommands` beside `:345` (M5.10).
  - `slashCommandsLeftOut(db): {names, unreadable}`, modelled on `mcpServersLeftOut` (`:1144-1153`): one label per array entry (string non-blank `name`, else `#n`), and `['#1']` for a defined non-array container. `unreadable` counts entries `readCustoms` marks unreadable, or 1 for a non-array container.
  - `confirmOmitSlashCommands(session, left)`, modelled on `:1160-1169`, appended as step 15 after `confirmOmitMcpServers` in `perKind` (`:1254-1267`, M5.8). Pass `slashCommands: slashCommandsLeftOut(db)` into the summary call (`:1272`).
  - Update the "fourteen per-kind prompts" doc comment (`:1240`).
- `binLeaveOut.ts`: `BinLeaveOutInput.slashCommands: {names, unreadable}` (required, so every caller states it). The union gains `{kind: 'slashCommands', count, unreadable, names}`, pushed last when `names.length > 0` (M5.9). Existing `NONE` fixtures in `binLeaveOut.test.ts` and `dataLeaveOutSheet.test.ts` gain the field. The new kind is appended last, so `summary[13]` stays `mcpServers`.
- `dataLeaveOutSheet.ts`: a `case 'slashCommands'` in both switches (`:102-111`, `:132-151`). The case adds an app item and a named line (`shownPromptNames(names)`).
- Import:
  - `importTree.ts`: `ImportRequest.slashCommands?: JsonValue` (doc as `:107`). Add `'slashCommands'` to both Pick lists (`:283`, `:445`). In `applyImportOverlay`, `delete database.slashCommands`, then set `structuredClone(request.slashCommands)` when defined (M5.11, M5.12).
  - `importStream.ts:67` Pick.
  - `storeImport.ts`: `pageSlashCommands(db) = toPlainJson(db.slashCommands)`, passed at `:942` and `:982`.
  - A boot import passes no carry, so the file key is dropped.
- Unchanged: `versions.ts`, `manifest.ts`, `allowedDbKeys`, `split.ts`/`assemble.ts` (config-root passthrough).

**E5 Editor, suggest, settings (C).**
- New `src/lib/Setting/Pages/SlashCommandsSettings.svelte`. It lives under `Setting/Pages` so the `SettingsShell` scheme-class census (`schemeClasses.test.ts`, root `src/lib/SettingsShell`) is untouched, and it is hosted as a legacy view.
  - Theme tokens only. No new `data-part` (use `data-testid`), so `areaParts.ts` is untouched.
  - Rows are sorted alphabetically by string name, case-insensitive; entries without one follow in stored order. Each row shows its badges and kind ("sends text" / "runs commands").
  - Edit form: validate on blur, per-field messages, counters (32/2000/120), Save disabled while invalid, no test button. Delete asks first.
  - Unreadable object rows offer Rename and Delete; non-object rows Delete only.
  - A defined non-array container shows the read-only notice, with no add, no Save and no write.
  - Writes call the E1 writers in one synchronous step against the live `DBState.db.slashCommands` and assign the result. A `'changed'` result shows the notice and writes nothing.
  - Layout works at 360 px: a single column, controls `min-h-11`.
- `Settings.svelte`: menu button (index 20, shown at every width, not only ≥768) and a branch.
- Shell (gap 1): an entry in `settingsPages.ts` per Q2, a branch in `SettingsShellPage.svelte`, and 20 added to `LEGACY_VIEWS`. Update the index list in `settingsPages.test.ts:50-63` (and the page list if Q2 option B).
- `slashSuggest.ts`:
  - `SlashSuggestItem.desc: string | null`.
  - `suggest(..., busy, customs: readonly {name, description}[] = [])` appends custom command rows after the built-ins in `nameStage`, ranked with `nameRank`. Keys are `custom:<name>`, `descKey` null, `desc` the string description or null, `argSource` null. Customs on the utility surface are ignored.
  - `fullName` also counts a custom name, compared case-insensitively.
- `SlashSuggest.svelte`: passes `activeCustoms(DBState.db.slashCommands, surface)` mapped to `{name, description}`; the description is `item.desc ?? language[item.descKey]`.

**Stages.**
- Dispatch A (Opus; contracts: dispatch, asks, line state): E1, E2, E3, en engine keys, tests T5.1-T5.7, T5.11 (pure parts), T5.13, T5.14, T5.17, T5.19, T5.21-T5.26.
- Dispatch B (Opus; contracts: persisted format, `.bin` consent, import): E4, en export keys, tests T5.8-T5.10, T5.12, T5.15, T5.20, T5.24.
- Dispatch C (Sonnet): E5, en editor keys, tests T5.11 (UI), T5.16, T5.18 (suggest), T5.23, settings tests.
- Then the translator (7 locales, all S5 keys), reproducers on base, mutants, `pnpm check`, and Gate 2 (opus-reviewer, contracts persisted format and dispatch).
- B and C depend only on A's type and pure model.

## Expected files
PLAN S5 list plus the amendments marked [AMEND].
- Engine (A): `src/ts/process/customCommands.ts` (new), `src/ts/storage/database.svelte.ts` (type only), `src/ts/process/runShared.ts`, `src/ts/process/command.ts`, `src/ts/process/commandRegistry.ts`, `src/ts/process/commandShortcuts.ts` [AMEND: `FailKey`, `CommandLine.ranInside` live here], `src/ts/process/composerActions.svelte.ts`, `src/lang/en.ts`.
- Tests (A): `src/ts/process/tests/slashS5.engine.test.ts`, `slashS5.composer.svelte.test.ts`, `slashS5.trigger.svelte.test.ts`, `slashS5.model.test.ts`.
- B: `src/ts/drive/backuplocal.ts`, `src/ts/drive/binLeaveOut.ts`, `src/ts/setting/dataLeaveOutSheet.ts`, `src/ts/storage/store2/legacy/importTree.ts`, `src/ts/storage/store2/legacy/importStream.ts`, `src/ts/drive/storeImport.ts`, `src/ts/drive/rtb/settingsFields.ts`, `src/lang/en.ts`.
- Tests (B): `src/ts/drive/tests/binExportSlashCommands.svelte.test.ts`, `binImportSlashCommands.svelte.test.ts`, `src/ts/drive/tests/rtb/settingsExcludesSlashCommands.test.ts`, `src/ts/storage/tests/store2/slashCommandsKind.test.ts`, rows in `src/ts/drive/tests/binLeaveOut.test.ts` and `src/ts/setting/dataLeaveOutSheet.test.ts`.
- C: `src/lib/Setting/Pages/SlashCommandsSettings.svelte` (new), `src/lib/Setting/Settings.svelte`, `src/ts/settingsShell/settingsPages.ts` [AMEND: gap 1], `src/lib/SettingsShell/SettingsShellPage.svelte` [AMEND: gap 1], `src/ts/process/slashSuggest.ts`, `src/lib/ChatScreens/SlashSuggest.svelte` [AMEND: gap 2], `src/lang/en.ts`.
- Tests (C): `src/lib/Setting/Pages/SlashCommandsSettings.svelte.test.ts`, `src/ts/process/tests/slashS5.suggest.test.ts`, edits to `src/ts/settingsShell/settingsPages.test.ts`.
- Translator: `src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts`, all keys below (MC-058, localeParity).

**en keys (draft copy; ui-copy rules; the translator writes the 7 locales):**
- Engine (A): `slashDescCustom: "Your own command."`, `slashFailCustomLimit: (name) => \`Stopped at /${name}. Commands can run other commands up to 3 deep and 16 times per line.\``, `slashHelpCustomHeading: "Your commands"`.
- Export (B):
  - `settingsShellDataLeaveOutSlashCommands: (count, unreadable) => (count === 1 ? '1 custom slash command' : \`${count} custom slash commands\`) + (unreadable > 0 ? \` (${unreadable} from a newer version)\` : '')`
  - `settingsShellDataKindSlashCommands: 'Custom slash commands'`
  - `backupSlashCommandsConfirm: (what, names, more) =>` "A .bin backup has no place for custom slash commands, so this backup leaves out ${what}. This device keeps them, and .rtb backups include them. Create the backup without them?" plus the name list, as `backupMcpServersConfirm`.
- Editor (C):
  - Page and menu: `slashCustomPage: "Slash commands"` (also the shell label key), `slashCustomIntro: "Make your own /commands. Text that starts with / runs as commands. Anything else is sent as your message."`, `slashCustomSlotsHint: "Use {{arg}} for everything typed after the name, or {{arg1}} to {{arg9}} for single words."`.
  - Fields and actions: `slashCustomAdd: "Add command"`, `slashCustomName: "Name"`, `slashCustomExpansion: "Text or commands"`, `slashCustomDescription: "Description (optional)"`, `slashCustomSave: "Save"`, `slashCustomDelete: "Delete"`, `slashCustomRename: "Rename"`, `slashCustomDeleteConfirm: (name) => \`Delete /${name}?\``, `slashCustomKindText: "Sends text"`, `slashCustomKindCommand: "Runs commands"`.
  - Field errors: `slashCustomErrNameFormat: "Use 1 to 32 lowercase letters, digits, - or _, starting with a letter."`, `slashCustomErrNameBuiltin: (name) => \`/${name} is a built-in command. Pick another name.\``, `slashCustomErrNameTaken: (name) => \`/${name} already exists. Pick another name.\``, `slashCustomErrExpansionEmpty: "Enter the text or commands to run."`, `slashCustomErrExpansionLong: "Use 2,000 characters or fewer."`, `slashCustomErrDescriptionLong: "Use 120 characters or fewer."`, `slashCustomErrSlotInName: "A slot like {{arg}} can't be part of a command name. Put it after the name."`.
  - Limits and notices: `slashCustomLimitReached: "You have 100 commands, the most allowed. Delete one to add another."`, `slashCustomListUnreadable: "Your commands were saved in a form this version can't read. They're kept as they are and can't be edited here."`, `slashCustomChanged: "This command changed while you were editing. Open it again."`.
  - Badges: `slashCustomBadgeShadowed: "Built-in wins"`, `slashCustomBadgeDuplicate: "Duplicate name"`, `slashCustomBadgeUnreadable: "From a newer version"`, `slashCustomBadgeInvalid: "Needs a fix"`, `slashCustomBadgeUtility: "Not for chat"`.
  - Shell view label: `settingsShellViewSlashCommands` (Q2 A) or `settingsShellPageSlashCommands` (Q2 B).
- The translator must keep `{{arg}}` and `{{arg1}}`/`{{arg9}}` literal.

## Invariants and compatibility
I1-I15 as PLAN. On this base:
- I1: customs are reached only when `entry === null && slashed`. With no stored customs every line takes the base path. `/Send` stays unknown, because a custom shadowed by a built-in name is never active.
- I3: built-ins match first; within customs, first valid wins.
- I6a: `expansions` and `depth` live on the one `RunShared`.
- I6: a text custom from a trigger asks. Inner commands of a command custom ask for themselves (T5.6). A custom gives a trigger no reach it lacks directly.
- I8: a `/new` inside an expansion records its switch on the outer line (one open line).
- I12, I13: as E4 and E1.
- MC-350: no codec, manifest or REQ change. An older build reads `slashCommands` as an unknown config key and keeps it (R-h downgrade path only).
- MC-223/MC-774: both consent paths name the leave-out before the writer opens.
- MC-175: upstream → fork `.bin` import keeps the page value. Upstream files never carry the key.
- The settings bug report (`SettingsExportButtons.svelte:50-66`) will include `slashCommands`, as it includes `utilityLibrary`. It is a user-started diagnostic file, not a backup; FYI only, no change planned.

## Acceptance scenarios
A12 and A13 of PLAN, plus:
- A12a: an expansion's `/new` switches at the outer line's end.
- A12b: the `/trigger` nesting count spans the expansion (A2).
- A12c: put-back after a failure inside an expansion (per Q1).
- A12d: slot values are never re-substituted.
- A12e: R16 refusal keeps the typed line.
- A13a: full `.rtb` round trip.
- A13b: both import arms (whole and stream).
- A14a: case-insensitive custom lookup that never changes a built-in line.

## Required tests
All DESIGNED, NOT DEMONSTRATED.
- R rows reach new behaviour only through `send()`, `runTrigger`, `SaveLocalBackup` or the real `.bin` import, with customs set by `Reflect.set(DBState.db, 'slashCommands', …)`. An import or missing-export failure on base does not count.
- Fixtures follow MC-329:
  - trigger lines are effect values through `risuChatParser`, as `triggers.ts` builds them;
  - stores come from `encodeWith`/`assembleDatabase` (`codecFixtures.ts`, `skillLibraryKind.test.ts` pattern);
  - `.bin` comes from the real `SaveLocalBackup` over the Android `invoke` stand-in (`binExportMcpServers.svelte.test.ts` harness);
  - import runs the real whole and stream arms (`binImportMcpServers.svelte.test.ts` harness);
  - `installChatOnScreen` is installed.
- Classes:
  - R: reproducer; the base column is the failure on 1eb44fbd0.
  - G: guard that passes before and after.
  - Gn: guard on new code with no pre-change seam, backed by mutants.
  - D: diagnostic.

| id | scenario | class | base (1eb44fbd0) failure | fixture |
|---|---|---|---|---|
| T5.1 | validation: regex, built-in names on every surface (`send`, `skill`, `?`), unique incl. unreadable names, 2000/120/100 caps, `{{` in a name token (also `/send\n{{arg}}`) | Gn | n/a | pure |
| T5.2 | `/greet a b` (stored `/send {{arg1}} | /send {{arg2}} {{pipe}}`, shared line, pipe in and out) | R | line posted verbatim as one message, no `/send` | composer harness |
| T5.3 | `/send "{{arg}}"` with `a" | /del 5 | /echo "`: one `/send`, no `/del` | R | posted verbatim | composer |
| T5.4 | stored `{{arg}}`, typed `/c /del 5`: posted as text `/del 5`, nothing deleted (composer and a multi-segment line) | R | posted `/c /del 5` | composer |
| T5.5 | depth 3 ok, 4th fails; 16 expansions ok, 17th fails; counted across `/trigger` and `runtrigger`; four sequential depth-1 customs all run (depth released) | Gn | n/a | customs calling `/trigger` |
| T5.6 | trigger custom `/x` (stored `/new | /echo y`): `/new` prompts, `/echo` none; no → silent | R | unknown, no prompt | trigger effect |
| T5.7 | stored `send` and two `ooc`: built-in wins, first `ooc` wins; `/OOC hi` runs the custom; `/Send hi` unchanged from base | Gn + G (`/Send` row passes before and after) | n/a | DB customs |
| T5.8 | store2 round trip keeps array, unreadable entries, non-array container | G | n/a | real encode/assemble |
| T5.9 | `.bin`: sheet entry last with count/unreadable/names; per-kind prompt with no options and after `null`, before the writer opens; decline writes nothing; field absent; page keeps the value | R | field in `.bin`, no prompt | real `SaveLocalBackup` |
| T5.10 | import keeps the page value (unreadable record; `{v:9}` container) and drops the file key, in both arms; page with none plus file with one gives no key; boot prepare drops it | R | file value stored, page value lost | real `.bin` |
| T5.11 | MC-350 rows of PLAN, plus: edit with an empty field keeps a numeric `description`; Save after a concurrent reorder hits the right record or answers changed; help omits inactive and non-string descriptions | Gn | n/a | non-object, `v:2`, no name, numeric description |
| T5.12 | settings-only `.rtb`: `EXCLUDED_FIELDS` contains it (pin), records never read the key | G (allowlist) + R (pin) | `EXCLUDED_FIELDS` lacks it | `buildSettingsRecords` |
| T5.13 | `/ooc hi` (text): `refuseGeneration` asked with `send`; message is the expansion; refusal leaves draft `/ooc hi`, nothing taken | R | sent verbatim, hook not called | refusing source |
| T5.14 | `/send a | /ooc clear ||| x`: one post `clear ||| x`, no clear or split; generates only by the multisend gate (busy chat: no reply); from a trigger: ask first, no → nothing posted | R | posted verbatim / unknown | composer, trigger |
| T5.15 | manifest of a DB with `slashCommands` has no new token; `KNOWN_REQ` unchanged | G | n/a | real manifest |
| T5.16 | editor: blur messages, counters, Save disabled, badges, alphabetical, read-only container, 360 px | D | n/a | component |
| T5.17 | slashless `ooc hi` as line and as later segment: unknown | G | n/a | composer, trigger |
| T5.18 | `surfaces:['utility']` inactive (lookup, help, suggest) and kept by edit; absent = chat | Gn | n/a | pure |
| T5.19 | `/c x | /foo` (text and command customs): consumed, draft `''` | R | posted verbatim | composer |
| T5.20 | `allowedDbKeys` lacks it | G | n/a | n/a |
| T5.21 | slot value containing `{{arg2}}` stays literal | Gn | n/a | pure |
| T5.22 | failure inside an expansion (`/c` = `/send a | /preset zz`), typed `/x | /c`: put-back and notice per Q1; custom with an inner `/reroll` followed by a failing segment: draft starts at the failing segment | R | posted verbatim | composer |
| T5.23 | suggest lists active customs after built-ins with their string description; not on utility; non-string description shows no text | Gn | n/a | pure + component |
| T5.24 | full `.rtb` round trip keeps `slashCommands` verbatim | G | n/a | `rtbFixtures.ts` |
| T5.25 | A2: `/trigger t` ×6 then `/c` (stored `/trigger t` ×6): `t` runs 10 times | Gn | n/a | counting trigger |
| T5.26 | `/nc` (stored `/new | /send hi`): new chat holds `hi`; switch after the line; inside `/trigger` no switch, with notice | R | posted verbatim | `chatPage` fixtures |

## Mutants to kill
- M5.1-M5.23 as PLAN, with killing rows refined on this base:
  - T5.7: M5.1, M5.2.
  - T5.5: M5.3, M5.4.
  - T5.3: M5.5.
  - T5.4: M5.6.
  - T5.6: M5.7.
  - T5.9: M5.8, M5.9, M5.10.
  - T5.10: M5.11, M5.12.
  - T5.11: M5.13, M5.14, M5.15, M5.16, M5.22.
  - T5.13: M5.17.
  - T5.14: M5.18.
  - T5.15: M5.19.
  - T5.17: M5.20.
  - T5.20: M5.21.
  - T5.12: M5.23.
- New:
  - M5.24 slots filled by sequential `replaceAll` [T5.21].
  - M5.25 inner commands pushed to `line.ran`, or the custom not pushed when it deferred [T5.22].
  - M5.26 composer walk-back ignores the ran-exclusion [T5.22 `/reroll` case].
  - M5.27 inner `fail` uses an inner index [T5.22].
  - M5.28 `depth--` outside `finally` or missing [T5.5 sequential].
  - M5.29 off-by-one (`>` for `>=`) on depth or count [T5.5 boundary].
  - M5.30 expansion gets `{count: 0}` instead of `recursion` [T5.25].
  - M5.31 `generates` read after the push, or `ownsWindow` ignored [T5.14].
  - M5.32 R22 ask skipped [T5.14 trigger].
  - M5.33 case-sensitive custom lookup [T5.7 `/OOC`].
  - M5.34 shadowing by chat-surface names only [T5.1/T5.7 stored `compact` active].
  - M5.35 empty field overwrites a non-string description [T5.11].
  - M5.36 R16 take before `refuseGeneration` [T5.13].
  - M5.37 expansion through nested `processMultiCommand` [T5.26: no switch].
  - M5.38 suggest on utility or lists inactive customs [T5.23].
  - M5.39 help lists inactive customs [T5.11].
  - M5.40 uniqueness ignores unreadable names [T5.1].
  - M5.41 Save by index [T5.11 reorder].
  - M5.42 `slashCommands` missing from one import Pick or carry (stream arm) [T5.10 arms].
  - M5.43 `confirmOmitSlashCommands` before the MCP step or missing from the summary input [T5.9 order].

## Risks and trade-offs
R-g, R-h, R-i as PLAN. New:
- R-s5a: config-root size, at most 100×2000 characters re-encoded every save (`split.ts:1597-1606`); D5 measures it (soft).
- R-s5b: a text custom whose only content is `{{arg}}`, run with no argument, takes the empty-send path, as typing nothing does.
- R-s5c: the R22 reading of "no wait" (awaits `sendChat`, as `/multisend` does).
- R-s5d: `cutSlashArgs` drops `""`, so `{{argN}}` positions shift (known limitation, as S4 noted; no copy change).
- R-s5e: the ran-exclusion edit in the composer put-back is a no-op for every pre-S5 line by construction. It is guarded by S3a's enumerated property test in `slashS3a.composer.svelte.test.ts`.

## Premises
REOPENED on 1eb44fbd0:
- P-a SAME. Config root = every field outside `CONFIG_PARTITIONED_FIELDS` (`bodies.ts:14-16`; `split.ts:62-73`), re-encoded every pass (`split.ts:1597-1606`).
- P-b SAME for the decision-critical part. `setDatabase` deletes only `account` (`database.svelte.ts:85-89`); the rest of its body is defaults (INHERITED FROM SIZING).
- P-c SAME. `EXCLUDED_BY_NAME`, `satisfies keyof StoredDatabase` (`settingsFields.ts:189-225`). `StoredDatabase` derives from `Database` (`database.svelte.ts:1455`), so the type field is a prerequisite.
- P-d SAME as P1, lines moved:
  - `exportCopyOf` `backuplocal.ts:273`, deletes `:333-345`;
  - `skillLibraryLeftOut` `:1109-1121`, `mcpServersLeftOut` `:1144-1153`, `confirmOmitMcpServers` `:1160-1169`;
  - 14-step `perKind` `:1254-1267`, summary `:1272`;
  - `binLeaveOut.ts:13-37`/`39-63`/`70-124`;
  - `dataLeaveOutSheet.ts:102-111`, `:132-151` (exhaustive switches).
- P-e SAME as P2, lines moved: `importTree.ts:107-108`, overlay `:282-319`, Picks `:283`/`:445`; `importStream.ts:67`, `:189`; `storeImport.ts:809-811`, `:893`, `:942`, `:982`. Two arms are pinned by `binImportMcpServers.svelte.test.ts:351-361`.
- P-f SAME. `allowedDbKeys` (`plugins.svelte.ts:421-446`).
- P-g SAME. `KNOWN_REQ` has 8 tokens (`versions.ts:45-54`).
- P-h SAME, with consequences:
  - `splitCommandLine` `command.ts:128-152`;
  - `processMultiCommand` `:154-239` (shared `:155`, `enterLine` `:161`, recursion `:167`, line `:174-184`);
  - `processCommand` `:263-272` (ran push);
  - `runCommand` `:274-336` (`noteWrite` `:288-290`, shortcut branch and ask closure `:314-335`);
  - `/multisend` `:494-536`, `/trigger` `:566-589` (`shared: line.shared` `:583`), `?` `:590-593`;
  - `commandParser` `:639-669` (`findCommand` `:646`, name token `split(' ')` `:644-645`).
  - Consequence: nested `processMultiCommand` would call `enterLine`, so E2 uses `runCommand`.
- P-i SAME. `BUILTIN_COMMANDS` 31 entries (20 upstream, 3 utility, 8 shortcuts) `commandRegistry.ts:143-175`; `lookupCommand` case-sensitive `:185-204`; `cutSlashArgs` `:211-221`; `findCommand` `:246-248`.
- P-j CHANGED (no consequence). `RunShared` has `failed` and `detach`, no `signal` field and no budget fields (`runShared.ts:34-65`). The handoff's "signal" is the abort listener.
- P-k SAME. `commandContext` carries `shared`, the `recursion` accessor, `lowLevelAccess`, `triggerSource` (`triggers.ts:1234-1251`); line starts `:1585`, `:2095`; `runtrigger`/`v2RunTrigger` carry `shared` (`:1610`, `:2032`).
- P-l SAME. Composer peek/refuse `composerActions.svelte.ts:307-320`, take `:326`, slash branch `:378-457`, put-back `:403-438`, `settleRun` `:576-578`.
- P-m CHANGED. The suggest name stage reads `BUILTIN_COMMANDS` only (`slashSuggest.ts:119-159`, `:241`). The row renders only `descKey` (`SlashSuggest.svelte:224`), hence the amendment.
- P-n SAME. `generatedHelp` (`commandShortcuts.ts:391-403`); `FailKey`/`CommandLine` live in `commandShortcuts.ts` (amendment).
- P-o CHANGED. `Settings.svelte` menu `:64-230`, branches `:231-266`; free index 20. `SettingsSurface.svelte:19-23` renders `SettingsShell` when eligible; the shell registry is `settingsPages.ts:31-57`, hosted in `SettingsShellPage.svelte:42`, `:137-166`, pinned by `settingsPages.test.ts:50-63`. Consequence: gap 1 and Q2.
- P-p SAME. `askTrigger(entry, resolvedLine, ctx)`, memo `from.key\0resolvedLine` (`triggerAsk.ts:50-81`).
- P-q SAME. Live proxies make identity search valid only on live elements (`mcpServerModel.svelte.ts:464-509`).
- P-r INHERITED FROM SIZING. `ParseMarkdown` sanitizes `alertMd` output (`AlertComp.svelte:519-523` seen, sanitizer not reopened).
- P-s REOPENED. The settings bug report keeps unknown config keys (`SettingsExportButtons.svelte:50-66`).

INHERITED FROM SIZING / Gate 1 v4: assigning `DBState.db.<configField>` schedules a save (the #1392 MCP writer relies on it); `isChatOnScreen` installed; Lua cannot call commands; MC-639/126/106 semantics.

## Open items
Product questions (AskUserQuestion; each blocks only the rows named):

**Q1. A command inside a custom fails after earlier commands inside it already ran (e.g. `/c` = `/send a | /preset zz`). What goes back into the message box and what does the notice say?** (Blocks T5.22 and E3's notice; R28 covers top-level segments only.)
- A (recommended): the line is put back from the custom (`/c ...`), and the notice also names what ran inside it ("Already ran: /c (/send)"). The stored text never appears in the draft, but sending again repeats `/send a`, and the notice says so.
- B: put back the rest of the custom's own text (`/preset zz`). Nothing repeats, but the draft shows the stored commands, and sending runs them as a typed line, not as `/c`.
- C: put back from the custom with no extra naming (simplest; the repeat goes unmentioned).

**Q2. Where does the Slash commands editor go in the new settings shell?** (Blocks the `settingsPages.ts` entry and `settingsPages.test.ts`; the legacy settings screen gets its own menu entry either way.)
- A (recommended): a second view, "Slash commands", on the Shortcuts page beside the hotkeys. The page count and order stay as specified.
- B: a new page after Shortcuts (thirteen pages; changes the specified order).
- C: a view on the Input page.

For the Orchestrator:
- Gate 1 to confirm the R22 "no wait" reading (R-s5c) and the E2 choice of `runCommand` over a nested `processMultiCommand`.
- Dispatch order A → B → C, one writer at a time. en.ts is shared, so the dispatches are serial.

Artifacts: this file only. No repository writes, no scratch beyond it.
