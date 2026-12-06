[REJECT]

# Slash S5 plan addendum v1 (#1403): Gate 1 round 1 (opus-reviewer), 2026-12-06

## Summary
- Scope: `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s5\plan-s5.md` (designer v1), read against PLAN.md v4 S5 / I1-I15 / T5.* / M5.*, amendment A2, the S3b handoff exports, RULINGS.md R1-R31 and the source in worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s5` at 1eb44fbd0. The worktree was clean (`git status --short` printed nothing). Only reading and reasoning were done. No test, mutant or `pnpm check` was run; this is a plan gate.
- Two SUBSTANTIVE findings, both small plan corrections:
  - F1: a custom that deferred an inner follow-up is counted as "ran". A failed line then drops that follow-up without telling anyone, and the notice says the custom ran when nothing in it did. This breaks the S3a walk-back rule and I9.
  - F2: the T5.22 fixtures as written cannot kill M5.27, or the first half of M5.25, because the inner segment index equals the outer one in both stated lines.
- Confirmed (asked by the Orchestrator):
  - E2's choice of `runCommand` over a nested `processMultiCommand` is correct and necessary (MC-8373 open-line count).
  - The R22 "no wait" reading (R-s5c) matches R22 and `/multisend`.
- Persistence (E4) matches the #1392 MCP precedent at every site: export delete, both consent paths, the overlay, both Pick lists, the carry and `EXCLUDED_BY_NAME`. No REQ token and `allowedDbKeys` stays unchanged.
- Premises P-a..P-s re-checked. All hold except one wrong path in P-o (EDITORIAL E6).
- Q1 and Q2 option sets: Q1 is incomplete, and option B is unsafe as worded. Q2 option B names too few files. See "Product questions".

## Findings

### F1 SUBSTANTIVE: a custom that only deferred is marked as ran, so its follow-up is dropped and the notice is wrong
- **Follow-up class:** fix-in-this-PR. Plan-level: E2 bullet "processCommand pushes /name once ... even if it deferred a follow-up", E3 put-back, T5.22.
- **Evidence:**
  - Today `processCommand` pushes `ran` only when the segment deferred nothing (`command.ts:263-271`).
  - The composer walks back over deferred segments "because a deferred follow-up never ran and nothing posts it" (`composerActions.svelte.ts:404-420`).
  - A failed line never posts its follow-ups (`command.ts:187-202`: `return false` comes before `postLineFollowUps`).
- **The plan's rule:**
  - A custom that returned non-false is pushed to `ran` even when it deferred.
  - E3 then removes every ran index from `putBackSegments`.
- **Failure scenario 1:** `/c` = `/reroll`, typed `/c | /preset zz`.
  - `/c` defers its reroll (segment 0) and is pushed as ran. `/preset zz` fails at 1.
  - The draft becomes `/preset zz` and the notice says "Already ran: /c". The reroll never runs (the line failed) and is no longer in the draft.
  - Typed directly, `/reroll | /preset zz` puts back the whole line (S3a).
  - So a custom loses the part that did not run and claims it ran (I9: "never loses the part that did not run").
- **Failure scenario 2:** `/c` = `/send a | /reroll`, same typed line.
  - The reroll is lost with no notice.
  - There is a precedent for dropping with a notice (MC-8375 `/reroll | /new`), but neither the plan nor Q1 covers this case.
- **Smallest correction:**
  1. Count inner commands that ran, per custom segment. Q1 option A's `ranInside` needs this list anyway; keep it for the current top-level segment only.
  2. Push the custom to `ran` only when at least one inner command ran. A custom whose only effect was a deferred follow-up stays deferred-only and is walked back over, exactly like a typed `/reroll`.
  3. For a custom that ran something and also deferred, add one notice naming the dropped follow-up (the MC-8375 pattern), or put the case to the maintainer inside Q1.
  4. Add T5.22 rows for both scenarios and a mutant "custom pushed as ran when no inner command ran".

### F2 SUBSTANTIVE: T5.22 cannot kill M5.27, or the first half of M5.25, as written
- **Follow-up class:** fix-in-this-PR. Plan-level: Required tests T5.22; Mutants M5.25 and M5.27.
- **Fixture 1:** typed `/x | /c`, with `/c` = `/send a | /preset zz`.
  - `/c` is outer segment 1, and `/preset zz` is inner segment 1.
  - The M5.27 mutant passes the inner index, so it sets `failedAt = 1`, the same as the correct code. The draft, the notice and the put-back are identical.
- **Fixture 2 (the `/reroll` case):** `/c` = `/reroll`, typed `/c | ...`.
  - Inner index 0 equals outer index 0, so it does not kill M5.27 either.
- **M5.25, first half (inner commands pushed to `line.ran`):**
  - In fixture 1 the pushed inner `/send` gets `ranAt = 1`.
  - `ranBefore` filters `ranAt < startAt` with `startAt = 1` (`composerActions.svelte.ts:426`), so the notice does not change and the mutant survives.
- **Smallest correction:** use fixtures whose outer and inner indices differ, and assert both the draft and the notice text.
  - Typed `/send b | /echo x | /c | /send z`, with `/c` = `/send a | /preset zz`.
    - Correct: draft `/c | /send z`, notice names `/send, /echo` (plus the Q1 naming).
    - M5.27: `failedAt = 1`, draft `/echo x | /c | /send z`.
  - Typed `/c | /preset zz`, with `/c` = `/send a`.
    - Correct notice: `/c`.
    - M5.25 (inner pushed): `/send, /c`.

### E1 EDITORIAL: trim each stored segment before filling (fix-in-this-PR)
- `processMultiCommand` trims every segment (`command.ts:188`, `.trim()`).
- E2 sends `fillSegment` output straight to `runCommand`. `commandParser` treats ` /send b` as unslashed and reads its name as `/send` (`command.ts:640-646`), which is unknown. Without a trim, every segment after the first fails.
- Say: `splitCommandLine(stored)` → `segment.text.trim()` → `fillSegment` → `runCommand`. T5.2 would catch a miss, but the brief should state it.

### E2 EDITORIAL: place the custom lookup before `risuChatParser(arg)` in `runCommand` (fix-in-this-PR)
- "After `commandParser` and with `entry === null`" is ambiguous.
- If the branch sits after `command.ts:301-312`, CBS in the outer argument runs once there, uselessly, and again in the inner command. CBS with side effects (setvar-style macros) would then run twice.
- State that the branch sits directly after the `noteWrite` block (`command.ts:288-290`) and uses the raw `rawArg`.

### E3 EDITORIAL: `runTextCustom` details (fix-in-this-PR)
- `sendChat(-1, {origin, ...})` must use `line.subject.origin`. After a `/new`, the subject is the new chat, and `/multisend` uses `subject.origin` (`command.ts:531`).
- The ask must be gated as the shortcut branch gates it: `source === 'user' ? true : askTrigger(...)` (`command.ts:328`). Spell out `commandSourceOf(ctx)`.

### E4 EDITORIAL: compute `composerTextExpansion` inside the work handle's try/finally (fix-in-this-PR)
- The peek block guarantees that "the work registration ends on every exit of the check, including a hook that throws" (`composerActions.svelte.ts:303-320`).
- The new expansion call runs after `beginWork` (`:298`). If it threw, the chat would keep a work registration (it would look busy) until reload.
- `readCustoms` is meant never to throw. Even so, place the computation inside the existing `try`, or end the handle on throw.

### E5 EDITORIAL: editor writers should look up by identity, not "id first" (fix-in-this-PR)
- The cited precedent, `removeServerRecord`, finds the element by `===` only (`mcpServerModel.svelte.ts:492-506`).
- With an id match first, a record that something else replaced while the form was open (a new object with the same id) is overwritten silently. Identity would answer `changed`.
- An id-first lookup also edits the wrong record when two stored entries share an id (unreadable records from another build).
- Use identity as the match and the id as the row key only. Or require the id match to be the same object.
- Note for non-object entries: primitives compare by value, so deleting one of two equal `"x"` entries removes the first. This is harmless, since non-object entries are never active.

### E6 EDITORIAL: settings-shell citations and write set (fix-in-this-PR)
- `settingsPages.test.ts:37` lists index 20 among indexes that host no page (`test.each([-1, 5, 16, 20, 99, ...])`). It needs editing together with `:53`; the plan cites only `:50-63`.
- `src/lib/SettingsShell/tests/schemeHostCensus.svelte.test.ts:145` pins `LEGACY = [1, 2, 13, 14, 15, 17]`. Add 20, with a stub mock of the new page, so the hosted legacy view is audited like the others.
- P-o cites `SettingsSurface.svelte` as if under `src/lib/Setting`. It is `src/lib/SettingsShell/SettingsSurface.svelte` (content at `:19-23` confirmed).
- Q2 option B needs `src/lib/SettingsShell/SettingsShellIndex.svelte` (`ICONS: Record<SettingsPageId, ...>` at `:18-21` fails to type-check for a new page id). That file is not in dispatch C's list.
- Page search entries are derived from `orderedPages()` (`settingsSearchSources.ts:136-151`), so `settingsSearch.test.ts:513-523` needs no write.
- Label keys: `settingsPages.test.ts:65-72` requires a page label key to start with `settingsShell`. View labels have no such rule. The en list says `slashCustomPage` is "also the shell label key" and also names `settingsShellView...`. Settle on one.

### E7 EDITORIAL: help heading and module boundary (fix-in-this-PR)
- en defines `slashHelpCustomHeading`, but `customHelp` (E1) emits only `# /name` rows and never uses it.
- `customCommands.ts` is "no UI or app imports", so it cannot read `language`.
- Either pass the heading in, or build the custom help tail in `commandShortcuts.ts` beside `generatedHelp`. Match that function's line format (`commandShortcuts.ts:391-403`).

