STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan: Iris E3 fixes #2551 (bind the open character from the plus sheet) and #2552 (Stop reply on the app-data question)

Base origin/main baed75427 (worktree .claude/worktrees/irisfix). Tier 2 batch. Critical contract: app-data consent scope (security enforcement) -> Gate 2 by opus-reviewer.

## Summary
- #2551: the plus-sheet Hybrid item passes the open character's chaId to `openHybridEntry`; a granted entry stores it as the screen's reading binding (new `appDataReading.svelte.ts`). `runSendWith` takes the target from the selection when one exists, else from the binding, resolved by chaId at send start through `listable` (not trashed, not a group, sole holder). A "Reading {name}" chip with a clear button sits above the composer; unmounting the screen clears the binding.
- Consent unchanged: the bound card is the run target (read unasked, like the desktop selection); every other character asks; a private card, bound or not, asks the private question (MC-14364). An unresolvable binding is cleared for good.
- #2552: `alertConfirm` gains optional `stop: { label, onStop }`; the `ask` dialog then shows a third button answering `stop`, which calls `onStop` and resolves false. The asker passes `onStop = abortUtilityRun(run.id)`. Back stays `no`, Enter stays yes, the answer guard covers Stop (it answers through the store like No/Yes).
- Two product questions (Q1, Q2) under Open items.

## Requirements and scope
In:
- R1 (MC-14560) Granted plus-sheet Hybrid entry over a non-group character binds it for the screen's life; group or no character binds nothing; a declined entry changes nothing.
- R2 Send with `selIdState.selId < 0` and a binding: bound card is the target, fixed at send start in the existing no-await stretch. A selection wins when present (desktop unchanged).
- R3 Chip shows the live name; clear removes the binding.
- R4 Reset: clear; screen unmount (Back, opening a character, anything removing the screen); binding found unresolvable (deleted, trashed, group, duplicate chaId) is cleared and never revived. Kept across new conversation, opening a saved one and the mode switch on the same screen ("screen's life", MC-14560).
- R5 (MC-14561) Question kinds `character` and `private-character`: No, Stop reply, Yes. Stop reply = the Stop control's abort (text kept, turn stopped), question withdrawn, nothing granted. Back = No. Abort/revocation withdraw = no, never stop.
- R6 Every other `alertConfirm` user unchanged.
Out: Stop on cap, delete-oldest, tool approval (MC-14562 scope cut; follow-up issue with the PR); grant durations (MC-14103); `app_open_character` (MC-14368); editor private setting (row owed with an imported card).

