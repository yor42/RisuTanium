STATUS: PLAN READY

# #2346 UI stage (Run now): plan r2

## Summary
#2346 UI stage adds a Run now button to eligible rows of Settings > Scheduled runs:
- A confirm (MC-14220) names the conversation and the preset chosen per MC-14222.
- The engine's `runNow` gets a send closure over `openUtilityConversation` + `sendUtility`.
- Each result maps to typed outcome copy.
- The last line reads "done by you" for such runs.

What changes:
- One new seam module, `runNowAction.ts`, holds the preset choice, the confirm, the send closure, the result mapping and the last line.
- The section gets small edits.
- `en.ts` gets 9 new keys; the translator adds the 7 locales.
- `runCopy.ts` and `runNotices.ts` are not edited: the by-you line lives in the seam and wraps `lastLine`.
- `runCommands.ts` gets no change beyond the comment already uncommitted in the worktree. No run lifecycle contract changes, so a fresh Sonnet Gate 2 is enough. An Opus copy look is recommended for the partial-completion strings.

Maintainer rulings folded in: MC-14223 (no usable preset: explain on tap) and MC-14224 (Settings stays in front). No open product questions remain.

## r2 changes
| finding | disposition | change |
|---|---|---|
| F1 (substantive) | ADDRESSED | The send refusal mapping now goes by `send.reason`, not by an empty message: `busy` gives `runNowBusy`; `stale` gives `runNowFailed`; `cap-stopped` gives none; `empty` gives `runNowFailed` (unreachable). Any other reason shows its own message, or `runNowFailed` if that is empty. Verified: `refused(..., '')` at utilityConversation.svelte.ts:1330 (empty), 1406 (cap-stopped), 1409/1571/1609/2196 (stale), 1530/1575/2187 (busy). S5 is extended, M11 is split into M11a-M11c, and I5b is added. |
| F2 (editorial) | ADDRESSED | Button.svelte:25-48 has a closed `Props` and no rest spread (verified), so the testid goes on a wrapping `<span class="contents" data-testid="scheduled-run-now">`. R2 and R5 query `byId(...)!.querySelector('button')` for `disabled` and click. |
| F3 (editorial) | ADDRESSED | R4's expectation is computed from `language.scheduledRuns.lastDoneByYou(formatRunWhen(at))`, after `not.toBe(text.lastDone(when))` first. No R or G test imports `runNowAction` or calls `lastRunLine`. The section test's `vi.mock` spreads `original()` only so that the section's own `lastRunLine` stays real; this loads no engine (see Required tests). |
| F4 (editorial) | ADDRESSED | `runNowNotSaved`/`runNowSentNotMarked` now end "Tapping Run now again sends it a second time." |
| Non-blocking (sealed copy) | Not taken | The generic copy follows the wiring list. It remains an optional refinement for the coder or Gate 2. |
| Q1 / Q2 | Closed | Folded as MC-14223 and MC-14224 (both `Kind: product ruling`). |

## Requirements and scope
- In:
  - Wiring list items 1-4 (Agents/stages/2346/STAGE_HANDOFF.md:16-21). MC-14222 replaces item 2's `utilitySelection.presetId`.
  - MC-14220 confirm, MC-14221 list only, MC-14223 explain on tap, MC-14224 stay in Settings.
  - MC-14050..14055 stay unchanged.