### E8 EDITORIAL: autocomplete ranking for customs (known-limitation or fix-in-this-PR)
- `nameStage` cuts the list at `SLASH_SUGGEST_LIMIT = 8` (`slashSuggest.ts:14`, `:154`).
- Customs "appended after the built-ins" come after every built-in substring match. On `/s`, more than 8 built-ins match (`setinput`, `speak`, `send`, `sendas`, `setvar`, `pass`, `multisend`, `test_lorebook`, `persona`, `preset`), so a custom `/summary` with a prefix match is hidden.
- Merge built-ins and customs by `nameRank`, with built-ins winning ties. Or record the limitation.

### E9 EDITORIAL: mutant descriptions that are equivalent or lack a killing row (fix-in-this-PR)
- M5.31, first half ("`generates` read after the push"): for a one-segment text custom this is equivalent.
  - `sendRefusalIn` reads active units, native replies and windows (PLAN P4). A push and `subject.mark()` change none of them.
  - `/multisend` reads it once only because later segments call `sendChat`. Drop the half, or call it equivalent.
- M5.28, "`depth--` outside `finally`": a sequential row kills only the missing decrement. The outside-`finally` variant differs only when an inner command throws. Add a throwing inner command to T5.5, or narrow the mutant to "missing".

### E10 EDITORIAL: copy accuracy for unreadable records (fix-in-this-PR, at the ui-copy check)
- `unreadable` means "not `v === 1` with string `name` and `expansion`". That includes malformed v1 records.
- Yet `settingsShellDataLeaveOutSlashCommands` says "(N from a newer version)" and the badge says "From a newer version".
- Use wording that covers both cases, or count only `v > 1` under that wording.

