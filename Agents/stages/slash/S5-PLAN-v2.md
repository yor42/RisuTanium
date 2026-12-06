STATUS: PLAN READY

# Slash S5 stage plan addendum v2 (#1403), designer, 2026-12-06

## Summary
- This revision replaces addendum v1 (`plan-s5.md`, kept unchanged). It is still a delta on Gate-1-accepted PLAN.md v4 S5, with A2 and A6 applied.
- It answers Gate 1 round 1 (`gate1-r1.md`: F1 and F2 SUBSTANTIVE, E1-E14 EDITORIAL) and folds in the maintainer's answers MC-8440 (Q1 A) and MC-8441 (Q2 A). The dispositions table is at the end.
- Base: origin/main 1eb44fbd0, worktree `slash-s5`. Gate 1 re-checked premises P-a..P-s and they stand; only the P-o path is corrected here.
- The Simpler path is adopted for F1, E14 and MC-8440. For put-back, a custom behaves as one built-in:
  - it counts as "ran" exactly when one of its inner commands ran; otherwise the walk-back passes over it like a deferred segment;
  - a failure inside it puts the line back from the custom (MC-8440);
  - an inner follow-up that a later failure drops gets one notice in the MC-8375 style.
  The only state this needs is a per-segment record of what ran inside the current custom.
- E13: an unknown command inside a custom is treated as an R13 failure of the custom, and the line is put back. This is my reading of R13 ("not found"), so I raise no question; Gate 1 is asked to accept or reject that reading. The fallback is a known limitation next to R-m.
- Split unchanged: dispatch A engine (Opus), B persistence (Opus), C editor/suggest/settings (Sonnet), then the translator and Gate 2 (opus-reviewer).
- All tests: DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
Unchanged from v1, plus MC-8440, MC-8441 and the E13 reading.

