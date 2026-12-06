[REJECT]

# Slash S5 plan addendum v2 (#1403): Gate 1 round 2 (fresh opus-reviewer), 2026-12-06

## Summary
- **Scope.** I read `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s5\plan-s5-v2.md` (designer v2) in full, as a delta on `plan-s5.md` v1, PLAN.md v4 S5, A2, RULINGS R13/R28 and MC-8440/MC-8441 (`Agents/mc/slash-s5.md`).
- **Snapshot.** Source is worktree `C:\Projects\RisuAI\.claude\worktrees\slash-s5` at `1eb44fbd0`. `git status --short` shows only `?? Agents/mc/slash-s5.md`, so no source file is dirty.
- **What was done.** Reading and source tracing only. No test, mutant or `pnpm check` was run; this is a plan gate. Every behaviour claim below is traced from source (reasoning), not executed.
- **Verdict: three SUBSTANTIVE findings.** Each is small and local, and none calls for a change of mechanism. The v2 put-back mechanism (one `line.inside` record per top-level segment, a custom counts as "ran" only through its inner commands) is sound. The defects sit at its edges:
  - **N1.** T5.2b can never pass on correct code. `runCommand` parses CBS with `runVar` false, so `{{addvar::n::1}}` changes nothing. M5.50 as stated is an equivalent mutant. My own round 1 E2 premise ("setvar-style macros would run twice") was wrong for the same reason. The danger is that a coder makes the row pass by adding `runVar: true`, which would be a behaviour change.
  - **N2.** A text custom nested inside a command custom is never recorded as ran. A failure later in the same custom then gets no MC-8440 "ran inside" notice, and resending silently posts the text again (and may generate a reply again).
  - **N3.** An inner `/setinput` counts as "ran". A custom whose only effect was `/setinput` is then neither walked back over nor kept in the draft: the value (often the typed argument) is lost, and the notice says "Already ran: /c". This is the same class as round 1 F1.
- **E13 (R13 reading).** Technically sound, and ACCEPTED as a reading. The rows are right under either maintainer answer; two edge cases are noted in N6 and N7.
- **Write sets.** A, B and C are disjoint apart from `en.ts`, which is handled by running the dispatches one after another. They are complete for v2. All three SUBSTANTIVE corrections land in dispatch A's files (N1 is a test-row and mutant change; N2 and N3 touch `command.ts` and possibly `composerActions.svelte.ts`).
- **Round count.** This is the second consecutive substantive rejection. Per gates, I reconsidered the mechanism: it does not need replacing. One bounded refinement removes the N2/N3 class (see Simpler path).

## Findings

### N1 SUBSTANTIVE: T5.2b expects a CBS side effect that `runCommand` never runs; M5.50 as stated is equivalent
- **Follow-up class:** fix-in-this-PR.
- **Plan-level:** Mutants M5.50 and T5.2b; the E2 placement rationale; dispositions row E2.
- **Evidence:**
  - `runCommand` parses with `risuChatParser(arg, { chara, subject })` and passes no `runVar` (`src/ts/process/command.ts:301-312`). `risuChatParser` defaults `runVar: arg.runVar ?? false` (`src/ts/parser/parser.svelte.ts:2013`).
  - The `addvar` callback writes only `if(matcherArg.runVar)`, and otherwise returns `null` (`src/ts/cbs.ts:900-910`). `setvar` and `setdefaultvar` are gated the same way (`cbs.ts:921`, `:937`). These are the only `setChatVar` calls in `cbs.ts`.
  - When a callback returns `null`, the parser re-emits the macro literally: `if(!mc && mc !== ''){ nested[0] += \`{{${dat}}}\` }` (`parser.svelte.ts:2168-2171`).
- **Consequences:**
  - On correct code, T5.2b (`/c {{addvar::n::1}}` with `/c` = `/send {{arg}}`) posts the literal macro, and `n` changes by 0, not 1. The row fails on the correct implementation.
  - Under M5.50 (the outer argument parsed before the branch), the custom still receives the untouched `rawArg`, so the result is again a change of 0. The mutant is not killed. As described, M5.50 is observable only as a wasted parse, which makes it equivalent.
  - The most likely way a coder "makes the row pass" is to add `runVar: true` somewhere on the slash path. That would make typed slash arguments execute variable writes, a behaviour change outside the plan.
  - My round 1 E2 premise was wrong. The correct reason for the E2 placement is one parse and the raw argument, not double side effects. The placement itself stands.
