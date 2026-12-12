STATUS: PLAN READY

# #1809 plan, revision 2 (after Gate 1 round 1 [REJECT]): eager graph hygiene 6 (C15 ChatShell + C7 send pipeline now; C8 later)

Designer revision of Agents/stages/1809/PLAN.md (round 0) against C:/Users/yor42/AppData/Local/Temp/risu-b715/1809/gate1.md. Base addf9e414, worktree C:/Projects/RisuAI/.claude/worktrees/1809. Unchanged parts of round 0 are kept; changed parts are marked (r2).

## Summary
- Stage A: ChatShell.svelte and the send pipeline (index.svelte.ts, hypav3 and the subtree only it reaches) leave the eager graph: 1118 -> 1073 files, lodash/shuffle leaves (measured in round 0, re-run by Gate 1).
- Mechanism: one memo-on-success chunk loader with a synchronous peek and (r2) a once-per-failed-attempt reporter. The warm path stays synchronous.
- (r2) Composer Send during a cold load: no Stop shows (the preload holds only a 'work' registration). After the load, sendMain re-runs the admission check before the take, so a second press is refused there. Only a delete of the chat aborts the preload.
- (r2) command.ts: `/multisend` and the text custom command load before their `generates` read, and before `resolve()` for the text custom. The read then stays synchronous with the first push.
- (r2) ChatShell failure (MC-11182): the classic screen shows after one alert. The failure is forgotten when the shown chat changes or eligibility drops, so the next chat open retries the load. The sidebar arrow shows while the shell chunk loads.
- Stage B (C8) waits for #1808 (MC-11180). No Lua or I-8 file is edited. There is no idle prefetch (MC-11181).
- No persisted format, storage, dirty-tracking or migration change. MC-175/223/350/774 are unaffected. No open product question.

## Requirements and scope
- R1: `src/main.ts` stops statically reaching `ts/process/index.svelte.ts`, `ts/process/memory/hypav3.ts` and its subtree (45 files, scratch design-stageA-leaving.txt), and `lib/ChatShell/ChatShell.svelte` (+ LongChatHint and the ts/chatShell leaves only it reaches).
- R2: once the chunk is loaded, every send behaviour is unchanged. That covers streaming, abort, retries, provider choice, Lua edit and trigger hooks, logging, the native path, regenerate/continue, multisend, previewRunner, slash commands and the v3 host sendChat. Stage A moves no code.
- R3: a chunk that fails to load never loses typed text, and each entry has a defined result (table below). The next attempt re-runs `import()` (MC-11181).
- R4 (r2, MC-11182): a failed ChatShell chunk shows one alert and then the classic DefaultChatScreen. The next chat open (another chat, or leaving the chat and opening it again) retries.
- Out of scope (unchanged from round 0):
  - cbs.ts (registerCBS is synchronous) and triggers.ts (stays eager in both stages).
  - The Lua files named in MC-11180, and the I-8 files (shadow.ts, vectorPersist.ts, dense.ts).
  - devToolActions.ts (already lazy).
  - The already-dynamic bootstrap.ts and fastForward imports.

## Approach and stages
Stage A, in order (each step leaves `pnpm check` green):
1. `src/ts/chunkLoader.ts` (new leaf, type imports only): `createChunkLoader<M>(thunk)` returns `{ load(report?), peek() }`.
   - Concurrent callers share one in-flight attempt.
   - On success the module is kept: `peek` returns it, and `load` never calls the thunk again.
   - On rejection the attempt is cleared, so the next `load` starts a new attempt.
   - (r2) A thunk that throws synchronously counts as a rejected attempt.
   - (r2) `report`, when a caller passes one, runs at most once per failed attempt, however many callers wait on it. The attempt carries a reported flag; the first waiting caller that passed a report runs it. Callers without a report never report.