## Approach and stages
These v1 sections stand unchanged and are not restated here: E1 format and pure model (apart from the deltas below), E4 persistence/export/import (Gate 1 confirmed every site against the #1392 precedent), and the stage order.

**E1 deltas (`customCommands.ts`).**
- Editor writers match the element by `===` against the live (proxy) elements only, as `removeServerRecord` does (`mcpServerModel.svelte.ts:492-506`). `id` is only the row key. If no element matches, the writer answers `'changed'` and writes nothing (E5, M5.41). Two equal primitive entries delete the first; that is harmless, because non-object entries are never active.
- `customHelp` is removed. The help tail is built in `commandShortcuts.ts` (E7 below).
- Unreadable means not (`v === 1` with string `name` and `expansion`). That covers newer records and malformed v1 records alike. The copy says "can't read", not "newer version" (E10).

**E2 Engine (`command.ts`, `runShared.ts`, `commandShortcuts.ts`, `commandRegistry.ts`).**
- `RunShared.expansions` and `RunShared.depth` start at 0 in `createRunShared`. `customCommandEntry(name)` is unchanged from v1.
- `CommandLine` gains `inside: {segment: number, name: string, ran: string[]}`. `processCommand` resets it to `{segment: index, name: '', ran: []}` before each top-level segment (E14).
- Placement (E2 of gate). The custom branch sits in `runCommand` directly after the `entry?.writes` `noteWrite` block (`command.ts:288-290`), before `readsName` and `risuChatParser` (`:293-312`):
  - `if (!entry) { const custom = findActiveCustom(DBState.db.slashCommands, commandName, slashed); if (custom) { ctx.noteWrite?.(); return runCustom(custom, rawArg, pipe, ctx, line, index, recursion) } }`
  - The outer argument is never CBS-parsed. CBS in a slot value is parsed once, by the inner command.
- `runCustom(custom, rawArg, pipe, ctx, line, index, recursion)`:
  1. Budget: if `shared.depth >= 3 || shared.expansions >= 16`, call `fail('slashFailCustomLimit', [name])`. Otherwise run `expansions++; depth++; try {…} finally { depth-- }`.
  2. The top-level custom sets `line.inside.name ||= '/' + name`.
  3. Text kind goes to `runTextCustom`.
  4. Command kind: `for (const seg of splitCommandLine(stored))`:
     - `const text = fillSegment(seg.text.trim(), rawArg)` (E1 of gate: trim before fill, as `command.ts:188` does);
     - `const parsed = commandParser(text, innerPipe)`;
     - E13: if `parsed.entry === null && !findActiveCustom(DBState.db.slashCommands, parsed.commandName, parsed.slashed)`, return `fail('slashFailCustomUnknown', ['/' + name, firstToken(text)])`;
     - `const before = line.followUps.length`;
     - `const r = await runCommand(text, innerPipe, ctx, line, index, recursion)`;
     - `if (r === false) return false`;
     - if the inner command is not a custom and `line.followUps.length === before`, push `ranNameOf(parsed.entry, text)` onto `line.inside.ran`. Nested customs push their own inner names, so the list is flat (E14).
     - `innerPipe = r`. The loop returns `innerPipe`.
  - `fail` is the same closure the shortcut branch builds (`command.ts:321-327`), with the outer `index`. Factor it into one local in `runCommand` so both branches share it.
  - The same `ctx`, `line`, `recursion` and `shared` are used throughout (A2; gate confirmed).
- `runTextCustom` (R22; gate confirmed the reading of "no wait"):
  1. When `commandSourceOf(ctx) === 'trigger'`, ask through `askTrigger(customCommandEntry(name), '/' + name + ' ' + rawArg.trim(), {shared: line.shared, from: ctx.triggerSource, subject: line.subject, signal: ctx.signal})`, awaited before it is tested. A `'user'` line never asks (E3).
  2. Resolve `line.subject`. Compute `generates` (as `command.ts:508-509`), then push the message and call `subject.mark()`.
  3. If `generates`, `await sendChat(-1, {origin: line.subject.origin, originHint: line.hint, signal: ctx.signal})` (E3). Return `''`.
  4. When the custom is the top-level segment, push `'/' + name` onto `line.inside.ran` once the post is done, so it counts as ran.
- `processCommand` (`command.ts:263-272`):
  - The custom test is cheap: `const custom = !commandParser(command, pipe).entry && findActiveCustom(...)`.
  - After `runCommand`:
    - not a custom: the existing rule (push only when nothing was deferred);
    - a custom with `result !== false`: push `/name` to `ran`/`ranAt` exactly when `line.inside.ran.length > 0` (F1, M5.44). A custom that only deferred is not pushed, so it is walked back over like a typed `/reroll`.
- `FailKey` gains `slashFailCustomLimit` and `slashFailCustomUnknown`.
- Help (E7): `generatedCustomHelp(views)` sits in `commandShortcuts.ts` beside `generatedHelp`, in that function's line format, under `language.slashHelpCustomHeading`. `?` (`command.ts:590-593`) appends `generatedCustomHelp(activeCustoms(DBState.db.slashCommands, 'chat'))`. A non-string description prints an empty `-` line, as `generatedHelp` does.
- `composerTextExpansion(draft, stored)` is unchanged from v1 (exported from `command.ts`).

**E3 Composer (`composerActions.svelte.ts`).**
- R16 peek, inside the existing try/finally (E4 of gate). The block at `:307-320` becomes:
  - `let refused = true; let textExpansion: string | null = null`
  - `try { const draft = peek(origin).messageInput; textExpansion = draft.startsWith('/') ? composerTextExpansion(draft, DBState.db.slashCommands) : null; refused = (!draft.startsWith('/') || textExpansion !== null) ? source.refuseGeneration?.({origin, action: 'send'}) === true : false }`
  - `finally { if (refused) workHandle.end() }`, then `if (refused) return`.
  - A throw ends the handle, as a throwing hook does today. The rest is as in v1: `workingText = textExpansion ?? takenMessageInput`, and the slash branch runs only when `textExpansion === null`.
- Put-back (`:403-438`), the full rule:
  1. `putBackSegments` = follow-up segments ∪ `/setinput` segments, minus every index that has a `ran` entry other than `/setinput`. Only a custom that ran something and also deferred has both. Pre-S5 lines behave as before; the S3a property test guards this.
  2. Walk back as today.
  3. Notice. `ranBefore` (as today, `ranAt < startAt`). If `line.inside.segment === failedAt` and `line.inside.ran.length > 0`, append `"${inside.name} (${inside.ran.join(', ')})"`.
     - When that inside part is present, the notice is `slashNoticeRanInside(list, inside.name)` (MC-8440: the custom is back in the box and sending repeats what ran inside it).
     - Otherwise the notice is today's `slashNoticeRan(list)`.
  4. Dropped follow-ups (F1). For each follow-up whose `segment < startAt` and whose segment has a non-`/setinput` `ran` entry, show `slashNoticeFollowUpLostInside(name)` once per segment. Only customs reach this branch; typed follow-ups before a ran command keep S3a's silent drop, a known limitation recorded there.
- E13 consequence: typed `/c` with `/c` = `/sned hi` fails by R13 at the custom (toast, draft `/c`), instead of being consumed silently. From a trigger it toasts and the line stops, as any R13 failure in a trigger line does.

**E5 Editor, suggest, settings (C), deltas.**
- Shell (MC-8441):
  - `settingsPages.ts`: `SettingsViewId` gains `'slashCommands'`. The `shortcuts` page gets `views: [{id: 'shortcuts', legacyIndex: 15, labelKey: 'hotkey'}, {id: 'slashCommands', legacyIndex: 20, labelKey: 'settingsShellViewSlashCommands'}]`. The `hotkey` key already exists (`en.ts:4321`). The page `labelKey` stays `settingsShellPageShortcuts`.
  - `SettingsShellPage.svelte`: add a `current === 20` branch and add 20 to `LEGACY_VIEWS` (`:42`).
  - Legacy `Settings.svelte`: a menu button at index 20, shown at every width (it serves MobileGUI phones; the shell runs only when `!MobileGUI && !isLite`, `settingsShellSwitch.svelte.ts:23`), plus a branch. Both use `settingsShellViewSlashCommands` as the label. One key, so `slashCustomPage` is dropped (E6).
- Test pins (E6):
  - `settingsPages.test.ts:37`: remove 20 from the no-page list.
  - `:53`: add 20 to the hosted list. The page-order test (`:57-63`) is unchanged.
  - `src/lib/SettingsShell/tests/schemeHostCensus.svelte.test.ts:145`: `LEGACY` gains 20, with a stub mock of the new page.
  - `settingsSearch.test.ts` needs no write (page search derives from `orderedPages()`).
- Autocomplete (E8): `nameStage` ranks built-ins and customs together. The candidate list is built-ins then customs, `rankedBy(…, nameRank)`; the stable `order` makes built-ins win ties, and the cut at 8 then applies. Custom rows are as in v1 (`desc`, `key: 'custom:<name>'`).
- Editor component as v1. Writers match by identity (E1 delta). Badge copy follows E10.

## Expected files
v1 list, with these changes:
- C adds `src/lib/SettingsShell/tests/schemeHostCensus.svelte.test.ts` (one constant plus a stub mock) and the `settingsPages.test.ts` edits at `:37` and `:53`.
- `SettingsShellIndex.svelte` is not needed (MC-8441 adds a view, not a page).
- A's `commandShortcuts.ts` amendment now also carries `generatedCustomHelp` and `CommandLine.inside`.
- Every other path is as in v1.

**en keys, changed against v1 (the translator writes the 7 locales and keeps `{{arg}}` and `{{arg1}}`/`{{arg9}}` literal):**
- A adds:
  - `slashFailCustomUnknown: (custom, name) => \`${custom} stopped: it runs ${name}, which is not a command. Fix it in Settings > Slash commands.\``
  - `slashNoticeRanInside: (ran, custom) => \`Already ran: ${ran}. ${custom} is back in the message box, so sending it again repeats what already ran inside it.\``
  - `slashNoticeFollowUpLostInside: (custom) => \`The reroll or continue inside ${custom} did not run, because the line stopped.\``
- A keeps `slashDescCustom`, `slashFailCustomLimit` and `slashHelpCustomHeading`; the heading is now used by `generatedCustomHelp`.
- B changes:
  - `settingsShellDataLeaveOutSlashCommands: (count, unreadable) => (count === 1 ? '1 custom slash command' : \`${count} custom slash commands\`) + (unreadable > 0 ? \` (${unreadable} this version can't read)\` : '')` (E10)
  - The other B keys are as in v1.
- C changes:
  - drop `slashCustomPage`; add `settingsShellViewSlashCommands: "Slash commands"`;
  - `slashCustomBadgeUnreadable: "Can't read"` (E10);
  - `slashCustomListUnreadable` is unchanged ("saved in a form this version can't read").
  - The other C keys are as in v1.

## Invariants and compatibility
As v1, plus:
- I9: a custom that only deferred loses nothing. It is walked back over and put back.
- A custom that ran something and then lost a deferred follow-up says so.
- E13 turns a silent consumption into an R13 put-back. Customs are new commands, so base behaviour is unaffected (I1). Inner silent `false` for other reasons (ask declined, subject gone, abort) stays silent.

## Acceptance scenarios
v1 list. A12c is now settled by MC-8440. Added:
- A12f: Stop inside an expansion.
- A12g: an unknown command inside a custom.

## Required tests
v1 table rows T5.1-T5.21 and T5.23-T5.26 stand. Changes:
- T5.5 (E9): drop the outside-`finally` claim; the sequential row kills a missing decrement.
- T5.9 (E11): add a `{v: 9}` container. The sheet entry is `count 1, unreadable 1, names ['#1']`; the per-kind prompt with no options names `#1`.
- T5.22 (F2) is replaced by T5.22a-e. All are composer harness rows, R, with base failure "line posted verbatim as one message" (an unknown first segment with `record.wrote` false falls through, `composerActions.svelte.ts:439-457`). Each row asserts both the draft and the exact notice text:
  - a: `/c` = `/send a | /preset zz`, typed `/send b | /echo x | /c | /send z`. Expect draft `/c | /send z` and notice `slashNoticeRanInside('/send, /echo, /c (/send)', '/c')`. Kills M5.27, whose draft starts at `/echo x`.
  - b: `/c` = `/send a`, typed `/c | /preset zz`. Expect draft `/preset zz` and notice `slashNoticeRan('/c')`. Kills M5.25a, whose notice reads `/send, /c`.
  - c: `/c` = `/reroll`, typed `/c | /preset zz`. Expect draft `/c | /preset zz`, no ran notice and no reroll. Kills M5.44.
  - d: `/c` = `/send a | /reroll`, typed `/c | /preset zz`. Expect draft `/preset zz`, `slashNoticeRan('/c')`, `slashNoticeFollowUpLostInside('/c')` and no reroll. Kills M5.45 and M5.26.
  - e: `/c1` = `/send a`, `/c2` = `/send b | /preset zz`, typed `/c1 | /c2`. Expect draft `/c2` and notice `slashNoticeRanInside('/c1, /c2 (/send)', '/c2')`. Kills M5.46, whose list repeats `/send`.
- New rows:

| id | scenario | class | base (1eb44fbd0) failure | fixture |
|---|---|---|---|---|
| T5.27 | Stop inside an expansion (E12): `/c` = `/send a | /send b`, abort after the first push → one message, line aborted, no follow-up posted, no switch | R | posted verbatim (no `/send`) | composer harness, abort hook on the first `subject.mark` |
| T5.28 | E13: typed `/c`, `/c` = `/sned hi` → toast `slashFailCustomUnknown('/c', '/sned')`, draft `/c`, nothing posted; trigger line `/c` → toast, false; `/c` = `/send a | /sned` → draft `/c`, notice names `/c (/send)` | R | posted verbatim / trigger unknown | composer, trigger |
| T5.29 | identity writers (E5): a record replaced by a new object with the same id while the form is open → `'changed'`, nothing written; two entries sharing an id → the edited one by identity | Gn | n/a | live `DBState.db` list |
| T5.30 | ranked autocomplete (E8): custom `summary` on `/s` is listed within the 8 by prefix rank; tie on an exact name lists the built-in first | Gn | n/a | pure |

## Mutants to kill
- v1 list stands, with these corrections:
  - M5.25 is now "inner commands pushed to `line.ran`" [T5.22b].
  - M5.26 [T5.22d].
  - M5.27 [T5.22a].
  - M5.28 narrowed to "decrement missing" [T5.5 sequential] (E9).
  - M5.31 narrowed to "`ownsWindow` ignored in the gate" [T5.14]. The first half ("`generates` read after the push") is equivalent: `sendRefusalIn` reads none of what the push changes (E9).
- New:
  - M5.44 a custom is pushed as ran when no inner command ran [T5.22c].
  - M5.45 the lost-follow-up notice is missing [T5.22d].
  - M5.46 `line.inside` is not reset per top-level segment [T5.22e].
  - M5.47 an inner unknown command is not turned into a failure [T5.28].
  - M5.48 E13 also fires on a silent inner `false`, such as a declined trigger ask [T5.6 "no → silent"].
  - M5.49 an inner ran name is pushed for a deferred inner command [T5.22d: the notice must not read `/c (/send, /reroll)`].
  - M5.50 the outer argument is CBS-parsed before the custom branch (E2 of gate) [T5.2b]. T5.2b is a Gn sub-row of T5.2: typed `/c {{addvar::n::1}}` with `/c` = `/send {{arg}}`; the chat variable `n` advances by exactly 1 (the CBS macro `addvar`, `cbs.ts:900`).
  - M5.51 the stored segment is not trimmed before fill (E1 of gate) [T5.2].
  - M5.52 the R22 post goes to the origin and not to `line.subject` [T5.26b: `/nc2` = `/new | /ooc hi` lands in the new chat; Gn sub-row].

## Risks and trade-offs
v1 R-s5a..R-s5e stand. R-s5c is confirmed by Gate 1. Added:
- R-s5f: the E13 reading may be overruled at Gate 1. The fallback keeps the silent consumption as a known limitation next to R-m (drop T5.28 and M5.47/M5.48).
- R-s5g: a typed follow-up before a ran command is still dropped silently (S3a limitation). Only the custom case gets the MC-8375-style notice, because the user cannot see a follow-up stored inside a custom.

## Finding dispositions

| item | disposition |
|---|---|
| F1 | ADDRESSED. Simpler path adopted: a custom counts as ran exactly when an inner command ran (`line.inside.ran`, reset per segment); a deferred-only custom is walked back over; a ran custom's lost follow-up gets `slashNoticeFollowUpLostInside`. E2 `processCommand`, E3 put-back steps 1-4; T5.22c/d; M5.44, M5.45, M5.49 |
| F2 | ADDRESSED. T5.22a/b use fixtures where the inner and outer indices differ, and assert both the draft and the notice; M5.27 → T5.22a, M5.25 → T5.22b |
| E1 | ADDRESSED. `seg.text.trim()` before `fillSegment`; M5.51 |
| E2 | ADDRESSED. Branch placed after `:288-290`, before `readsName`/`risuChatParser`, on raw `rawArg`; M5.50, T5.2b |
| E3 | ADDRESSED. `line.subject.origin`; ask gated by `commandSourceOf(ctx)`; M5.52 |
| E4 | ADDRESSED. Expansion computed inside the peek try/finally |
| E5 | ADDRESSED. Identity-only match, `id` as row key; T5.29 |
| E6 | ADDRESSED. `settingsPages.test.ts:37` and `:53`, `schemeHostCensus.svelte.test.ts:145` added to C; SettingsSurface path corrected (`src/lib/SettingsShell/SettingsSurface.svelte`); one label key `settingsShellViewSlashCommands`; `SettingsShellIndex.svelte` not needed under MC-8441 |
| E7 | ADDRESSED. `generatedCustomHelp` in `commandShortcuts.ts` with the heading key |
| E8 | ADDRESSED (fix). Merged ranking, built-ins win ties; T5.30 |
| E9 | ADDRESSED. M5.31 narrowed (first half equivalent), M5.28 narrowed |
| E10 | ADDRESSED. "can't read" wording for the leave-out count and the badge |
| E11 | ADDRESSED. T5.9 container row |
| E12 | ADDRESSED. T5.27 |
| E13 | ADDRESSED as an R13 reading (not a new product choice). R13 lists "not found" as a failure of a new command; a custom is a new command, and an unknown inner command is its own not-found. On base there is no custom behaviour to keep (I1 unaffected). Gate 1 to answer ACCEPTED / NOT ACCEPTED; the fallback is R-s5f. T5.28, M5.47, M5.48 |
| E14 | ADDRESSED. `line.inside` scoped to the current top-level segment, nested customs flattened; T5.22e, M5.46 |
| Q1 | Answered: MC-8440 (option A) |
| Q2 | Answered: MC-8441 (option A) |
| Simpler path | ADOPTED for put-back. It removes the flat `ranInside` list and the ran-whenever-non-false rule. The engine path stays as v1, which the reviewer itself called the simple path |

## Premises
- P-a..P-s: v1 citations, re-checked by Gate 1 on 1eb44fbd0 (INHERITED FROM GATE 1 R1). P-o corrected: `src/lib/SettingsShell/SettingsSurface.svelte:19-23`.
- REOPENED for this revision:
  - `settingsPages.ts:4-28` (`SettingsViewId` union, `single`, page entry shape);
  - `en.ts:4321` (`hotkey: "Hotkey"`);
  - `command.ts:288-312` (`noteWrite`, `readsName`, CBS order);
  - `command.ts:263-272` (ran push).
- The rest of `gate1-r1.md`'s check list items 1-9 is INHERITED.

## Open items
- No product questions.
- For the Orchestrator:
  - Gate 1 round 2 to answer E13 (R13 reading) ACCEPTED / NOT ACCEPTED.
  - Dispatch order A → B → C, one writer at a time.

Artifacts: this file only. No repository writes.
