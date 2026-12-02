[EDITORIAL]

# Gate 2, #707 stage a, round 2 (opus-reviewer, fresh)

## Summary
- Verdict [EDITORIAL]. No SUBSTANTIVE finding. One EDITORIAL finding (a test comment overstates where the T-a1 records come from); two notes that need no change.
- S1 is fixed. `onTemplateSwitch` now re-checks `presetHasTemplate(id)` after the flush and before `sessionEdit`. The new form test fails without the re-check (executed).
- S2 is fixed in all its parts.
  - (a) The T-a1 record case is no longer vacuous. It fails when `isOpAllowedFor` admits the template path.
  - (b) The T-a5 focus case now kills M-a3, at the new `changedFieldTarget(after, again)` assertion (line 264, executed).
  - (c) R-3 is killed by the two new "flushed mid-way ... no reorder" cases. A name-only variant (R-3n) is killed too.
  - (d) R-2 is killed by the new unrendered-outside-reorder remove case.
  - (e) The T-a7 form held-write case is present. It is a compatibility guard, passing before and after, and its name says so.
- E3 and E5 fixes are correct, and each new test is red on its mutant.
- Nothing new is wrong with the critical contracts:
  - save format: the stored template stays byte-identical through reads and edits;
  - dirty dependencies;
  - persisted read, write and GC: reader and writer copies, the history value type, replay, and stored-record parsing.
- Touched tests, the source-scan set and svelte-check are all green.

## Findings

### E1. EDITORIAL: the T-a1 record comment says more than the test does. Follow-up: fix-in-this-PR (one comment line), or known-limitation.
- `src/ts/studio/history/tests/promptItemListKind.test.ts:50-51`: "Records in the stored shape (...), written the way the writer writes them."
- The records are hand-built literals in the shape `parseOwnerRecord` takes (`historyModel.ts:894-934`). The real writer does not produce them: the writer (`seedOwner` and `planFull` in `studioStoreDoubles.ts:286-303`) splits a record into header and entry keys.
- Spec T-a1 asks for records "written by the real commit path". This case is a compatibility guard on the parse boundary, and it is real: the parse is not null, the ops come back equal, and a template step refuses the whole record. The real commit path is still covered only by the existing record suites (historySetPaths, historyModel.*, fieldRegistry.test), which pass.
- Fix: reword the comment to "hand-built in the shape `parseOwnerRecord` reads". The PR's T-a1 row should name the existing record suites as the commit-path half.

### Notes (no change needed)
- **N1. The card's name gate has no teardown flush.**
  - The S4 form flushes its gates in `onDestroy`. `StudioPromptItemCard.svelte` only registers with `registerStudioField`.
  - Reasoning, not executed: a gate holds a value only during a composition in a focused field, and a blur flushes it.
  - Every in-app unmount path either blurs first or runs `flushStudioFields('leave')` (the `fieldFlush.ts` header contract, and `studioScreen` callers).
  - An outside change that unmounts the card (the template set to null, or the position removed) would make the held write refused in any case (T-F9, and `addressed` failing).
  - So no reachable data loss was found. Stage b adds the `defaultText` gate and may want the S4 `onDestroy` pattern for symmetry.
- **N2. The structural blur covers more than the spec says.**
  - Spec 4.2 says "a text-entry control inside the section". `leaveFocusedField` blurs a focused text entry anywhere in the document.
  - This is harmless: it runs that field's own blur commit, which `flushStudioFields('leave')` would flush anyway. E5's narrowing to text-entry controls matches the spec.
- **N3. `anchor.landed({ ...item, [key]: value })` uses the displayed item, not the anchor.**
  - When the displayed item and the anchor differ, the new anchor differs from the stored item, so the result is a later false refusal, never a write onto the wrong item.
  - This is the same class as the accepted E6(a). It is data-safe and needs no change.

## Disposition check (orchestrator dispositions; not reopened)
- E8 (native select) and E2, E4, E6 and E7, plus the page bound, recorded in the handoff: each one is data-safe.
  - E2: an immediate reset is IME-disruptive at worst.
  - E4: `defaultText` goes through LT with an anchor, so the guard holds.
  - E6: false refusals only.
- No disposition is unsafe. E1 (spec amendments) belongs in the stage handoff, as decided.

## Previous-round items
- S1: fixed (verified at source, `StudioPresetAdvancedForm.svelte` `onTemplateSwitch`; and by mutant).
- S2(a) to (e): fixed (above).
- E3: fixed. The unknown card shows `studioPresetUnknownValue(storedType)` only for a string `type`, and never the content (`StudioPromptItemCard.svelte` `storedType`). Spec 3, row "unknown stored type", is met.
- E5: fixed. `isTextEntry` (`promptTemplateOps.ts`) covers text-like inputs, textarea and contenteditable; `leaveFocusedField` and the switch handler use it.
- Rebuttals from round 1: none were made (all findings were fixed or dispositioned by the orchestrator), so there is nothing to ACCEPT or NOT ACCEPT.