- **Smallest correction:**
  - Delete T5.2b, and mark M5.50 equivalent, with the reason above.
  - Optionally replace it with a real mutant: "the custom receives the parsed `arg` instead of `rawArg`". Kill it with a multi-segment line containing a text custom, e.g. `/send x | /t a  b` with `/t` = `say {{arg}}`. The correct post is `say a  b`. The mutant posts `say a b`, because `arg` joins the tokens with single spaces (`command.ts:644`, `:665`).
  - Restate E2's rationale as "parsed once, by the inner command; the custom reads `rawArg`".

### N2 SUBSTANTIVE: a nested text custom is never recorded in `line.inside.ran`, so MC-8440's notice misses it and resending repeats it silently
- **Follow-up class:** fix-in-this-PR (MC-8440 acceptance).
- **Plan-level:** E2 `runTextCustom` step 4, `runCustom` step 4 bullet "if the inner command is not a custom ... push".
- **Evidence (plan text):**
  - `runTextCustom` step 4 pushes `'/' + name` "when the custom is the top-level segment" only.
  - `runCustom` pushes inner names only "if the inner command is not a custom", relying on "nested customs push their own inner names".
  - A text custom has no inner commands, so at depth ≥ 1 it pushes nothing.
- **Failure scenario 1:** `/t` = `hello` (text), `/c` = `/t | /preset zz`, typed `/c`.
  - `/t` pushes a user message and, by the R22 gate, calls `sendChat` (generation).
  - `/preset zz` then fails through `pick` → `ctx.fail('slashFailNoMatch')` (`commandShortcuts.ts:133-142`, `:302-310`), with `failedAt = 0`.
  - `line.inside.ran` is `[]`, so E3 step 3 adds no inside part. `ranBefore` is empty, so no toast is shown.
  - The draft is `/c`. Sending again posts `hello` again and generates again, with no notice. MC-8440 requires that "the notice names what already ran inside it" and that "sending again repeats what already ran, and the notice says so".
- **Failure scenario 2:** `/c` = `/t`, typed `/c | /preset zz`.
  - `inside.ran` is empty, so `processCommand` does not push `/c`.
  - The draft `/preset zz` is right, but no notice names `/c`, although it posted.
- **Smallest correction:**
  - Drop the "top-level" condition: `runTextCustom` always pushes `'/' + name` onto `line.inside.ran` once the post is done.
  - A top-level text custom cannot fail after its post (it returns `''`), so the name is never shown twice.
  - Add a T5.22f row: `/t` = `hello`, `/c` = `/t | /preset zz`, typed `/c`. Expect draft `/c` and notice `slashNoticeRanInside('/c (/t)', '/c')`.
  - Add a mutant "nested text custom not recorded" killed by T5.22f.

### N3 SUBSTANTIVE: an inner `/setinput` counts as "ran"; a setinput-only custom loses its value and the notice claims it ran
- **Follow-up class:** fix-in-this-PR.
- **Plan-level:** E2 `runCustom` step 4 bullet (push `ranNameOf` for any non-deferred inner command), E2 `processCommand`, E3 put-back step 1.
- **Evidence:**
  - `/setinput` is an upstream command with `writes: true` (`commandRegistry.ts:149`). `ranNameOf` gives `'/setinput'` (`command.ts:259-261`).
  - Under v2, an inner `/setinput` therefore enters `inside.ran`, and `processCommand` pushes the custom as `'/c'`.
  - E3 step 1 removes every index with a ran entry other than `/setinput` from `putBackSegments`, so the custom's segment is never walked back over.
  - The failure path in the composer puts back `putBackText` and never reads `record.setInputText` (`composerActions.svelte.ts:403-437`). The value of a `/setinput` on a failed line survives only in the draft text. The existing comment says so: "a /setinput keeps its value in the text" (`:405-406`).
- **Failure scenario:** `/draft` = `/setinput Dear {{arg}},`, typed `/draft Bob | /preset zz`.
  - Draft `/preset zz`, notice "Already ran: /draft".
  - The draft was never set (the line failed), and `Bob` is gone.
  - Typed directly, `/setinput Dear Bob, | /preset zz` puts back the whole line (S3a/MC-8251 walk-back).
  - The plan's own rule ("a custom behaves as one built-in") is broken for the setinput case, in the same way F1 was for the deferred case.