- Out:
  - Toasts and runNotices.ts (MC-14221).
  - Node/web Run now (MC-14054 scope cut, #2395).
  - Engine changes.
  - The crash-window hook (leftover 3).

## Approach and stages
One stage. Order inside it:
1. The seam and its tests.
2. The section and its tests.
3. `en.ts`.
4. The translator's 7 locales.

### 1. Seam `src/ts/process/utility/schedules/runNowAction.ts`
Static imports are light only:
- `language`
- `isDoneByYou` (scheduleLedger)
- `formatRunWhen`/`lastLine` (runCopy)
- `runNowEligibility` + types (scheduleRunNow)
- `runNow` (runCommands)

The engine (`utilityConversation.svelte`), `alert`, `getSavedConversation`, `schedulePresetId` and `DBState` are reached only through default deps. Those deps `await import(...)` at tap time, as `hybridEntry.ts:38-42,207-214` does.

Exports, all domain-typed (no `any`, no `unknown`):
- `lastRunLine(entry: ScheduleRunEntry): string` returns `language.scheduledRuns.lastDoneByYou(formatRunWhen(entry.at))` when `isDoneByYou(entry)`, else `lastLine(entry)`.
- `type RunNowPresetChoice = { kind: 'use', presetId: string, name: string } | { kind: 'none' }`
- `chooseRunNowPreset(input: { runPresetId: string, assistantPresetId: string | null, currentId: string, presets: readonly Pick<TaskPreset, 'id' | 'name'>[] }): RunNowPresetChoice`, pure, checked in this order:
  1. `assistantPresetId !== null`: the conversation is bound to an assistant with its own preset, and the send replaces any id with it (utilityConversation.svelte.ts:1324-1326). Use it if it exists, else `none`. A fallback would be overridden and misnamed.
  2. Use `runPresetId` if it exists.
  3. Use `currentId` if it is not '' and it exists.
  4. Otherwise `none`.
  - "Exists" is the engine's predicate `taskPresets?.some(p => p.id === id)` (utilityConversation.svelte.ts:2527; assistantStore.ts:29-31). A damaged preset that exists is used, and the send refuses it with its own message.
  - An empty name shows the task-preset "untitled" string (en.ts:6663; the coder confirms the key path).
- `type RunNowOpen = 'not-reached' | 'opened' | 'declined' | 'unavailable' | 'threw'`
- `type RunNowOutcome = { kind: 'none' } | { kind: 'error', text: string } | { kind: 'note', text: string }`
- `runNowOutcome(result: RunNowResult, open: RunNowOpen): RunNowOutcome` is pure, with an exhaustive `switch` over `result.reason`:
  | result | outcome |
  |---|---|
  | `ok` (any `already`) | none (the refresh shows the by-you line) |
  | `pending` | none (ignored, item 3) |
  | `resolved`, `changed`, `already-done` | none (the state moved on and the refresh shows it) |
  | `absent`, `not-ready`, `state-unreadable`, `sealed`, `store-refused`, `unsupported` | error `runNowFailed` |
  | `not-sent`, `send.status === 'refused'`, by `send.reason` (helper `sendRefusalOutcome(send)`): | |
  | - `busy` | error `runNowBusy` |
  | - `cap-stopped` | none: the person's own Stop on the token-cap question; the run stays offered |
  | - `stale` | error `runNowFailed`: the open conversation changed while the send was prepared; retry |
  | - `empty` | error `runNowFailed` (unreachable: `readRunFields` rejects empty text; defensive) |
  | - any other `SendRefusal` | error: `send.message`, or `runNowFailed` if that message is '' |
  | `not-sent`, `send` = `{status:'sent', saved:false}` | error `runNowNotSaved` |
  | `not-sent`, `send` null, open `declined` | none (the person said No to the leave question) |
  | `not-sent`, `send` null, open `unavailable` | error `failConversationGone` (existing key) |
  | `not-sent`, `send` null otherwise (threw, not reached) | error `runNowFailed` |
  | `not-recorded`, `code === 'resolved'` | note `runNowSentSettled` |
  | `not-recorded`, other code | error `runNowSentNotMarked` |
- `type RunNowDeps = { runNow: typeof runNow, confirm(message: string): Promise<boolean>, openConversation(id: string, confirmDiscard: () => Promise<boolean>): Promise<'opened' | 'declined' | 'unavailable'>, send(presetId: string, text: string): Promise<SendResult>, leaveConfirm(): Promise<boolean>, presets(): readonly Pick<TaskPreset,'id'|'name'>[], currentPresetId(): string, assistantPresetId(conversationId: string): string | null }`

  Default deps (lazy):
  - `confirm` = `alertConfirm`.
  - `openConversation` = engine `openUtilityConversation`.
  - `send` = engine `sendUtility`.
  - `leaveConfirm` = `alertConfirm(language.utility.history.leaveConfirm)`, the same question `openHomeConversation` and ConversationHistory supply (hybridEntry.ts:213; ConversationHistory.svelte:91).
  - `presets` = `DBState.db.taskPresets ?? []`.
  - `currentPresetId` = `restoreUtilitySelection(); return utilitySelection.presetId`. The selection is '' until the Utility screen has mounted once (UtilityScreen.svelte:150; utilityConversation.svelte.ts:283-301).
  - `assistantPresetId` = `schedulePresetId(record, '')` on `getSavedConversation(id)?.record`. It returns null when there is no record, when the result is not `ok`, or when the id is ''. Otherwise it returns the assistant's preset (scheduleRunTarget.ts:22-35).
- `runNowAction(entry: RunListEntry, partial?: Partial<RunNowDeps>): Promise<RunNowOutcome>`:
  1. `runNowEligibility(entry)`. If it is not `ok`, return none.
  2. `chooseRunNowPreset` with `entry.fields.presetId`. On `none`, return error `runNowNoPreset`: no confirm and nothing sent (MC-14223).
  3. `confirm(language.scheduledRuns.runNowConfirm(entry.title ?? language.reminders.untitledConversation, choice.name))`. On No, return none: `runNow`, open and send are never called (MC-14220).
  4. `runNow(target, send)`, where the closure does `open = 'threw'; const opened = await openConversation(target.conversationId, leaveConfirm); open = opened; return opened === 'opened' ? await send(choice.presetId, target.text) : null`.
  5. `runNowOutcome(result, open)`.

  The preset is chosen before the confirm and before the open, which overwrites `utilitySelection.presetId` (utilityConversation.svelte.ts:2525-2529). The chosen id is passed explicitly, so that overwrite cannot change the send.

### 2. Section `ScheduledRunsSection.svelte`
- New state: `runNowId = $state<string | null>(null)` and `actionNote = $state('')`.
- `canRunNow(entry)` = `runner !== 'no-host' && $pageStorageModeStore.kind !== 'read-only' && runNowEligibility(entry).ok`. Off-app needs no check of its own: the button sits inside the existing `{#if !offApp}` action row (ScheduledRunsSection.svelte:254-267).
- The button comes first in the action row: `<span class="contents" data-testid="scheduled-run-now"><Button className="min-h-11" styled="outlined" disabled={busy || runNowId !== null} onclick={() => { void onRunNow(entry) }}>{language.scheduledRuns.runNow}</Button></span>`. Button.svelte forwards no extra attributes (F2). It uses existing theme classes only.
- `onRunNow(entry)`:
  1. Return if `busy || runNowId !== null`.
  2. Set `runNowId = entry.fields.id`, `actionError = ''` and `actionNote = ''`.
  3. `const outcome = await runNowAction(entry)`. An error sets `actionError`; a note sets `actionNote`.
  4. Catch: log, then set `actionError = failGeneric`.
  5. Finally: `runNowId = null; await refresh()` (item 4).
- Busy handling:
  - Run now does not set the section-wide `busy`, because `runNow` resolves only when the whole reply ends (utilityConversation.svelte.ts:1470-1477; leftover 3).
  - While one Run now is in flight, every Run now button is disabled.
  - The in-flight row's Edit, Turn on again, Pause and Delete get `disabled={busy || runNowId === entry.fields?.id}`.
  - Other rows stay usable. The engine's `pending` guard (runCommands.ts:866-870) remains the backstop.
- Last line: `lastLine(entry.last)` becomes `lastRunLine(entry.last)` (ScheduledRunsSection.svelte:245), and `lastLine` leaves the import.
- Note slot: after the error `<p>` (lines 200-202), add `{#if actionNote !== ''}<p class="mb-4 text-textcolor2" role="status" data-testid="scheduled-runs-action-note">{actionNote}</p>{/if}`. `run` also clears `actionNote`.
- Settings view on open (REOPENED; ruled MC-14224):
  - `openUtilityConversation` changes engine state only. It opens no screen (utilityConversation.svelte.ts:2493-2555); a screen opens only through `hybridEntry.openScreen` (hybridEntry.ts:23-26,207-222).
  - Settings stays in front, and the reply runs in the open Utility conversation.
  - Opening switches the open Utility conversation. A live run there stops only after the leave question.
  - Opening also sets the Utility picker to the record's preset.

### 3. Copy (`en.ts`, `scheduledRuns`; American English, sentence case, straight quotes)
| key | English |
|---|---|
| `runNow` | `'Run now'` |
| `runNowConfirm` | `(conversation: string, preset: string) => \`Send this run's message to "${conversation}" now with ${preset}? It's sent like a message you type, with the usual tools.\`` |
| `runNowNoPreset` | `"This run's preset no longer exists. Choose a preset in Utility, then try again."` |
| `runNowFailed` | `"Couldn't run this now. Try again later."` |
| `runNowBusy` | `'A reply is in progress. Try again when it has finished.'` |
| `runNowNotSaved` | `"The message was sent, but the conversation couldn't be saved. Tapping Run now again sends it a second time."` |
| `runNowSentNotMarked` | `"The message was sent, but the run couldn't be marked done. Tapping Run now again sends it a second time."` |
| `runNowSentSettled` | `'The message was sent. This run already has a newer result.'` |
| `lastDoneByYou` | `(when: string) => \`Last: done by you ${when}\`` |

- The confirm is plain text: an `ask` alert renders `a.msg` by interpolation (AlertComp.svelte:591-592; Markdown only for type `markdown`, :546-556). No sanitizer test applies.
- Translator: the 7 locales (ko, cn, zh-Hant, ja, vi, de, es) in the same PR, with the same arity and interpolations. `src/lang/localeParity.test.ts` must pass (MC-058).

## Expected files
- New: `src/ts/process/utility/schedules/runNowAction.ts` and `runNowAction.test.ts`.
- Edited:
  - `src/lib/Setting/Pages/ScheduledRunsSection.svelte`
  - `ScheduledRunsSection.svelte.test.ts`
  - `src/lang/en.ts`
  - the 7 locale files (translator)
- Not touched:
  - `runCopy.ts` and `runNotices.ts`.
  - `scheduleRunNow.ts` and `runCommands.ts`, beyond the existing uncommitted comment fixes.
  - The ledger, the ports and Kotlin.
- Records: `Agents/mc/runnowui.md` (already holds MC-14220..14224) and `Agents/stages/2346/STAGE_HANDOFF.md`.

## Invariants and compatibility
- I1: Cancel on the Run now confirm calls nothing: no open, no send, no `runNow`.
- I2: The send uses exactly the chosen preset id, and the confirm names that preset.
- I3: Run now shows only when all of these hold:
  - `runNowEligibility` is `ok`.
  - The runner is not `no-host`.
  - The page is not read-only.
  - The page is not off-app.
- I4: Every Run now result ends in a refresh. `pending` shows nothing.
- I5: A sent message is never reported as not sent: `not-recorded` and `saved:false` say "was sent".
- I5b: A send refusal is told by its reason. The person's own Stop on the cap question (`cap-stopped`) shows nothing, and only `busy` says a reply is in progress.
- I6: The by-you line appears only for `done` + `by-you`.
- Data: nothing persisted changes. The by-you format is the engine's (MC-14052). There is no `.bin`/`.rtb` impact (MC-175/MC-223/MC-350).

## Acceptance scenarios
- A1: A missed row, runner running, writable page:
  - Run now shows.
  - Yes on the confirm opens the conversation, then sends with the run's preset.
  - `ok` refreshes, and the row shows "Last: done by you".
- A2: The run's preset is deleted and the current Utility preset exists. The confirm names the current preset, and the send uses it.
- A3: Neither preset is usable. The tap shows `runNowNoPreset`; there is no confirm and nothing is sent (MC-14223).
- A4: Cancel: nothing is sent and the row is unchanged.
- A5: Run now is hidden on:
  - not-eligible rows (done, failed, no entry, conversation gone)
  - off-app
  - runner `no-host`
  - read-only pages
- A6: Each `RunNowResult` and each special send refusal maps per the table.
- A7: While a Run now is in flight:
  - A second tap is ignored.
  - The row's other actions are disabled.
  - Other rows stay enabled.

## Required tests
Pre-fix base: origin/main 3693a4d62 plus the worktree's uncommitted comment-only edits.
- Section reproducers find the button wrapper by `data-testid="scheduled-run-now"` and the inner `button` under it, and assert on the DOM.
- No R or G test imports `runNowAction` or calls `lastRunLine` (F3). The section test adds `runNow: mocks.runNow` to the existing runCommands mock (ScheduledRunsSection.svelte.test.ts:46-56), and `vi.mock('../../../ts/process/utility/schedules/runNowAction', async (original) => ({ ...(await original()), runNowAction: mocks.runNowAction }))`, so `lastRunLine` stays real.
  - `original()` loads only the seam's light static imports (language, scheduleLedger, runCopy, scheduleRunNow, and runCommands, which is already mocked), never the engine.
  - On base the path does not exist, but nothing imports it, so the factory never runs.
- Fixtures use the file's own `row()`/`listing()` builders with `last` in the `ScheduleRunEntry` shape that `readRunState` returns (MC-329).

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| R1 | A1: button on an eligible missed row | regression reproducer, DESIGNED, NOT DEMONSTRATED | base: `byId(root,'scheduled-run-now')` is null, so `not.toBeNull()` fails | row `last:{slot,slotAt,state:'missed',at,owner:null}`, runner `running` |
| R2 | A1/I4: clicking the inner button calls `runNowAction(entry)` once; an error outcome shows in `scheduled-runs-action-error`, a note in `scheduled-runs-action-note`; `listRuns` is called again | regression reproducer, DESIGNED, NOT DEMONSTRATED | base: wrapper null, first expect fails | `mocks.runNowAction` resolving error / note |
| R3 | A6: a none outcome shows no error and no note | regression reproducer, DESIGNED, NOT DEMONSTRATED | base: wrapper null | outcome none |
| R4 | I6: by-you line | regression reproducer, DESIGNED, NOT DEMONSTRATED | base: the line equals `text.lastDone(when)`. `expect(line).not.toBe(text.lastDone(when))` comes FIRST and fails on base; then `toBe(text.lastDoneByYou(formatRunWhen(at)))`, with `formatRunWhen` from runCopy | `last:{state:'done',reason:'by-you',...}` |
| R5 | A7: inner Run now `disabled` in flight, a second click does not call again, same-row Delete disabled, other-row Delete enabled | regression reproducer, DESIGNED, NOT DEMONSTRATED | base: wrapper null | `runNowAction` held on an unresolved promise |
| G1 | A5: hidden for last done, failed, null, conversationGone | compatibility guard (passes before and after) | passes on base, where no button exists | rows per case |
| G2 | A5: hidden on `no-host` (`setRunnerStatus`) | compatibility guard (passes before and after) | passes on base | eligible row |
| G3 | A5: hidden on read-only (`setPageStorageMode`) | compatibility guard (passes before and after) | passes on base | eligible row |
| G4 | A5: hidden off-app | compatibility guard (passes before and after) | passes on base | `{ok:false,reason:'unsupported'}` |
| G5 | plain `done` keeps `lastDone` | compatibility guard (passes before and after) | passes on base | `last` done, no reason |
| S1 | chooser: own exists; own gone gives current; current '' gives none; current gone gives none; assistant preset exists gives it over own; assistant preset gone gives none | guard on a new module (no pre-fix run possible: the module is absent, which does not qualify; mutants carry the evidence) | n/a | preset arrays |
| S2 | I1: confirm No means `runNow`, `openConversation` and `send` are never called; outcome none | guard on a new module | n/a | fake deps |
| S3 | I2: confirm text equals `runNowConfirm(title, name)` for own and for fallback, untitled conversation, untitled preset | guard on a new module | n/a | fake deps |
| S4 | send closure: open `declined` gives no send and none; `unavailable` gives `failConversationGone`; opened gives `send(chosenId, target.text)` with current different from own; `leaveConfirm` is the confirmDiscard passed | guard on a new module | n/a | fake `runNow` that calls the closure and returns `not-sent`/`ok` as the real one does |
| S5 | A6/I5b: table-driven over every `RunNowRefusal`, each `not-recorded` variant and each `not-sent` variant. Send refusals with `message: ''`: `busy` gives `runNowBusy`, `cap-stopped` gives none, `stale` gives `runNowFailed`. `preset-gone` with a message shows that message. A hypothetical other reason with '' gives `runNowFailed`. | guard on a new module | n/a | literal `RunNowResult`s |
| S6 | `lastRunLine` for by-you, done, failed, skipped, missed, claimed | guard on a new module | n/a | entries |
| S7 | ineligible entry: no confirm, outcome none | guard on a new module | n/a | entry with `last` failed |
| S8 | MC-14223: no usable preset gives error `runNowNoPreset`, with `confirm`, `runNow`, open and send never called | guard on a new module | n/a | own and current both gone |
| L1 | locale parity for the 9 keys | compatibility guard (existing `localeParity.test.ts`) | fails if a locale lacks a key | n/a |

The section test stays `// @vitest-environment jsdom` (existing). No sanitizer assertion is involved.

## Mutants to kill
| id | mutant (one rule broken) | must fail |
|---|---|---|
| M1 | the chooser ignores the run's preset (always current) | S1 |
| M2 | the chooser never falls back to current | S1 |
| M3 | the chooser ignores the assistant preset | S1 |
| M4 | the confirm result is ignored | S2 |
| M5 | the closure sends after `declined` | S4 |
| M6 | the closure sends with the current id instead of the chosen one | S4 |
| M7 | the confirm omits the preset name | S3 |
| M8 | `pending` maps to `runNowFailed` | S5 |
| M9 | `not-recorded` `resolved` maps like other codes | S5 |
| M10 | `saved:false` maps to none | S5 |
| M11a | every refusal with an empty message maps to `runNowBusy` (the r1 rule) | S5 (`cap-stopped`, `stale`) |
| M11b | `cap-stopped` shows its '' message, or any error | S5 |
| M11c | a refusal message is shown verbatim even when '' | S5 (hypothetical reason) |
| M12 | `canRunNow` drops `no-host` | G2 |
| M13 | `canRunNow` drops read-only | G3 |
| M14 | `canRunNow` drops eligibility | G1 |
| M15 | `lastRunLine` ignores by-you | R4, S6 |
| M16 | no refresh after a Run now | R2 |
| M17 | the in-flight guard is removed | R5 |
| M18 | same-row Delete is not disabled in flight | R5 |
| M19 | no-preset still asks the confirm | S8 |

Mutants run in scratch copies only, with `node node_modules/vitest/vitest.mjs`, never pnpm.

## Risks and trade-offs
- Long reply with Settings in front (accepted caveat of MC-14224):
  - A token-cap or delete-oldest question waits for a prompt holder (utilityConversation.svelte.ts:657-670).
  - TODO(evidence): whether `HomeShell` stays mounted under Settings. Until a holder appears, Run now stays in flight with its button disabled. Device row D6 observes this.
- A bound assistant whose own preset is gone gets `runNowNoPreset`, whose remedy names Utility. This is rare and accepted.
- `sealed` uses generic copy per the wiring list.
- Only one Run now at a time, matching the engine's one send at a time.
- Copy review: the not-saved and not-marked strings state a partial-completion distinction, so an Opus copy look applies (ui-copy.md step 4; G1 F4).
- If the person leaves Settings mid-reply, the action still resolves and `runNow` still records; only the result line is lost.

## Premises
- P1 `runNowEligibility`/`RunNowResult`: REOPENED (scheduleRunNow.ts:13-69).
- P2 `runNow` order, pending guard, null/saved: REOPENED (runCommands.ts:830-908).
- P3 assistant-preset override: REOPENED (utilityConversation.svelte.ts:1320-1326; scheduleRunTarget.ts:22-35).
- P4 the open opens no screen and overwrites the selection: REOPENED (utilityConversation.svelte.ts:2493-2555; hybridEntry.ts:23-26,207-222).
- P5 selection '' until restored: REOPENED (utilityConversation.svelte.ts:276-301).
- P6 `ask` alert is plain text: REOPENED (AlertComp.svelte:546-556,591-592).
- P7 `isDoneByYou`: REOPENED (scheduleLedger.ts:209-217).
- P8 runner status union: REOPENED (scheduleRunEvents.ts:19).
- P9 empty-message refusals by reason: REOPENED r2 (utilityConversation.svelte.ts:1330,1406,1409,1530,1571,1575,1609,2187,2196).
- P10 Button has no attribute forwarding: REOPENED r2 (Button.svelte:1-49).
- P11 another session owns runCopy.ts/runNotices.ts: INHERITED FROM SIZING.
- P12 #2393's report listener: INHERITED FROM SIZING. #2427 (schedswitch, #2393) merged at 6e0c45279, so engine leftover 1 is likely runnable; the orchestrator should confirm.

## Owed device rows (Note 9, leased, synthetic data, `*.invalid` host or a local https mock; the session asks for a Wi-Fi grant on MC-14049 terms)
- D1: a missed native row, Run now, Yes, with a successful reply through the https mock:
  - The row shows "Last: done by you" and the button is gone.
  - No later missed toast appears. This also closes engine leftover 1.
- D2: Cancel sends nothing.
- D3: with a reply live in another conversation, the leave question appears; No sends nothing and shows no error.
- D4: with the run's preset deleted, the confirm names the current preset and the reply uses it.
- D5: the 360 dp action row and a long title in the confirm.
- D6: a token-cap question during a Run now reply while Settings is open: where it shows, and whether Stop leaves the row with no error (I5b).

## Open items
- None for the maintainer: Q1 and Q2 are settled as MC-14223 and MC-14224.
- The frontend-design skill was not loaded; the change reuses the existing outlined Button and existing text classes.
- Artifacts: this file only, revised in place to r2.
