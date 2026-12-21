
# #2374 E3 plan, rev 2: app-data reads for opted-in assistant runs (base: main with E1b fc0b6df87)

Target `Agents/stages/2374/PLAN-E3.md` (`PLAN-E3.md` here is another instance's rev 1, kept).

## Summary
- A foreground `runSendWith` run bound to an assistant with "Read app data" on registers an app-data run (target, per-run asker, live `allowed`) and advertises five read tools in the synchronous `applyTurnScope` step. No other run does.
- Asker = `alertConfirm(msg, { signal })`; kinds `character` and `private-character`. Grants per run; Continue writes a new reply and asks again.
- A private grant admits a confirmed private target's attached modules; a module read blocked by an unconfirmed private target answers `MODULE_PRIVATE`.
- A duplicate starts off; four `en.ts` keys; help names presets and settings.

## Requirements and scope
In: R1 register/advertise only for opted-in, attended, assistant-bound runs; R2 target = `appDataTargetOfEntry(selected entry)` at send start; R3 one asker per run, abort/stop/reload refuse; R4 private content, chat and attached modules only after that card's confirm in the run; R5 switch off or assistant gone refuses the next call (MC-14243); R6 no subject fallback; R7 privacy help; R8 a duplicate starts off.
Out: proposal cards/Apply; `app_open_character` until #2376; `session`/`remembered` (MC-14103, #2375); unattended (#2461); server-side (#2460); module/preset search, stub bodies (MC-14363).

## Product record (session writes `Agents/mc/irise3.md`; proposed IDs)
- MC-14364 Kind: product ruling. Amends MC-14101 item 1: a private card's content, current chat and attached modules reach a model only after the user confirms that card in the run; no asker or no refuses. Name/id stay listable; search never asks, includes it only after confirm.
- MC-14365 Kind: product ruling (maintainer 2026-12-21). Confirmed private content may flow into later turns and assistant memory with no new ask; the private ask says so.
- MC-14366 Kind: product ruling. Per-assistant switch, off by default, on the record (Q1 a).
- MC-14367 Kind: product ruling. Grants last one run (Q3 a).
- MC-14368 Kind: scope cut. Out of E3: `app_open_character` (follow-up #2376) and Hybrid proposal cards/Apply (new issue under #2375).
- MC-14369 Kind: product ruling (maintainer 2026-12-21). A duplicate does not copy `readsAppData`.

## Approach and stages
One PR `Refs #2374, #2375`, no closing keyword.
S1 `appdata/appDataRun.ts`: question kind `'character' | 'private-character'`; `AppDataRunInput = { target: IrisTarget | null, asker?, allowed?: () => boolean }`; `subject` and `RunRecord.subject` (unread) go. `RunRecord.privateOnce`; `grantPrivateOnce`, `privateGrantsOf`, `stillAllowed` (absent true, throw false). `MODULE_PRIVATE = 'Error: the open character is private. Reading it asks the user; its attached modules are readable after a yes.'` (model-facing).
S2 `appDataAdmit.ts`: `LoadOptions.privateGranted?: ReadonlySet<string>`; `loadAdmitted` refuses private unless it has `item.chaId` (phase-1 chaId, not the loaded copy's).
S3 `appDataModules.ts`: `moduleScopeDetail` -> `{ scope, privatePending }` (a target loaded `private` ungranted); `moduleScopeOf` = `.scope` (E1b tests hold). With `privateGranted` a confirmed private target's modules join; a granted non-target adds none (MC-14362).
S4 `appDataClient.ts`: `loadOptions(loop)` adds `privateGrantsOf(loop)` for read, readChat, search, module scope. `handle` refuses `UNAVAILABLE` when `!stillAllowed`. After each asker await, aborted or `!stillAllowed` refuses, no grant, audit `refused`. `private` in `read`/`readChat`: no asker -> `PRIVATE`; else ask `private-character`, audit `once`/`deny` src `dialog`, `grantPrivateOnce`, reload (licence re-read). Module `out-of-scope` with `privatePending` -> `MODULE_PRIVATE`, else `MODULE_SCOPE` (audited once as module). Module reads and search never ask.
S5 new `appdata/appDataTarget.ts`: `appDataTargetOfEntry`, the `bindingOf` rule (`irisSession.svelte.ts` untouched).
S6 new `utility/appDataAsker.ts`: `createAppDataAsker({ signal, onUserWait, confirm })`, lazy `alertConfirm`; message via `consentLabelText(name)`; single flight per `kind:id`; wait wrapped as `toolAuthorize.ts`; true only if `answer === true && !signal.aborted`.
S7 `assistantModel.ts` `readsAppData?: boolean`, view `=== true` (unreadable view false); `assistantStore.ts` `setAssistantReadsAppData` like `setAssistantMemory`; `duplicateAssistant` code unchanged, comment adds "the app-data switch is not copied". Check row plus help in `ManagerAssistantDetail.svelte`, theme tokens.
S8 `utilityConversation.svelte.ts` `runSendWith`: beside `checklistAtStart` (no-await stretch, Gate 1 advisory) take `appDataTargetAtStart = appDataTargetOfEntry(DBState.db.characters?.[selIdState.selId])`. At `buildTurnScope`, synchronously: `appDataInput = readsAppDataFor(id) ? { target: appDataTargetAtStart, asker: createAppDataAsker({ signal: run.signal, onUserWait: keepAlive.wait }), allowed: () => readsAppDataFor(id) } : null`; scope `appData: appDataInput !== null`; `applyTurnScope`; `registerAppDataRun` when non-null. `readsAppDataFor(id)` = `id !== null && assistantAcceptsWork(id) && findAssistant(id)?.readsAppData === true`. Scheduled and sub-runs keep `readOnly: true`.
S9 `advertisedFor.ts`: `appData: true` adds the five read tools; `getToolList()` stays `[]`.
S10 `src/lang/en.ts`; translator writes the 7 locales from this English; `localeParity` (MC-058).
- `utility.appDataAskCharacter: (name) => \`Let this assistant read "${name}" for this reply?\``
- `utility.appDataAskPrivate: (name) => \`"${name}" is private. Let this assistant read its content and current chat for this reply? What it reads may be kept in this conversation and in the assistant's memory.\``
- `utility.manager.assistantReadsAppData: 'Read app data'`
- `utility.manager.assistantReadsAppDataHelp: 'Lets this assistant read the open character with its attached modules and chat, your presets, a few settings, and the names of all your characters and modules. It asks before reading any other character or a private one. What it reads is sent to its model.'`
ui-copy: help states existing behaviour only (checklist 4); security detail kept (risk proportionality); sentence case, straight quotes (MC-5630). "For this reply" holds: Continue replaces the capped reply by a new run. `irisPrivacy` unchanged (MC-6894).

## Expected files
Modified: `mcp/appdata/appDataRun.ts`, `appDataAdmit.ts`, `appDataModules.ts`, `appDataClient.ts`; `utility/utilityConversation.svelte.ts`, `advertisedFor.ts`, `assistants/assistantModel.ts`, `assistantStore.ts`; `src/lib/Manager/ManagerAssistantDetail.svelte`; `src/lang/en.ts` + 7 locales. Tests: `appDataClient.test.ts`, `appDataRun.test.ts`, `clientFixtures.ts` (`target: options.target ?? irisTargetFromSubject(subject)`), `appDataClientModule.test.ts`, `advertisedForAppData.test.ts`, `src/ts/manager/assistantManage.svelte.test.ts` (T-DUP1 added, T3.6 untouched), whole-`AssistantView` `toEqual` tests.
New: `appdata/appDataTarget.ts`, `utility/appDataAsker.ts`; tests `appDataClientAsk.test.ts`, `utility/tests/appDataAsker.test.ts`, `utility/tests/hybridAppDataRun.svelte.test.ts`, `lib/Manager/tests/ManagerAssistantReadsAppData.svelte.test.ts`.
Keep line endings; no formatter; no `any`.

## Invariants and compatibility
J1 `appData: true` iff registered in the same synchronous step. J2 Only opted-in `runSendWith` runs register; read-only scopes never advertise. J3 Grants (`once`, `privateOnce`) only in the run record. J4 An answer counts only if the run is not aborted or revoked when it arrives. J5 Content only via `partText`. All other reads: character `chaId`/`name`/`type`/`trashTime`/`coldstorage`/`license`/`chats`/`chatPage`; `attachedModuleRefs`; message `role`; module `id`/`name`/`namespace`, `isModuleStub`; preset `id`/`name`, active slot by `botPresetsId`, `savedPresetFor` input; `readSettings` eleven keys and `enabledModules`; `readsAppData`, `selIdState.selId`. J6 Module scope only from targets readable now; private after confirm.
Compatibility: optional `readsAppData` on the open-JSON record; `.rtb` carries it; `.bin` leaves the list out with a named warning; non-boolean = off; no migration (MC-350, MC-774). Restriction (MC-12904): opted-in only; authority Q1, MC-13891, MC-6894.

## Acceptance scenarios
B1 Switch on, Quick Chat over Alice: Alice, attached modules, chat, a preset, settings read unasked.
B2 Off, absent, `"true"`/`1`, unbound: nothing advertised; forged call refused.
B3 Bob asks once; yes reads this run; no gives `SCOPE`; next send and Continue ask again.
B4 Private card asks; yes reads content, chat and (as target) modules; no or no asker `PRIVATE`; out of scope and private asks twice, in order.
B5 Abort while asking: prompt withdrawn, no grant, refused.
B6 Scheduled, sub-task, compaction, Iris sheet: nothing registered.
B7 Switch off or assistant deleted mid-run: next call `UNAVAILABLE`.
B8 Group or no selection: no target; a selection made under the full screen is the target.
B9 Key-like strings never reach a result unredacted.
B10 Module of an unconfirmed private target: `MODULE_PRIVATE`, unasked; reads after confirm.
B11 Duplicate of an opted-in assistant starts off.

## Required tests
All DESIGNED, NOT DEMONSTRATED. Base fc0b6df87. R fails on base by assertion on the intended defect; a test needing a new module or export is C, proven by its mutant. Run-level R tests set the raw flag (`{...record, readsAppData: true}`); T-FMT1 ties the setter to it.
| id | scenario | class | base failure | fixture |
|---|---|---|---|---|
| T-RUN1 | B1, asker unused | R | nothing advertised, `UNAVAILABLE` | `hybridSend` harness, `moduleFixtures` |
| T-RUN2 | B2 | C both | - | same |
| T-RUN3 | B6 `isAppDataRun` false | C both | - | `scheduledRunHarness.ts`, `subRun` |
| T-RUN4 | B8 Quick Chat, -1, selected, group | R | no registration | `selIdState` as `hybridEntry.ts` sets it |
| T-RUN5 | target fixed at send start | R | no target | change `selIdState` during `listWorkspaceScriptTools` |
| T-RUN7 | B3 real alert queue, ask names Bob; next send, Continue ask again | R | no ask | queue answers `yes` |
| T-RUN8 | exactly five offered; open refused | R | none offered | - |
| T-REV1 | B7 `allowed` false | R | `allowed` ignored | client `startRun` |
| T-ASK1 | B4 live and cold | R | `PRIVATE` despite yes | `license:'private'`, `stubOf` |
| T-ASK2 | widen then private, in order | R | only `character` | recording asker |
| T-ASK3 | private target: chat and module after confirm | R | `PRIVATE`, `MODULE_SCOPE` | `moduleFixtures` |
| T-MPRV | B10; non-private miss stays `MODULE_SCOPE` | R | `MODULE_SCOPE` | module tests |
| T-ASK4 | search unasked; private only after confirm | R (2nd half) | never searched | - |
| T-ASK6 | yes after abort: `SCOPE` | R | grants | asker aborts then true |
| T-ASK5 | B5 withdrawn, false | C, N14 | - | real queue |
| T-ASK7 | one prompt for concurrent asks | C, N16 | - | - |
| T-ASK8 | `onUserWait` start/end | C | - | spy |
| T-ASK9 | grants unseen by another run | C | - | two loops |
| T-SEC1 | B9 | C | - | `makeDb` keys |
| T-REG2 | non-literal `{subject, target: null}`: empty scope | R | subject fallback | - |
| T-FMT1 | flag and unknown keys kept through set, rename, setter; `.rtb` round trip | C | - | future key |
| T-VIEW1 | view true only for `true` | C, N20 | - | `readAssistants` |
| T-DUP1 | B11 copy lacks the key | C both | - | beside T3.6 |
| T-UI1 | row toggles flag, help shown | C | - | Svelte, real store |
| T-LOC | `localeParity` | C | - | - |
Edited: T-PRIV1 (no asker or no stays `PRIVATE`; yes reads), `appDataRun.test.ts` default target, T-ADV1 (five keys), T-ADV2. Run `mcp/appdata`, `mcp/tests`, `utility/tests`, `utility/schedules/tests`, `src/ts/iris`, `src/ts/manager`, `src/lib/Manager`, `src/lang`; `pnpm check`.

## Mutants to kill
| id | mutant | must fail |
|---|---|---|
| N1 | flag without registration | T-RUN1 |
| N2 | registration without flag | T-RUN1 |
| N3 | switch ignored | T-RUN2 |
| N4 | binding or `assistantAcceptsWork` ignored | T-RUN2 |
| N5 | scheduled or sub-run registers its loop | T-RUN3 |
| N6 | no target falls back to subject | T-RUN4, T-REG2 |
| N7 | target read at scope step or call time | T-RUN5 |
| N8 | `allowed` not re-checked | T-REV1 |
| N9 | `once`/`privateOnce` module-level | T-RUN7, T-ASK9 |
| N10 | open tool advertised | T-RUN8 |
| N11 | private ignores grants / widen implies private | T-ASK1, T-ASK2 |
| N12 | private grant keyed by loaded copy | T-ASK1 cold |
| N13 | search asks or reads private ungranted | T-ASK4 |
| N14 | asker ignores signal | T-ASK5 |
| N15 | no post-answer re-check | T-ASK6 |
| N16 | no single flight | T-ASK7 |
| N17 | subject fallback restored | T-REG2 |
| N18 | setter drops keys | T-FMT1 |
| N19 | duplicate copies `readsAppData` | T-DUP1 |
| N20 | view reads truthiness | T-VIEW1, T-RUN2 |
| N21 | module scope ignores `privateGranted` | T-ASK3 |
| N22 | `privatePending` ignored, or module read asks | T-MPRV |
Scratch only, outside the repository.

## Risks and trade-offs
- Out-of-scope private card asks twice.
- Opted-in runs offer tools, so `streamingPolicy` turns streaming off; PR known limitation.
- `MODULE_PRIVATE` may answer for a module the card lacks (list unread before confirm); true and leak-free.

## Finding dispositions
- E3-1 ADDRESSED: MC-14369; duplicate unchanged; T-FMT1 drops duplicate; T-DUP1, N19; T3.6 untouched.
- E3-2 ADDRESSED: help names presets, settings, names; B1/T-RUN1 read a preset; translator uses S10.
- E3-3 ADDRESSED: N5 = scheduled/sub-run registers its loop (T-RUN3).
- E3-4 ADDRESSED: new-module tests are C with mutants; R via existing entry points (T-RUN7, T-REV1, T-ASK6); raw flag; non-literal T-REG2 input.
- E3-5 ADDRESSED: `MODULE_PRIVATE`, no module-read ask (no new ask path); T-MPRV, N22.
- E3-6 ADDRESSED: Continue (`continueUtility`) replaces the capped reply with a new run; "for this reply" stays true; T-RUN7.
- E3-7 ADDRESSED: J5.
- Advisory timing (S8, N7), maintainer question (MC-14365) ADDRESSED.

## Premises
REOPENED at fc0b6df87: P1 input `{subject, target?, asker?}` with fallback, `RunRecord.subject` unread (`appDataRun.ts:51-76`). P2 question kind `'character'` only; audit kind `'character' | 'module'`, key `${kind}:${id}` (`:139-167`). P3 `moduleScopeOf` uses the caller's `LoadOptions`, refs only on `ok` (`appDataModules.ts:13-40`); `loadAdmitted` refuses private always (`appDataAdmit.ts:187-189`). P4 module miss `MODULE_SCOPE`, never asks; `loadOptions()` loop-free (`appDataClient.ts:182-184`, `271-293`). P5 presets readable unasked, `enabledModules` (`:296-311`, `546-553`). P6 duplicate allow-list, T3.6 (`assistantStore.ts:123-168`, `assistantManage.svelte.test.ts:160-176`). P7 Continue = `runSend` after removing the capped pair (`utilityConversation.svelte.ts:2292-2311`). P8 no-await stretch (`:1676-1698`). P9 `registerAppDataRun` callers: 4 test sites, none production (grep `src`, COMPLETE).
INHERITED (rev 1, Gate 1 confirmed): full screen -1 (`hybridEntry.ts`); abort withdraws `alertConfirm`; plain `ask`; interceptor suppression; read-only = pure tools; open-JSON record in `.rtb`; `keepAlive.wait`.

## Open items
- MC IDs 14364..14369 are proposals; no open product question.

## Gate 1 delta (round 2) amendments, binding on the coder (report %TEMP%\irise3\g1b-result.md)
- G1B-1 (substantive): the run record LATCHES revocation. The first time `allowed()` is false or throws, the run stays refused (`UNAVAILABLE`) for the rest of the run and `once`/`privateOnce` are cleared. T-REV1 gets an off-then-on row: Bob granted before the off, and a private card confirmed before the off, are refused or re-asked after the on; new mutant N23 "no latch / grants kept" must fail it. Also pass `stillWanted: allowed` to `alertConfirm` so a queued prompt is never shown after revocation.
- G1B-2: private ask wording must hold for target and non-target cards, e.g. "read this character's content, attached modules and chat" (final per ui-copy; keep the keep-in-conversation/memory warning). Translator brief uses the final English.
- G1B-3: add `duplicateSkipsReadsAppData` (en key plus 7 locales) to the duplicate dialog's "does not get" list and a UI test row; ManagerDuplicateDialog.svelte joins the file list.
- G1B-4: `src/ts/process/mcp/folder/tests/folderGrants.test.ts` builds an `AssistantView` literal; add `readsAppData` there (view member is required).
- G1B-5: N12 is equivalent with the existing cold fixture; give T-ASK1 cold a diagnostic reader returning a copy with another chaId, or drop N12 naming `readColdCharacterCopy`'s chaId mismatch guard.
- G1B-6: T-MPRV adds a row: a module NOT attached to the private target still answers `MODULE_PRIVATE` before the confirm and `MODULE_SCOPE` after it (no oracle on the card's module list).
- G1B-7: the MC-14364 entry in `Agents/mc/irise3.md` records the maintainer's AskUserQuestion answer "Ask per card" (2026-12-21), not a session design.