- **Smallest correction:**
  1. In `runCustom`, do not push `/setinput` onto `inside.ran`. Record it instead as `inside.setInput = true`; nested customs share the record, so this flattens like `ran`.
  2. In `processCommand`, for a custom with `result !== false`:
     - if `inside.ran.length > 0`, push `'/name'` as v2 says;
     - else if `inside.setInput`, push `'/setinput'`, so the existing walk-back treats the segment exactly like a typed `/setinput` and the draft keeps `/draft Bob`.
  3. A custom that ran something and also set the input loses the value. Either give it one notice (the `slashNoticeFollowUpLostInside` pattern), or record it next to R-s5g as a known limitation. That choice is the designer's; it is not a product question unless a new notice wording is wanted.
  4. Add rows:
     - typed `/draft Bob | /preset zz` → draft `/draft Bob | /preset zz`, no ran notice;
     - typed `/c` with `/c` = `/setinput x | /preset zz` → notice without `/setinput` in the inside list (or none).
  5. Add a mutant "inner /setinput counted as ran".

### N4 EDITORIAL: M5.49's killing row is mis-cited; T5.22d cannot kill it, T5.22c does
- **Follow-up class:** fix-in-this-PR.
- **Why T5.22d cannot kill it.** In T5.22d (`/c` = `/send a | /reroll`, typed `/c | /preset zz`), the failure is at segment 1.
  - `processCommand` resets `line.inside` before segment 1, so `inside.segment === failedAt` holds but `inside.ran` is empty.
  - The inside part never shows, and the notice is `slashNoticeRan('/c')` whether or not `/reroll` was pushed.
  - So the stated reason ("the notice must not read `/c (/send, /reroll)`") cannot occur in that row.
- **What does kill it.** T5.22c kills M5.49:
  - the pushed `/reroll` makes `inside.ran.length === 1`, so `/c` is pushed as ran;
  - the draft then becomes `/preset zz` with notice `/c`, instead of `/c | /preset zz`.
- **Correction.** Cite T5.22c. To pin the stated reason, add `/c` = `/send a | /reroll | /preset zz`, typed `/c`: expected notice `/c (/send)`, mutant `/c (/send, /reroll)`.

### N5 EDITORIAL: T5.22a's base failure is misstated
- **Follow-up class:** fix-in-this-PR.
- **The stated reason does not apply.** v2 gives every T5.22a-e row the base failure "line posted verbatim as one message". T5.22a's typed line starts with `/send b`, which is `writes: true` (`commandRegistry.ts:151`).
- **What base actually does:**
  - `/send b` and `/echo x` run, then `/c` returns a silent `false`.
  - `record.wrote` is true, so the line is consumed and the draft becomes `''` (`composerActions.svelte.ts:439-455`).
- **Consequence.** The row is still a valid reproducer (draft `''` against the expected `/c | /send z`). Only the reason is wrong.
- **Correction.** State "two messages posted, draft `''`" for T5.22a.

### N6 EDITORIAL: E13 and empty inner segments
- **Follow-up class:** fix-in-this-PR (under the E13 "yes" answer).
- **What the validation allows.** PLAN validation does not refuse empty segments (PLAN.md:132). A stored `/send a |` or `/send a || /send b` splits into an empty segment (`splitCommandLine`, `command.ts:128-152`).
- **What E13 then shows.** An empty segment gives `commandName === undefined` and `entry === null`. E13 then toasts `slashFailCustomUnknown('/c', '')`, which reads "it runs , which is not a command".
- **Correction.** Either refuse empty segments in a command expansion at validation (one T5.1 row and one field message), or name the case in the copy. Under the "no" answer this is moot.

### N7 EDITORIAL: place the E13 test after the abort test
- **Follow-up class:** fix-in-this-PR.
- **Order today.** The E13 pre-check runs in the `runCustom` loop before `runCommand`, which is where `ctx.signal?.aborted` is tested (`command.ts:278`).
- **Consequence.** After Stop, an unknown inner name still toasts "stopped: ... not a command", whereas every other inner command stops silently.
- **Correction.** Test `ctx.signal?.aborted` first, or say that the abort wins.

### N8 EDITORIAL: T5.30's "tie on an exact name" cannot occur
- **Follow-up class:** fix-in-this-PR.
- **Why.** An active custom never shares a built-in name or alias (it is shadowed via `BUILTIN_NAMES`), and `nameRank` gives rank 0 only to an exact name or alias (`slashSuggest.ts:89-98`).
- **Correction.** Use a prefix tie instead, e.g. `/se` with custom `seance`: `/send` and `/seance` both rank 1, and the built-in comes first by `order` (`rankedBy`, `slashSuggest.ts:109-117`).

### N9 EDITORIAL: M5.48's row must assert no toast
- **Follow-up class:** fix-in-this-PR.
- **Why.** M5.48 differs from correct code only by a toast plus `failedAt`, and a trigger line has no draft. T5.6 "no → silent" kills it only if the row asserts that `alertToast` was not called.
- **Correction.** Say so in T5.6.