### E11 EDITORIAL: T5.9 lacks the non-array container row (fix-in-this-PR)
- PLAN S5 "Container and records": "the leave-out names it `#1`".
- T5.10 includes a `{v:9}` container for import. T5.9 (export) lists none, so the `#1` / unreadable-1 branch of `slashCommandsLeftOut` has no row. Add it to T5.9 (sheet and per-kind).

### E12 EDITORIAL: missing row for Stop inside an expansion (fix-in-this-PR)
- I7 says Stop stops at the next command.
- Inner commands check `ctx.signal.aborted` through `runCommand` (`command.ts:278`), but no T5 row aborts between two inner commands of a command custom.
- Add one: `/c` = `/send a | /send b`, abort after the first push. Expect one message, the line aborted, no follow-up and no switch.

### E13 EDITORIAL: a typo inside a custom silently consumes the typed line (ask the maintainer, or record as a known limitation)
- Every custom calls `noteWrite` first. An inner unknown command returns `false` with no `fail` (`command.ts:597`).
- Typed `/c` alone, with `/c` = `/sned hi`, therefore ends with `failedAt === null` and `record.wrote === true`. The draft is cleared with no notice (`composerActions.svelte.ts:439-455`).
- On base, the same typed `/c` was posted verbatim. So a loud outcome becomes a silent one, for text the user cannot see when they press Send.
- R-m accepts the same loss for a visible typed tail. For customs, either:
  - turn an inner false with no `failedAt` into an R13 failure naming the custom (new FailKey; typed line put back), or
  - record it next to R-m.

