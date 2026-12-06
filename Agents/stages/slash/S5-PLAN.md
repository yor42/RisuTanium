STATUS: PLAN READY

# Slash S5 stage plan addendum v3 (#1403), designer, 2026-12-06

## Summary
- This file is a delta on addendum v2 (`plan-s5-v2.md`, kept unchanged). v2 in turn is a delta on v1 and on Gate-1-accepted PLAN.md v4 S5. Every v2 section not changed below stands.
- It answers Gate 1 round 2 (`gate1-r2.md`: N1-N3 SUBSTANTIVE, N4-N10 EDITORIAL) and folds in MC-8442, which confirms the E13 reading. The R-s5f fallback is dropped.
- Second consecutive substantive reject, so the mechanism is reconsidered below.
  - Both reviewers traced the defects to one seam: each call site decides on its own whether an inner command "ran".
  - Fix: one classifier and one recording helper. The top-level entry of a segment is derived from what was recorded. The engine (shared line, direct `runCommand`) is unchanged.
- N1: T5.2b is deleted and M5.50 is marked equivalent. A real mutant replaces it ("the custom reads the parsed `arg`, not `rawArg`"). No `runVar` is added anywhere.
- New T5.31: an enumerated property test of custom put-back (Gn), in the style of S3a's put-back property test. It stops the defect-by-defect discovery of this class.
- Base: origin/main 1eb44fbd0. The split is unchanged; every change lands in dispatch A. All tests: DESIGNED, NOT DEMONSTRATED.

## Mechanism reconsideration
**The pattern across rounds.** Each defect was a different way of answering "did this custom's segment take effect, and how?":
- r1 F1: a custom that only deferred was counted as ran.
- r2 N2: a nested text custom was never recorded.
- r2 N3: an inner `/setinput` was counted as ran.
v1/v2 answered the question at three separate places: the `processCommand` push rule, the `runCustom` loop, and `runTextCustom` (top level only). Each missed one kind of effect. The engine itself (one shared line, `runCommand` on the same `ctx`/`line`/`recursion`/`shared`) was confirmed in both rounds and is not the cause.