### N10 EDITORIAL: evaluate `processCommand`'s custom test before `runCommand`
- **Follow-up class:** fix-in-this-PR.
- **Today's risk.** v2 does not say when `const custom = ...` is computed. If it is computed after `runCommand`, nothing in v1 can change `DBState.db.slashCommands` meanwhile: triggers cannot write it, since it is not in `allowedDbKeys` (P-f).
- **Correction.** Computing it before the await removes the question.

## Round 1 dispositions (ACCEPTED / NOT ACCEPTED)
v2 rebuts nothing; every item is marked ADDRESSED. I checked each against source and the v2 text.

| item | v2 | my check |
|---|---|---|
| F1 | ADDRESSED | ACCEPTED for the deferred case. T5.22c/d traced: c gives draft `/c \| /preset zz`, no notice; d gives draft `/preset zz` plus both notices. The pre-S5 equivalence of the step-1 subtraction holds: typed segments never have both a follow-up and a ran entry (`command.ts:263-271`). Residuals in the same class: N2, N3 |
| F2 | ADDRESSED | ACCEPTED. T5.22a traced: correct draft `/c \| /send z`, M5.27 draft `/echo x \| /c \| /send z`. T5.22b: M5.25 notice `/send, /c` |
| E1 | ADDRESSED | ACCEPTED (M5.51 is killed by T5.2: the untrimmed ` /send` is unslashed and unknown, `command.ts:640-646`) |
| E2 | ADDRESSED | ACCEPTED for the placement. The rationale and M5.50/T5.2b are wrong (N1; the error was my round 1 premise) |
| E3 | ADDRESSED | ACCEPTED (`line.subject.origin`; ask gated by `commandSourceOf(ctx)`) |
| E4 | ADDRESSED | ACCEPTED. A throw leaves `refused = true`, so `finally` ends the handle (`composerActions.svelte.ts:307-320` pattern) |
| E5 | ADDRESSED | ACCEPTED |
| E6 | ADDRESSED | ACCEPTED. The `settingsPages.ts` view shape matches (`settingsPages.ts:12-28`, `:54`); `hotkey` exists (`en.ts:4321`); the label test reads view keys through `settingsLabel` and requires the `settingsShell` prefix only for page keys (`settingsPages.test.ts:65-72`). The existing tests at index 15 (`SettingsShell.views.svelte.test.ts:272-284`, `SettingsShellPage.modes.svelte.test.ts:107`) are not broken by a second view |
| E7 | ADDRESSED | ACCEPTED |
| E8 | ADDRESSED | ACCEPTED (T5.30 wording: N8) |
| E9 | ADDRESSED | ACCEPTED |
| E10 | ADDRESSED | ACCEPTED |
| E11 | ADDRESSED | ACCEPTED |
| E12 | ADDRESSED | ACCEPTED (T5.27) |
| E13 | ADDRESSED as an R13 reading | ACCEPTED as a technically sound reading (see below; N6, N7, N9) |
| E14 | ADDRESSED | ACCEPTED (T5.22e kills both variants of M5.46: the not-reset variant gives either `/c1 (/send, /send)` or no inside part) |

## E13 technical assessment (task 3)
- **The reading.** R13 lists "not found" among the failures of a new command (RULINGS.md:20). A custom is a new command, and on base no custom behaviour exists to preserve (I1). So turning an inner unknown into an R13 failure of the custom is a coherent reading, and it removes the loud-to-silent conversion I flagged in round 1.
- **Mechanism.** Testing before the call (`parsed.entry === null && !findActiveCustom(...)`) is consistent with `runCommand`'s own resolution:
  - the slashed rule applies (`lookupCommand`, `commandRegistry.ts:185-204`);
  - utility-only names stay unknown on chat;
  - an unslashed fork-only name is unknown, as R29 says.
  - It never fires on a silent `false` after a call (a declined ask, a gone subject, an abort), so M5.48 is a real distinct mutant.
- **Rows under "yes".**
  - T5.28 is a correct reproducer. On base, typed `/c` is posted verbatim. Without E13 (M5.47), the inner `false` with `record.wrote` true clears the draft silently.
  - The trigger sub-row is distinguished from base only by the toast, which must be asserted. Base also returns `false`.
