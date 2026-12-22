STATUS: PLAN READY

# PLAN S3a-2 (#2452, page half of Node always-on S3a), r2

Designer, 2026-12-22. Fresh instance, seeded with:
- r1 (`Agents/stages/2452/PLAN-S3a2.md`), whose rulings addendum binds;
- Gate 1 r1 (`%TEMP%\nodes3a2\g1-r1.md`);
- discovery.

Worktree `nodes3a2` at `6191496ce`, read-only.

Abbreviations: `S/` = `src/ts/process/utility/schedules/`, `SL` = `src/ts/storage/store2/saveLoop.ts`, `BD` = `src/ts/storage/store2/bootDispatch.ts`, `SRV` = `server/node/server.cjs`.

Cited by reference: D0 r6 (`Agents/stages/2395/D0-DESIGN.md`, "D-n", "T3-n") and SIZING-S3a. Text marked "as r1" is unchanged from r1. Every new test is DESIGNED, NOT DEMONSTRATED.

## Summary
- **Size:** 1,160-1,540 prod lines and 1,850-2,450 test lines (r1: 900-1,150 / 1,400-1,800). The growth is the boot policy and headless peer (+110-160), the currency proof and gone rules (+65-95), headless prompts (+40-70), and the blocked state with its watchdog and reload rule (+40-60). One coder works in 8 stages, then the translator does the 7 locales.
- **Dark:** `nodeCommandsOpen()` stays untouched (MC-14540).
- **F1:** a dead reply is discarded only after a fresh commit-key read proves that the page's acknowledged tree is the store's current tree. The read is taken under the loop's write lock, after the listing. The "gone" judgement runs in the same locked stretch.
- **F2:** "gone" is strictly defined. Every unreadable or placeholder case is held.
- **F3-F5:** the runner page gets a headless `Store2BootUi` and `Store2PeerHandler`, injected in `src/main.ts` from `isRunnerPage()`.
  - Dispatch `openOnly`: only row 5 opens. Every other row ends in `blocked` and writes nothing.
  - A park only sets the state.
  - A prompt gets only a defined safe answer, after a macrotask delay. Any other prompt stays pending and is listed.
- **No new product questions.** The rulings Q3, Q4, Q5, O-1, O-2, O-4 and O-5 are applied and not re-asked.

## Requirements and scope
As r1, D-5, D-6, D-9 (as Q3/O-1 amend it), D-10 drain, D-11, D-12, D0 §2/§3/§9, I-3, I-6/I-16, I-9, I-11, I-19, MC-14630..14635, MC-14655..14660, MC-14216 and MC-14640.

Rulings applied:
- O-1: only a gone schedule or a gone conversation is discarded. Read-only, workspace and `full` holds stay held.
- O-2: an unreadable binding counts as not the runner for storage writes, logged once.
- O-3: substitution answers with the coded 400 on an unreadable binding, logged once.
- O-4: if P-1 cannot run, the Stage 8 backstop moves to a follow-up.
- O-5: I-17 and I-18 come later.

Out of scope: #2570, the I-10 server widening, and unpair UI.

## Approach and stages (one coder, in order)

**Stage 1: runner shell and headless alerts.**

New `S/runnerPage.ts`, with no heavy imports:
- `isRunnerPage()` is true for `location.hash === '#risu-runner'`, read once per page life.
- `installRunnerHooks()` runs at the top of `loadData` and only at the marker. It defines `window.__risuRunner`:
  - `enrol(code)`;
  - `tick`, which adds 1 every 10 s;
  - `bootId`;
  - `state`, one of `enrolling|booting|running|parked|reloading|unpaired|blocked`;
  - `reason`;
  - `prompts`, the pending headless prompt types;
  - `notices`, a ring of the last 20.