### E14 EDITORIAL: Q1 option A's `ranInside` scope (fix-in-this-PR, if A is chosen)
- A flat `CommandLine.ranInside: string[]` misattributes inner names when an earlier custom in the same line also ran inner commands.
- Keep it for the failing top-level segment only: reset it per segment, or key it by segment.
- State that nested customs flatten into one list.

## Answers to the Orchestrator's check list

1. **Premises P-a..P-s:** re-read at the cited lines on 1eb44fbd0. All hold, except:
   - The P-o path (E6).
   - P-o's "free index 20" is true; 5, 7, 8, 9 and 20 are unused, and 16 is only the easy-panel highlight.
   - Evidence by premise:
     - P-a: `bodies.ts:14-16`, `split.ts:62-73`, `:1596-1606` confirmed.
     - P-b: `database.svelte.ts:85-89` (deletes `account`), `:1455` confirmed.
     - P-c: `settingsFields.ts:189-225`.
     - P-d: `backuplocal.ts:273`, `:333-345`, `:1109-1121`, `:1144-1153`, `:1160-1169`, `:1240`, `:1254-1267`, `:1272`; `binLeaveOut.ts:13-37/39-63/70-124`; `dataLeaveOutSheet.ts:102-111`, `:132-151`.
     - P-e: `importTree.ts:107-108`, `:282-319`, `:283`, `:445`, `:463`; `importStream.ts:67`, `:189`; `storeImport.ts:809-811`, `:893`, `:942`, `:982`.
     - P-f: `plugins.svelte.ts:421`.
     - P-g: `versions.ts:45-54` (8 tokens).
     - P-h: every `command.ts` range.
     - P-i: 31 entries (20/3/8) counted.
     - P-j: `runShared.ts:34-65`.
     - P-k: `triggers.ts:1234-1251`, `:1585`, `:1610`, `:2032`, `:2095`.
     - P-l: `composerActions.svelte.ts:307-320`, `:326`, `:378-457`, `:403-438`, `:576-578`.
     - P-m: `slashSuggest.ts:119-159`, `:241`; `SlashSuggest.svelte:224`.
     - P-n: `commandShortcuts.ts:59-68`, `:391-403`.
     - P-p: `triggerAsk.ts:50-81`.
     - P-q: `mcpServerModel.svelte.ts:464-509`.
     - P-r: `AlertComp.svelte:519-523` (sanitizer not reopened; inherited).
     - P-s: `SettingsExportButtons.svelte:50-66` (removal list; `slashCommands` would be kept).
2. **E2 (`runCommand` on the shared line):** CONFIRMED.
   - A nested `processMultiCommand` calls `enterLine()` (`command.ts:161`), so its finally sees `openLineCount() === 2` and only toasts instead of recording the switch (`:223-229`). M5.37 is killed by T5.26 as stated.
   - Follow-ups: inner `/reroll`/`/continue` push onto the shared `line.followUps` with the outer `segment` (`commandShortcuts.ts:202`). The outer line posts them only when it ends well (`command.ts:198-202`).
   - `noteWrite`: synchronous, before any await. Nothing is awaited between `runCommand` entry and the lookup (`command.ts:274-290`).
   - Put-back: correct apart from F1 and F2.
   - Recursion is passed by reference (A2). T5.25's arithmetic checks out: `NORMAL_NESTED_TRIGGER_LIMIT = 10` (`triggerLimits.ts`), the composer gives `{count: 0}` (`command.ts:167`), 6 + 4 = 10. M5.30 gives 12.
3. **Budget:** `expansions`/`depth` on `RunShared` reach every `/trigger` (`command.ts:583`), `runtrigger` (`triggers.ts:1610`), `v2RunTrigger` (`:2032`) and trigger command line (`:1248`).
   - Nothing runs lines concurrently on one `RunShared`: no `Promise.all`/`allSettled`/`race` in `triggers.ts`, and effects are awaited in sequence. The `depth` counter therefore cannot interleave.
   - Sends started inside an expansion (`/multisend`, R22) run their triggers with a fresh `RunShared` (`triggers.ts:1116`), so the budget does not cross a send. This matches PLAN ("termination never depended on it"); no new reach (see 5).
   - The thresholds `>= 3` / `>= 16` before the increment give 3 levels and 16 expansions. `finally` is fine (E9 on M5.28).