- **Rows under "no".** Drop T5.28, M5.47 and M5.48 as R-s5f says. No other row depends on E13: T5.22a-e use `/preset zz`, which fails through `fail`.
- **Advisory (not blocking).** Inner names are static (PLAN forbids `{{` in name tokens), so E13 could check every inner name before the first inner command runs. A typo would then fail with nothing run and nothing to repeat. This would change T5.28's third sub-row.

## Write sets (task 4)
- **The split.** A (engine, composer): `customCommands.ts`, `database.svelte.ts` (type), `runShared.ts`, `command.ts`, `commandRegistry.ts`, `commandShortcuts.ts`, `composerActions.svelte.ts`, `en.ts`, plus the four `slashS5.*` tests.
- **B.** B's eight files are as v1. Round 1 confirmed every persistence site (inherited, not reopened).
- **C.** v1 files plus `schemeHostCensus.svelte.test.ts` and `settingsPages.test.ts`.
- **Overlap.** The three sets overlap only in `en.ts`, which the one-writer-at-a-time order handles.
- **Completeness.**
  - `CommandLine.inside` must also be initialised in the `started` literal of `processMultiCommand` (`command.ts:174-184`). That file is in A's set. No test builds a `CommandLine` literal (round 1 grep, inherited).
  - `runCommand` is called only from `processCommand`, and from `runCustom` after S5 (Grep `runCommand\(|processCommand\(` over `src`: 3 matches, all in `command.ts`). So resetting the record per segment in `processCommand` covers every top-level entry.
- **Where the corrections land.** N1 (test rows), N2 and N3 (`command.ts`, and step 1 of `composerActions.svelte.ts` only if the designer chooses a marker other than `'/setinput'`) all stay inside A. No new file is needed.

## Simpler path (advisory, MC-777)
- **Where the defects come from.** N2 and N3 come from deciding at each call site whether an inner command "ran". v2 has three such sites:
  - the `runCustom` loop (not a custom, no new follow-up);
  - `runTextCustom` (top-level only);
  - nothing for `/setinput`.
- **A bounded refinement.** Use one helper, `noteInnerEffect(line, name, kind)` with kind `ran`, `deferred` or `setinput`. Every non-custom inner command and every text custom (at any depth) calls it, and `processCommand` derives the segment's `line.ran` entry from the result. This removes the class. No rewrite is needed: the shared-line engine and the per-segment `inside` record are the right structure.

## Evidence
- Commands (read-only, in `C:\Projects\RisuAI\.claude\worktrees\slash-s5`):
  - `git log -1 --oneline` → `1eb44fbd0 Merge pull request #1441 ...`
  - `git status --short` → `?? Agents/mc/slash-s5.md` only.
- Files read:
  - Engine and composer:
    - `src/ts/process/command.ts:120-669`
    - `src/ts/process/commandShortcuts.ts` (whole)
    - `src/ts/process/composerActions.svelte.ts:280-479`
    - `src/ts/process/commandRegistry.ts` (Grep for `findCommand`/`lookupCommand`, and the `send`/`echo`/`setinput` entries at `:145-151`)
    - `src/ts/process/slashSuggest.ts:14-159` (relevant ranges)
  - CBS:
    - `src/ts/cbs.ts:900-947` and the `runVar`/`setChatVar` Grep (7 `runVar` lines in the file)
    - the `bo`/`decbo` entries at `:1492-1525`
    - `src/ts/parser/parser.svelte.ts:1915-2024` and `:2165-2189`
  - Settings:
    - `src/ts/settingsShell/settingsPages.ts` and `settingsPages.test.ts` (whole)
    - `SettingsShell.views.svelte.test.ts:265-286`
    - `SettingsShellPage.modes.svelte.test.ts:90-124`
  - Records:
    - `Agents/stages/slash/PLAN.md:120-157`
    - `RULINGS.md` (Grep for R13/R28)
    - `STAGE_HANDOFF.md` (Grep for A2/S5)
    - `Agents/mc/slash-s5.md`
- Inherited, not reopened: round 1's persistence-site checks (P-d, P-e, P-f, P-g) and premise list.
- Not executed: no vitest, no mutants, no `pnpm check`, no reproducers. All tests remain DESIGNED, NOT DEMONSTRATED. N1's arithmetic (a change of 0, not 1) is traced from source, not run.

## Open items
- The orchestrator's separate maintainer question on E13: either answer is technically supported (see the E13 assessment).
- After the designer revises N1-N3, this needs a targeted remediation review of those changes only. The reviewer can reuse this round's ACCEPTED dispositions.

## Artifacts
- This report only: `C:\Users\yor42\AppData\Local\Temp\risu-b715\slash-s5\gate1-r2.md`. No repository writes, no git or index operations, no other scratch.