2. `src/ts/process/sendChunk.ts` (new leaf): `type SendModule = typeof import('./index.svelte')` (a type query, so no kit edge), plus `loadSendModule(report?)` and `peekSendModule()`. Stage B adds the request loader here.
3. Convert the six eager importers of index.svelte with `peekSendModule() ?? await loadSendModule(...)`, so the warm path adds no await. Remaining type imports become `import type {...}`: under verbatimModuleSyntax, `import { type X }` is a kit edge (Gate 1 confirmed eagerGraphKit.ts:9).
   - composerActions.svelte.ts:5, `sendMain` (r2):
     - The preload sits right after `beginWork` (:298-302) and before the refusal block (:304-327). It runs only when `peekSendModule()` is null. On rejection it calls `loadSendModule(alertError)`, then `workHandle.end()` and returns.
     - After a successful cold load, in one synchronous run:
       - If `controller.signal.aborted` (a delete of the chat stopped the registration through `stopTake`, :983-991), end the work and return.
       - Re-run the admission check `starterRefusalIn(chatKeyOf(char, startChat))` (the one at :285). If it refuses, end the work and return silently, as :285-287 does.
       - Then the existing refusal block and the take (:333), unchanged.
     - The re-check is needed because nothing held during the preload counts for admission. `starterRefusalIn` reads activeUnits, native replies and composer windows (sendAdmission.ts:36-59). `beginWork` only pushes a 'work' registration (chatOrigin.ts:807-837). activeUnits are taken only inside sendChat (index.svelte.ts:427, :647, :784). Without the re-check, a second press during the load would also reach the take.
     - `sendChatMain` (:915) loads inside its existing try (:924-935) with no report, so a rejection takes the existing alert with the reply label, the error sound and `completed=false`. Continue and regenerate open their window before it (:650, :870), so a second press is refused at their own admission (:285 for continue, enterTree :701).
   - command.ts:5 (r2):
     - `multisend` (case :503-545): before the `generates` read (:517-518), and only when `peekSendModule()` is null and the generation condition (the same expression as :518) holds at that moment, await `loadSendModule()`. A rejection throws before anything is pushed. Then return `''` if `ctx.signal?.aborted`, which is what the loop's own abort check (:520-522) returns. Then make the one authoritative `generates` read and start the loop, unchanged.
     - The :510-516 comment ("nothing runs between the read and the push") holds again, because the only new await precedes the read. If the condition held only before the load (for example the composer opened a window meanwhile), the authoritative read is false and the segments are posted without replies, exactly as base does for that state.
     - When the condition is false and the module is cold, nothing loads, so a non-generating multisend never fails on the chunk.
     - `runTextCustom` (:665-696): the same pattern after the trigger question (:666-677) and before `subject.resolve()` (:679). After the load, `return false` if aborted (runCommand's convention, :274-276). Then `resolve()`, the `generates` read (:685), the push (:686) and the send (:692), unchanged and synchronous with each other up to the send.
     - command.ts has exactly these two `sendChat` uses (grep: :540, :692).
   - files/multisend.ts:1: load at the start of `sendPofileEntries` (:48), before `subject.resolve()` (:56). Each entry already re-checks the abort and admission before its push (:68), so nothing else changes.
   - previewRunner.ts:8 (r2): load inside the existing try (:132), before `sendChat` (:133). Then `return` if `cancelled` (the Cancel of the wait notice, :123-130, already closed the notice and aborted the controller).
   - plugins/apiV3/v3.svelte.ts:53: load right after the permission check (:2095-2098), so every later check, the cold re-check (:2125) and beginWork run after it. The single use is `processSendChat` (:2152). The plugin's load place in boot is unchanged (MC-4711). INHERITED, Gate 1 checked these lines.
   - chatShell/flipBlocker.ts:3: read `activeUnits.active` from '../process/activeUnits' (the same store as `doingChat`, index.svelte.ts:154).
4. ChatShell (C15), `src/lib/ChatScreens/chatShellChunk.ts`: `peekChatShell()` and `loadChatShell()`, the latter calling `loader.load(alertError)` (r2: one alert per failed attempt).
   - ChatScreen.svelte: drop the static import (:8). State:
     - `Shell = $state(peekChatShell())`
     - `shellFailed = $state(false)`
     - `shellLoading` (plain per-instance flag)
   - Load effect: when `shellEligible() && Shell === null && !shellFailed && !shellLoading`, set `shellLoading` and call `loadChatShell()`. On success set `Shell`; on rejection set `shellFailed = true`. In both cases clear `shellLoading`.
   - (r2) Retry rule (MC-11182). ChatScreen stays mounted for the session (App.svelte:344-348; only `remountEpoch` remounts it), so a per-instance failure must be forgotten:
     - Derive `openKey` = `shellEligible() ? selIdState.selId + ':' + chatPage of the selected character : null`.
     - A second effect clears `shellFailed` whenever `openKey` differs from the last value it saw.
     - Going Home (eligibility false), then reopening any chat, or switching directly to another chat, therefore retries. With no change, the classic screen stays and no load runs (no retry loop).
     - A change while a load is in flight starts nothing new (`shellLoading`).
   - `showShell = $derived(shellEligible() && !shellFailed)` replaces `shellEligible()` at :101. Render `{#if showShell}{#if Shell}<Shell .../>{/if}{:else}<DefaultChatScreen .../>{/if}`.
   - (r2) The sidebar arrow condition (:91) becomes "the shell is not rendered": `!(showShell && Shell !== null)`. So the arrow shows for the classic screen, after a failure and while the chunk loads. A slow or hanging load then never leaves a phone without navigation. Once loaded, the arrow and the shell swap in one flush.
   - Once loaded, toggling the shell renders in the same flush as base (the ChatShell.themeGate same-flush row).

## Send entries on a rejected or pending chunk (r2 rows marked)
| entry | result |
|---|---|
| Composer Send, plain, custom text, slash line (`sendMain`) | Rejected: one alertError per failed attempt (a double press alerts once), nothing taken, draft/files/translation and the chat unchanged, work registration ended. Retry = press again. |
| (r2) Composer Send while pending | Send stays Send and no Stop shows: `isComposerBusyIn` (composerActions:179-181) is false, because no reply/preview registration and no window exist. Stop-all does not reach it: `abortChat` (:993-1008) targets windows and reply/preview registrations, and the sidebar and Home stop rows show only for `isGeneratingIn`. A second press waits on the same attempt and is refused by the post-load re-check: one send. A delete of the chat or character (characters.ts stopWorkIn calls) aborts it: no take, no message, no alert. A chat switch does not stop it: the send lands in the chat where Send was pressed, with that chat's draft, as a base send does after a switch right after its take. Text typed in that chat during the load is included. A regenerate or Continue started in the same chat during the load opens its window first, and the Send is then refused silently with its draft intact. On base the Send would have won; both orders are lossless. |
| Slash line run by the composer | The module is already loaded by the preload (memo hit). U1 from round 0 stands: writing commands call `noteWrite` (command.ts:284-286, :302; commandRegistry.ts:149-174), and `textToPutBack` returns `setInputText ?? ''` once `wrote` (composerActions:138-140). |
| Continue, regenerate, reroll, stepFrom, auto mode (`sendChatMain`) | Existing catch (:931-935): alertError with the reply label, error sound, `completed=false`. Regenerate has already cut the old reply to a sibling (:876-878), as any failed generation does (finding 5, see dispositions). |
| (r2) Trigger `command` / `v2Command` effects (triggers.ts:1585, :2095) | A cold `/multisend` or text custom that would generate throws the import error before its push. runTrigger has only a try/finally (triggers.ts:1118-1128). The manual button/form path (messageActions.svelte.ts:178-202, try/finally) lets it escape the click handler, and the page `unhandledrejection` handler alerts once (bootstrap.ts:722-727, installed at :450). Effects that ran before it in the same trigger stay, as with any throwing effect today. The other trigger callers are warm or carry no command: input, output and request triggers run inside sendChat (sendCharacterMessage.ts:42, index.svelte.ts, request.ts:353/:372); display triggers have no origin, so `commandContext` returns null (triggers.ts:1234-1237; scripts.ts:456-460); `/trigger` (command.ts:575-598) runs inside a composer line that already loaded; no Lua host calls processMultiCommand (grep: triggers.ts only). |
| multisend `.po` job | Throws before the first entry; `sendPofile`'s finally ends the registration (:32-41). |
| previewRunner (hotkey, DevTool) | Rejected: the catch closes the notice and rethrows (:154-157), and the global handler alerts. (r2) Cancelled during the load: returns without calling sendChat. |
| v3 host `sendChat` | Rejects to the plugin before any push or beginWork. No host alert. |
| ChatShell chunk | Rejected: one alert, then the classic screen until the next chat open (R4). Pending: empty shell slot with the sidebar arrow. |

No new copy: alertError carries the error.

## Expected files
- new source: src/ts/chunkLoader.ts, src/ts/process/sendChunk.ts, src/lib/ChatScreens/chatShellChunk.ts
- edited source: ChatScreen.svelte, chatShell/flipBlocker.ts, process/composerActions.svelte.ts, process/command.ts, process/files/multisend.ts, process/previewRunner.ts, plugins/apiV3/v3.svelte.ts
- new tests: process/sendEagerGraph.test.ts, chunkLoader.test.ts, process/sendChunk.laziness.svelte.test.ts, process/composerActions.firstSend.svelte.test.ts, (r2) process/command.firstLoad.svelte.test.ts, (r2) process/previewRunner.firstLoad.test.ts, ChatScreens/ChatScreen.shellChunk.svelte.test.ts, ChatScreens/ChatScreen.shellChunkFailure.svelte.test.ts
- updated tests: chatShell/flipBlocker.test.ts, plus timing-only fixes in the at-risk list
- not touched: Lua files, triggers.ts, scripts.ts, cbs.ts, I-8 files, en.ts and locales

## Invariants and compatibility
- I1: once `peekSendModule()` is non-null, no site adds an await (the `??` pattern). The cold path differs only by the awaited import and the re-checks that follow it.
- I2 (r2): in sendMain, from the post-load abort and admission re-check through the refusal block to the take, everything runs synchronously, so admission is decided in the same run as the take, as on base.
- I3: memo on success only; a rejection is never cached by our code; a synchronous thunk throw is a rejection.
- I3b (r2): a failed attempt is reported at most once, whatever the number of reporting callers.
- I4: cbs.ts, triggers.ts, activeUnits.ts and the I-8 files stay eager with unchanged timing.
- I5: no stored format, dirty-tracking or migration change; no critical contract changes, so there is no opus-reviewer trigger.
- I6: the plugin load place is unchanged (MC-4711).
- I7: no idle prefetch (MC-11181).
- I8 (r2): in command.ts, the `generates` read stays synchronous with the first push (the new await precedes it), and `resolve()` in runTextCustom follows the await.
- I9 (r2): a ChatShell failure is remembered only for the current chat open (R4).

## Acceptance scenarios
- A1: the eager graph lacks index.svelte.ts, hypav3.ts and ChatShell.svelte, and keeps cbs.ts and triggers.ts.
- A2: importing the eager send importers does not evaluate index.svelte; the first load does.
- A3 (r2): first send with a delayed chunk. While pending the draft is not taken and `isComposerBusyIn` is false. A second press waits too. On resolve exactly one user message lands and sendChat is called once.
- A4: first send with a rejected chunk: one alert (also for a double press), draft intact, chat unchanged, no registration left. The next send re-imports and appends once.
- A5 (r2): a delete of the chat during the pending load (stopWorkIn on its key): no take, no message, no alert, draft intact. (Stop is not offered during the load; see the table.)
- A5b (r2): a chat switch during the pending load: the message lands in the pressed chat, and the shown chat's draft is untouched.
- A6: Continue with a rejected chunk: reply-label alert, error sound, `completed=false`.
- A7: warm path: the take is synchronous with the call.
- A8 (r2): ChatShell first open renders after the load, with the arrow shown while pending. Failure: one alert, then the classic screen. With no chat change there is no further load. After Home and reopen, or a switch to another chat, the load runs again and a success shows the shell. A later toggle renders in the same flush.
- A9: flipBlocker refuses with `generating` while a unit is held.
- A10 (r2): a cold trigger `/multisend a` that would generate: if a composer window opens in its chat during the load, 'a' is posted and no reply is generated. If the load rejects, nothing is posted. If the line is aborted during the load, nothing is posted. A cold non-generating multisend posts without loading.
- A11 (r2): previewRunner cancelled during the load: no sendChat call.
- A12 (device, owed): D1-D5 below.

## Required tests
| id | scenario | class | pre-fix base addf9e414 and expected failure | fixture |
|---|---|---|---|---|
| T1 sendEagerGraph.test.ts | A1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | fails at `not.toContain('ts/process/index.svelte.ts')` (main > hotkey > previewRunner > index.svelte, measured) | as round 0 (studioEagerGraph sibling style; reached/not-reached lists unchanged) |
| T2 chunkLoader.test.ts | I3, I3b | compatibility guard (new module; on base an import failure, which does not qualify) | n/a | injected thunks: (a) shared in-flight; (b) rejection to both waiters, peek null, the next load re-calls; (c) memo after success; (d, r2) a thunk throwing synchronously gives a rejected load and the next load re-calls; (e, r2) two concurrent `load(report)` on one failing attempt: report once; the next failing attempt reports once more |
| T3 sendChunk.laziness.svelte.test.ts | A2 | regression reproducer, DESIGNED, NOT DEMONSTRATED | fails at `expect(evaluated).toBe(0)`: composerActions.svelte.ts:5 imports './index.svelte' statically | as round 0 |
| T4 composerActions.firstSend.svelte.test.ts | A3-A7, A5b | compatibility guard, DESIGNED (base has no load at send time; the './sendChunk' mock is a setup failure on base) | n/a | `vi.mock('./sendChunk')` with a deferred load, a fake module with a `sendChat` spy, real composerActions/composerDrafts/chatOrigin/sendAdmission. (a) delayed: draft typed, chat unchanged, spy 0, `isComposerBusyIn(target)` false; resolve: one user message, spy 1. (b) reject: alertError once, draft intact, no registration (`hasWorkIn` false), spy 0; then a second send loads, appends once. (c, r2) `stopWorkIn(target)` (the chat-delete call) while pending, then resolve: draft intact, no message, no alert, spy 0. (d) slash `/send hi` rejected: draft stays. (e) Continue rejected: alertError with `{reply}`, `playUiSound('error')`. (f) warm: draft empty right after the unawaited `send()`. (g, r2) two `send()` while pending, resolve: one message, spy 1, both registrations ended. (h, r2) two `send()` while pending, reject: alertError called once. (i, r2) send in chat A, switch the selection to chat B with its own draft, resolve: the message is in A, and B's draft and messages are unchanged |
| T5 flipBlocker.test.ts (update) | A9 | compatibility guard (passes before and after) | n/a | as round 0 |
| T6 ChatScreen.shellChunk.svelte.test.ts | A8 | (a) regression reproducer, DESIGNED, NOT DEMONSTRATED; (b), (d) compatibility guards | (a) fails at `expect(shellFactoryRuns).toBe(0)` after importing ChatScreen.svelte (static import at :8) | jsdom, harness from ChatScreen.shellBranch. (a) as round 0. (b) same-flush toggle after load. (d, r2) while the load is pending, the SideBarArrow stub is present and the shell stub absent; after resolve, the reverse in the same flush |
| T6c ChatScreen.shellChunkFailure.svelte.test.ts (r2) | A8, R4, I9 | compatibility guard (MC-11182 rule; no base equivalent) | n/a | mock './chatShellChunk' with a counting `loadChatShell` whose wrapper calls a spied alertError once per rejected attempt. (i) reject: alert once, DefaultChatScreen stub shown, load count 1. (ii) a flush with no chat change: load count stays 1, classic stays. (iii) `selIdState.selId = -1` (Home), flush, then back to the chat: load count 2. (iv) next attempt resolves: the shell stub shows. (v) from a failure, change `chatPage` directly with eligibility kept: load count increases. (vi) a remount also reloads |
| T7 previewRunner.firstLoad.test.ts (r2) | A11 | compatibility guard (no base equivalent) | n/a | mock './sendChunk' deferred; `runPreview(...)`, invoke the wait notice's cancel callback, resolve: the `sendChat` spy is not called and the promise resolves |
| T8 command.firstLoad.svelte.test.ts (r2) | A10, I8 | compatibility guard (no base equivalent) | n/a | real command.ts, generationOwnership, sendAdmission, chatOrigin; mock './sendChunk' deferred with a `sendChat` spy; harness from tests/commandMultisendClear. Call `processMultiCommand('/multisend a', { origin, source: 'trigger' })`. (a) while pending, `openComposerWindow(origin)`, then resolve: chat holds 'a', spy 0. (b) the same for a text custom command, a `slashCommands` entry built as the settings UI stores it (MC-329), with the window opened during the load: posted, spy 0. (c) reject: the call rejects with the error, nothing posted. (d) abort the line's controller while pending, resolve: nothing posted, spy 0. (e) window already open before the call, load rejecting: 'a' posted, load not called, no throw. (f) control: no window, resolve: 'a' posted, spy 1 |

At-risk existing tests (run them; fix only timing, by a settle after mount or a `beforeAll` preload of the chunk): the round-0 list stands (6 ChatScreen stub tests, 10 real-ChatShell tests, 17+ composer-send tests, converted entries' tests). Add for r2: tests that assert the classic arrow (ChatScreen.arrow), because the arrow now also shows while loading.

## Mutants to kill
| mutant | test that must fail |
|---|---|
| M1 composerActions keeps the static index.svelte import | T1, T3 |
| M2 previewRunner keeps `import { type PreviewResult }` | T1 |
| M3 flipBlocker reads doingChat from index.svelte | T1 |
| M4 ChatScreen keeps the static ChatShell import | T1, T6a |
| M5 loader caches the rejected attempt | T2b, T4b |
| M6 loader does not share the in-flight attempt | T2a |
| M7 preload after the take, or only in sendChatMain | T4b |
| M8 preload rejection not reported | T4b |
| M9 preload rejection leaves the work registered | T4b |
| M10 no aborted check after the preload | T4c |
| M11 sendChatMain load outside its try | T4e |
| M12 `??` peek dropped in sendMain | T4f |
| M13 scripts.ts triggers edge made dynamic | T1 |
| M14 ChatScreen always awaits | T6b, ChatShell.themeGate same-flush row |
| M15 flipBlocker reads a fresh writable | T5 |
| M16 (r2) no post-load admission re-check | T4g |
| M17 (r2) report per caller instead of per attempt | T2e, T4h |
| M18 (r2) sync-throwing thunk not wrapped | T2d |
| M19 (r2) `shellFailed` never reset | T6c(iii), T6c(v) |
| M20 (r2) `shellFailed` reset on every effect run (retry loop) | T6c(ii) |
| M21 (r2) arrow condition kept as `!shellEligible()` | T6d |
| M22 (r2) multisend reuses the pre-load generation value | T8a |
| M23 (r2) runTextCustom loads after the `generates` read | T8b |
| M24 (r2) no aborted check after the multisend load | T8d |
| M25 (r2) command.ts loads unconditionally | T8e |
| M26 (r2) previewRunner without the `cancelled` check after the load | T7 |

## Risks and trade-offs
- The first send, first chat open and first preview pay a chunk parse (MC-11181, MC-7895 soft). A boot that restores into a chat loads the ChatShell chunk at boot.
- (r2) No busy feedback during a cold Send load (a few hundred ms): Send stays Send. Alternative considered: open a composer window around the preload so Stop shows. Rejected: the window is the take's own state, it would move the take's boundary (I2), and Gate 1's simpler path recommends the plain refusal. A slow network makes this longer; the D1 device row observes it.
- (r2) Cold race order differs from base in one lossless case: a regenerate or Continue pressed in the same chat during the Send's load wins, and the Send ends silently with its draft kept. On base the Send's synchronous take would have won.
- In-place retry may hit a cached failed chunk URL (App.svelte Welcome comment). The retry is still lossless: the same alert again, and a reload is the further recourse. Not testable off-device.
- A never-settling import: the composer send hangs until the chat is deleted; the ChatShell slot stays empty with the arrow (r2), so navigation stays possible. No timeout is added (none of the merged siblings has one).
- CSS order (U3) and the theme gate are as in round 0: chunk sheets load after the eager ones, and 'chat' is declared only after the shell mounts (Gate 1 finding 8: a soft cost; theme-pack effects are EDITORIAL per MC-3638).
- Stage A keeps request.ts eager; most bytes wait for Stage B.

## Stage B outline (C8; after #1808 merges; plan revised then)
Unchanged from round 0: the request loader in sendChunk.ts; convert v3:59, stableDiff.ts:4, suggestionRequest.ts:5 and translator.ts:17; dynamic `requestChatData` at the triggers.ts use sites (TODO(evidence)); the scriptings.ts:17 edge depends on #1808 (MC-11180); the T1 extension lists.

## Device rows owed (not run)
- D1: Note 9 cold start to Home, open a chat (ChatShell first load: the arrow shows, then the shell), first send with streaming. One message, no alert. Observe the pre-take delay.
- D2: abort mid-stream on the first reply.
- D3: first regenerate after a cold start.
- D4: colour-mode pack, cold chat open, screenshot against base.
- D5 (optional): hosted web hard reload, then first send.

## Finding dispositions: Gate 1 round 1 dispositions
| finding | disposition |
|---|---|
| 1 SUBSTANTIVE: the MC-11182 retry is not implemented; the alert fires per caller | ADDRESSED. Step 4 retry rule: `shellFailed` is cleared when the eligible chat identity (`openKey`) changes, so Home and reopen, or a direct switch, retries. Checked: ChatScreen stays mounted at App.svelte:344-348, and eligibility comes from selId and chatPage (shellSwitch.svelte.ts:24-31). The alert is once per failed attempt (loader reporter, I3b) plus the `shellLoading` guard. Tests T6c(i)-(vi) and T2e; mutants M19, M20, M17. |
| 2 SUBSTANTIVE: "Send shows Stop during the cold load" is false | ADDRESSED (premise corrected; A5 and the table re-derived; T4c is now delete-driven through `stopWorkIn`). REBUTTED in part: Gate 1's answer 2 ("a double click is refused ... starterRefusalIn returns 'writing' via activeUnits") is not what source shows. `starterRefusalIn` reads activeUnits, native replies and windows (sendAdmission.ts:36-59). `beginWork` pushes only a registration (chatOrigin.ts:807-837), and activeUnits are taken only inside sendChat (index.svelte.ts:427, :647, :784). So during the preload a second press passes :285, and with round 0's design it would reach a second take. Fixed by the post-load admission re-check (step 3, I2), T4g/T4h, M16. Reviewer: ACCEPTED or NOT ACCEPTED. |
| 3 SUBSTANTIVE: command.ts loads after the `generates` read; stale cites | ADDRESSED. The load precedes the read in multisend (:517-518) and precedes `resolve()`/`generates` in runTextCustom (:679, :685), with an aborted re-check (I8). Cites refreshed: multisend :503-545 (read :517-518, loop :519-543, send :540); runTextCustom :665-696. Other refreshed cites: previewRunner try :132, sendChat :133; regenerate cut :876-878; bootstrap handler :722-727. T8a-f; M22-M25. |
| 4 EDITORIAL: trigger and Lua command entries missing | ADDRESSED: table row added. Caller handling was traced to the manual button path and the global handler. Every other trigger caller is warm or carries no command, and no Lua host calls processMultiCommand. |
| 5 EDITORIAL: regenerate mutates before the load | DECLINED, reasoned. A preload before `enterTree` would need a new rule for a selection that changes during the load (which chat to regenerate), and no MC covers that. The post-failure state equals any failed generation today, the old reply kept as a sibling (:841-845). The network-failure cause is the same as an offline request. Revisit if the device rows show it. |
| 6 EDITORIAL: previewRunner cancel during the load | ADDRESSED: `cancelled` check after the load; T7, M26. |
| 7 EDITORIAL: the ticket names a first-send red-on-base reproducer | OPEN for the orchestrator (O5): the first-send no-loss tests cannot be red on base, because base has no load at send time. T1, T3 and T6a are the red reproducers of the ticket's defect (an eager graph). |
| 8 EDITORIAL: theme gate and blank pane while loading | ADDRESSED in part: the arrow shows while loading (T6d, M21). The theme-gate delay stays an accepted soft cost (MC-3638). |
| Answer 6: thunk that throws synchronously | ADDRESSED: T2d, M18. |
| Answer 7: add mutants for findings 1 and 3 | ADDRESSED: M19/M20 and M22/M23. |

## Premises
- P1 INHERITED FROM ROUND 0, confirmed by Gate 1 (executed edge walk): the six eager importers and the 1073-file cut.
- P2 REOPENED: admission during the preload. sendAdmission.ts:36-59; chatOrigin.ts:786-847, 965, 1145-1202; the activeUnits takers are in index.svelte.ts only (grep of non-test src/ts/process).
- P3 REOPENED: the sendMain order and the stop paths. composerActions.svelte.ts:264-354 (no admission re-check after :285 before the take), :179-189, :621-658, :691-715, :846-885, :915-954, :962-1008. stopWorkIn callers: characters.ts, stopDelete.svelte.ts:74, and the sidebar and Home rows (gated by `isGeneratingIn`).
- P4 REOPENED: command.ts :124-211 (no catch), :270-303, :503-545, :619-696; the only `sendChat` uses are :540 and :692.
- P5 REOPENED: the trigger paths. triggers.ts:1118-1128, 1234-1251, 1581-1588, 2091-2098; messageActions.svelte.ts:157-219; scripts.ts:450-471; sendCharacterMessage.ts:41-42; bootstrap.ts:450, 714-727.
- P6 REOPENED: ChatScreen.svelte (whole file), shellSwitch.svelte.ts:24-31, App.svelte:343-348.
- P7 REOPENED: previewRunner.ts:106-158; files/multisend.ts:32-80.
- P8 INHERITED FROM SIZING: no module-level side effects in the moving modules except ChatShell's CSS and surface declaration; vi.mock applies to dynamic import (U5, not executed).
- P9 PARTLY REOPENED: `isWriting` counts every registration kind, 'work' included (chatOrigin.ts:1009-1016), and src/ts/process/coldstorage.svelte.ts:863-867 refuses the cold-chat load retry while the chat is writing. Whether the eviction (a chat going cold) also checks it is INHERITED FROM GATE 1; the plan relies only on its conclusion that the cold check need not be repeated after the preload. Also INHERITED FROM GATE 1: v3.svelte.ts handler order (:2092-2152) and flipBlocker identity (index.svelte.ts:154).
- P10 INHERITED: MC-4711, MC-7895, MC-11180-11182 (Agents/mc/1809.md read).

## Open items
- O1 RESOLVED (MC-11182): classic screen after one alert; the next chat open retries (implemented by R4).
- O2: Stage B scriptings.ts:17 depends on #1808's diff (MC-11180).
- O3: implementation evidence owed: T1, T3 and T6a red on addf9e414 by assertion; the U3 `:global` CSS list.
- O4 RESOLVED: the orchestrator copies this file to Agents/stages/1809/PLAN.md.
- O5 (orchestrator, from finding 7): confirm the ticket accepts T1/T3/T6a as its red-on-base reproducers, with the first-send no-loss rows as guards.
- O6: Gate 1 round 2 may confirm that eviction honours `isWriting` (P9). If it does not, sendMain also re-runs `refuseColdSelectedChat()` in the post-load re-check, at no other cost.

Scratch artifacts (outside the repo, C:/Users/yor42/AppData/Local/Temp/risu-b715/1809/): this file plan-r2.md. Round-0 scratch is unchanged.