4. **Fill after split, kind before substitution:** sound once E1 is applied.
   - The filled text goes to `runCommand` without another split, so `|` and `"` in argument text cannot change segments.
   - M5.5 is killed by T5.3: filling first yields `/send "a" | /del 5 | /echo ""`, which splits at the bare `|`.
   - M5.6 is killed by T5.4.
   - CBS in the filled argument is evaluated once by the inner `runCommand`, as for a typed line, provided E2 is applied.
5. **R16 / R22:** sound.
   - Peek, refuse and take stay synchronous.
   - A refusal ends the handle before the take (`composerActions.svelte.ts:307-326`). A later `'refused'` puts back `takenMessageInput`, because `record.wrote` stays false outside the slash branch (`:137-139`, `:558-569`).
   - R-s5c is CONFIRMED. R22 says "behaves as a one-segment /multisend". `/multisend` awaits `sendChat` and generates only through its gate (`command.ts:509`, `:531`). PLAN's "no wait" means no queued reply when the chat is busy, not "fire and forget".
   - I6 on the boundary:
     - A command custom adds no capability: inner commands go through the same `runCommand`, with the same `source`/`triggerSource`/`shared`.
     - Utility-only names stay unknown on chat (`findCommand(...,'chat')`; `compact`/`skill` are shadowed via BUILTIN_NAMES).
     - Text customs ask.
   - Observation, not a finding: a third-party trigger line that names a user's custom (on upstream an unknown, no-op `/x`) now runs it, and inner members of the 20 do not ask. This is within PLAN I5/I6 as accepted at Gate 1 v4, and the trigger could write those commands directly. Not reopened.
6. **Persistence:** CONFIRMED against the MCP precedent at each site.
   - Export: delete `:345` → `slashCommands`.
   - Consent: per-kind step 15 after `:1267` and the summary at `:1272`, both inside `confirmForkOnlyLeaveOut` before the writer.
   - Import: the overlay deletes the file key and then sets the clone of the page value (`importTree.ts:316-319` pattern). Both arms share `applyImportOverlay` (`importTree.ts:463`, `importStream.ts:189`). The carry is taken once from the page at `storeImport.ts:893`. Boot passes no carry, so the key is dropped.
   - Settings-only `.rtb`: `EXCLUDED_BY_NAME` feeds `EXCLUDED_FIELDS` (`settingsFields.ts:222-225`).
   - No REQ token, `allowedDbKeys` unchanged.
   - Config root carries unknown keys verbatim (`split.ts:62-73`).
   - Exhaustive switches: the sheet's two switches are the only `BinLeaveOutEntry` switches (`dataLeaveOutSheet.ts`). `dataBackupFlow.ts` and `dataSheets.svelte.ts` only pass the summary through.
