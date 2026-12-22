STATUS: PLAN READY

# PLAN S3a-2 (#2452, page half of Node always-on S3a), r3

Designer, 2026-12-22. Fresh instance, seeded with:
- r2 (`%TEMP%\nodes3a2\PLAN-S3a2-r2.md`; r1's rulings addendum still binds);
- Gate 1 r2 (`%TEMP%\nodes3a2\g1-r2.md`, [REJECT], one substantive finding F6);
- the maintainer's F6 ruling relayed in the brief (Kind: scope cut; text below under Open items).

Worktree `nodes3a2` at `6191496ce`, read-only.

Abbreviations: `S/` = `src/ts/process/utility/schedules/`, `SL` = `src/ts/storage/store2/saveLoop.ts`, `BD` = `src/ts/storage/store2/bootDispatch.ts`, `SRV` = `server/node/server.cjs`.

Cited by reference: D0 r6 (`Agents/stages/2395/D0-DESIGN.md`, "D-n", "T3-n") and SIZING-S3a. Text marked "as r1" or "as r2" is unchanged from that round. Every new test is DESIGNED, NOT DEMONSTRATED.

## Summary
- **Size:** 1,230-1,660 prod lines and 2,000-2,700 test lines (r2: 1,160-1,540 / 1,850-2,450). The growth is: the F6 pre-claim skip and its copy (+15-25), the `runner-refused` reason (+3), native dialogs and the stale-notice ack (+20-25), per-type back-off in place of the cap (+5-10), the bounded lock and the unlocked pre-pass (+20-35), the watchdog bound and terminal `blocked` (+10-20), stopped → `blocked` (+5-10). One coder works in 8 stages, then the translator does the 7 locales (7 en keys now).
- **Dark:** `nodeCommandsOpen()` stays untouched (MC-14540).
- **F6 (ruled, scope cut):** on the Node runner, a schedule whose model is a plugin model (`isPluginModel`) is recorded `skipped` with reason `runner-plugin-model` before the claim, with its own copy. It is never claimed, no request is sent. Plugin models stay unrefused everywhere else (MC-14640); this is a stated Node-runner limitation with a follow-up issue filed at PR time.
- **E2 follow-up:** `bootActive.ts`, `bootText.ts` and `bootText.test.ts` join the grant for `runner-refused`.
- **E8-E12:** the boot skip list is restated in Stage 2; the watchdog's `blocked` is terminal per page life with a growing bound; a stopped loop maps to `blocked`; T3-12's amended wording and the S4a hang obligation are recorded; P-1 phase D has a scripted setup. E13 is named as a PR-body limitation.
- **Non-blocking items adopted:** per-type back-off, bounded lock with an unlocked pre-pass, native `alert`/`confirm`/`prompt` at the marker, the stale-notice ack, `isRunnerPage()` gated on `isNodeServer`.
- **No new product questions.** Q3, Q4, Q5, O-1, O-2, O-4, O-5 and F6 are applied and not re-asked.

## Requirements and scope
As r2: D-5, D-6, D-9 (as Q3/O-1 amend it), D-10 drain, D-11, D-12, D0 §2/§3/§9, I-3, I-6/I-16, I-9, I-11, I-19, MC-14630..14635, MC-14655..14660, MC-14216 and MC-14640 (as the F6 scope cut bounds it on the Node runner).

Rulings applied:
- O-1: only a gone schedule or a gone conversation is discarded. Read-only, workspace and `full` holds stay held.
- O-2: an unreadable binding counts as not the runner for storage writes, logged once.
- O-3: substitution answers with the coded 400 on an unreadable binding, logged once.
- O-4: if P-1 cannot run, the Stage 8 backstop moves to a follow-up.
- O-5: I-17 and I-18 come later.
- F6 (Kind: scope cut, 2026-12-22): a plugin-model schedule is skipped before the claim on the Node runner, with its own reason and copy ("plugin models cannot run on the server runner yet"). Real support is deferred to a follow-up issue filed at PR time. Nowhere else is a plugin model refused.

Out of scope: #2570, the I-10 server widening, unpair UI, and plugin-model runs on the Node runner (F6 follow-up).

## Approach and stages (one coder, in order)

**Stage 1: runner shell and headless alerts.**

New `S/runnerPage.ts`, whose only import is `isNodeServer` from `src/ts/platform.ts`:
- `isRunnerPage()` is true only when `isNodeServer` is true and `location.hash === '#risu-runner'`, read once per page life. A stray hash on Tauri, Android or a plain web page does nothing.
- `installRunnerDialogs(win)` replaces `win.alert` (copies the text to `notices` and logs it), `win.confirm` (answers false) and `win.prompt` (answers null). `src/main.ts` calls it first, before `installPreloadErrorAlert`, only when `isRunnerPage()`. Off the marker the native functions are untouched.
- `installRunnerHooks()` runs at the top of `loadData` and only at the marker. It defines `window.__risuRunner`:
  - `enrol(code)`;
  - `tick`, which adds 1 every 10 s;
  - `bootId`;
  - `state`, one of `enrolling|booting|running|parked|reloading|unpaired|blocked`;
  - `reason`;
  - `prompts`, the pending headless prompt types;
  - `notices`, a ring of the last 20.

Enrol (`nodeStorage.ts runAuthCheck`), as r2:
- At the marker, `unset` and `incorrect` never prompt, set or log in. They await the enrol promise.
- `enrol` POSTs `/api/schedule/runner/enrol {code, publicKey}`.
- 200 gives `{ok:true}` and moves to `booting`.
- Every other answer gives `{ok:false}`, stays `enrolling` and puts the status in `reason`. That covers 400, 429, 5xx, a network failure and a timeout.

`requestRunnerReload(cause)` is the page's only reload. It sets `reloading`, then calls `location.reload()`. The spacing is kept in `sessionStorage`.
- `idle`: parked or `tree-replaced`, no ticket held, no `runClaimed` in flight, at most once per 30 s.
- `retry`: `blocked`; the wait is min(60 s × 2^n, 15 min), and `running` resets n.
- While a ticket is held, it only records the cause.

Watchdog (E9):
- Bound = min(B × 2^n, 30 min), where n is the retry count above and B = max(180 s, 2 × the last successful boot duration kept in `sessionStorage`).
- If the page is still `booting` at the bound (counted from enrol settling, or from install when the key is already known), it moves to `blocked` with `reason:'boot-timeout'`.
- `blocked` from the watchdog is terminal for that page life. A boot that completes later does not start the runner and does not change `state`; the retry reload ends the life. A late boot writes nothing either way (`openOnly`, `noCommit`).

Headless prompts (`alertPrompts.ts`). `setHeadlessPrompts(true)` is called only by `installRunnerHooks`. `askPrompt` never shows anything, and answers per type:
- A prompt with a `cancelAnswer` gets that value: update offer `later`, tool approval `deny`, stdio consent `decline`, any select or input given `options.cancel`.
- An `ask` prompt (`alertConfirm`) gets `'no'`. That reads as false, and `onStop` never runs. This includes every plugin permission consent (`v3.svelte.ts requestPluginPermission`); see the limitations.
- Every other prompt is never answered: it stays pending, is listed in `prompts` and is logged once. This covers select or input without a cancel, `addchar`, `chatOptions`, `selectChar`, `cardexport` and `selectModule`. An abort signal still withdraws a prompt as it does today.
- Answers arrive through `setTimeout`, never inside the executor. The delay is per type (replaces r2's "21st answer pending" cap): it starts at 1 s, doubles after each answer of that type, is capped at 5 min, and resets to 1 s once 10 min pass with no ask of that type. An answerable type is never left pending, a re-ask loop is bounded, and timers and `tick` keep moving.
- A notice (any type that is not a prompt and not `none|toast|wait|progress`) is acked 1 s after it shows and copied to `notices`. The ack is `{type:'none', msg:''}`, except `staleAccountNotice`, which gets `{type:'none', msg: STALE_ACCOUNT_NOTICE_ACK}` (`alert.ts:347`, imported; `alert.ts` is not edited). A generic `none` would make `alertStaleAccountNotice` re-post for ever (`alert.ts:371-381`).
- `openURL` refuses at the marker.

O-6 survey: the coder greps for waits outside `askPrompt` and for native `window.alert`/`confirm`/`prompt` callers. Known so far: `alertStaleAccountNotice` (handled above), task-result waits, `src/main.ts` `installPreloadErrorAlert` (covered by `installRunnerDialogs`) and `AllSeperateParameters.svelte` (UI only). A wait that only needs an acknowledgement resolves; any other stays pending and is listed. The result goes in the PR.

**Stage 2: no-commit, currency proof and boot skips** (critical; `SL`, `saveActive.ts`, `BD`, `bootstrap.ts`).

The no-commit outcome, as r2:
- `Store2SaveContext` gains `noCommit` (`saveActive.ts`). `BD` sets it beside `fastForward` from the dispatch dep `runner:true`.
- In `attemptRun`, after the park decision (`SL:2119-2121`) and before `requestOf`/`planOf`, the pass returns `withheld`.
- `pass()` handles `withheld` this way: no `port.saved`, no `settleUnsavable`/`settleItems`, 0 retries, no activity, and the marks are dropped, not folded back.

Invariants (E1), as r2:
- readCommit, judge, the fast-forward and the park decision all run before `withheld`.
- The ff-revert guard runs after `planOf`, so the runner never reaches it; that is harmless.
- `snapshotTaken` clears the content flag, so `isDirty()` is false and the loop does not spin.
- A fast-forward still compares `db` with `encoder.acknowledged()` (`fastForward/index.ts:273-285`), so a divergence still parks.

Boot skips (E8, restated from r1). At the marker, `bootstrap.ts` does not call these server writers:
- `startStore2Maintenance` (it deletes old-format files);
- `startAvatarThumbSweep`, `sweepVectorsAtBoot`;
- `startReminders`, `applyUsageRetention`, `reconcileChatDraftsAtBoot`, `handlePendingRealmLink`.

P-1's request attribution may add names; each addition is a Stage 2 change and the probe repeats.

F1 currency proof: `withCurrentTree<T>(judge:()=>T): Promise<{current:true,value:T}|{current:false}>`.
- Its reader is set in `runStore2SaveLoop` the way `isSaveLoopParked`'s is; with no loop it answers `{current:false}`.
- It runs under `port.withWriteLock`. The acquire is bounded: if the lock is not taken within 30 s, it answers `{current:false}` and marks the queued task abandoned. That task, when it later runs, returns without reading or judging. A restore that holds `dbWriteLock` for the page life (`storeRestore.ts`, `rtbRestoreHold.ts`) therefore only holds the record.
- Under the lock it answers `{current:false}` when parked, when `stopped`, or when `encoder.pendingKey !== null`.
- Otherwise it reads `committer.readCommit()` afresh and runs `classifyCommitRead`. The tree is current only if the read is `parsed`, its `current` is not null, and `current.key === encoder.manifestKey`.
- A failed read or a `PreviousUnavailableError` answers false.
- When current, `judge()` runs synchronously in the same locked stretch.
- It never calls the loop's `judge` and touches no loop state: `peerSignal`, baseline, epoch, consent.

Why the proof holds: as r2. The record was appended after the runner ran on some committed tree C_r; the read comes after the listing, so the store's current tree is C_r or later; if that tree lacks X, X was removed after the run; fast-forwards and commits take the same lock, so the `db` being judged is the tree the read proved.

Alternative rejected: as r2 (a tree position in the record `blob`, a persisted shape with an unproven lineage).

**Stage 3: runner boot policy** (F4; `BD`, `bootActive.ts`, `ui/bootText.ts`, new `src/ts/storage/store2/ui/runnerBootUi.ts`, `src/main.ts`).
- New `BlockedReason` `'runner-refused'`: added to `BLOCKED_REASONS` (`bootActive.ts:61-85`) and to `BLOCKED_TABLE` as `{ kind: 'refused', beforeWrite: true }` (`bootText.ts:464-488`), so the type check holds. No new string: the `refused` kind's existing text is used, and the runner never shows it. `operationEnd.ts` needs no edit: `outcomeOfBootFinish` maps an unlisted reason to `unknown` (`:94-102`), and the runner has no `importBackup`.
- `Store2DispatchDeps.openOnly`: in `round()`, before the switch, any decision other than row 5 calls `stop('runner-refused', …)`, read-only and blocked decisions included. No seed, convert, foreign clear or offer runs.
- `main.ts` passes `isRunnerPage() ? runnerDispatchDeps() : <today's deps>`. The runner's deps:
  - `ui: createRunnerBootUi()`;
  - `markerOwnerProbe: () => null`, so row 5's `clearGoneForeignMarker` is false and the loop gets no probe;
  - no `importBackup`;
  - `openOnly` and `runner`.
- `createRunnerBootUi()` never shows a screen, as r2:
  - `blocked`, `recovery` and a `too-new` notice each set `blocked` and a reason;
  - `confirmFlaggedOpen` answers `decline` and sets `blocked`;
  - `foreignMarker` answers `wait`;
  - every first-life question declines.
- Its `peer` (F3), as r2: state-only `parkedClean`/`moduleEdited`/`moduleNotSaved`; no `resolve`, no `autoExport`, no `foreignMarker`; `decide` sets `parked` and never settles; `exportThisTab` answers `'declined'` and `reload()` calls `requestRunnerReload('peer')`, neither reachable.
- A Node row 5 open writes nothing (fresh owner id, `session.ts:205-214`; no Node reflush, `session.ts:296`).

**Stage 4: transport and runner start**, as r2, plus E10.
- New `S/nodeRunnerTransport.ts` mirrors `scheduleStateNode.ts call()`.
- `bootNodeRunner` reads the runner state:
  - `isMe:false` sets `unpaired`, and nothing else runs;
  - `isMe` builds the owner `{host:'node-runner'}` and `createStateFileClaimPort`, then runs the boot pass, starts the runner and sets `running`;
  - it does nothing when `state` is already `blocked` (E9).
- A heartbeat every 30 s. A 403 `replaced` stops the runner and sets `unpaired`.
- New `S/nodeRunnerPoll.ts` polls every 2 s while a ticket is held, through a doc-read export added to `scheduleStateNode.ts` (a wrapper of `getState`), then calls `abortScheduledRuns`.
- An observer maps:
  - `isSaveLoopParked()`/`isSaveLoopTreeReplaced()` to `parked` plus `requestRunnerReload('idle')`;
  - `isSaveLoopStopped()` (`SL:732`) to `blocked` with `reason:'saving-stopped'` plus `requestRunnerReload('retry')` (E10). The next boot's previous-hint check then stops with `assemble-failed` (`BD:362-374`), which is also `blocked`.
- The runner registers no intake, drain or poller.

**Stage 5: run path** (`scheduledRun.ts`), as r1 Stage 4, with the F6 skip.
- The run gets the Node seams. None of the store2 writers runs on Node, and the prompt carries the schedule text.
- Usage is accumulated, and the reply is bounded to `turnBudget`.
- The append uses the same key and bytes, with the header `at` fixed at the first build. It is retried until min(240 s, deadline). `done` is set only after a 200.
- Node-runner skips, before the claim (Node path only, seam `nodeRunner:true`):
  - `runner-plugin-model` (F6): evaluated right after `staticReason` returns null and before the grace check, so it is a static precondition: the slot is recorded `skipped` with this reason whatever its lateness (never `missed`), through `port.recordOutcome` (`record()`, `scheduledRun.ts:192-193`). The test is `isPluginModel(item.copy.model)` (`src/ts/model/pluginModel.ts:8-10`; `copy` is non-null there because `staticReason` answers `preset` otherwise). No claim, no request, no consent prompt. The stretch needs no repeat: the arm-hash `input` includes the run model (`scheduledRun.ts:149-153`), so a model change between this check and the claim ends in `skipped: changed` (`:361-362`).
  - `key-reference`: a shared helper from `schedulePrepare.ts:371-382`. A plugin model never reaches it now (skipped above).
  - `stamp-unknown`;
  - `outbox-full`.
- Off Node (Tauri page runner) nothing changes: a plugin model is claimed and run as today (MC-14640).
- The I-9 loop seam and the I-19 `executedTool()` gate.

**Stage 6: intake and dead discard** (`scheduleIntake.ts`, new `S/nodeIntakeHost.ts`, `S/nodeOutboxDrain.ts`), as r2, with the cheaper proof order.
- As r1 Stage 5: `acceptsReadRule`, Node `replay`, I-11 `afterImport`, the dropped drain (MC-13930), the triggers (boot, visible, revision change) and the status accessor.
- Dead discard is Node only, with the seams `proveDead` and `discardDead`. When `blockedBy` answers `id` or `conversation`:
  1. the page runs `deadOf(blob, root)` once without the lock. Anything but `dead` holds the record, with no lock and no commit-key read;
  2. only on `dead` does it call `withCurrentTree(() => deadOf(blob, root))`. Only that locked answer counts. A tree that is not current, a lock not taken within 30 s, or a locked answer that is not `dead` means held: no notice, nothing consumed.
- `deadOf` first repeats the sealed, restoring, root, `cannotSave` and stamp checks, so a restore that has begun stops the record before any lock. It then answers `dead` only when one of these holds:
  - **Schedule gone:**
    - `readSchedules(db.utilitySchedules).kind === 'list'`; `absent` and `container` are held, because a delete through the app writes the array (`scheduleStore.ts:35`);
    - no item is `unreadable`;
    - no readable or inert item's envelope carries `id === blob.id`, whatever its action.
  - **Conversation gone:** the conversation is tombstoned (a delete on this page), or `utilityConversations` is an array that holds no entry with that `id`, placeholders included. Read-only, workspace, `full` and placeholder cases are held (O-1).
- On `dead`:
  - one notice per occurrence key per page life;
  - then `outboxConsume` `as=deliver`;
  - then the ack.
  - A failed consume is retried at the next pass without a second notice in that page life.
- A delete the page has not committed yet counts as gone: the person deleted the item on this page. The narrow case where that delete never lands is a PR-body limitation (E13).

**Stage 7: copy and export.**
- As r1 Stage 6: the Node branch of `exportScheduledReplies.check()`, the outcome copy and the 6 r1 en keys.
- F6 copy: `runNotices.ts`/`runCopy.ts` give the outcome headline by reason for `runner-plugin-model`, in the same by-reason table as `outbox-full` and `not-delivered`. New en key (draft; ui-copy finalises): `scheduledRuns.outcomeSkippedPluginRunner` "Scheduled run skipped: plugin models can't run on the server runner yet" (ruling text: "plugin models cannot run on the server runner yet"). Viewer pages show it through the existing outcome drain; a burst of these is grouped by the existing summary.
- Run now: `RUN_NOW_SKIP_REASONS` (`scheduleLedger.ts:212`) is not edited in this PR. Its stated rule (a skipped reason an ordinary send can honour) covers `runner-plugin-model`, because an attended send runs a plugin model, but the Node command path is dark (`nodeCommandsOpen()` false). S4b adds it when Node commands open; recorded as a handoff item, not a product question.
- The translator then writes the 7 locales for the 7 keys, checked by localeParity.

**Stage 8: server, after P-1.** As r2 (the `checkAuth` stash, `runnerWriteGuard.cjs`, the in-handler refusal at 12 sites covering 14 routes, download covered by finalize, the substitution refusal on the runner key and on `BindingIoError`).

## Expected files (exact coder grant)
**Prod, new:**
- `S/runnerPage.ts`, `S/nodeRunnerTransport.ts`, `S/nodeRunnerPoll.ts`, `S/nodeOutboxDrain.ts`, `S/nodeIntakeHost.ts`
- `src/ts/storage/store2/ui/runnerBootUi.ts`
- `server/node/runnerWriteGuard.cjs`

**Prod, edited:**
- `src/main.ts`
- `SL`, `src/ts/storage/store2/saveActive.ts`, `BD`
- `src/ts/storage/store2/bootActive.ts` (one reason), `src/ts/storage/store2/ui/bootText.ts` (one table entry)
- `src/ts/storage/nodeStorage.ts`, `src/ts/bootstrap.ts`, `src/ts/alertPrompts.ts`, `src/ts/globalApi.svelte.ts`
- `S/scheduledRunBoot.ts`, `S/scheduledRun.ts`, `S/scheduleIntake.ts`, `S/scheduleHostLifecycle.ts`, `S/schedulePrepare.ts`, `S/scheduleNoticeViewer.ts`
- `S/scheduleStateNode.ts` (the doc-read export only)
- `S/runNotices.ts`, `S/runCopy.ts`, `S/scheduleRunEvents.ts`
- `src/ts/drive/exportScheduledReplies.ts`, `src/lang/en.ts`, `SRV`

Not edited: `productionBootUi.ts`, `alert.ts`, `session.ts`, `operationEnd.ts`, `scheduleLedger.ts`, `v3.svelte.ts`, `pluginModel.ts`.

**Tests, new:**
- `S/tests/nodeRunnerPage.test.ts`, `S/tests/nodeRunnerBoot.test.ts`, `S/tests/nodeRunnerRun.test.ts`, `S/tests/nodeIntake.test.ts`, `S/tests/nodeOutboxDrain.test.ts`
- `src/ts/storage/tests/store2/saveLoopRunner.test.ts`, `src/ts/storage/tests/store2/runnerBootDispatch.test.ts`
- `src/ts/alertPrompts.headless.test.ts`
- `src/ts/storage/tests/nodeRunnerBackstop.test.ts`, `src/ts/storage/tests/nodeRunnerSecretRefusal.test.ts` (N-7)
- `src/ts/drive/tests/exportScheduledRepliesNode.test.ts`

**Tests, edited:**
- `S/tests/scheduledRunBootNode.test.ts`, `S/tests/scheduleIntake.test.ts`
- `S/tests/scheduledRun.test.ts` (G-2), `S/tests/runNotices.test.ts` (N-13)
- `src/ts/storage/tests/store2/bootText.test.ts` (`'runner-refused'` added to `REASSURED`: it is before-write, so `blockedScreen` reassures, and the test at `:325-328` requires the list to match)
- `exportScheduledReplies.test.ts` only if a helper moves.

**Translator:** `src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts`.

**Probe:** scratch under `%TEMP%\nodes3a2\probe\` only.

## Invariants and compatibility (critical contracts, opus-reviewer)
| Contract | Failure if broken |
|---|---|
| C-1 No-commit: the runner never commits or fires next-commit callbacks; it still fast-forwards and parks | waiters report `covered` for unstored data; or the runner runs on a stale tree |
| C-2 D-5 order; same key and bytes | `done` with no record (MC-13931) |
| C-3 Discard only under a proven current tree (locked answer only), a strict "gone", and the notice before the consume | a live reply is discarded by a page behind the peer (F1), on the unlocked pre-pass, or an unreadable list or a placeholder is read as deleted (F2) |
| C-4 Runner key 403 on the 14 routes; viewer keys pass; a batch is refused whole | an attended save is refused, or a runner write lands |
| C-5 The marker page never sets the password or logs in; the marker needs `isNodeServer` | the runner sets the server password; a stray hash changes another platform |
| C-6 Only row 5 opens; no seed, convert, clear or offer; every other exit is `blocked`; a watchdog `blocked` is terminal for the page life | a profile is seeded or converted headlessly (F4); a late boot starts a runner the supervisor counts as dead |
| C-7 Park: no export; no reload except idle; none while a ticket is held; stopped → `blocked` | a `.bin` is built on the runner, or a run is cut by a reload (F3, D-12, T3-23); a stopped loop sits `running` |
| C-8 Prompts: never option 0, never yes, never answered in a microtask; native confirm false, prompt null; answerable types never pending | `''` picks `reload`, a spin freezes `tick` (F5), or a blocking native dialog |
| C-9 Plugin model on the Node runner: skipped before the claim with `runner-plugin-model`; no claim, no request; off Node unchanged | a claimed slot that always fails on the consent (F6); or a plugin model refused on Tauri (breaks MC-14640) |

Compatibility:
- Android intake keeps its 4 stream kinds and its holds. With no `proveDead`, held stays held (T3-26).
- Tauri is unchanged, including plugin-model page runs (G-2).
- The attended boot is unchanged: `openOnly` and `runner` are absent off the marker, and `isRunnerPage()` is false off Node.
- `.bin`/`.rtb` and the persisted formats are untouched, and MC-350 is unaffected. `runner-plugin-model` is a new ledger reason string in an existing free-string field; an older build reads an unknown reason as it reads any other.
- `withCurrentTree` only reads.

**P-1 gate (before Stage 8 merges; diagnostic, scratch).**

Setup, as r2:
- Scratch cwd with the branch `dist/` and an empty `save/`. The worktree's `server.cjs` runs with `--require %TEMP%\nodes3a2\probe\reqlog.cjs`.
- reqlog logs `{t, method, path, status, keyHash|'none'|'unknown', filePath}`. The hash is `sha256(JSON.stringify(pub))` (`SRV:793`).
- Unauthenticated and unknown-key requests are counted.
- Own Chrome under `%TEMP%` with `--headless=new`, a mock model port and synthetic data.

Phases:
- A: login, enrol over CDP, 30 min idle, `state` is `running`.
- B1: an attended chat edit; the runner fast-forwards and stays `running`.
- B2: a conflicting edit, or a restore that replaces the tree. `state` becomes `parked`, then reloads within 30-60 s and is back to `running`.
- C: B1 and B2 again with Stage 8 on.
- D (E12): a second scratch server with its own empty `save/`. The password, the login and the runner pairing are done by scripted HTTP calls from a probe script with a synthetic key pair; no attended SPA boot ever runs against it, so the store stays empty. Then the runner page enrols with the scripted pair code. Expected: `state` is `blocked` with `reason:'runner-refused'` (row 1 refused under `openOnly`).

Must hold:
- zero write-class requests (`/api/write*`, `/api/remove*`, `/api/upload/*`, `/api/touch`, `/api/export/*`) from the runner hash, `none` or `unknown`, in phases A-D;
- zero 403 `runner-read-only` in phase C;
- `prompts` is empty.

Any runner write names a writer for Stage 2, and the probe repeats.

## Acceptance scenarios
- **No regression reproducer exists.** At `6191496ce` there is no runner page, no Node intake (Node runs are refused at `scheduledRun.ts:631`) and no headless mode. Each new-rule test fails pre-change only because the rule is absent; its mutants prove it.
- **Fixtures (MC-329):**
  - outbox records are written by the S3a-1 server via `nodeServerFixture`, from headers the Stage 5 seam builds;
  - keys come from `nodeScheduleKeys.ts`;
  - store2 states come from the real dispatch (`realDispatchBoot.test-helpers.ts`, `store2SaveKit.ts`);
  - plugin models use the real id shapes: a `pluginmodel:::<name>` id as v3 `addProvider` registers it (`v3.svelte.ts:1207`), and a stored custom model whose format is `LLMFormat.Plugin`.

## Required tests
| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| N-1 | Hooks only at the marker; the hash with `isNodeServer` false → no hooks, `isRunnerPage()` false. `tick` +1/10 s. Enrol 200 → `booting`; no login, set_password or prompt. 400, 429, 500, network or timeout → `{ok:false}`, `enrolling`. Watchdog at the bound → `blocked`; a later boot completion → still `blocked`, runner not started; n=1 → bound doubled; a recorded 200 s boot → next B is 400 s | new rule | none (absent) | fake fetch, timers, platform stub |
| N-2 | Zero commits. `port.saved` not called. Next-commit waiter unresolved. A descending peer fast-forwards; a non-descending one parks. `isDirty()` false after `withheld`. Pass count bounded over 60 s | new rule + compat guard (saveLoop suites, before and after) | none | saveLoop kit |
| N-3 | Runner boot calls none of the 7 named boot writers; off the marker each is called as today | new rule + compat guard (off-marker half passes before and after) | none | boot spies |
| N-4 | Dead discard: (a) tree lacks X and the read names a newer `current`, with no peer signal → held, no notice, no consume; (b) proven current and X gone → notice, then `as=deliver`, then ack; (c) container, absent, unreadable entry, inert X → held; (d) placeholder, read-only, workspace, `full` → held; absent from the array or tombstoned → discarded; (e) `pendingKey` set or parked → held; (f) Android without the seam → held; (g) a record whose schedule and conversation exist → held with zero lock acquires and zero commit-key reads; (h) the unlocked pre-pass answers dead but the locked answer is not dead → held | new rule; (f) compat guard | none | intake seams over fixture records; proof fake |
| N-5 | Node export: absent → none; 1 record → confirm names 1; listing 500 → unchecked; Android unchanged | new rule + compat guard | none | export seams |
| N-6 | `refuseRunnerWrite`: name-less refused; batch with one refused name refused whole; bad hex refused | new rule | none | unit |
| N-7 | Runner `${NAME}` on `/proxy2` and stream jobs → coded 400, nothing forwarded; viewer unchanged; no reference → no binding read; `BindingIoError` → 400, logged once | new rule | none | fixture, `RISU_X_KEY` |
| N-8 | I-9, I-11, I-19 seams | new rule | none | seams |
| N-9 | `withCurrentTree`: false with no loop; false with an unread peer commit; true after the fast-forward; false with `pendingKey` or parked; `judge` under the lock (a queued fast-forward waits); loop state unchanged; a lock held for ever → `{current:false}` at 30 s, and when the lock frees the abandoned task makes zero commit-key reads | new rule | none | saveLoop kit, fake timers |
| N-10 | Runner dispatch: empty store, legacy main file, backups only, foreign marker row 9, flagged tree, too-new → zero mutating backend calls (`recordingBackend` spy), `mayHaveWritten` false, `blocked` (`runner-refused` where `stop` is the exit). Row 5 with a gone foreign marker opens without clearing | new rule | none | real dispatch, synthetic store |
| N-11 | Unsaved runner park: 0 `autoExport`/`exportThisTab`, 0 `reload`, `decide` pending, `parked`. Idle reload: a held ticket → none; after release → one; again within 30 s → none. `blocked` retry doubles up to 15 min. A stopped loop → `blocked`, `reason:'saving-stopped'`, one retry reload (none while a ticket is held) | new rule | none | saveLoop kit, runner seams, timers |
| N-12 | Select without cancel → pending and listed, never `''`. Confirm → false, `onStop` not called. `cancelAnswer` types → cancel. `for(;;)` confirm re-ask loop over 10 min → at most 10 answers, type never in `prompts`, `tick` advances; after 10 min with no ask, the next answer comes after 1 s. Notice acked after 1 s; `alertStaleAccountNotice()` resolves at the marker within 2 s. Native at the marker: `confirm` → false, `prompt` → null, `alert` returns and is in `notices`; off the marker the native functions are the originals. Abort withdraws as today. Off-marker prompts unchanged (`alertPrompts.test.ts` before and after) | new rule + compat guard | none | fake timers, jsdom window |
| N-13 | Outcome copy: a `skipped` report with `runner-plugin-model` → toast headline is `outcomeSkippedPluginRunner`; other skipped reasons keep `outcomeSkipped` | new rule | none (key absent) | `runNotices` deps |
| T3-8 (r6, extended) | `${NAME}` connection → `skipped: key-reference` before the claim, no `/api/env-secret` (as D0). **Plugin case (F6):** Node runner, a due slot whose preset model is `pluginmodel:::fake`, and again with a Plugin-format custom model → `recordOutcome {state:'skipped', reason:'runner-plugin-model'}` once; `port.claim` 0 calls; `seams.request` 0 calls; no prompt posted. Same with the slot past the grace → still `skipped` with this reason, not `missed` | new rule | none (Node runs refused at base) | runner seams, claim-port spy, fetch spy |
| G-2 | Tauri page runner, a due slot with a `pluginmodel:::fake` model → claimed and `seams.request` called once (MC-14640) | compat guard | passes before and after (no plugin branch in `staticReason`, `scheduledRun.ts:219-247`) | existing `scheduledRun.test.ts` seams |
| T3-3..T3-27 (r1 rows) | as D0 §9; T3-12 is amended (Open items) and extended by N-12; T3-23 by N-11 | new rule | none | as D0 |
| T3-22 | Node run: zero `/api/write*`; idle or parked runner: no commit, no sweep; server: runner key 403 on each of the 14 routes, viewer accepted | new rule | none | two-key fixture |
| T3-25, T3-26 | as D0 | compat guard + seam rule | passes before | as D0 |
| G-1 | `nodeRoutesUnchanged`, `nodeGuardedRoutes`, the boot and dispatch suites, `bootText.test.ts` (with `runner-refused` in `REASSURED`), `operationEnd.test.ts` | compat guard | passes before and after | existing |

## Mutants to kill
| Mutant | Must fail |
|---|---|
| `withheld` calls `port.saved`; the flag is checked before judge; the marks are folded back | N-2 |
| Discard without the proof; the proof uses `acknowledgedManifestKey()` (no fresh read); the proof ignores `pendingKey` or park; the proof calls the loop's `judge` | N-4a, N-9 |
| Discard on the unlocked pre-pass answer | N-4a, N-4h |
| The pre-pass removed (every held record takes the lock and reads) | N-4g |
| The acquire unbounded; the abandoned task still reads | N-9 |
| "Schedule gone" via `runIdsOf`; container or absent list read as empty; an inert entry ignored | N-4c |
| A placeholder or read-only conversation discarded; the tombstone ignored | N-4d |
| The notice after the consume, or missing; a second notice in one page life | N-4b |
| `openOnly` removed (row 1 seeds); the runner gets `markerOwnerProbe`; flagged open answers `continue` | N-10 |
| `autoExport` defined; `decide` resolves; a reload while a ticket is held; spacing ignored | N-11 |
| `isSaveLoopStopped()` not mapped | N-11 |
| A select answers `''`; the answer is given in a microtask; the back-off removed (constant 1 s); the back-off never resets; confirm answers yes | N-12 |
| The stale notice acked with a generic `none`; native `confirm` returns true; native dialogs replaced off the marker | N-12 |
| Login, set_password or a prompt at the marker; 429 read as ok; `isNodeServer` gate removed | N-1 |
| A late boot after the watchdog sets `running` or starts the runner; the bound does not grow with n | N-1 |
| A skipped boot writer re-enabled | N-3 |
| **Plugin model claimed** (the `runner-plugin-model` check removed, so the slot reaches `port.claim`) | T3-8 plugin case |
| The plugin check placed after the grace (a late slot ends `missed`) | T3-8 plugin case (late) |
| The plugin check applied off Node | G-2 |
| `runner-plugin-model` shown with the generic skipped headline | N-13 |
| r1 mutants for C-2, C-4, N-5, N-6, N-7 and T3-26; the D0 §9 rows | as r1 |

## Risks and trade-offs
- **Two critical store2 files change** (`SL`, `BD`), plus one reason in `bootActive.ts`. The change is narrow: one outcome, one read-only export with a bounded acquire, and one dispatch guard. N-2, N-9, N-10 and the existing suites cover it.
- **Proof cost:** a held record whose schedule and conversation exist takes no lock and no read (N-4g). Only a record the unlocked pass judges dead pays one commit-key GET under the lock.
- **A parked runner's loop stalls on `decide`.** By design: the idle reload ends it, after the ticket.
- **A pending headless prompt can hold a run.** `prompts` exposes it to the S4a supervisor (obligation in Open items). With the back-off, only prompt types with no safe answer can be pending.
- **Back-off delay inside a run:** a re-asked answerable prompt can wait up to 5 min. Consents are cached per session after the first `'no'` (`v3.svelte.ts:801`), so this needs a prompt that re-asks without caching.
- **Watchdog on slow hosts:** a host whose boot always exceeds 180 s loses one page life, then B grows from the recorded boot time; no boot measurement exists on the floor hardware, so the bound is a soft target for the S4a soak.
- **Page-side store2 write barrier, rejected** (as r2). If O-4 moves Stage 8 out, the write evidence rests on N-2, N-10, P-1 and the S4a soak.
- **Size is about 40 % over r1.** A split point exists along the O-4 line; not recommended.
- **Limitations for the PR body:**
  - L-i, L-l, L-n, L-p, L-f, heartbeat-500;
  - `/#risu-runner` opened by a person on a Node server waits for enrol;
  - after a failed consume, the dead-reply notice can repeat in a later page life;
  - **plugin models cannot run on the server runner yet (F6):** their slots are skipped with their own notice; real support is the follow-up issue;
  - any other plugin permission consent asked on the runner (`replacer`, `embedding`, `db`, `sendChat` and the rest; `v3.svelte.ts:699-720`) is answered no, so a plugin hook that needs one fails closed in that run. This is the headless rule, not a guard against plugins;
  - E13: a delete the page has not committed yet counts as gone; if that delete never lands (the page parks on a peer commit and the person reloads), the reply was discarded while the item comes back. The person did intend the delete.

## Rewrite alternative
As r2. Gate 1 r2's "Simpler path" finds no further structural cause; F6 is a cross-cutting consent model that a separate `runner.html` entry would not remove. The `runner.html` entry stays an MC-697 candidate after the S4a soak; the maintainer decides it.

## Finding dispositions

### Answers to Gate 1 r2
| Finding | Disposition and change | Test or mutant |
|---|---|---|
| F6 | ADDRESSED per the maintainer's ruling (b), Kind: scope cut: Node-runner pre-claim skip `runner-plugin-model`, static (before the grace), own copy key, limitation named, follow-up issue filed at PR time. Tauri plugin runs unchanged (MC-14640). Stages 5 and 7, C-9 | T3-8 plugin case (and late), G-2, N-13; mutants "plugin model claimed", "after the grace", "applied off Node", "generic headline" |
| E2 follow-up | ADDRESSED: `bootActive.ts` and `bootText.ts` added to the grant with one reason and one `{refused, beforeWrite:true}` entry; `bootText.test.ts` `REASSURED` updated; `operationEnd.ts` needs no edit (unlisted → `unknown`, runner has no import) | G-1, N-10 |
| E8 | ADDRESSED: the 7 boot writers are restated in Stage 2 | N-3 |
| E9 | ADDRESSED: watchdog `blocked` is terminal for the page life; bound min(B × 2^n, 30 min) with B from the recorded boot time | N-1 |
| E10 | ADDRESSED: `isSaveLoopStopped()` → `blocked`, `saving-stopped`, retry reload | N-11 |
| E11 | ADDRESSED: the amended T3-12 wording and the S4a hang obligation are recorded for the D0 S4a-table amendment (Open items) | N-12 |
| E12 | ADDRESSED: phase D on a second scratch server set up by scripted API calls only; expected `blocked`/`runner-refused` | P-1 |
| E13 | ADDRESSED as a named PR-body limitation (the reviewer's first option). The `!isDirty()` alternative is not adopted: the brief keeps the mechanism unchanged; it stays available if a later round asks for it | — |
| NB proof cost | ADOPTED: unlocked `deadOf` pre-pass; the lock only on `dead` | N-4g, N-4h |
| NB answer cap | ADOPTED: per-type back-off replaces the cap | N-12 |
| NB lock wait | ADOPTED: bounded 30 s acquire with an abandoned flag; `deadOf`'s unlocked pass re-checks sealed and restoring first | N-9 |
| NB O-6 survey | ADOPTED: native dialogs replaced at the marker; the stale notice gets its own ack | N-12 |
| NB marker gate | ADOPTED: `isRunnerPage()` needs `isNodeServer` | N-1 |
| NB intake trigger after a fast-forward | NOT ADOPTED: latency only, nothing lost, and outside the brief's adopt list; the S4a soak can ask for it | — |

No rebuttals.

### Answers to Gate 1 r1 (verified closed by Gate 1 r2)
F1-F5 and E1-E7: ADDRESSED in r2, verified CLOSED by Gate 1 r2; carried unchanged except where the r2 answers above amend them (F5's cap → back-off).

## Premises
| Premise | Status |
|---|---|
| `BLOCKED_REASONS` and `BLOCKED_TABLE: Record<BlockedReason,…>` must both name a new reason; `bootText.test.ts` requires the before-write reasons in `REASSURED`; `operationEnd.ts` maps unlisted reasons to `unknown` | REOPENED VERIFIED `bootActive.ts:61-87`, `bootText.ts:455-488`, `bootText.test.ts:313-334`, `operationEnd.ts:94-107` |
| `isPluginModel` matches `pluginmodel:::` ids without registration and Plugin-format models | REOPENED VERIFIED `src/ts/model/pluginModel.ts:8-10`, `v3.svelte.ts:1207` |
| The provider consent is periodic, read from browser-local `localforage`, asked by `alertConfirm`, and a denial is cached for the session | REOPENED VERIFIED `v3.svelte.ts:710-803` |
| `staticReason` has no plugin branch; static skips are recorded before the grace; the arm-hash `input` carries the run model; the stretch skips `changed` on an input change | REOPENED VERIFIED `scheduledRun.ts:132-155,219-247,271-281,354-363` |
| The outcome toast uses the state headline only today; refusals use a by-group table | REOPENED VERIFIED `runNotices.ts:158-179`, `runCopy.ts:136-189` |
| `RUN_NOW_SKIP_REASONS` and its rule | REOPENED VERIFIED `scheduleLedger.ts:208-225` |
| `alertStaleAccountNotice` resolves only on `STALE_ACCOUNT_NOTICE_ACK` and re-posts on anything else | REOPENED VERIFIED `alert.ts:347-391` |
| `installPreloadErrorAlert` uses native `alert` in `main.ts` before `loadData` | REOPENED VERIFIED `src/main.ts:23-25,52` |
| `isNodeServer` is a light constant in `platform.ts` | REOPENED VERIFIED `src/ts/platform.ts:20` |
| `isSaveLoopStopped()` is exported beside the parked readers | REOPENED VERIFIED `SL:713-734` |
| `withWriteLock` awaits `dbWriteLock.acquire()` with no bound | REOPENED VERIFIED `globalApi.svelte.ts:1581-1588` |
| The 7 boot writers are called from `bootstrap.ts` | REOPENED VERIFIED `bootstrap.ts:574,581,588,611,664,667,671` |
| D0 T3-12 reads "nothing pending"; T3-8 is the `key-reference` row | REOPENED VERIFIED `D0-DESIGN.md:620,622` |
| MC-14640 text and MC-14641's page-only analogue | REOPENED VERIFIED `Maintainer-Context.md:58759-58770` |
| `produce` awaits `seams.request` without racing `run.signal`; the minutes timer only aborts the run | REOPENED VERIFIED `scheduledRun.ts:411-414,482-486` |
| Park, `collect`, `judge`, `runIdsOf`, placeholders, row policy, Node open, boot deps, prompt answers, record `blob`, routes | INHERITED FROM r2 (each REOPENED VERIFIED there; Gate 1 r2 confirmed) |
| No test reads `server.cjs` as text; auth check; claim port; `checkAuth` stash | INHERITED FROM r1/r2 (Gate 1 confirmed) |
| P-2..P-5; the `resolveAbandonedClaims` host | INHERITED FROM SIZING / r1 (T3-3) |
| A `pluginmodel:::` scheduled run on the Node runner reaches the provider consent (F6 premise) | INHERITED FROM Gate 1 r2 F6 (source reading; consistent with the consent premise above) |

## Open items
- **No new product questions.** F6 is ruled; Q3, Q4, Q5, O-1, O-2, O-4, O-5 stand.
- **Proposed MC entry for the session to write (`Agents/mc/2452.md`), Kind: scope cut:** "On the Node runner, a schedule whose model is a plugin-added provider is skipped before the claim with reason `runner-plugin-model` and the copy 'plugin models cannot run on the server runner yet'; it is never claimed and then failed. Deferred part: plugin-model runs on the Node runner (the runner page cannot hold a plugin permission consent the person gave elsewhere). Follow-up issue: filed at PR time. MC-14640 is unchanged: no plugin model is refused anywhere else; this is a stated runner limitation, not a guard."
- **Follow-up issue (PR time):** plugin-model support on the Node runner. The F6 verdict's option (a), a way to honour a consent given on an attended page, is a security choice and will need its own maintainer ruling there.
- **S4b handoff:** add `runner-plugin-model` to `RUN_NOW_SKIP_REASONS` when Node commands open (the list's own rule covers it).
- **D0 S4a-table amendment (design, not product), recorded in the PR:**
  - `state` gains `booting` and `blocked`, plus `reason` and `prompts`;
  - T3-12 reworded: "Runner prompts: a prompt with a defined safe answer is answered after a macrotask, with a per-type back-off; any other prompt stays pending and is listed in `prompts`; native `confirm`/`prompt` answer false/null; `openURL` refuses";
  - S4a obligation (E11): a non-empty `prompts` while a ticket is held is a run hang. `produce` awaits `seams.request` without racing `run.signal` (`scheduledRun.ts:483`), so the minutes timer cannot end a request whose plugin code waits on a pending prompt, and `tick` keeps moving. The supervisor must treat it as a hang.
- **O-4 fallback:** as r2.
- **O-6 survey:** the coder runs it in Stage 1, and the result goes in the PR.
- **Device rows:** none on phones (T3-26 and N-4f are the guards). On the PC: P-1. S4a owns the soak.
- **Artifacts:** this file only (`%TEMP%\nodes3a2\PLAN-S3a2-r3.md`, edited in place from the orchestrator's copy as the brief directs). No repository write, git or index operation.