**The fix: one classifier, one recorder, one derivation (the reviewers' Simpler path, adopted).**
- `effectOf(entry, deferredSomething): 'ran' | 'deferred' | 'setinput'`, in `commandShortcuts.ts` beside `CommandLine`:
  - `deferredSomething` (the follow-up count grew) gives `'deferred'`;
  - else `entry?.id === 'setinput'` gives `'setinput'`;
  - else `'ran'`.
  This is exactly the rule `processCommand` applies today (`command.ts:263-271`: push unless deferred, and a ran `/setinput` is named `'/setinput'`). It is now written once.
- `noteInnerEffect(line, name, kind)`. The per-segment record is `line.inside = {segment, name, ran: string[], setInput: boolean, deferred: boolean}`; `'ran'` appends `name`, the other two kinds set their flag. It is called from exactly two places, at any depth:
  1. In the `runCustom` loop, after a non-custom inner command returns non-false, with `ranNameOf(parsed.entry, text)` and `effectOf(parsed.entry, followUps grew)`. An inner command custom calls nothing for itself; its own inner commands record, so the record is flat.
  2. In `runTextCustom`, after the post, with `noteInnerEffect(line, '/' + name, 'ran')`, whatever the depth (N2).
- Derivation in `processCommand`.
  - Before the `await`, it resets `line.inside` for the segment and computes `isCustom` (N10).
  - After `runCommand` returns non-false:
    - Not a custom: `effectOf(entry, grew)`. `'deferred'` pushes nothing; otherwise push `ranNameOf` (unchanged behaviour, I1).
    - A custom, from `line.inside`:
      - `ran.length > 0` pushes `'/name'`;
      - else `setInput` pushes `'/setinput'`, so the S3a walk-back treats the segment as a typed `/setinput` and the typed custom stays in the draft (N3);
      - else push nothing (deferred-only: walked back over through its follow-up segment, F1).
      - If `ran.length > 0 && (setInput || deferred)`, push `{segment: index, name: '/name'}` onto `line.mixed`. That list is the only memory kept after the segment ends.
- Composer (replaces v2 E3 steps 3-4; steps 1-2 stand):
  - Notice: `ranBefore`, plus the inside part when `line.inside.segment === failedAt` and `inside.ran.length > 0` (MC-8440, `slashNoticeRanInside`).
  - For each `line.mixed` entry with `segment < startAt`, one `slashNoticeLostInside(name)`. That segment cannot be walked back over (step 1 excludes ran indices), so its deferred follow-up or its message-box value did not take effect.
  - v2's rule built from follow-ups ∩ ran is replaced by `line.mixed`.

**Why no bounded rewrite (MC-697).**
- The defects live in put-back bookkeeping, not in dispatch or the run model. Both reviewers called the shared-line engine the simple path; a nested `processMultiCommand` would break MC-8373.
- Rewriting S3a's put-back would put I1/I9 and its 474-line enumerated property test at risk. The change is confined to one record type, one classifier, two call sites and one derivation, all in dispatch A's files.
- T5.31 tests the whole class rather than single instances.

## Approach and stages (delta on v2)
**E1 (`customCommands.ts`).** Validation also refuses an empty segment in a command expansion: after `splitCommandLine(stored)`, any segment whose trimmed text is empty (`/send a |`, `a || b`). A stored record failing this is invalid and therefore inactive, so E13 never sees an empty inner segment (N6).

**E2 (`command.ts`, `commandShortcuts.ts`).**
- `CommandLine` gains `inside` (shape above) and `mixed: {segment: number, name: string}[]`. Both are initialised in the `started` literal of `processMultiCommand` (`command.ts:174-184`). v2's `inside` without the flags and v2's push sites in `runCustom`/`runTextCustom` are replaced by the mechanism above.
- `runCustom` loop order per inner segment (N7):
  1. `if (ctx.signal?.aborted) return false` (silent);
  2. trim, then fill;
  3. `commandParser`;
  4. the E13 test (MC-8442), which fails with `slashFailCustomUnknown`;
  5. `runCommand`;
  6. on `false`, return `false`;
  7. classify and note;
  8. next pipe.
- Placement rationale for the custom branch (N1), restated: it sits after `noteWrite` and before `readsName`/`risuChatParser`, so the argument is parsed once, by the inner command, and the custom reads the raw `rawArg`. CBS in a typed slash argument runs with `runVar` false as today (`command.ts:301-312`; `parser.svelte.ts:2013`); S5 adds no `runVar` anywhere.

**E3 (`composerActions.svelte.ts`).** Notice and lost-effect rules as in the mechanism section.

**en keys (A), changed against v2:**
- `slashNoticeFollowUpLostInside` is replaced by `slashNoticeLostInside: (custom) => \`Part of ${custom} did not take effect because the line stopped: a reroll, continue or message box text inside it.\``
- Add `slashCustomErrEmptySegment: "Remove the empty command between the | marks."` (C's editor shows it; the key lands with A's validation).

## Required tests (delta on v2)
- **T5.2b:** deleted (N1).
- **T5.2c (Gn, replaces it):** `/send x | /t a  b` with `/t` = `say {{arg}}` (text, R22). The post is `say a  b`, with the double space kept. It kills M5.50b.
- **T5.6:** the "no → silent" sub-row asserts that `alertToast` was not called and that nothing was posted (N9).
- **T5.22a:** base failure corrected. Base posts one message (`b`; `/echo x` shows its alert and posts nothing, so r2's "two messages" is corrected here), `/c` is unknown, and the draft is `''`, because `record.wrote` is true (`composerActions.svelte.ts:439-455`) (N5).
- **T5.30:** `/se` with custom `seance`. `/send` and `/seance` both rank 1, and `/send` is listed first (N8).
- **New composer-harness rows.** Each is R with base "line posted verbatim as one message", except T5.27b (base: posted verbatim, no abort effect). Each asserts the draft and the exact notice texts.

| id | scenario | expected |
|---|---|---|
| T5.22f | `/t` = `hello` (text), `/c` = `/t | /preset zz`, typed `/c` (N2) | draft `/c`; `slashNoticeRanInside('/c (/t)', '/c')`; one post `hello` |
| T5.22g | `/c` = `/send a | /reroll | /preset zz`, typed `/c` (N4) | draft `/c`; `slashNoticeRanInside('/c (/send)', '/c')`; no reroll |
| T5.22h | `/draft` = `/setinput Dear {{arg}},`, typed `/draft Bob | /preset zz` (N3) | draft `/draft Bob | /preset zz`; no ran notice |
| T5.22i | `/c` = `/setinput x | /preset zz`, typed `/c` | draft `/c`; no notice (the inside list has no `/setinput`) |
| T5.22j | `/c` = `/send a | /setinput x`, typed `/c | /preset zz` | draft `/preset zz`; `slashNoticeRan('/c')` and `slashNoticeLostInside('/c')` |
| T5.27b | `/c` = `/send a | /sned`, abort after the first push (N7) | one message; no toast |

- **T5.1:** gains rows for `/send a |` and `/send a || /send b`, both refused, plus a stored such record that is inactive (N6).
- **T5.31 (Gn, new): enumerated property test of custom put-back.** It sits in `slashS5.composer.svelte.test.ts` and runs through the real `send()`.
  - Domain:
    - inner members: `/send a` (ran), `/setinput v` (setinput), `/reroll` (deferred), a text custom `/t`, and the failing `/preset zz`;
    - command customs of 1-2 inner members, nested at most 2 deep;
    - typed lines of 1-3 segments, ending with a failure at top level or inside the last custom.
  - Oracle: a small reference model in the test that follows the mechanism section (classify, derive, walk back), checked against these invariants:
    1. A command that ran appears in the draft only inside the failing custom (MC-8440).
    2. A follow-up or `/setinput` that did not take effect is either in the draft or named by `slashNoticeLostInside`.
    3. The notice lists exactly the commands that ran before the draft start, plus the inside list of the failing custom.
    4. The draft starts with `/`.
  - Pre-S5 coverage stays with S3a's property test, which must pass unchanged (guard).

## Mutants to kill (delta on v2)
- **Changed:**
  - **M5.50:** EQUIVALENT (N1). The custom receives `rawArg` whether or not the outer argument was parsed first, and parsing has no side effect without `runVar`. It is replaced by M5.50b, "the custom reads the parsed `arg` instead of `rawArg`" [T5.2c].
  - **M5.49:** killing row is T5.22c, plus T5.22g for the stated reason (N4).
  - **M5.45:** renamed "lost-inside notice missing for a deferred follow-up" [T5.22d].
- **New:**
  - **M5.53:** a nested text custom is not recorded [T5.22f].
  - **M5.54:** an inner `/setinput` is classified as ran [T5.22h, T5.22i].
  - **M5.55:** a setinput-only custom pushes nothing instead of `'/setinput'` [T5.22h: draft `/preset zz`].
  - **M5.56:** `line.mixed` is not recorded for setinput [T5.22j].
  - **M5.57:** the E13 test runs before the abort test [T5.27b].
  - **M5.58:** the empty-segment validation is missing [T5.1].
  - **M5.59:** `isCustom` is computed after the `await` and the custom is deleted during the run. This is equivalent today, because nothing can write `slashCommands` mid-line (not in `allowedDbKeys`, P-f), so it gets no row. N10 is a robustness edit only.
- **Kill-set check:** T5.31 must also fail under M5.25, M5.26, M5.44 and M5.53-M5.56. This is checked when the mutants run, and it adds no claim beyond the named rows.

## Risks and trade-offs (delta)
- **R-s5f:** dropped (MC-8442).
- **R-s5g:** narrowed. Only typed follow-ups and `/setinput` before a ran command keep S3a's silent drop. Inside customs, the loss is named by `slashNoticeLostInside`.
- **R-s5h (new):** T5.31's oracle is a second implementation of the rule. A shared misunderstanding could pass both; the named rows T5.22a-j pin concrete expected texts independently.

## Finding dispositions

| item | disposition |
|---|---|
| N1 | ADDRESSED. T5.2b deleted; M5.50 marked EQUIVALENT with the reviewer's reason; real mutant M5.50b with T5.2c; E2 rationale restated; no `runVar` anywhere |
| N2 | ADDRESSED by the mechanism: `runTextCustom` records `'ran'` at any depth; T5.22f; M5.53 |
| N3 | ADDRESSED by the mechanism: `effectOf` classifies `/setinput` as `'setinput'`; a setinput-only custom derives `'/setinput'`; a mixed custom's lost value is named (`line.mixed`, `slashNoticeLostInside`); T5.22h/i/j; M5.54-M5.56 |
| N4 | ADDRESSED. M5.49 cites T5.22c; T5.22g pins the stated reason |
| N5 | ADDRESSED. T5.22a base failure corrected |
| N6 | ADDRESSED (validation option). Empty segments refused; stored ones inactive; T5.1 rows; M5.58 |
| N7 | ADDRESSED. The abort test comes first in the loop; T5.27b; M5.57 |
| N8 | ADDRESSED. T5.30 uses a prefix tie |
| N9 | ADDRESSED. T5.6 asserts no toast |
| N10 | ADDRESSED. `isCustom` computed before the await; M5.59 recorded as equivalent |
| E13 | Confirmed by MC-8442; R-s5f dropped |
| Simpler path (r1, r2) | ADOPTED. One classifier (`effectOf`), one recorder (`noteInnerEffect`) at two call sites, one derivation in `processCommand`; reasons in Mechanism reconsideration |

## Premises
- INHERITED FROM GATE 1 R1/R2: P-a..P-s (P-o path as corrected in v2), and the engine, persistence and settings checks.
- REOPENED by r2 and cited here from its evidence:
  - `command.ts:301-312` (no `runVar`);
  - `parser.svelte.ts:2013` (`runVar ?? false`);
  - `cbs.ts:900-910` (`addvar` gated on `runVar`);
  - `composerActions.svelte.ts:403-455` (the put-back never reads `setInputText`; `record.wrote` consumes);
  - `command.ts:263-271` (today's push rule, which `effectOf` reproduces);
  - `command.ts:174-184` (the `started` literal).

## Open items
- No product questions.
- For the Orchestrator: a targeted Gate 1 remediation review of N1-N10 and the mechanism section only, reusing r2's ACCEPTED dispositions. A third substantive reject escalates to senior-advisor.

Artifacts: this file only. No repository writes.