7. **MC-350 editor writes:** writers return new arrays and the page assigns them to `DBState.db.slashCommands` (the #1392 pattern).
   - Unknown keys are kept through `{...original}`. Rename writes `name` only (spread keeps key order and nested values).
   - A non-array container is read-only. Deleting the last record legitimately writes `[]`; "never writes `[]`" applies to the container case only.
   - Corrections in E5.
8. **R base failures and mutant kills:**
   - Base failures re-traced, each correct for the stated reason:
     - T5.2, T5.3, T5.4, T5.19, T5.22, T5.26: an unknown first segment with `record.wrote` false falls through to the send, so the line is posted verbatim (`composerActions.svelte.ts:439-457`).
     - T5.13: the peek skips `refuseGeneration` for `/` (`:307`).
     - T5.6, T5.14 (trigger): unknown command → false.
     - T5.9: no delete and no prompt.
     - T5.10: the file key survives the overlay.
     - T5.12: `EXCLUDED_FIELDS` lacks the key.
   - Mutant kills: as stated, except F2 (M5.25 first half, M5.27) and E9 (M5.28 half, M5.31 half).
   - Missing rows: E11, E12, F1's two scenarios.
9. **Write sets:** A, B and C are disjoint except `en.ts`, which the serial order handles. Complete except:
   - C also needs `settingsPages.test.ts:37` and, recommended, `schemeHostCensus.svelte.test.ts` (E6).
   - Under Q2 B, C needs `SettingsShellIndex.svelte`.
   - The `BinLeaveOutInput` field is required. Its only test constructors are `binLeaveOut.test.ts` and `dataLeaveOutSheet.test.ts`, both named (`git grep` over `src/**/*.test.ts`: `binLeaveOutSummary(` appears only in `binLeaveOut.test.ts`).
   - No test builds `CommandLine` or `RunShared` literals: `git grep "followUps: \[\]"` matches `command.ts` only, and `deniedRun: false` matches `runShared.ts:58` only.

## Product questions (not decided)
- **Q1:** incomplete, and option B is unsafe as worded.
  - None of A/B/C covers F1: a custom that only deferred, or that ran something and deferred a follow-up the failure drops.
  - Option B leaves open whether the draft gets the filled or the unfilled rest of the custom.
    - Filled: the draft holds argument text that a resend splits again, so `|` and `"` from a slot value can add segments. That is the very hazard T5.3/M5.5 guard against, moved to the next Send.
    - Unfilled: `{{arg1}}` placeholders are posted literally.
  - B also loses the pipe value at the failure point (cf. MC-8252) and needs a rule for nested customs.
  - A and C are safe. A needs E14.
- **Q2:** options A and C are complete as described.
  - Option B also needs `SettingsShellIndex.svelte` (E6) and changes the order pinned at `settingsPages.test.ts:57-63`.
  - On every option the legacy `Settings.svelte` entry still serves phones on MobileGUI. The shell is used only when `!MobileGUI && !isLite` (`settingsShellSwitch.svelte.ts:23`). The legacy hotkey branch is width-gated (`Settings.svelte:260`); the plan's "shown at every width" for index 20 is right.

## Simpler path (advisory, MC-777)
- The engine part is already the simple path: one shared line and a direct `runCommand`. Nothing simpler keeps I1 and the open-line rule.
- The remaining complexity is the put-back (F1, Q1, E14). It comes from S3a's per-segment put-back meeting a segment that is internally multi-step.
- A simpler rule removes the class: treat a custom like one built-in for put-back.
  - It "ran" exactly when one of its inner commands ran. If not, it is walked back over like a deferred segment.
  - A failure inside it puts back from the custom (Q1 A or C).
  - An inner follow-up lost to a later failure gets one MC-8375-style notice.
- This needs no `ranInside` beyond a per-segment inner-ran count. Advisory only.

## Rebuttals from the previous round
None (round 1).

## Evidence
- Commands, all read-only, in `C:\Projects\RisuAI\.claude\worktrees\slash-s5`:
  - `git log -1 --oneline` → `1eb44fbd0 Merge pull request #1441 ...`
  - `git status --short` → empty.
  - `git grep` queries for: `utilityMcpServers` (non-test), `BinLeaveOutEntry`/`binLeaveOutSummary(`/`'mcpServers'`, `EXCLUDED_FIELDS` test users, `deniedRun: false`, `followUps: []`, `kind: 'page'`, `SettingsPageId`, `allowedDbKeys`, `KNOWN_REQ`, settings index pins.
  - Grep for `Promise.all|race|allSettled` in `triggers.ts` → 0 matches.
- Files read (ranges as cited above):
  - Engine: `command.ts` (whole), `runShared.ts`, `triggerAsk.ts`, `commandShortcuts.ts:25-224`, `:380-403`, `commandRegistry.ts` (whole), `triggers.ts:1108-1257`, `:1570-1619`, `triggerLimits.ts`.
  - Composer and suggest: `composerActions.svelte.ts:280-599`, `slashSuggest.ts` (whole).
  - Export and import: `backuplocal.ts:320-359`, `:1100-1286`, `binLeaveOut.ts`, `dataLeaveOutSheet.ts`, `importTree.ts:95-124`, `:270-330`, `storeImport.ts:795-994`, `settingsFields.ts:170-267`.
  - Settings: `SettingsShellPage.svelte:1-200`, `Settings.svelte:160-269`, `SettingsSurface.svelte`, `settingsPages.ts`, `settingsPages.test.ts:25-74`, `schemeHostCensus.svelte.test.ts:120-180` (plus the `LEGACY`/`NATIVE` greps), `settingsSearchSources.ts:100-163`, `settingsSearch.test.ts:500-524`, `SettingsShellIndex.svelte:1-30`, `SettingsExportButtons.svelte:35-79`.
  - Spot checks: `mcpServerModel.svelte.ts:455-510`, `split.ts:61-72`, `:1594-1607`, `bodies.ts:12-16`, `database.svelte.ts:83-90`, `:1453-1456`, `AlertComp.svelte:517-524`.
- Not executed: no vitest, no mutants, no `pnpm check`, no reproducers (plan gate; all tests are DESIGNED, NOT DEMONSTRATED).

## Artifacts
- This report only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s5\gate1-r1.md`. No repository writes, no git or index operations, no other scratch.
