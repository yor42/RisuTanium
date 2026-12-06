[EDITORIAL]

# Slash S5 plan addendum v3 (#1403): Gate 1 round 3 (fresh opus-reviewer), 2026-12-06

## Summary
- **What I reviewed.** `plan-s5-v3.md` in full, read as a delta on `plan-s5-v2.md` (read in full) and on v1 (Grep only, for `fillSlots`, validation and `inactive`). I also checked it against `gate1-r2.md`, MC-8440..8442 (`Agents/mc/slash-s5.md`) and the source.
- **Snapshot.** Worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s5` at `1eb44fbd0`. `git status --short` shows only `?? Agents/mc/slash-s5.md`, so no source file is dirty.
- **Method.** Source tracing only, so everything below is reasoning, not execution. I ran no test, mutant or `pnpm check`. All tests are still DESIGNED, NOT DEMONSTRATED.
- **Verdict: [EDITORIAL].** No finding blocks implementation, and no SUBSTANTIVE finding was raised, so this does not continue the reject streak.
  - The reconsidered mechanism is sound. One classifier (`effectOf`) and one recorder (`noteInnerEffect`) feed a single derivation in `processCommand`, and that derivation reproduces today's push rule exactly for non-custom segments.
  - I traced every named row (T5.22a-j, T5.27b, T5.2c) to its stated expected result, and every new mutant to a killing row.
  - N1-N10 are all ACCEPTED. N8 and N10 each leave a wording residual (O4, O5).
- **Five EDITORIAL findings**, each with a precise correction a coder can apply.
  - The most important is O1. As written, T5.31's invariant 2 contradicts the plan's own mechanism (and S3a's accepted R-s5g limitation) for a deferred-only or setinput-only custom that comes before a segment that ran. The test as specified would fail on a correct implementation. The plan also claims "inside customs, the loss is named", which is not true for that case. The fix is to drop one condition (`ran.length > 0`) from the `line.mixed` record and add two rows; it needs no change of mechanism.

## Findings

### O1 EDITORIAL: T5.31 invariant 2 and R-s5g contradict the mechanism for a deferred-only or setinput-only custom before a segment that ran
- **Follow-up class:** fix-in-this-PR.
- **Plan text:**
  - v3 records `line.mixed` only `If ran.length > 0 && (setInput || deferred)` (plan-s5-v3.md:39).
  - R-s5g says "Inside customs, the loss is named by `slashNoticeLostInside`" (:119).
  - T5.31 invariant 2: "A follow-up or `/setinput` that did not take effect is either in the draft or named by `slashNoticeLostInside`" (:97).
  - T5.31's domain covers typed lines of up to 3 segments, made of members and customs (:91-94).
- **Failure trace (reasoning).** `/c` = `/reroll`, typed `/c | /send a | /preset zz`:
  1. Segment 0 is a custom with `inside.ran = []` and `deferred = true`. Nothing is pushed and no `mixed` entry is recorded. The follow-up carries segment 0 (`commandShortcuts.ts:202`; `ctx.segment` is the outer index).
  2. Segment 1 pushes `/send` with `ranAt` 1 (`command.ts:267-270`).
  3. `/preset zz` sets `failedAt = 2` (`command.ts:325`).
  4. The walk-back stops at 2, because index 1 is not in `putBackSegments` (`composerActions.svelte.ts:411-420`). The draft is `/preset zz`.
  5. The reroll is lost. It is not in the draft, and `slashNoticeLostInside` does not name it.
  - The same happens for `/draft` = `/setinput Dear {{arg}},`, typed `/draft Bob | /send a | /preset zz`: the value is lost and is not named.
  - A typed `/reroll` or `/setinput` at top level before a segment that ran is S3a's accepted silent drop. Invariant 2 contradicts that too, if typed built-ins are in the domain.
- **Consequence.** A correct v3 implementation fails T5.31. Or a coder "fixes" it in some undecided way.
- **Smallest correction (recommended; it honours R-s5g as written):**
  1. Record the entry for every custom segment that returned non-false with `setInput || deferred`, whether or not anything ran. Rename it, for example to `line.pending`.
  2. The composer names each entry whose `segment < startAt`. This is exactly "a custom segment with a pending effect that is not in the draft":
     - an entry for a deferred-only or setinput-only custom is below `startAt` only when a segment that ran stopped the walk-back;
     - a mixed custom's segment is always below `startAt`.
  3. Existing rows are unchanged; I traced T5.22c/d/h/i/j under the generalised rule.
  4. Add two rows: the two traces above, each expecting `slashNoticeLostInside('/c')` or `slashNoticeLostInside('/draft')` plus `slashNoticeRan`.
  5. Restate invariant 2 as "...inside a custom...", and keep typed top-level `/reroll`, `/continue` and `/setinput` under R-s5g.
- **Acceptable alternative:**
  - Keep `ran.length > 0`.
  - Narrow R-s5g and invariant 2 to "a custom that also ran".
  - Name the deferred-only and setinput-only custom case as an S3a-style silent drop in R-s5g.

### O2 EDITORIAL: a setinput-only custom is named `/setinput` in the "Already ran" notice
- **Follow-up class:** fix-in-this-PR.
- **Evidence:**
  - The derivation pushes the marker `'/setinput'` for a setinput-only custom (plan-s5-v3.md:37).
  - `ranBefore` lists `ran` names below `startAt` verbatim (`composerActions.svelte.ts:426-428`).
  - With `/draft Bob | /send a | /preset zz`, the toast reads "Already ran: /setinput, /send", but the user typed `/draft`. This is S3a-consistent for a typed `/setinput` (the S3a generated test names a dropped `/setinput`, `slashS3a.composer.svelte.test.ts:1097-1100`), but wrong for a custom.
- **Correction:**
  - Keep the marker for step 1, since `putBackSegments` keys on the name `'/setinput'`.
  - In the notice, display the custom's name for that index: carry `{segment, name}` in the O1 record and map `ranAt[at]` to that name.
  - Or, under the O1 correction, leave it out of `ranBefore`, because `slashNoticeLostInside` already names it.
  - State the choice in T5.31's oracle (invariant 3).

### O3 EDITORIAL: T5.31's domain is unbounded as written
- **Follow-up class:** fix-in-this-PR.
- **Evidence:**
  - 5 members, customs of 1-2 members nested 2 deep, and typed lines of 1-3 segments drawn from those give more than 10^9 lines (plan-s5-v3.md:91-94).
  - Each case runs through the real `send()`.
  - S3a's generated test bounds itself to a fixed alphabet with at most one `/reroll` per line, about 500 lines (`slashS3a.composer.svelte.test.ts:1019-1069`).
- **Correction:**
  - Fix a named catalogue of about 6-8 customs:
    - each member wrapped alone;
    - the mixed pairs `send+setinput` and `send+reroll`;
    - `setinput+reroll`;
    - one custom nested 2 deep;
    - one custom whose last inner member is `/preset zz`.
  - Enumerate typed lines over members and that catalogue, with at most one follow-up per line, as S3a does.
  - State the case count in the plan.

### O4 EDITORIAL (N8 residual): T5.30 "`/send` is listed first" is wrong
- **Follow-up class:** fix-in-this-PR.
- **Evidence:**
  - For `/se`, the built-ins at prefix rank 1, in `BUILTIN_COMMANDS` order, are `setinput`, `send`, `sendas` and `setvar` (`commandRegistry.ts:149-158`).
  - `rankedBy` sorts by rank, then order (`slashSuggest.ts:109-117`; `nameRank`, `:89-98`).
  - So `/setinput` comes first, and `/seance` comes after all four.
- **Correction.** Either:
  - assert that `/seance` follows every built-in at rank 1 (index 4); or
  - use `/mu` with custom `mute`, where `/multisend` and `/mute` are the only rank-1 pair and `/multisend` comes first.

### O5 EDITORIAL (N10 residual): M5.59's equivalence reason is inaccurate
- **Follow-up class:** known-limitation (one line in the plan).
- **The claim.** "Nothing can write `slashCommands` mid-line" (plan-s5-v3.md:114).
  - Triggers cannot write it (P-f).
  - But the user's Settings editor can, while the line awaits a command with no modal, such as `/speak` (`await sayTTS`, `command.ts:378`) or `/trigger` (`await runTrigger`, `:576`).
- **Example.** `/c` = `/speak hi | /setinput x`, deleted during the TTS:
  - with `isCustom` computed after the await, the custom is classified as a non-custom with `entry` null, giving `'ran'` and no `mixed` record;
  - computed before the await, it gets a mixed record and a notice.
- **Correction.**
  - Restate M5.59 as "observable only through a Settings edit during an awaited inner command; no row (impractical to stage)".
  - v3's computing before the await (N10) is the correct implementation, and stays as is.

## Round 2 dispositions (ACCEPTED / NOT ACCEPTED)
v3 rebuts nothing; every item is marked ADDRESSED. Each was checked against source:

| item | my check |
|---|---|
| N1 | ACCEPTED. T5.2b deleted; M5.50 EQUIVALENT with the right reason (`runVar ?? false`, `parser.svelte.ts:2013`; no `runVar` in `command.ts:301-312`). M5.50b/T5.2c traced: `rawArg` of `/t a  b` is ` a  b` (`command.ts:647-648`); `fillSlots` trims the leading space (plan-s5.md:29), giving `say a  b`. The mutant reads `arg` = `a b` (`command.ts:644`, `:665`), giving `say a b`. Killed |
| N2 | ACCEPTED. `runTextCustom` records at any depth. T5.22f traced: `inside.ran = ['/t']`, `failedAt` 0, notice `slashNoticeRanInside('/c (/t)', '/c')`, draft `/c`. M5.53 killed |
| N3 | ACCEPTED. T5.22h: `'/setinput'` marker at `ranAt` 0, walk-back to 0, draft `/draft Bob \| /preset zz`, no notice. T5.22i: `failedAt` 0, `inside.ran` empty, no notice. T5.22j: `/c` pushed with a mixed entry; draft `/preset zz`, `slashNoticeRan('/c')` plus LostInside. M5.54 (h: draft `/preset zz` and notice `/draft`; i: inside part `/c (/setinput)`), M5.55 (h) and M5.56 (j) are killed. Residuals: O1, O2 |
| N4 | ACCEPTED. T5.22c kills M5.49 (the mutant pushes `/c`, so the draft is `/preset zz`). T5.22g: expected `/c (/send)`, the mutant gives `/c (/send, /reroll)` |
| N5 | ACCEPTED, and the designer's correction is verified. On base, `/send b` posts; `/echo x` only calls `alertNormal` and returns the pipe (`command.ts:343-347`); `/c` falls through to `return false` with no `fail` (`:597`), so `failedAt` stays null. `record.wrote` is true, so the draft is `''` (`composerActions.svelte.ts:439-455`). One message posted |
| N6 | ACCEPTED. Empty segments are refused; a stored such record is invalid and therefore inactive (v1 view `valid`/`active`, plan-s5.md:23-25). `\|\|\|` stays inside a segment (`command.ts:142-145`), so `/multisend` customs are unaffected |
| N7 | ACCEPTED. The abort test comes first; T5.27b asserts no toast, so M5.57 is killed |
| N8 | ACCEPTED in substance (a prefix tie). Wording residual O4 |
| N9 | ACCEPTED |
| N10 | ACCEPTED (computed before the await). Reason residual O5 |
| E13 / R-s5f | ACCEPTED. MC-8442 confirms the reading; R-s5f is dropped |

## Mechanism review (task 2)
- **`effectOf` versus today's rule.**
  - Today: push `ranNameOf` unless follow-ups grew, so a `/setinput` is pushed as `'/setinput'` (`command.ts:263-271`).
  - `effectOf` gives `'deferred'`, then `'setinput'`, then `'ran'`, and both non-deferred kinds push `ranNameOf`.
  - These are identical for non-custom segments, so I1 holds and the S3a generated test stays a valid guard.
- **The record is flat and has one writer per effect.**
  - A non-custom inner command records in the `runCustom` loop. Its entry is never null after E13, so `ranNameOf` is meaningful.
  - A text custom records in `runTextCustom`.
  - A command custom records nothing for itself.
  - Only the top-level `processCommand` derives, and `line.inside` is reset per segment before the await. So nested customs at any depth, including a text custom inside a command custom, land in one record without double counting.
- **Deferred follow-ups.**
  - An inner `/reroll` pushes with the outer `segment` (`commandShortcuts.ts:192-203`, `ctx.segment` = outer index).
  - A deferred-only custom is not pushed, so it is walked back over (F1).
  - A mixed custom is pushed, so it is excluded from `putBackSegments` and named (but see O1 for the deferred-only case below `startAt`).
  - Follow-ups post only on a line that ended well and was not stopped (`command.ts:198-201`).
- **MC-8440 put-back.**
  - The inner `fail` uses the outer index (`line.failedAt ??= index`, `command.ts:325`). So the draft starts at the custom, and the inside part shows only when `inside.segment === failedAt`.
  - A mixed failing custom keeps its `/setinput` in the draft as `/c`, with no loss and no `mixed` entry, because the derivation runs only on non-false.
- **MC-8442.**
  - E13 runs before `runCommand`, through the same `fail` closure.
  - A first inner unknown command posts nothing.
  - After earlier inner commands, MC-8440's inside part applies.
  - A silent `false` (an ask, a gone chat, Stop) never reaches E13.
- **Stop.**
  - The loop's abort test comes first, and `runCommand` also returns `false` when the signal is aborted (`command.ts:278`). Both are silent.
  - The composer returns on abort before the put-back (`composerActions.svelte.ts:399-401`), as for typed lines (T5.27 accepted in round 2).
- **Trigger runs (I6).**
  - v3 changes nothing on the ask path. Inner commands run through `runCommand` on the same `ctx`, so `askTrigger` is used per entry (`command.ts:328-333`), and a text custom asks with `customCommandEntry`.
  - `line.inside` and `line.mixed` are per line object. A nested trigger line gets its own `started` literal (`command.ts:174-186`).
  - The record is harmless on a trigger line, which has no put-back.
- **Toasts.** `alertToast` stacks distinct texts and drops an identical visible one (`alert.ts:388-393`). Two LostInside notices for the same custom name collapse into one, which is harmless.

## R rows and mutants (task 3)
- **Base failure "posted verbatim" (T5.22f-j, T5.27b).**
  - The first typed segment is an unknown `/c`, `/t` or `/draft`. None of these names is in `BUILTIN_COMMANDS` (`commandRegistry.ts:143-175`).
  - With `entry` null there is no `noteWrite` (`command.ts:288-290`), and `runCommand` returns `false` at `:597` with `failedAt` null.
  - `record.wrote` is false, so the line falls through to the normal send (`composerActions.svelte.ts:439-459`).
  - The stated reason holds.
- **T5.22a.** One message, draft `''` (N5 row above).
- **Mutant-to-row map.** All traced: M5.50b→T5.2c; M5.49→T5.22c and g; M5.45→T5.22d; M5.53→f; M5.54→h and i; M5.55→h; M5.56→j; M5.57→T5.27b; M5.58→T5.1. M5.59 has no row (O5).
- **T5.31's kill-set claim** is deferred to the mutant run, as the plan says. Advisory: T5.31 adds evidence only after O1 and O3 are applied.

## Persistence and write sets (task 4)
- **Persistence.** v3 changes no persistence site. The round 1 checks on save format, `.rtb`, `.bin` leave-out and overlay, and MC-350 verbatim keeping are inherited, not reopened.
- **The new validation rule** turns a stored record with an empty segment into one that is readable but invalid. That record is inactive and kept verbatim, so MC-350 is unaffected, and it is still counted in the export leave-out, because the count covers all entries.
- **Write sets.** All v3 changes land in dispatch A's set: `customCommands.ts`, `command.ts`, `commandShortcuts.ts` (`CommandLine`), `composerActions.svelte.ts`, `en.ts` and the `slashS5.*` tests.
- **`CommandLine` literals.** The only one is `command.ts:174-184` (Grep `ranAt: \[|followUps: \[\]` over `src`: 1 match). The test files only import the type or capture real lines (`slashS3a.failure.test.ts:70`, `:88`). No hand-built `onLine` exists (Grep `onLine\?\.\(|onLine\(`: none in slash tests). New fields therefore break no test fixture.
- **The new en key** `slashCustomErrEmptySegment` lands with A. C only renders it, and the translator covers it after the dispatches.

## Simpler path (advisory, MC-777)
None found beyond O1. The v3 structure (classifier, recorder, derivation) is the right size.

O1's correction simplifies one rule: "a custom segment with a pending effect that is not in the draft is named". That replaces the special case "mixed only" and removes the last instance of the class each round has found.

## Evidence
- **Commands (read-only):**
  - `git -C <worktree> log -1 --oneline` → `1eb44fbd0 Merge pull request #1441 ...`
  - `git status --short` → `?? Agents/mc/slash-s5.md`
- **Files read:**
  - `src/ts/process/command.ts:100-670`
  - `src/ts/process/composerActions.svelte.ts:280-479`
  - `src/ts/process/commandShortcuts.ts:40-209`, plus a Grep
  - `src/ts/process/commandRegistry.ts:55-214`
  - `src/ts/process/slashSuggest.ts:80-159`
  - `src/ts/alert.ts:388-393`
  - `src/ts/process/tests/slashS3a.composer.svelte.test.ts:1005-1114`
  - `src/ts/parser/parser.svelte.ts:2013` (Grep)
  - `Agents/stages/slash/PLAN.md` (Grep for slots and R16/R22)
  - `Agents/mc/slash-s5.md`
  - `plan-s5-v3.md`, `plan-s5-v2.md`, `gate1-r2.md` (full)
  - `plan-s5.md` (Grep)
- **Greps (pattern → result; complete over `src`):**
  - `ranAt: \[|followUps: \[\]` → 1 match
  - `CommandLine\b` in `*test.ts` → 2 type uses, both in `slashS3a.failure.test.ts`, and no literals
  - `onLine\?\.\(|onLine\(|failedAt:` → no hand-built slash lines
- **Not executed:** vitest, mutants, `pnpm check`, reproducers.

## Open items
- **Designer or coder:** apply O1-O5 when writing the tests. O1 should be settled before T5.31 is written (recommended option, or the stated alternative).
- **Next gate:** Gate 2 checks O1's rule and T5.31's bound against the diff. No further Gate 1 round is needed.

## Artifacts
This report only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s5\gate1-r3.md`. No repository writes, no git or index operations, no other scratch.