Enrol (`nodeStorage.ts runAuthCheck`):
- At the marker, `unset` and `incorrect` never prompt, set or log in. They await the enrol promise.
- `enrol` POSTs `/api/schedule/runner/enrol {code, publicKey}`.
- 200 gives `{ok:true}` and moves to `booting`.
- Every other answer gives `{ok:false}`, stays `enrolling` and puts the status in `reason` (E7). That covers 400, 429, 5xx, a network failure and a timeout.

`requestRunnerReload(cause)` is the page's only reload. It sets `reloading`, then calls `location.reload()`. The spacing is kept in `sessionStorage`.
- `idle`: parked or `tree-replaced`, no ticket held, no `runClaimed` in flight, at most once per 30 s.
- `retry`: `blocked`; the wait is min(60 s × 2^n, 15 min), and `running` resets n.
- While a ticket is held, it only records the cause.

Watchdog: if the page is still `booting` 180 s after enrol settles, or after install when the key is already known, it moves to `blocked` with `reason:'boot-timeout'`.

Headless prompts (`alertPrompts.ts`). `setHeadlessPrompts(true)` is called only by `installRunnerHooks`. `askPrompt` never shows anything, and answers per type:
- A prompt with a `cancelAnswer` gets that value: update offer `later`, tool approval `deny`, stdio consent `decline`, any select or input given `options.cancel`.
- An `ask` prompt (`alertConfirm`) gets `'no'`. That reads as false, and `onStop` never runs.
- Every other prompt is never answered: it stays pending, is listed in `prompts` and is logged once. This covers select or input without a cancel, `addchar`, `chatOptions`, `selectChar`, `cardexport` and `selectModule`. An abort signal still withdraws a prompt as it does today.
- Answers arrive through `setTimeout(…,1000)`, never inside the executor. A re-ask loop therefore runs at most once per second, and timers and `tick` keep moving.
- From the 21st answer of one type in a page life, that type stays pending.
- A notice (any type that is not a prompt and not `none|toast|wait|progress`) is acked 1 s after it shows and copied to `notices`.
- `openURL` refuses at the marker.

O-6 survey: the coder greps for waits outside `askPrompt` (known so far: `alertStaleAccountNotice` and task-result waits). A wait that only needs an acknowledgement resolves; any other stays pending and is listed. The result goes in the PR.

**Stage 2: no-commit and currency proof** (critical; `SL`, `saveActive.ts`, `BD`).

The no-commit outcome:
- `Store2SaveContext` gains `noCommit` (`saveActive.ts`). `BD` sets it beside `fastForward` from the dispatch dep `runner:true`.
- In `attemptRun`, after the park decision (`SL:2119-2121`) and before `requestOf`/`planOf`, the pass returns `withheld`.
- `pass()` handles `withheld` this way: no `port.saved`, no `settleUnsavable`/`settleItems`, 0 retries, no activity, and the marks are dropped, not folded back.

Invariants (E1):
- readCommit, judge, the fast-forward and the park decision all run before `withheld`.
- The ff-revert guard (`:2203-2211`) runs after `planOf`, so the runner never reaches it; that is harmless.
- `snapshotTaken` clears the content flag, so `isDirty()` is false and the loop does not spin.
- A fast-forward still compares `db` with `encoder.acknowledged()` (`fastForward/index.ts:273-285`), so a divergence still parks.

F1 currency proof: `withCurrentTree<T>(judge:()=>T): Promise<{current:true,value:T}|{current:false}>`.
- Its reader is set in `runStore2SaveLoop` the way `isSaveLoopParked`'s is; with no loop it answers `{current:false}`.
- It runs under `port.withWriteLock`. It answers `{current:false}` when parked, when `stopped`, or when `encoder.pendingKey !== null`.
- Otherwise it reads `committer.readCommit()` afresh and runs `classifyCommitRead`. The tree is current only if the read is `parsed`, its `current` is not null, and `current.key === encoder.manifestKey`.
- A failed read or a `PreviousUnavailableError` answers false.
- When current, `judge()` runs synchronously in the same locked stretch.
- It never calls the loop's `judge` and touches no loop state: `peerSignal`, baseline, epoch, consent.