## Evidence (executed unless marked)
- **Snapshot.**
  - Worktree `C:/Projects/RisuAI/.claude/worktrees/707-a`, branch `claude/707-a`, HEAD `1f184a026` (stage base). `origin/main` has since moved to `da500644`; that is not part of this review.
  - The uncommitted diff is 22 modified and 7 untracked files under `src`, the same list as the brief.
  - Node v24, Vitest 4.1.12, Windows 11.
  - `git status --short -- src` was the same before and after all runs (`g2r2/status-before.txt` against `status-after.txt`: no difference).
- **Touched tests in the worktree.** 11 files: the 4 new test files, presetFields, presetNovel.closure, presetOoba.closure, fieldRegistry.frozen, fieldRegistry, historyModel.w0a and historySetPaths.
  - Result: 11 of 11 files and 504 of 504 tests pass.
  - T-a6 retained 2.41 MiB (inactive) and 2.68 MiB (active), within the 12 MiB bound. The service keystroke took 2.38 and 2.39 ms.
  - Logs: `g2r2/touched.log`, `g2r2/ta6.log`.
- **Source-scan and related set: 85 files, 1700 tests, all pass.** The set:
  - localeParity, themePackRisk, StudioDetail.presetChip, StudioScriptsForm.parts, focusRingSweep, settingLabelKeys;
  - fieldRegistry.probe and fieldRegistry.types, numberListKind, historyFocus (registry, s1 and the main file), ownerModel;
  - themePack: areaParts, studioColourRoles, studioCriticalClosure, stateAttributes, sharedTokenConsumers, homeParts, darkBase, packRules, escapeRoute;
  - schemeClasses, settingsRoles, schemeTokens;
  - all 10 `StudioPresetAdvancedForm*.test.ts` (provider included), all `ownerHistory.preset*` files, historySetPaths* and historyModel.*.
  - Log: `g2r2/scan.log`.
- **svelte-check.** Command: `node --max-old-space-size=8192 node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json --output machine`.
  - Result: `COMPLETED 10412 FILES 0 ERRORS 5 WARNINGS`. None of the warnings is in a changed file (StudioToggleRow, the WindowedSegment harness, two tsconfig notes).
  - Log: `g2r2/check.log`.
- **Mutants.** Run in the scratch copy `g2r2/base` (with a junction to the worktree's `node_modules`). Each mutant was restored from the worktree source, and hashes were checked equal afterwards. Log: `g2r2/muts.log`.

  | Mutant | Result | Killed by |
  |---|---|---|
  | S1: the re-check removed | KILLED (1) | "the enabling switch clicked after an unreadable array arrived..." |
  | S1b: the re-check moved before the flush | survives, equivalent | the spec asks only for the same synchronous handler; the flush cannot create a list |
  | M-a3: objects compared with `===` | KILLED (9) | includes the T-a5 focus case; confirmed at `ownerHistory.presetTemplate.svelte.test.ts:264` ("expected { kind: 'presetPromptTemplate' } to be null") |
  | R-1: structural always uses the item shown | KILLED (1) | compositionend after a move-button blur |
  | R-2: structural always trusts the live item | KILLED (1) | the new unrendered-outside-reorder remove case |
  | R-3: the landed anchor is not replaced | KILLED (2) | the new text and name "flushed mid-way" cases |
  | R-3n: name-only variant | KILLED (1) | the name case |
  | E5: the template blur covers any element | KILLED (1) | "leaves the focus of a select alone" |
  | E5b: `isTextEntry` true for a select | KILLED (1) | same |
  | E3: the card prints the item's JSON | KILLED (1) | the unknown-entry title case |
  | T-a1: `isOpAllowedFor` admits the template path | KILLED (2) | the `isOpAllowedFor` case and the stored-record case |
  | M-a20: switch shown whenever the reading is not set | KILLED (2) | T-a12 bigint and cyclic form cases |
  | M-a19: `CodecInputError` escapes | KILLED (2) | the reader case and the bigint form case |

- **Reasoning, not executed:**
  - N1 reachability;
  - N3;
  - browser reachability of S1 (as in round 1);
  - WebView performance (E7, R1 row).

## Open items
- The R1 Note 9 rows (typing latency, mount time of a 100-item template, IME paths) remain, as in round 1.

## Artifacts (scratch, outside the repository; no repository writes)
- `C:/Users/yor42/AppData/Local/Temp/risu-b715/707-a/g2r2/`:
  - Scripts: `mut.ps1`, `runmuts.ps1`.
  - Logs: `muts.log`, `touched.log`, `ta6.log`, `scan.log`, `check.log`.
  - Other files: `diff.txt`, `status-before.txt`, `status-check.txt`, `status-after.txt`.
- `g2r2/base/`: a scratch copy of `src`, `patches`, `docs/design` and the root config files, with `node_modules` as a **junction** to the worktree's `node_modules`. If you clean it up, delete the junction link itself first. Never remove the junction recursively.
