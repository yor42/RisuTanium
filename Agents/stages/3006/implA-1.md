STATUS: IMPLEMENTED; localeParity red until the 7 translations; no type check run

# #3006, code round 1 (plan r2)

## Summary
- Plan r2 is implemented in `C:/Projects/RisuTanium/.claude/worktrees/askwait`. Nothing is committed or pushed.
- All planned rows are green, and all 18 mutants (K and U) failed a named test.
- Open: the translator writes `store2Boot.peerWaitingQuestion` for ko, cn, zh-Hant, vi, de, es, ja. `localeParity` fails on exactly that until then.
- Not run: `pnpm check`, build, full suite, dev server, live rows LV1 to LV9.

## Changed files
Source:
- `src/ts/storage/store2/fastForward/prepare.ts` (wait condition moved to before `waitsOrNull`, `workspaceAsked` removed, comments)
- `src/ts/storage/store2/fastForward/index.ts` (`boolean | 'question'`, `deferred()` helper, `endedOf`, `over` on the outcome)
- `src/ts/storage/store2/fastForward/conversationHost.ts` (comment only)
- `src/ts/storage/store2/saveLoop.ts` (`Deferral` type, `deferralAdmits`, port type, comments)
- `src/ts/globalApi.svelte.ts`, `src/ts/stores.svelte.ts` (types and comments)
- `src/lib/Others/SavePopupIcon.svelte` (level and text of the note only)
- `src/lib/Others/PeerWaitingStrip.svelte` (new, 15 lines)
- `src/lib/SideChat/SideChatLayer.svelte` (import and one tag)
- `src/lang/en.ts` (one key)

Tests:
- `src/ts/storage/tests/store2/{workspaceReplyWait.test.ts, ffDefer.test.ts, ffFixtures.ts}`
- `src/lib/Others/SavePopupIcon.svelte.test.ts`, `SavePopupIcon.parts.svelte.test.ts`
- `src/lib/SideChat/tests/SideChatLayer.svelte.test.ts`, `SideChatNovel.svelte.test.ts`
- `src/lib/appOverlayOrder.test.ts`

`git diff --stat`: 17 files, +518 / -100, plus the new component. All working copies are CRLF, as before. `git diff --check` is clean. #2999's content in the side-chat files and locale files is kept. `Agents/` was not touched.

## Red (unchanged source, only the new en.ts key added)
Log: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/askwait/red.log`
- `workspaceReplyWait` + `ffDefer`: 20 failed, 17 passed. Failed: CW1 (10 rows), CW2 (2), CW4, CW5, CW6, RW2, RW7, HT1, HT2, HT3. CW3 and HT1b pass (guards).
- `SavePopupIcon.svelte`, `SideChatLayer`, `appOverlayOrder`: 2 failed (SP1, SP2), 66 passed. SP3 passes (guard).

## Green
Log: `C:/Users/yoonc/AppData/Local/Temp/risu-b715/askwait/green.log`, all runs through `lightrun.mjs`, `--maxWorkers=2`.

| Run | Result |
|---|---|
| `workspaceReplyWait`, `ffDefer`, `ffSetStopped` | 41 passed |
| `SavePopupIcon*` (3 files), `SideChatLayer`, `SideChatNovel`, `appOverlayOrder` | 103 passed |
| `ffPrepare`, `ffCharMeta`, `conversationHost`, `ffLoopSafety`, `conversationFastForwardLoop` | 79 passed |
| `ffConflictSend`, `ffMergeSendReal`, `saveLoopDeferred`, `saveLoopNetQuiet`, `saveLoopNetBackstop`, `frozenSavePass`, `frozenSaveWake` | 198 passed |
| `HypaV3Progress*`, `utilityEagerGraph`, `App.sideChat`, `popupsCriticalClosure`, `overlayVocabulary`, `areaParts`, `mainThreadImports` | 134 passed |
| `localeParity` | 7 failed (the 7 locales miss `store2Boot.peerWaitingQuestion`; expected) |
| `workspaceReplyWait` again, after the unused import was removed | 29 passed |

After the last run only the line endings of that test file and of `PeerWaitingStrip.svelte` were put back to CRLF.

## Mutants
Log: `.../askwait/mut.log` (full output `mut.log.full`), script `.../askwait/code1-scratch/mut.cjs`. One at a time, each restored to the original bytes; the `git diff` hash and `App.svelte` hash matched before and after.

| Mutant | Failed tests (required rows all among them) |
|---|---|
| K1 only workspace rows wait | 16: CW1, CW2, CW4, CW5, CW6, RW7 |
| K3 question counts as a plain wait for the line | 13: CW1, CW4, CW5, RW2 |
| K4 30 s timer may replace the question line | CW4 |
| K5 plain wait keeps the question line | CW5 |
| K6 hidden page passes over a merge wait | HT1, HT2, HT3 |
| K7 a merge wait admits no pass before its timer | HT1b |
| K8 finished wait not dropped | HT1b, HT2, HT3 |
| K10 module question admits every page | 18: HT3, `saveLoopDeferred` (T2, T3, T10 among them) |
| K12 a pass without a question waits too | CW3, RW8 |
| U1 no row in the side chat | SP2 |
| U3 note back at `z-10` | SP1 |
| U4 note never rises | SP1 |
| U5 note always at dialog level | SP1 |
| U6 row knows only the old text | SP2 |
| U7 note knows only the old text | SP1 |
| U8 row floats top right | SP2 |
| U9 note mounts before `AlertComp` (temporary `App.svelte` edit, restored) | SP3 |

## Deviations from the plan and the prototypes
1. Quick Chat row, its mocks and its test are left out, as briefed. The SP3 name is on the `appOverlayOrder` row.
2. `Deferral` is a named type next to `Outcome`; both `waiting` constants are annotated with it (the prototype left them inferred, which the type check would likely reject for a self-reference).
3. `workspaceReplyWait.test.ts`: the RW7 title said "is asked at once during a run"; it now says it waits. Header rewritten. An unused `remove` import from the prototype is removed.
4. Comments added or corrected beyond the plan's list: `FastForwardOutcome` `deferred`, both `setPeerWaiting` ports, `line`, `peerWaitingShown`, the loop's `deferred` outcome, and one markup comment on the note's level.
5. The `endedOf` throw rule has no test, as the plan states.

## Omissions and notes
- The `stores.svelte` mocks of `HypaV3Progress.saveAlert` and `SavePopupIcon.names` have no `alertStore`; they pass unchanged and were not edited.
- Type correctness is unverified locally; CI does the check.
- SP1 and SP2 check classes and DOM order, not what is painted (LV3, LV8, LV9).
- For the PR body: the known limitations in the plan's "Risks and trade-offs".
- Amendment requests: none.