## Approach and stages
S1 New `src/ts/process/utility/appDataReading.svelte.ts`: module `$state` `{ chaId: string | null }`; `bindAppDataReading(chaId | null)`, `clearAppDataReading()`, `readingChaId()`, `appDataReadingEntry(): character | null` (pure: the slot with that chaId in `DBState.db.characters` if `listable(slot, slots)` from `mcp/appdata/appDataAdmit.ts`). Session state only; nothing persisted.
S2 `src/lib/Utility/hybridEntry.ts`: `openHybridEntry(options?: { readingChaId?: string })`; when `openUtilityEntry('hybrid')` resolves true, `bindAppDataReading(options?.readingChaId ?? null)` (dynamic import, as for the engine). Always overwrites.
S3 `src/lib/ChatShell/PlusSheet.svelte` Hybrid item: pass `readingChaId` = derived `character`'s chaId at tap time when not a group. `selectedCharID.set(-1)` after entry unchanged.
S4 `utilityConversation.svelte.ts` `runSendWith`, at the `appDataTargetAtStart` line: selId >= 0 -> today's `appDataTargetOfEntry(characters[selId])`; else binding set -> `appDataReadingEntry()`; null -> `clearAppDataReading()` and no target; else `appDataTargetOfEntry(entry)`. Same synchronous stretch. Keep `boundChaIdAtStart` for Q1-B.
S5 (only if Q1-B) `mcp/appdata/appDataRun.ts`: `AppDataRunInput.targetHeld?: () => boolean`, `RunRecord.targetDropped` latch; once false or throwing, `targetChaIdsOf` is empty and `initialTargetOf` null for the rest of the run; grants untouched (the card can come back only through the question). `runSendWith` passes `targetHeld: () => readingChaId() === boundChaIdAtStart` only for a binding-derived target.
S6 New `src/lib/Utility/AppDataReadingChip.svelte` (pattern of the skill-pin chip): shown when `appDataReadingEntry()` is non-null (and per Q2); `fillLang(language.utility.appDataReading, { name })` in `<bdi>`, `min-w-0 truncate`; clear button `min-h-11 min-w-11`, X icon, aria-label `appDataReadingClear`; tokens `text-textcolor2`, `border-darkborderc`, `hover:bg-darkbg`, `risu-focus-ring`. An `$effect` clears a binding that no longer resolves. `UtilityScreen.svelte`: chip beside the skill pin above the composer; `$effect(() => () => clearAppDataReading())` for unmount. 360 dp: one wrapping row, name truncates; frontend-design skill, theme tokens win.
S7 `src/ts/alert.ts`: `alertData.stopLabel?: string` (on an `ask`: label of a third button answering `stop`). `alertConfirm` options add `stop?: { label: string, onStop: () => void }`; `stopLabel` written only with `stop`; answer `stop` with `stop` given -> `onStop()` (throw swallowed), resolve false; else `=== 'yes'`. No new alert type: `ALERT_BACK_ACTIONS`, escape, covers-page, `ALERT_BRANCH` tables and hotkey Enter untouched.
S8 `src/lib/Others/AlertComp.svelte` `ask` branch: with `a.stopLabel`, buttons No, Stop reply, Yes, `data-count="3"` (existing CSS gives confirm Yes a full row; No and Stop share one). Stop writes `alertStore.set({ type: 'none', msg: 'stop' })` like No/Yes, so `ANSWER_GUARD_MS` applies. Without `stopLabel` the markup is unchanged.
S9 `src/ts/process/utility/appDataAsker.ts`: `AppDataAskerInput.onStop?`; `AppDataConfirm` options add `stop?`; `pageConfirm` forwards; the asker passes `stop: { label: language.utility.appDataAskStop, onStop }` when set. Result rule unchanged (`true && !signal.aborted`). `runSendWith` passes `onStop: () => { abortUtilityRun(run.id) }` (this run, not the shown conversation's).
S10 `src/lang/en.ts`, `utility`, fillLang style like `slash.skillChip`: `appDataReading: "Reading {name}"`, `appDataReadingClear: "Clear {name}"`, `appDataAskStop: "Stop reply"` (sentence case, MC-5630; "NO"/"YES" not converted). Translator writes 7 locales (MC-058); localeParity in the PR.

## Expected files
Modified: `src/lib/ChatShell/PlusSheet.svelte`, `src/lib/Utility/hybridEntry.ts`, `src/lib/Utility/UtilityScreen.svelte`, `src/ts/process/utility/utilityConversation.svelte.ts`, `src/ts/process/utility/appDataAsker.ts`, `src/ts/alert.ts`, `src/lib/Others/AlertComp.svelte`, (Q1-B) `src/ts/process/mcp/appdata/appDataRun.ts`, `src/lang/en.ts` + 7 locales.
New: `src/ts/process/utility/appDataReading.svelte.ts`, `src/lib/Utility/AppDataReadingChip.svelte`.
Tests modified: `src/lib/ChatShell/PlusSheet.svelte.test.ts`, `src/ts/process/utility/tests/hybridAppDataRun.svelte.test.ts` (afterEach clears the binding), `src/ts/process/utility/tests/appDataAsker.test.ts`, `src/ts/alertPrompts.test.ts`, `src/lib/Utility/tests/hybridEntry.svelte.test.ts`, (Q1-B) `src/ts/process/mcp/appdata/tests/appDataRun.test.ts`. New: `src/lib/Utility/tests/AppDataReadingChip.svelte.test.ts`, `src/lib/Others/AlertComp.askStop.svelte.test.ts`.
Neighbour greps: `openHybridEntry` (PlusSheet; mocks in 4 `HomeModeSwitcher*` tests and PlusSheet tests stay valid), `alertConfirm(` callers, `stopLabel`, the `alertData` type tables, `createAppDataAsker`/`AppDataConfirm`, `appDataTargetOfEntry`, `targetChaIdsOf`/`initialTargetOf` (appDataModules, appDataClient `open`/`readChat`), `UtilityScreen*.svelte.test.ts` structure, `scheduledRun.ts` (must not import the binding).

## Invariants and compatibility
- I1 The binding names a target only, never grants (`grantOnce`/`grantPrivateOnce`). Private bound card asks; a card made private after binding asks (license re-read at load).
- I2 Target fixed at send start; later binding changes affect the next send (Q1-B: may drop the running target, never add one).
- I3 Resolution by chaId through `listable`; unresolvable -> cleared, never revived (trash restore, re-import).
- I4 Scheduled, sub-task, compaction, Iris-sheet runs never register (MC-13890..13892); the binding is read only in `runSendWith`.
- I5 Only an explicit `stop` answer calls `onStop`; Back, withdraw, `stillWanted` false, Enter never do; every Stop resolves false; the run signal aborts before the client re-check, so it audits `refused`/`run` and grants nothing.
- I6 Plain `alertConfirm` renders and answers as before.
Compatibility: nothing persisted; no `.bin`/`.rtb`/migration impact (MC-175, MC-223, MC-350). Desktop: selection wins; the plus-sheet binding works there too.

## Acceptance scenarios
A1 Alice open, Hybrid from plus sheet, opted-in assistant: Alice, her chat and attached module read unasked; chip "Reading Alice".
A2 Bob asks once; a private bound card asks the private question.
A3 Group open or declined entry: no binding, no chip, no target.
A4 Clear: next send has no target (Alice asks). Mid-run per Q1.
A5 Leave the screen, return from Home: no binding.
A6 Alice deleted/trashed/duplicated: no target, chip gone; restore does not rebind.
A7 New conversation on the same screen keeps the binding.
A8 With a selection (desktop), target = selection.
A9 Stop reply while asking: reply stopped, question gone, nothing granted, no further question in that reply.
A10 Back = No, run continues; Stop within 400 ms of showing is discarded.
A11 Other confirms: two buttons, unchanged.

## Required tests
All DESIGNED, NOT DEMONSTRATED. Pre-fix base baed75427. R = regression reproducer; C = compatibility guard (passes before and after unless it needs a new export, then proven by its mutant).
| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T-WIRE1 | A1 wiring; group row passes no chaId | R | PlusSheet: `openHybridEntry` called with no argument, `toHaveBeenCalledWith({ readingChaId })` fails | existing PlusSheet harness, character with chaId at the selected index |
| T-BIND1 | A1 | R | hybridAppDataRun: `select(0)`, `await openHybridEntry({ readingChaId: alice.chaId })` (base ignores it), `select(-1)`, confirm false; base asks and returns SCOPE, so `toContain('ALICE-DESC')` and confirm `not.toHaveBeenCalled` fail | existing harness |
| T-BIND2 | A2 Bob asks, bound Alice unasked | C | - | same |
| T-BIND3 | A8 selection wins | C | - | `select(1)` with Alice bound |
| T-BIND4 | A6 trash, delete, duplicate chaId, group; restore does not rebind | C | - | `trashTime`, second slot same chaId |
| T-BIND5 | A2 private bound asks `private-character`; no -> PRIVATE | C | - | `license: 'private'` |
| T-BIND6 | Q1-B clear mid-run: next Alice read asks; rebind mid-run does not restore | C (Q1-B only) | - | clear inside `during` |
| T-BIND7 | A3 declined entry, group: binding null | C | - | hybridEntry.svelte.test, confirm false |
| T-BIND8 | A7 new conversation keeps it; Home entries set none | C | - | hybridEntry.svelte.test |
| T-UI1 | chip name, clear removes binding, 44 px target, aria-label | C | - | chip test, real module state |
| T-UI2 | A5 screen unmount clears | C | - | existing UtilityScreen test harness |
| T-STOP1 | `alertConfirm(..., { stop })` answered `stop` past the guard: false, `onStop` once | R | alertPrompts.test real queue: base ignores `stop`, `onStop` never called | `track`, `passGuard`, `answer` |
| T-STOP2 | dialog with `stopLabel` shows "Stop reply"; click answers `stop` | R | base renders two buttons; the button query by name finds none | AlertComp harness as `AlertComp.keyAnswers` |
| T-STOP3 | A11 plain confirm: No/Yes, `data-count="2"`; `stop` answer without option resolves false, calls nothing | C both | - | same |
| T-STOP4 | A10 Back with `stopLabel` = no, `onStop` not called; abort withdraw and `stillWanted` false never call it | C both | - | `closeDialogForBack`, AbortController |
| T-STOP5 | A10 Stop inside `ANSWER_GUARD_MS` discarded | C | - | fake timers |
| T-STOP6 | A9 end to end: mocked `alertConfirm` calls `options.stop.onStop()` and returns false for Bob; run signal aborted, turn stopped, Bob not granted, confirm called once | R | hybridAppDataRun: base passes no `stop`, signal stays live, `aborted` assertion fails | existing harness, own send variant |
| T-STOP7 | asker passes `stop` labelled "Stop reply" only with `onStop`; stop -> false | C | - | appDataAsker.test |
| T-LOC | 3 keys in 8 locales | C | - | `localeParity` |
Run `src/ts/process/utility/tests`, `src/ts/process/mcp/appdata`, `src/ts/alertPrompts.test.ts`, `src/ts/alertBack.test.ts`, `src/lib/Others`, `src/lib/Utility`, `src/lib/ChatShell`, `src/lib/UI/Home`, `src/lang`; `pnpm check`.

## Mutants to kill
Scratch copies outside the repository.
| id | mutant | must fail |
|---|---|---|
| M1 | PlusSheet passes no chaId | T-WIRE1 |
| M2 | PlusSheet passes a group's chaId | T-WIRE1 |
| M3 | `openHybridEntry` never binds | T-BIND1 |
| M4 | binds on a declined entry | T-BIND7 |
| M5 | `runSendWith` ignores the binding | T-BIND1 |
| M6 | binding overrides a selection | T-BIND3 |
| M7 | resolver skips `listable` | T-BIND4 |
| M8 | no latch (binding revived) | T-BIND4 |
| M9 | binding grants (`grantOnce`/`grantPrivateOnce`) | T-BIND5, T-BIND2 |
| M10 | Q1-B `targetHeld` ignored or not latched | T-BIND6 |
| M11 | unmount does not clear | T-UI2 |
| M12 | chip clear does nothing | T-UI1 |
| M13 | new conversation clears | T-BIND8 |
| M14 | `alertConfirm` ignores `stop` | T-STOP1 |
| M15 | `stop` resolves true | T-STOP1 |
| M16 | Stop button missing or writes `no` | T-STOP2 |
| M17 | Stop button without `stopLabel` | T-STOP3 |
| M18 | any non-yes calls `onStop` | T-STOP4 |
| M19 | Stop button calls `onStop` directly (guard bypass) | T-STOP5 |
| M20 | asker or `runSendWith` omits `stop`/`onStop` | T-STOP6, T-STOP7 |
| M21 | `onStop` aborts nothing | T-STOP6 |

## Risks and trade-offs
- "Reading" also names read-aloud here (`UtilityReadingBar`, "Stop reading"); hence "Clear {name}" for the button. The chip word is the ruling.
- Q1-B: a screen unmount mid-reply makes later reads of the bound card ask over whatever is up. Fail closed.
- Mixed case NO / Stop reply / YES (MC-5630, no mass conversion); 360 dp device look owed.
- A full screen that removes the Utility screen clears the binding; re-enter from the plus sheet.
- Iris tools read `irisTargetOf`, but Hybrid runs do not advertise them and the gate refuses unadvertised calls (advertisedFor.ts:25-28); no new surface beyond the desktop selection.
Device rows owed (Note 9): E3-1 bind/chip/unasked/Bob asks; E3-2 Stop reply; private card via an imported card.

## Premises
REOPENED at baed75427: P1 PlusSheet `character` derived from `selIdState.selId`, Hybrid item `openHybridEntry().then(entered -> selectedCharID.set(-1))` (PlusSheet.svelte:46, 326). P2 `selectedCharID` drives `selIdState.selId` (stores.svelte.ts:224-225). P3 screen mounts only at `$selectedCharID < 0` (DefaultChatScreen.svelte:659-663, utilityGate.ts:20). P4 target read once at send start (utilityConversation.svelte.ts:1736), asker/registration (:1978-1989), `run.id` (utilityRuns.svelte.ts:91-108), `stopUtility` = `abortUtilityRun` (:2392-2396). P5 `RunSubject` resolves by chaId+chatId each use, gone/ambiguous null (chatOrigin.ts:54-63, 360-414; appDataRun.ts:117-129). P6 `listable` (appDataAdmit.ts:111-117). P7 private asks even for the target; client audits refused after abort (appDataClient.ts:253-277, 345-351). P8 `alertConfirm` (alert.ts:544-551), Back `ask` -> `no` (alertBack.ts:35), guard on every answer (alertPrompts.ts:134-148), abort withdraw (:193-251), Enter yes (hotkey.ts:400-409). P9 `ask` buttons and `data-count` CSS (AlertComp.svelte:680-694, pattern-dialog.css:68). P10 skill-pin chip (UtilityScreen.svelte:705-715; en.ts:6512-6513).
INHERITED FROM E3 (PLAN-E3 rev 2, Gate 1 accepted): unadvertised calls refused; scheduled/sub runs never register (T-RUN3); one single-flight asker per run with `stillWanted`.

## Open items
- Q1 OPEN PRODUCT QUESTION (security behaviour): does clearing the chip, or leaving the screen, during a reply drop that reply's target? A: next send only (as a desktop selection change; `appDataRun.ts` untouched). B (recommended): the running reply loses it at once and for good (S5, T-BIND6, M10), so the chip never shows less than the run reads. Kind: product ruling.
- Q2 OPEN PRODUCT QUESTION (UI): chip A (recommended) only while the conversation's assistant has "Read app data" on (the binding is still held), or B always while bound. Kind: product ruling.
- Gate 2 copy review (ui-copy skill) of the 3 strings; MC-14562 follow-up issue filed with the PR; MC IDs for Q1/Q2 from MC-14563..14569.

## Maintainer answers (2026-12-22)
- Q1 = B: clearing the chip or leaving the screen drops the running reply's target at once, for good (MC-14563). Build S5.
- Q2 = A: chip only while the conversation's assistant has Read app data on (MC-14564).

## Rev 2 amendments (Gate 1 round 1 REJECT: F1, F2; editorial F3-F5). These override the sections above where they differ.
- F1: `appDataReading.svelte.ts` keeps `epoch` (number). Every `bindAppDataReading`, `clearAppDataReading` and unresolvable-clear increments it (even rebinding the same chaId). `readingEpoch()` exported. S5 `targetHeld` for a binding-derived target is `() => readingEpoch() === epochAtStart` (epochAtStart read in the same synchronous stretch as the target). Once false (or throwing) the run's target is dropped for good: `targetChaIdsOf` empty, `initialTargetOf` null, AND (F4) the run's iris target is cleared (`registerIrisTarget(loop, null)` or the equivalent in appDataRun.ts) so `app_read_chat` and `open` ask/behave like `app_read` and not just refuse. T-BIND6 adds: clear, then rebind the same chaId with no tool call between, then read Alice: asks. M10 splits: M10a latch ignored, M10b compare chaId instead of epoch (must fail the rebind test). Add T-BIND6b: after the latch `app_read_chat` of Alice asks.
- F2: the "binding no longer resolves -> clear" `$effect` lives in `UtilityScreen.svelte` next to the unmount cleanup, independent of chip visibility (chip keeps display only). New T-BIND9: Read app data off, trash then restore Alice, switch Read app data on: no target, no chip. New mutant M22: effect only in the chip must fail T-BIND9.
- F3: `openScreen` in `hybridEntry.ts` (every entry other than the plus-sheet bind) clears the binding first; `openHybridEntry` binds after `openUtilityEntry` resolves true. T-BIND8 asserts `openUtilityScreen`, Home entries and `openFullChat` leave no binding. A failed screen load after a granted entry is a known limit stated in the PR.
- F5: add T-STOP8: one test through the real alert queue and real `abortUtilityRun` (Stop click -> store -> guard -> alertConfirm -> onStop -> run signal aborted); T-STOP9: two concurrent questions of different keys, Stop on the first: the second is withdrawn by the run signal and never shown; shared same-key question calls onStop once.

## Rev 3 amendments (Gate 1 round 2: N1 substantive, N2 and N3 editorial; reviewer specified the closures, adopted as written)
- N1: the clear in `openScreen` runs only while the Utility screen is not open (`get(utilityOpen) === false`), so a re-entry while mounted (waiting-questions badge via openWaitingQuestions -> openFullChat, managerStart startHomeConversation) never drops the binding or the running target. T-BIND8 adds: entry while `utilityOpen` true keeps the binding. Mutant M23: unguarded clear must fail it. A failed screen load after a granted entry is a stated known limit (the next non-plus-sheet entry clears it).
- N2: T-BIND6b expects `app_read_chat` of Alice to be REFUSED (fail closed) after the latch, and `app_read` and `open` of Alice to ask.
- N3: the latch is one function in `appDataRun.ts` (trip + conditional iris-target clear), called from `targetChaIdsOf`; it clears the run's iris target only when that target is still the initial binding-derived one, never a target acquired later through `open`. Test: after latch, `open` Bob (granted), `app_read_chat` Bob still works.
Gate 1 status: two REJECT rounds closed by the reviewer's own specified fixes; Gate 2 re-checks N1-N3 and F1-F5 closures against the diff.
