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

## Stage B plan (C8: request.ts and the provider modules leave the eager graph)

Designer, round 0 of stage B. Base d66fd5e17 (stage A on origin/main 8b1d8c886, which includes #1808), worktree C:/Projects/RisuAI/.claude/worktrees/1809, clean. Read-only; scratch under C:/Users/yor42/AppData/Local/Temp/risu-b715/1809/. The orchestrator merges this into Agents/stages/1809/PLAN.md.

### Summary
- MEASURED (port of eagerGraphKit, b-graph.mjs): the eager graph has 1078 files and 223 package specifiers. Cutting the static edges into request.ts gives 1022 files and 217 specifiers: 56 files and 6 packages leave. Every C8 target leaves, and no other edge keeps any of them eager.
- Exactly 6 eager value edges must change, all into request.ts: v3.svelte.ts:59, translator.ts:17, scriptings.ts:17, triggers.ts:16, stableDiff.ts:4, suggestionRequest.ts:5. Nothing new appeared since sizing.
- Mechanism: the request loader in sendChunk.ts (`loadRequestModule`/`peekRequestModule`) plus one helper, `requestChatDataLazy`. On a warm module it calls `requestChatData` synchronously. When the load fails, it alerts once per failed attempt and resolves the request's own `fail` shape, so each Lua and trigger caller's existing failure branch handles it.
- translator, stableDiff, suggestionRequest and v3 use the plain `peek ?? await load` pattern, each with its own defined result.
- triggers.ts stays eager. scriptings.ts changes only its request import line and three call names (MC-11183).
- No module-level state in the leaving set is read before first use (scan below). There is no persisted, storage, dirty-tracking or migration change.
- Open product question O-B1 (suggestion bar: silent on a chunk failure, recommended). Everything else is settled by MC-11181 and the existing failure paths.

### Requirements and scope
- RB1: `src/main.ts` stops statically reaching ts/process/request/request.ts and the 55 other files listed in b-graph-out.txt. These include openAI/requests, anthropic, google, templates/chatTemplate (@huggingface/jinja), mcp/mcp, toolAudit, stdioSpec, usage/usageCapture, usageMeter, nativeReply/ownedStream, prompt.ts, stringlize.ts and utility/workspace/*. It also stops reaching the packages @aws-crypto/sha256-js, @huggingface/jinja, @noble/hashes/sha2.js, @smithy/protocol-http, @smithy/signature-v4 and ollama/dist/browser.mjs.
- RB2: once loaded, behaviour is unchanged. That covers streaming, abort, retries, provider selection, request logging (globalApi.svelte.ts `addFetchLog`, which stays eager), the native path (globalApi `fetchNative`, also eager; #1899 is Rust-side only, MC-11060), Lua callbacks, triggers, the translator, stableDiff, suggestions and v3 `runLLMModel`. No code moves.
- RB3 (MC-11181): a failed request-chunk load has a defined result at every entry and never loses typed text. The next use re-runs `import()`. There is no idle prefetch.
- Out of scope: triggers.ts leaving the graph, cbs.ts, and the Lua files other than scriptings.ts (luaTimeCap.ts, luaWasmGlobals.ts, luaScriptCount.ts, luaMonaco.ts, luaRuntime.ts; MC-11183), the I-8 files, and en.ts or the locales (no new copy).

### Approach and stages
One step on top of stage A. Each sub-step leaves `pnpm check` green.
1. sendChunk.ts (edit):
   - `export type RequestModule = typeof import('./request/request')` (a type query, so no edge).
   - `const requestLoader = createChunkLoader<RequestModule>(() => import('./request/request'))`.
   - `loadRequestModule(report?)` and `peekRequestModule()`, mirroring the send pair.
   - `export function createRequestCaller(loader: ChunkLoader<Pick<RequestModule,'requestChatData'>>, report: (error: unknown) => void)` returns a function with `requestChatData`'s parameters:
     - `peek()` non-null: return `loaded.requestChatData(...args)` in the same turn (not `async`; no added await).
     - Otherwise return `loader.load(report).then((m) => m.requestChatData(...args), (error) => ({ type: 'fail', result: asError(error).message }))`.
     - The mapping is the second argument of `then`, so a rejection or throw of `requestChatData` itself still propagates unchanged.
   - `export const requestChatDataLazy = createRequestCaller(requestLoader, (error) => alertError(asError(error)))`, with `import { alertError } from '../alert'` (alert.ts is already eager: main > database.svelte > alert). The factory is the injectable seam for T10.
   - Types: `import type { requestDataResponse } from './request/request'` where needed.
2. scriptings.ts (MC-11183, the only Lua file touched):
   - `import { requestChatData, type StreamResponseChunk } from "./request/request"` becomes `import type { StreamResponseChunk } from "./request/request"` plus `import { requestChatDataLazy } from "./sendChunk"`.
   - The three calls in the async callbacks `LLMMain`, `simpleLLM` and the axLLM callback (currently :906, :953, :1289) call `requestChatDataLazy` with the same arguments. Nothing else changes.
   - The inline `type` must not stay: under verbatimModuleSyntax `import { type X }` keeps a side-effect import (kit regex: eagerGraphKit.ts:9).
3. triggers.ts: import line :16 becomes `import { requestChatDataLazy } from "./sendChunk"`. The `runLLM`/`runAxLLM` (:1692) and `v2RunLLM` (:2158) calls are renamed. The display and request modes never reach them (displayAllowList and requestAllowList at :1031-1044 exclude them; filter at :1510-1515).
4. translator.ts, in `translateLLM` right before the request (:697), after the cache and module checks:
   - `let request: RequestModule; try { request = peekRequestModule() ?? await loadRequestModule((e) => alertError(asError(e))) } catch { return TRANSLATE_STOPPED }`
   - then `request.requestChatData(...)`, unchanged.
   - Why STOPPED and not the `fail` branch: the fail branch returns `text`, and `runTranslatorUntracked` then pushes text-to-text into the session cache (:150-159), so the same text would never retry (violates MC-11181). STOPPED returns the text untranslated with nothing cached (:132-135, :187-188, :414-415), which is the existing module-load-failure path.
   - Drop the static import (:17).
5. stableDiff.ts, in `stableDiff()` before the request (:75):
   - `try { ({ requestChatData } = peekRequestModule() ?? await loadRequestModule()) } catch (error) { if(!signal?.aborted) alertError(asError(error)); return false }`
   - This keeps "a stopped step raises no alert" (:86-89). It is only reached inside a send, so it is warm in practice.
6. suggestionRequest.ts: `request()` becomes:
   - `peekRequestModule()` non-null: call in the same turn (keeps the doc's "no await added").
   - Otherwise `loadRequestModule().then((m) => signal?.aborted || !isCurrent() ? null : m.requestChatData(...))`, the same stale and abort rule the module wait applies.
   - A rejection propagates to Suggestion.svelte's existing `.catch`, which logs unless the request was aborted (:138-141) and clears `progress` (:142-147). No report is passed (O-B1).
   - `type requestDataResponse` moves to `import type`.
7. v3.svelte.ts: extend the sendChunk import (:53) and drop :59. In `runLLMModel` (:2058) the first statement is `const { requestChatDataMain } = peekRequestModule() ?? await loadRequestModule()`. A rejection goes to the plugin with no host alert, the same as stage A's v3 `sendChat` row.

### Entries on a rejected or pending request chunk
| entry | result |
|---|---|
| Lua `LLM`/`LLMMain`, `simpleLLM`, `axLLM` | One alertError per failed attempt. The callback returns its existing fail shape (`success:false`, `result:'Error: '+message`) to the script, as for a provider failure. No request was sent, so nothing is duplicated. The next call retries. A pending load is an await, which never counts against the Lua cap (luaTimeCap.ts:8-12). |
| Trigger `runLLM`/`runAxLLM` | One alert per attempt. The variable gets `'Error: '+message` (:1700-1702); later effects run as after a provider failure. |
| Trigger `v2RunLLM` | One alert per attempt. The variable gets `'null'` (:2169-2170), after the existing `refreshSubject()` check. |
| Translator (display, HTML, composer input, `translateWholeText`) | One alert per attempt, however many renders wait on it. The text comes back untranslated, with no LLM cache or session cache write, so the next translate retries. Composer input translation writes the untranslated source into the other field, exactly as it does today for a module-load stop. The typed field is untouched. |
| stableDiff (send image step) | Alert (none if aborted). Returns false, the same as a provider failure. |
| Suggestion bar | O-B1: silent. The rejection is logged by the existing catch, the bar stops its progress, and the next request retries. |
| v3 `runLLMModel` | Rejects to the plugin. No host alert. |
| Any chunk failure in a production build | Also the page-level notice: main.ts:25 `installPreloadErrorAlert`, once per page. Vite 8.3.5 `__vitePreload` runs `baseModule().catch(handlePreloadError)`, which dispatches `vite:preloadError` (node_modules/vite/dist/node/chunks/node.js). Inherited from #1808 and unchanged. |

The composer send path needs no new row. index.svelte.ts imports request.ts statically, so a loaded send chunk has request.ts evaluated. Request loads inside a send resolve from the module map, and a send-chunk failure is stage A's row.

### Module-level side effects in the leaving set (item 3)
Method: a column-0 statement scan of the 56 files (b-toplevel.mjs, output b-toplevel.txt), plus a grep for `let`/`const`/calls at the top level of request.ts, anthropic.ts, openAI/requests.ts, prompt.ts, openrouter.ts, the usage files and wholeCharacterStream.ts.
- No listener, timer start, store subscription, global assignment or registry registration at module level.
- request.ts, the usage files (usageCapture, usageMeter, usageParse, usagePurpose, streamUsageHosts) and the provider files have no module state. The only top-level binding in openAI/requests.ts is `__testOpenAIChatStream` at :1019.
- Lazily filled state: mcp.ts:790 `localforage.createInstance`, toolAudit.ts:97-384 (launchId, pending, timer variable), stdioApproval.ts:33-41 and toolGrants.ts:47-51 (`statePromise` loaded on first use), vertexToken.ts:41-46 token cache, ownedStream.ts:13 `ownedProbes`, and toolAllowance.svelte.ts:20-23. Each is read only through functions of modules in the leaving set.
- No eager file imports any of them, so none is read before first use. The 6 boundary edges are the only edges from eager files into the leaving set.
- Readers outside the eager graph load them themselves: ModuleSettings/StudioModuleList/PlaygroundMCP import mcp.ts, and bootstrap.ts:899/:913 dynamic-imports usageMeter/usageCapture.
- One module instance is shared: Vite dedupes request.ts and ownedStream.ts between the send chunk (index.svelte imports `endOwnedRead`) and the request chunk.
- Verdict: safe to defer; no split is needed.

### Expected files
- Edited source: src/ts/process/sendChunk.ts, src/ts/process/scriptings.ts, src/ts/process/triggers.ts, src/ts/translator/translator.ts, src/ts/process/stableDiff.ts, src/ts/process/suggestionRequest.ts, src/ts/plugins/apiV3/v3.svelte.ts
- New tests:
  - src/ts/process/requestChunk.laziness.svelte.test.ts (T9)
  - src/ts/process/sendChunk.request.test.ts (T10)
  - src/ts/process/scriptings.requestChunk.test.ts (T11)
  - src/ts/process/triggers.requestChunk.svelte.test.ts (T12)
  - src/ts/translator/tests/translatorRequestChunk.test.ts (T13)
  - src/ts/process/tests/stableDiffRequestChunk.test.ts (T14)
  - src/ts/plugins/apiV3/v3.runLLMModelChunk.svelte.test.ts (T16)
- Edited tests: src/ts/process/sendEagerGraph.test.ts (T1), src/ts/process/tests/suggestionRequest.test.ts (T15 rows plus a `beforeAll` preload so its G row "no-stubs-adds-no-await" at :187 stays same-turn)
- At-risk tests (run all; edit only for timing, by a `beforeAll(() => loadRequestModule())` preload or an await after the trigger):
  - src/lib/ChatScreens/Chat.partialEditModuleWait.svelte.test.ts
  - src/lib/ChatScreens/Chat.translationEditModuleWait.svelte.test.ts
  - src/lib/ChatScreens/ChatBody.translatorModuleWait.svelte.test.ts
  - src/lib/ChatScreens/chatRowInertKeys.test.ts (reads translator.ts source)
  - src/lib/Playground/fieldNames.svelte.test.ts
  - src/lib/Utility/UtilityScreen.slash.svelte.test.ts
  - src/ts/iris/tests/irisScriptSession.svelte.test.ts
  - src/ts/process/request/secretRefText.test.ts
  - src/ts/process/scriptings.accessIds.test.ts, scriptings.engineCache.test.ts, scriptings.test.ts, scriptings.timeCap.test.ts, scriptings.untrustedFetch.test.ts
  - src/ts/process/serviceKeyErrors.test.ts, src/ts/process/stableDiff.test.ts
  - src/ts/process/tests/: botPatternsLua.test.ts, connectionsNonChat.test.ts, inFlightWork.units.test.ts, luaInlayReads.svelte.test.ts, scriptings.chatReaders.test.ts, scriptings.luaMeasure.test.ts, scriptings.luaMemory.test.ts, scriptingsSetFullChat.test.ts, scriptPassAbandon.test.ts, scriptRunAbandon.test.ts, stableDiffStop.test.ts, stableDiffVaultKey.test.ts, requestOriginLua.svelte.test.ts, requestOrigin.svelte.test.ts, requestOriginTools.svelte.test.ts, toolLoopNested.svelte.test.ts, deleteDuringTriggerRun.svelte.test.ts
  - src/ts/translator/tests/translateWholeText.test.ts, src/ts/translator/tests/translatorModuleWait.test.ts
  - src/ts/process/triggerOriginWrites.svelte.test.ts, src/ts/plugins/apiV3/v3.hostCap.svelte.test.ts, src/ts/usage/usageCallSites.test.ts
  - stage A tests that mock './sendChunk' without the new exports, run only: command.firstLoad.svelte.test.ts, composerActions.firstSend.svelte.test.ts, previewRunner.firstLoad.test.ts, sendChunk.laziness.svelte.test.ts
  - src/ts/process/luaEagerGraph.test.ts (run)
- Source of the list: b-atrisk.txt (28 files that mock request/request and touch a converted site), plus files that drive the real sites (grep LLMMain/simpleLLM/runLLM/runLLMModel/requestSuggestionData), plus the sendChunk mockers. 284 test files mention request/request (b-reqmock.txt). The rest mock it for subjects that do not reach a converted site: PARTIAL by design, and CI covers them.
- Not touched: luaTimeCap.ts, luaWasmGlobals.ts, luaScriptCount.ts, luaMonaco.ts, luaRuntime.ts, request.ts and every module in the leaving set, index.svelte.ts, cbs.ts, en.ts and the locales.

### Invariants and compatibility
- IB1: once `peekRequestModule()` is non-null, no converted site adds an await. The helper returns the module's own promise in the same turn.
- IB2: only the load failure is mapped. `requestChatData` results, rejections and abort behaviour pass through unchanged.
- IB3: one alert per failed attempt across all reporting callers (loader report, chunkLoader I3b). v3 and the suggestion bar never report.
- IB4: a failed attempt is forgotten. The translator caches nothing on a load failure, so every entry retries on next use.
- IB5: triggers.ts, scriptings.ts, translator.ts, stableDiff.ts, suggestionRequest.ts and v3.svelte.ts stay eager. Only their request edge changes.
- IB6: Lua: one import line and three call names in scriptings.ts (MC-11183). The time cap and engine lifecycle are untouched.
- IB7: no stored format, dirty-tracking, migration or security-enforcement change. The MCP approval and audit modules move unedited, so there is no opus-reviewer trigger. The plugin load place is unchanged (MC-4711). MC-175/223/350/774 are unaffected.

### Acceptance scenarios
- AB1: the eager graph lacks request.ts and the C8 list and the 6 packages. It keeps triggers.ts, scriptings.ts, translator.ts, stableDiff.ts, suggestionRequest.ts, v3.svelte.ts and sendChunk.ts.
- AB2: importing the 6 converted importers does not evaluate request.ts. The first `loadRequestModule()` does, once.
- AB3: helper. Warm: same-turn call with the same arguments. Cold reject: `fail` with the message, one report for concurrent callers, the next call retries. A rejection of `requestChatData` itself propagates.
- AB4: a Lua script whose callback hits a rejected load sees `success=false` with 'Error: '+message, and one alert. After a successful retry it sees the reply.
- AB5: triggers: `runLLM` writes 'Error: '+message and `v2RunLLM` writes 'null', with one alert.
- AB6: translator: untranslated text, one alert for two concurrent HTML translations, and no cache write. The next `translate` of the same text loads again.
- AB7: stableDiff: alert and false; aborted during the load: false and no alert.
- AB8: suggestion: a cold load with the run stale or aborted makes no request. Warm stays same-turn.
- AB9: v3 `runLLMModel` rejects with no alertError. A retry succeeds.
- AB10 (device, owed): D6-D10.

### Required tests
| id | scenario | class | pre-fix base d66fd5e17 and expected failure | fixture |
|---|---|---|---|---|
| T1 sendEagerGraph.test.ts (extend) | AB1 | regression reproducer, DESIGNED, NOT DEMONSTRATED | fails at `not.toContain('ts/process/request/request.ts')`. Port evidence: base walk reaches it via main > database.svelte > model/modellist > plugins/apiV3/v3.svelte > request.ts | add to the heavy list: request.ts, openAI/requests.ts, anthropic.ts, google.ts, templates/chatTemplate.ts, mcp/mcp.ts, mcp/toolAudit.ts, mcp/stdioSpec.ts, usage/usageCapture.ts, usage/usageMeter.ts, nativeReply/ownedStream.ts. Packages do not contain the 6 specifiers. Add toContain for scriptings.ts, translator.ts, stableDiff.ts, suggestionRequest.ts, plugins/apiV3/v3.svelte.ts |
| T9 requestChunk.laziness.svelte.test.ts | AB2 | regression reproducer, DESIGNED, NOT DEMONSTRATED | fails at `expect(evaluated.count).toBe(0)`: translator.ts:17 (and the five others) import request.ts statically | T3 style: `vi.mock('./request/request', counting factory)`. Import ../translator/translator, ./triggers, ./scriptings, ./stableDiff, ./suggestionRequest and ../plugins/apiV3/v3.svelte, with the mock set of scriptings.test.ts for engine-side imports. If v3 cannot be imported in this environment, drop it from T9 (T1 covers its edge) and say so. Second row: `loadRequestModule()` evaluates once, then peek returns it |
| T10 sendChunk.request.test.ts | AB3, IB1-IB3 | compatibility guard (new seam; on base an import failure, which does not qualify) | n/a | `createRequestCaller(createChunkLoader(thunk), reportSpy)`. (a) warm: the spy has been called before any await, with (arg, model, signal), and the result is passed through. (b) two concurrent calls on one rejecting attempt: both resolve `{type:'fail', result: message}`, reportSpy once, the module spy 0. (c) the next call re-runs the thunk and calls the spy once. (d) a loaded module whose `requestChatData` rejects: the call rejects with that error and reportSpy is 0. (e) cold success: the spy is called once with the same args |
| T11 scriptings.requestChunk.test.ts | AB4 | compatibility guard (no base equivalent) | n/a | harness from scriptings.test.ts. `vi.mock('./sendChunk', importOriginal)` keeps the real module but replaces `requestChatDataLazy` with `real.createRequestCaller(injectedLoader, alertSpy)`. A character with `lowLevelAccess: true` and a Lua trigger stored as the trigger editor writes it (MC-329), whose `onStart` stores `simpleLLM(...)` and `LLM(...)` results in chat vars. (i) reject: both vars hold success=false and 'Error: '+message, alertSpy once. (ii) the next run resolves: the vars hold the stub reply |
| T12 triggers.requestChunk.svelte.test.ts | AB5 | compatibility guard | n/a | harness from triggerOriginWrites.svelte.test.ts, sendChunk mocked as in T11. Triggers stored as the editor writes them, one v1 `runLLM` and one `v2RunLLM` (lowLevelAccess). Reject: the vars are 'Error: '+message and 'null', alert once |
| T13 translatorRequestChunk.test.ts | AB6 | compatibility guard | n/a | harness from translatorModuleWait.test.ts (translatorType 'llm'). Mock './sendChunk' (path from translator: '../../process/sendChunk') with an injectable loader. (a) reject: `translate(x)` returns x and LLMCacheStorage.setItem is not called. (b) two concurrent `translateHTML` share one attempt: alertError once. (c) after (a), `translate(x)` again calls the thunk again (count 2) |
| T14 stableDiffRequestChunk.test.ts | AB7 | compatibility guard | n/a | harness from stableDiffStop.test.ts. (a) reject: alertError once, false, no image call. (b) abort the signal while pending, then reject: false, no alert |
| T15 suggestionRequest.test.ts (add rows) | AB8 | compatibility guard | n/a | a fresh loader per row via the './sendChunk' mock. (a) cold, `isCurrent` false at resolve: null and the request is not called. (b) cold, aborted signal: null. (c) the existing G row stays same-turn after the preload |
| T16 v3.runLLMModelChunk.svelte.test.ts | AB9 | compatibility guard | n/a | harness from usageCallSites.test.ts 'V3 runLLMModel'. Reject: the call rejects with the error and alertError is 0. The next call resolves through `requestChatDataMain` |

T1 and T9 are the red-on-base reproducers of this stage's defect (an eager graph). The failure-path rows cannot be red on base, because base has no load (stage A O5 precedent).

### Mutants to kill
| mutant | test that must fail |
|---|---|
| B1 translator keeps the static request import | T1, T9 |
| B2 scriptings keeps `import { type StreamResponseChunk }` inline with the value removed | T1 |
| B3 suggestionRequest keeps `import { type requestDataResponse }` inline | T1 |
| B4 triggers keeps the static import | T1, T9 |
| B5 v3 keeps `requestChatDataMain` static | T1 |
| B6 the helper always awaits the load (no peek) | T10a, T15c |
| B7 the helper maps every rejection (try around the whole call) | T10d |
| B8 the helper passes no report | T10b, T11(i), T12 |
| B9 the helper alerts in its rejection handler (per caller) | T10b (two callers, one report) |
| B10 the helper memoizes the rejected attempt | T10c |
| B11 the translator maps the load failure to `return text` (fail path) | T13c |
| B12 the translator alerts per caller (catch with alertError, no report) | T13b |
| B13 stableDiff alerts when aborted | T14b |
| B14 suggestion has no stale/abort check after a cold load | T15a, T15b |
| B15 a Lua callback awaits `loadRequestModule()` without mapping (rejection escapes) | T11(i) |
| B16 the v3 load passes an alerting report | T16 |

### Risks and trade-offs
- The first LLM use after boot pays the request chunk. Inside a send it is already evaluated with the send chunk. Outside a send the first cold users are a Lua or trigger model call, a translation, the suggestion bar at chat open, or a plugin. This is MC-11181's "other first use" and MC-7895's soft bar.
- In production a chunk failure can show two notices: the page-level preload notice (once per page, #1808) and our alertError. Stage A has the same overlap.
- A display translation that keeps failing alerts once per render pass (one attempt per pass), as a failing provider does today.
- Test-side: sendChunk's memo survives across tests that swap request mocks with `vi.doMock` without `vi.resetModules`. A stale module would then be served. The at-risk run catches this, and the fix is a reset or a per-test loader.
- The Vite chunk layout is not measured (U4 of sizing). Byte savings stay unquantified; a bundle visualiser run would settle them.

### Premises
- PB1 REOPENED, MEASURED: eager edges and counts. b-graph.mjs, a line-for-line port of eagerGraphKit.ts (regex and resolver read at eagerGraphKit.ts:9-21), run on d66fd5e17 gives 1078 -> 1022 files, 223 -> 217 specifiers, 6 boundary edges and the chains above. Output: b-graph-out.txt.
- PB2 REOPENED: the call sites and their failure branches: v3.svelte.ts:53-59, :2058-2079; translator.ts:68-202, :379-423, :641-718; scriptings.ts:17, :825-947, :949-975, :1280-1315, :1540-1570 (a Lua error is only console.error), :1705-1730; triggers.ts:993-1044, :1115-1128, :1508-1515, :1681-1708, :2149-2183; stableDiff.ts:47-107; suggestionRequest.ts:1-29; Suggestion.svelte:112-147; composerActions.svelte.ts:1139-1191; luaTimeCap.ts:8-12.
- PB3 REOPENED: stage A code: chunkLoader.ts, sendChunk.ts, sendEagerGraph.test.ts, sendChunk.laziness.svelte.test.ts, previewRunner.firstLoad.test.ts, and the v3 diff in d66fd5e17.
- PB4 REOPENED: Vite 8.3.5 preload helper (installed node_modules) and main.ts:23-25.
- PB5 REOPENED: side-effect scan (b-toplevel.txt); request logging lives in globalApi.svelte.ts:1776.
- PB6 INHERITED FROM SIZING: U5 (`vi.mock` applies to dynamic import). Stage A's passed Gate 2 relied on it.
- PB7 INHERITED: MC-11180..11183 (Agents/mc/1809.md read), MC-11060 (#1899 is Rust-side), MC-4711, MC-7895.

### Device rows owed (not run)
- D6: Note 9 cold start, open a chat, first send with streaming. One reply, no alert.
- D7: abort mid-stream on that first reply.
- D8: cold start, then before any send a button or manual trigger with Lua `simpleLLM`. The result arrives; Lua and request chunks both load.
- D9: cold start, LLM translator, translate a message before any send. Translated, no alert.
- D10 (optional): auto-suggest on, cold chat open. Suggestions arrive.

### Open items
- O-B1 RESOLVED (MC-11184, maintainer 2026-12-12: stay silent): on a request-chunk failure, the suggestion bar stays silent: no alert, the error logged, retry on the next request. This is recommended, matching the documented module-load rule in suggestionRequest.ts:7-12 ("background nicety"). The alternative is one alertError per attempt. MC-11181's "defined alert" does not name background requests. Only suggestionRequest.ts and T15 depend on the answer.
- O-B2 CONFIRMED by the orchestrator: v3 `runLLMModel` inherits stage A's v3 row (reject to the plugin, no host alert).
- O-B3: T1 and T9 red on d66fd5e17 are owed by the implementer, by assertion.

Scratch artifacts (C:/Users/yor42/AppData/Local/Temp/risu-b715/1809/): planB.md (this file), b-graph.mjs, b-graph-out.txt, b-graph-out-cut.txt, b-toplevel.mjs, b-toplevel.txt, b-reqmock.txt, b-atrisk.txt. Nothing was written in the repository.