Why the proof holds:
- The record was appended after the runner ran on some committed tree C_r.
- The read comes after the listing, so the store's current tree is C_r or later.
- If that current tree lacks X, X was removed after the run.
- Fast-forwards and commits take the same lock, so the `db` being judged is the tree the read proved.

Alternative rejected: a tree position carried in the record (Gate 1's other option). It needs a field in the S3a-1 record `blob`, which is a persisted shape. Its lineage proof is also unproven across a line change, so a dead reply would be held for ever.

**Stage 3: runner boot policy** (F4; `BD`, new `src/ts/storage/store2/ui/runnerBootUi.ts`, `src/main.ts`).
- `Store2DispatchDeps.openOnly`: in `round()`, before the switch, any decision other than row 5 calls `stop('runner-refused', …)`, read-only and blocked decisions included. No seed, convert, foreign clear or offer runs.
- `main.ts` passes `isRunnerPage() ? runnerDispatchDeps() : <today's deps>`. The runner's deps:
  - `ui: createRunnerBootUi()`;
  - `markerOwnerProbe: () => null`, so row 5's `clearGoneForeignMarker` is false (`BD:756-767`) and the loop gets no probe;
  - no `importBackup`;
  - `openOnly` and `runner`.
- `createRunnerBootUi()` never shows a screen:
  - `blocked`, `recovery` and a `too-new` notice each set `blocked` and a reason;
  - `confirmFlaggedOpen` answers `decline` and sets `blocked`;
  - `foreignMarker` answers `wait`;
  - every first-life question declines.
- Its `peer` (F3):
  - `parkedClean`, `moduleEdited` and `moduleNotSaved` only set the state or log;
  - it has no `resolve`, so a conflict parks (`fastForward/prepare.ts:756-760`);
  - it has no `autoExport` and no `foreignMarker`;
  - `decide` sets `parked` and returns a promise that never settles, so `SL:1412` never reaches `exportThisTab` or `reload`;
  - `exportThisTab` answers `'declined'` and `reload()` calls `requestRunnerReload('peer')`. Neither is reachable.
- A Node row 5 open writes nothing:
  - the owner id is fresh (`session.ts:205-214`), so `runBootClear` cannot match (`boot.ts:200-207`);
  - there is no Node reflush (`session.ts:296`).

**Stage 4: transport and runner start.**
- New `S/nodeRunnerTransport.ts` mirrors `scheduleStateNode.ts call()`.
- `bootNodeRunner` reads the runner state:
  - `isMe:false` sets `unpaired`, and nothing else runs;
  - `isMe` builds the owner `{host:'node-runner'}` and `createStateFileClaimPort` (`scheduleState.ts:426-443`), then runs the boot pass, starts the runner and sets `running`.
- A heartbeat every 30 s. A 403 `replaced` stops the runner and sets `unpaired`.
- New `S/nodeRunnerPoll.ts` polls every 2 s while a ticket is held. It compares `runs.on`, `cancels[X]` and `restoreGen` through a doc-read export added to `scheduleStateNode.ts` (a wrapper of `getState`), then calls `abortScheduledRuns`.
- An observer maps `isSaveLoopParked()`/`isSaveLoopTreeReplaced()` (`SL:713-726`) to `parked` plus `requestRunnerReload('idle')`.
- The runner registers no intake, drain or poller.

**Stage 5: run path** (`scheduledRun.ts`), as r1 Stage 4.
- The run gets the Node seams. None of the store2 writers runs on Node, and the prompt carries the schedule text.
- Usage is accumulated, and the reply is bounded to `turnBudget`.
- The append uses the same key and bytes, with the header `at` fixed at the first build. It is retried until min(240 s, deadline). `done` is set only after a 200.
- Pre-claim checks:
  - `key-reference`: a shared helper from `schedulePrepare.ts:371-382`, skipped for plugin models;
  - `stamp-unknown`;
  - `outbox-full`.
- The I-9 loop seam and the I-19 `executedTool()` gate.

**Stage 6: intake and dead discard** (`scheduleIntake.ts`, new `S/nodeIntakeHost.ts`, `S/nodeOutboxDrain.ts`).
- As r1 Stage 5: `acceptsReadRule`, Node `replay`, I-11 `afterImport`, the dropped drain (MC-13930), the triggers (boot, visible, revision change) and the status accessor.
- Dead discard is Node only, with the seams `proveDead` and `discardDead`. When `blockedBy` answers `id` or `conversation`, the page calls `withCurrentTree(() => deadOf(blob, root))`. A tree that is not current means held: no notice, nothing consumed.
- `deadOf` first repeats the sealed, restoring, root, `cannotSave` and stamp checks. It then answers `dead` only when one of these holds:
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
- A delete the page has not committed yet counts as gone: the person deleted the item on this page.

**Stage 7: copy and export.**
- As r1 Stage 6: the Node branch of `exportScheduledReplies.check()`, the outcome copy and the 6 en keys.
- The translator then writes the 7 locales, checked by localeParity.

**Stage 8: server, after P-1.** As r1 Stage 7.
- `checkAuth` stashes `req.authKeyHash`.
- New `runnerWriteGuard.cjs`.
- The refusal is in-handler, at 12 sites covering 14 routes (E3):
  - `POST /api/write` and `/api/write-checked` (`handleWrite`);
  - `GET /api/remove` and `/api/remove-checked` (`handleRemove`, which decodes every name first);
  - `POST /api/upload/begin`, `/append`, `/commit`, `/abort`;
  - `POST /api/touch`;
  - `POST /api/export/begin`, `/append`, `/finalize`, `/abort`;
  - `GET /api/export/status`.
- `POST /api/export/download` takes only a ticket (`SRV:3545`); the finalize refusal covers it.
- Substitution: `isResolvableName` treats the runner key, and a `BindingIoError`, as not resolvable. Either gets the coded 400.

## Expected files (exact coder grant)
**Prod, new:**
- `S/runnerPage.ts`, `S/nodeRunnerTransport.ts`, `S/nodeRunnerPoll.ts`, `S/nodeOutboxDrain.ts`, `S/nodeIntakeHost.ts`
- `src/ts/storage/store2/ui/runnerBootUi.ts`
- `server/node/runnerWriteGuard.cjs`

**Prod, edited:**
- `src/main.ts`
- `SL`, `src/ts/storage/store2/saveActive.ts`, `BD`
- `src/ts/storage/nodeStorage.ts`, `src/ts/bootstrap.ts`, `src/ts/alertPrompts.ts`, `src/ts/globalApi.svelte.ts`
- `S/scheduledRunBoot.ts`, `S/scheduledRun.ts`, `S/scheduleIntake.ts`, `S/scheduleHostLifecycle.ts`, `S/schedulePrepare.ts`, `S/scheduleNoticeViewer.ts`
- `S/scheduleStateNode.ts` (the doc-read export only)
- `S/runNotices.ts`, `S/runCopy.ts`, `S/scheduleRunEvents.ts`
- `src/ts/drive/exportScheduledReplies.ts`, `src/lang/en.ts`, `SRV`

Not edited: `productionBootUi.ts`, `alert.ts`, `session.ts`.

**Tests, new:**
- `S/tests/nodeRunnerPage.test.ts`, `S/tests/nodeRunnerBoot.test.ts`, `S/tests/nodeRunnerRun.test.ts`, `S/tests/nodeIntake.test.ts`, `S/tests/nodeOutboxDrain.test.ts`
- `src/ts/storage/tests/store2/saveLoopRunner.test.ts`, `src/ts/storage/tests/store2/runnerBootDispatch.test.ts`
- `src/ts/alertPrompts.headless.test.ts`
- `src/ts/storage/tests/nodeRunnerBackstop.test.ts`, `src/ts/storage/tests/nodeRunnerSecretRefusal.test.ts` (N-7)
- `src/ts/drive/tests/exportScheduledRepliesNode.test.ts`

**Tests, edited:** `S/tests/scheduledRunBootNode.test.ts` and `S/tests/scheduleIntake.test.ts`; `exportScheduledReplies.test.ts` only if a helper moves.

**Translator:** `src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts`.

**Probe:** scratch under `%TEMP%\nodes3a2\probe\` only.

## Invariants and compatibility (critical contracts, opus-reviewer)
| Contract | Failure if broken |
|---|---|
| C-1 No-commit: the runner never commits or fires next-commit callbacks; it still fast-forwards and parks | waiters report `covered` for unstored data; or the runner runs on a stale tree |
| C-2 D-5 order; same key and bytes | `done` with no record (MC-13931) |
| C-3 Discard only under a proven current tree, a strict "gone", and the notice before the consume | a live reply is discarded by a page behind the peer (F1), or an unreadable list or a placeholder is read as deleted (F2) |
| C-4 Runner key 403 on the 14 routes; viewer keys pass; a batch is refused whole | an attended save is refused, or a runner write lands |
| C-5 The marker page never sets the password or logs in | the runner sets the server password |
| C-6 Only row 5 opens; no seed, convert, clear or offer; every other exit is `blocked` | a profile is seeded or converted headlessly (F4) |
| C-7 Park: no export; no reload except idle; none while a ticket is held | a `.bin` is built on the runner, or a run is cut by a reload (F3, D-12, T3-23) |
| C-8 Prompts: never option 0, never yes, never answered in a microtask | `''` picks `reload`, or a spin freezes `tick` (F5) |

Compatibility:
- Android intake keeps its 4 stream kinds and its holds. With no `proveDead`, held stays held (T3-26).
- Tauri is unchanged.
- The attended boot is unchanged: `openOnly` and `runner` are absent off the marker.
- `.bin`/`.rtb` and the persisted formats are untouched, and MC-350 is unaffected.
- `withCurrentTree` only reads.

**P-1 gate (before Stage 8 merges; diagnostic, scratch).**

Setup:
- Scratch cwd with the branch `dist/` and an empty `save/`. The worktree's `server.cjs` runs with `--require %TEMP%\nodes3a2\probe\reqlog.cjs`.
- reqlog logs `{t, method, path, status, keyHash|'none'|'unknown', filePath}`. The hash is `sha256(JSON.stringify(pub))` (`SRV:793`).
- Unauthenticated and unknown-key requests are counted (E5).
- Own Chrome under `%TEMP%` with `--headless=new` (D0 §2), a mock model port and synthetic data.

Phases:
- A: login, enrol over CDP, 30 min idle, `state` is `running`.
- B1: an attended chat edit; the runner fast-forwards and stays `running`.
- B2: a conflicting edit, or a restore that replaces the tree. `state` becomes `parked`, then reloads within 30-60 s and is back to `running`.
- C: B1 and B2 again with Stage 8 on.
- D: a runner on an empty `save/` ends `blocked`.

Must hold:
- zero write-class requests (`/api/write*`, `/api/remove*`, `/api/upload/*`, `/api/touch`, `/api/export/*`) from the runner hash, `none` or `unknown`, in phases A-D;
- zero 403 `runner-read-only` in phase C;
- `prompts` is empty.

Any runner write names a writer for Stage 2, and the probe repeats.

## Acceptance scenarios and required tests
- **No regression reproducer exists.** At `6191496ce` there is no runner page, no Node intake (Node runs are refused at `scheduledRun.ts:631`) and no headless mode. Each new-rule test fails pre-change only because the rule is absent; its mutants prove it.
- **Fixtures (MC-329):**
  - outbox records are written by the S3a-1 server via `nodeServerFixture`, from headers the Stage 5 seam builds;
  - keys come from `nodeScheduleKeys.ts`;
  - store2 states come from the real dispatch (`realDispatchBoot.test-helpers.ts`, `store2SaveKit.ts`).

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| N-1 | Hooks only at the marker. `tick` +1/10 s. Enrol 200 → `booting`; no login, set_password or prompt. 400, 429, 500, network or timeout → `{ok:false}`, `enrolling`. Watchdog → `blocked` | new rule | none (absent) | fake fetch, timers |
| N-2 | Zero commits. `port.saved` not called. Next-commit waiter unresolved. A descending peer fast-forwards; a non-descending one parks. `isDirty()` false after `withheld`. Pass count bounded over 60 s | new rule + compat guard (saveLoop suites, before and after) | none | saveLoop kit |
| N-3 | Runner boot skips the boot writers (r1 list) | new rule | none | boot spies |
| N-4 | Dead discard: (a) tree lacks X and the read names a newer `current`, with no peer signal → held, no notice, no consume; (b) proven current and X gone → notice, then `as=deliver`, then ack; (c) container, absent, unreadable entry, inert X → held; (d) placeholder, read-only, workspace, `full` → held; absent from the array or tombstoned → discarded; (e) `pendingKey` set or parked → held; (f) Android without the seam → held | new rule; (f) compat guard | none | intake seams over fixture records; proof fake |
| N-5 | Node export: absent → none; 1 record → confirm names 1; listing 500 → unchecked; Android unchanged | new rule + compat guard | none | export seams |
| N-6 | `refuseRunnerWrite`: name-less refused; batch with one refused name refused whole; bad hex refused | new rule | none | unit |
| N-7 | Runner `${NAME}` on `/proxy2` and stream jobs → coded 400, nothing forwarded; viewer unchanged; no reference → no binding read; `BindingIoError` → 400, logged once | new rule | none | fixture, `RISU_X_KEY` |
| N-8 | I-9, I-11, I-19 seams | new rule | none | seams |
| N-9 | `withCurrentTree`: false with no loop; false with an unread peer commit; true after the fast-forward; false with `pendingKey` or parked; `judge` under the lock (a queued fast-forward waits); loop state unchanged | new rule | none | saveLoop kit |
| N-10 | Runner dispatch: empty store, legacy main file, backups only, foreign marker row 9, flagged tree, too-new → zero mutating backend calls (`recordingBackend` spy), `mayHaveWritten` false, `blocked`. Row 5 with a gone foreign marker opens without clearing | new rule | none | real dispatch, synthetic store |
| N-11 | Unsaved runner park: 0 `autoExport`/`exportThisTab`, 0 `reload`, `decide` pending, `parked`. Idle reload: a held ticket → none; after release → one; again within 30 s → none. `blocked` retry doubles up to 15 min | new rule | none | saveLoop kit, runner seams, timers |
| N-12 | Select without cancel → pending and listed, never `''`. Confirm → false, `onStop` not called. `cancelAnswer` types → cancel. `for(;;)` re-ask loop: 10 s → ≤10 answers and `tick` advances. 21st answer of a type → pending. Notice acked after 1 s. Abort withdraws as today. Off-marker unchanged (`alertPrompts.test.ts` before and after) | new rule + compat guard | none | fake timers |
| T3-3..T3-27 (r1 rows) | as D0 §9; T3-12 is extended by N-12 and T3-23 by N-11 | new rule | none | as D0 |
| T3-22 | Node run: zero `/api/write*`; idle or parked runner: no commit, no sweep; server: runner key 403 on each of the 14 routes, viewer accepted | new rule | none | two-key fixture |
| T3-25, T3-26 | as D0 | compat guard + seam rule | passes before | as D0 |
| G-1 | `nodeRoutesUnchanged`, `nodeGuardedRoutes`, the boot and dispatch suites | compat guard | passes before and after | existing |

## Mutants to kill
| Mutant | Must fail |
|---|---|
| `withheld` calls `port.saved`; the flag is checked before judge; the marks are folded back | N-2 |
| Discard without the proof; the proof uses `acknowledgedManifestKey()` (no fresh read); the proof ignores `pendingKey` or park; the proof calls the loop's `judge` | N-4a, N-9 |
| "Schedule gone" via `runIdsOf`; container or absent list read as empty; an inert entry ignored | N-4c |
| A placeholder or read-only conversation discarded; the tombstone ignored | N-4d |
| The notice after the consume, or missing; a second notice in one page life | N-4b |
| `openOnly` removed (row 1 seeds); the runner gets `markerOwnerProbe`; flagged open answers `continue` | N-10 |
| `autoExport` defined; `decide` resolves; a reload while a ticket is held; spacing ignored | N-11 |
| A select answers `''`; the answer is given in a microtask; the cap is removed; confirm answers yes | N-12 |
| Login, set_password or a prompt at the marker; 429 read as ok | N-1 |
| A skipped boot writer re-enabled | N-3 |
| r1 mutants for C-2, C-4, N-5, N-6, N-7 and T3-26; the D0 §9 rows | as r1 |

## Risks and trade-offs
- **Two critical store2 files change** (`SL`, `BD`). The change is narrow: one outcome, one read-only export and one dispatch guard. N-2, N-9, N-10 and the existing suites cover it.
- **Proof cost:** one commit-key GET under the lock, per held `id`/`conversation` record. This is rare.
- **A parked runner's loop stalls on `decide`.** This is by design: the idle reload ends it, after the ticket.
- **A pending headless prompt can hold a run.** `prompts` exposes it to the S4a supervisor.
- **Page-side store2 write barrier, rejected.** The option was a read-only backend wrapper. The server backstop (Stage 8) is the enforcing layer, and the wrapper would add `session.ts` to the critical diff. If O-4 moves Stage 8 out, the write evidence rests on N-2, N-10, P-1 and the S4a soak.
- **Size is about 30 % over r1.** A split point exists along the O-4 line, but I do not recommend one: the auth change is small.
- **Limitations for the PR body:**
  - L-i, L-l, L-n, L-p, L-f, heartbeat-500;
  - `/#risu-runner` opened by a person waits for enrol;
  - after a failed consume, the dead-reply notice can repeat in a later page life.

## Rewrite alternative
Gate 1's "Simpler path" names a structural cause: the full SPA is booted headless. Its bounded remedy (an injected headless boot UI and peer, with `askPrompt` as the last resort) is adopted above as the patch path.

The rewrite beyond that would be a separate runner entry: `runner.html` with a minimal boot covering auth, `openOnly` dispatch, the `noCommit` loop and the runner, and no `App.svelte`.
- It removes the skip list and all headless prompt paths.
- It costs a second boot sequence that must track the `loadData` order (+500-800 prod), plus Vite entry changes.
- Not recommended now. Revisit after the S4a soak if `prompts` or reloads show SPA leakage. This is an MC-697 candidate, and the maintainer decides it.

## Finding dispositions (answers to Gate 1 r1)
| Finding | Disposition and change | Test or mutant |
|---|---|---|
| F1 | ADDRESSED: `withCurrentTree` does a fresh read under the lock, after the listing. It requires `current === manifestKey`, no pending attempt and no park, and judges in the same stretch (Stages 2 and 6) | N-4a, N-9; proof mutants |
| F2 | ADDRESSED: strict schedule-gone and conversation-gone rules; placeholder, container, absent and unreadable are held | N-4c, N-4d |
| F3 | ADDRESSED: headless peer; no `autoExport`; `decide` never settles; idle reload is the only reload, none while a ticket is held | N-11 |
| F4 | ADDRESSED: `openOnly`, null probe, no import, `blocked`, retry reload and watchdog | N-10, N-1 |
| F5 | ADDRESSED: per-type answers, otherwise pending; 1 s macrotask; cap of 20; notices acked | N-12 |
| E1 | ADDRESSED: Stage 2 invariants reworded | N-2 |
| E2 | ADDRESSED: added `saveActive.ts`, `main.ts`, `runnerBootUi.ts`, the `scheduleStateNode.ts` export and the N-7 file; `productionBootUi.ts` is not needed (own file) | — |
| E3 | ADDRESSED: 14 routes and 12 sites enumerated; download is covered by finalize | T3-22 |
| E4 | ADDRESSED: under O-4, the guard module, the 12 handler edits, N-6 and the server half of T3-22 move; the `checkAuth` stash stays (substitution and N-7 need it). The skip list's native evidence then rests on the S4a soak | Open items |
| E5 | ADDRESSED: phases B1, B2 and D asserted from `state`; `--headless=new`; unauthenticated and unknown requests counted | P-1 |
| E6 | ADDRESSED: premise upgraded | — |
| E7 | ADDRESSED: every non-200 and every transport failure → `{ok:false}` | N-1 |
| Non-blocking | O-3 log-once: adopted. Quiet net cadence: not adopted (the net is the feed backstop). Coded 400 → `skipped:key-reference`: not adopted (post-claim outcome semantics are D0's; S4a may take it) | — |

## Premises
| Premise | Status |
|---|---|
| Park runs `autoExport` then `decide`; an out-of-offer answer reloads; `decide` is awaited | REOPENED VERIFIED `SL:1389-1448,3168-3177` |
| `collect` false parks a conflict | REOPENED VERIFIED `fastForward/prepare.ts:756-760,959-961` |
| `judge` mutates loop state; reader pattern; `acknowledgedManifestKey` is not a fresh read | REOPENED VERIFIED `SL:703-808,940-978` |
| `runIdsOf` drops unreadable entries and empties a container; a delete writes the array | REOPENED VERIFIED `scheduleList.ts:83-106`, `scheduleStore.ts:35` (grep COMPLETE outside tests) |
| `getSavedConversation` folds placeholders; a placeholder has an `id` | REOPENED VERIFIED `conversationStore.ts:77-84`, `conversationModel.ts:139-150` |
| Row 1 seeds without UI; foreign and gone clears; recovery stops | REOPENED VERIFIED `BD:564-830` |
| A Node open writes nothing (fresh owner, no reflush) | REOPENED VERIFIED `session.ts:205-214,296`, `boot.ts:200-207` |
| Boot deps are injected in `main.ts` | REOPENED VERIFIED `src/main.ts:46-50` |
| A select or input without a cancel resolves `''`; confirm compares with `'yes'` | REOPENED VERIFIED `alertPrompts.ts:193-226`, `alert.ts:393-406,559-600` |
| The record `blob` is opaque but validated as v1 | REOPENED VERIFIED `scheduleOutbox.cjs:395-435` |
| 27 mutating routes; the 14 storage routes | REOPENED VERIFIED (grep `^app.(post\|put\|delete)`, plus the GET removes) |
| No test reads `server.cjs` as text | INHERITED FROM Gate 1 r1 E6 |
| Auth check prompts; the claim port reaches Node; `checkAuth` can stash | INHERITED FROM r1 (Gate 1 confirmed) |
| P-2..P-5; the `resolveAbandonedClaims` host | INHERITED FROM SIZING / r1 (T3-3) |

## Open items
- **No new product questions.**
- **D0 S4a-table amendment (design, not product):** `state` gains `booting` and `blocked`, plus `reason` and `prompts`. The S4a supervisor reads them. Recorded in the PR.
- **O-4 fallback (E4):** if P-1 cannot run, `runnerWriteGuard.cjs`, the 12 handler edits, N-6 and the server half of T3-22 move to the follow-up. The stash, the substitution refusal and N-7 stay.
- **O-6 survey:** the coder runs it in Stage 1, and the result goes in the PR.
- **Device rows:** none on phones (T3-26 and N-4f are the guards). On the PC: P-1. S4a owns the soak.
- **Artifacts:** this file only. No repository write, git or index operation.
