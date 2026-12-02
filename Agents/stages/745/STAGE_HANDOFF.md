# #745 stage handoff: plan stage (Studio repair of unreadable trigger lists and rows)

Date: 2026-12-02. Session: the #745 plan session. Base: origin/main `c75f83029` (#746 drag, PR #1184, merged). Branch `claude/745-plan`. PR: the plan PR (`Refs #745`). No application code changed in this stage.

## Completed in this stage

- Sizing packet (investigator): `gate1/sizing.md`. It refuted the ticket's "no way to repair" premise for array lists: the history core already has the #720 `nonEntry` remove (`objectListOps.ts:764-765`), the trigger planner and parser do not refuse it, and an unreadable object row can already be removed by a tagged remove. Only a stored list that is not an array (T1) needs history-core work.
- Maintainer rulings, asked with AskUserQuestion: MC-6700..6709 in `Agents/mc/745-plan.md`. MC-6703, MC-6706 and MC-6707 carry same-session clarifications (the session's MC block was used up).
- Grilling (MC-778, fresh adversarial-reviewer): `gate1/grill.md`. Its six-question ask list was answered by MC-6704..6709.
- Designer plans r1 to r3 (fresh instance each). Accepted plan: `PLAN.md` (r3 plus amendments A1-A5 at its end). r3 cites `PLAN-r2.md` and `PLAN-r1.md` as its base for anything it does not restate; both are kept here.
- Senior-advisor challenge on r2 (`gate1/advisor-1.md`): PROCEED WITH CHANGES, accepted. The stored op became list-generic (MC-6703 clarification). The size check became "is the carried step kept", answered by the real save planner. Where History stores nothing, the replace is refused, through `removalRefusal`'s rule (MC-6707 clarification). An emptying landing saves at once. Every `objSet`/`propSet` site got a disposition (66 sites).
- Gate 1 (opus-reviewer; contracts save-format, dirty-dependencies, persisted-read-write-gc):
  - round 1 on r2: [REJECT]. F1 (blocks-merge): the stage B keep check targeted the wrong history entry, so an undo of a revert of the replace could lose the old value. F2: the stage A toast action was chosen per view instead of from the live list. F3-F8 were editorial.
  - round 2 on r3 (fresh reviewer): Stage A [APPROVE] with no findings; Stage B [EDITORIAL], B1-B5 recorded as amendments A1-A5. The reject streak ended at one.

## Architectural decisions (detail in PLAN.md)

- **Stage A, row repair (MC-6700..6702, 6704..6706).**
  - Every trigger row that is not editor-readable gets one Remove (`data-part="studio-scripts-unreadable-remove"`), applied as one undoable step, with no confirm, in four places: the whole-list read-only body, the V2 event list, the interim V1 body, and the Lua/legacy bodies.
  - A non-object row is removed as an untagged `nonEntry` remove. An object row is removed as a tagged deleted item (span `v1`/`v2`), except where no span can name it (V2 row 0, rows of a Lua or legacy list). Those are untagged and undo-only.
  - Row 0 may be removed; that builder alone is exempt from T3. The only damaged V2 event may be removed.
  - One toast per repair. Its action is decided after landing from the live list: Restore where the stamped span matches `liveSpanOf`, else Undo of the step.
  - No history-core file changes. The stored history format is unchanged.
- **Stage B, non-array list (MC-6703, 6707, 6708).**
  - A new obj-family op `objListSet` replaces a stored list that is not an array with `[]` as one undoable step (label action `reset`). The old value is kept byte-for-byte in the step. The op is accepted for every object list its owner kind holds; the button and texts are trigger-only.
  - The step is refused before anything changes when the carried step would not be kept by the save planner, or when History stores nothing (`memoryOnly`; `ready` with an unwritable store). An emptying landing saves at once.
  - `HISTORY_FORMAT_VERSION` stays 2. An older build refuses such a record whole and sets the newer generation aside (MC-4862). The keep guarantee holds at landing only (K10).
- **Upstream (MC-175):** the trigger list bytes after a repair are ordinary upstream data (rows removed, or `[]`). Studio History is fork-only storage and is in no `.bin`.

## Stages for the next sessions (order is binding)

| Stage | What | Tier, model, Gate 2 | History-core slot | Size (plan estimate) | Device rows |
|---|---|---|---|---|---|
| A | Row Remove builder (`buildUnreadableRemove`, `landedSpan()`), four UI places, `postRepairToast`, spec span-table note; en.ts keys `studioScriptsUnreadableRemove`, `studioScriptsUnreadableRemoveName`, `studioScriptsRowRemoved`, `studioScriptsRowRestored` plus 7 locales (translator) | Tier 2, Opus coder, opus-reviewer (deleted-item span, T3 exemption, strict ref) | NO | 260-360 source and locale lines, 600-800 test lines, about 50 spec lines | none |
| B ★ | `objListSet` op (parser, completion, the three T1 sites, per-list working state, invert, four writers, `objListRaw` readers), keep check via the save planner, phase refusal, save at once, `StudioScreen.svelte` refusal text, the Replace button; en.ts keys `studioScriptsUnreadableReset`, `studioScriptStep.Reset`, `studioScriptsListReplaced`, `studioHistoryNoRoom` plus 7 locales | Tier 2 critical, Opus coder, opus-reviewer (stored op format, write/commit order, dirty marks, keep check) | YES, alone | 520-800 source and locale lines, 700-1000 test lines, about 40 spec lines | none |

- A goes first. B starts after A merges and holds the Studio history-core slot alone (no other history-core build at the same time).
- SC-11 (#708 V1 editor) starts after A merges; its brief names `buildUnreadableRemove`, `studio-scripts-unreadable-remove` and `postRepairToast`. SC-11 and B serialize on `StudioScriptsForm.svelte` and `StudioScreen.svelte`.
- #707's spec session can run in parallel with either stage.
- Before stage B's coder starts: run O1 (whether the card decoder and the store2 save codec keep a non-array `triggerscript`/`trigger`, lore or regex value verbatim). If every producer normalises it away, the stage B session tells the maintainer before building, because MC-6703 was chosen over "defer until the state is seen". Also run RB9 (the largest old value that lands, and the check's time) before stage B's Gate 2.
- Device rows: none required; all behaviour is platform-neutral Svelte/TS covered in jsdom. Optional: a PC-first 360 px look at the Remove button and toast with synthetic data (MC-2394).

## Test results

No code changed. Before push the session ran the repo-wide source-scan test files on this branch (localeParity, StudioPresetAdvancedForm provider, the fieldRegistry files, areaParts and every test file that calls `readFileSync`; 167 files) with vitest at base `c75f83029`: 167 files, 5881 tests passed, 3 skipped. Gate 1 round 1 ran a scratch diagnostic outside the repository (RA0 pure level: untagged and `nonEntry` trigger removes complete, parse after a JSON round trip, plan and invert to the same bytes): 9/9 passed. Gate 1 round 2 ran scratch walk checks for the keep rule.

## Unresolved

- Stage A known limitations (PR lines): KL1, a row with no JSON form shows no Remove; KL2, a tagged item removed from the whole-list body while row 0 is still damaged is listed but its Restore is refused until row 0 is repaired (its toast offers Undo).
- Stage B known limitations: K10 and amendment A4 (the old value can still be lost later by the History caps, eviction, a new edit after an undo of a revert, or a failed save; History is in IndexedDB only and in no backup).
- Leftover O5: `postDeleted`'s hard-coded first-message `failedText` is shared with the event delete. It is not fixed here; the stage A session decides whether to file it.
- The issue stays open across stages; each stage PR uses `Refs #745`, and only the last stage closes it.
- Next stage: A. Its session reads `PLAN.md` (Stage A part; r2/r1 where r3 says "as r2") and `Agents/mc/745-plan.md`, and starts only after the maintainer is asked (MC-3621, MC-3622).
