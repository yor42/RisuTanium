STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# PLAN S3a-2 (#2452, page half of Node always-on S3a), r1

Designer, 2026-12-22. Worktree `nodes3a2` at `6191496ce`, read only. `S/` = `src/ts/process/utility/schedules/`, `SRV` = `server/node/server.cjs`. By reference: D0 r6 (`Agents/stages/2395/D0-DESIGN.md`, "D-n", "T3-n"), SIZING-S3a, discovery (`%TEMP%\nodes3a2\discovery.md`). Labels: VERIFIED (source read here), INFERRED, DESIGNED NOT DEMONSTRATED.

## Summary
- Sizing: **900-1,150 prod / 1,400-1,800 test** (SIZING 690-960 + Q5 30-60; growth: enrol hook in the auth check, dead-reply discard, backstop helper module, substitution refusal). One coder, seven stages; translator after the coder for 7 locales.
- Ships dark: `nodeCommandsOpen()` untouched (MC-14540), so no Node arm exists and no run fires in production. Attended Node pages do gain one empty outbox listing per boot/visible/revision change and one intake pass per backup.
- Two plan corrections to discovery (VERIFIED): (1) the no-commit seam must not return `{kind:'saved'}`: `pass()` then calls `port.saved` (`saveLoop.ts:2436-2437`), which fires next-commit callbacks ("the pass's data is in the store", `:331-337`); (2) a runner page's first boot meets `runAuthCheck`, which prompts for the password (`nodeStorage.ts:389-422`), so `enrol` must hook the auth check, before the database loads.
- Runner-page mode is keyed to the `#risu-runner` marker at load (synchronous), not to `isMe`: `saveDb()` starts at `bootstrap.ts:570`, before any network role check. `isMe` gates only firing.
- Out: #2570, I-10 server widening, I-17, I-18 (offers). In: I-3, I-6/I-16, I-9, I-11, I-19; I-15 already met.
- Open: 4 items (O-1 product, O-2/O-3 error behaviour, O-4 P-1 fallback scope), 1 offer (O-5).

## Requirements and scope
D-5, D-6, D-9 (as amended by Q3), D-10 drain, D-11, D-12, D0 §2 Role/Hang, §3 runner list, §9 S3a obligations and S4a inputs table (`D0:575-584`), PLAN-S3b-S4a I-3, I-6/I-16, I-9, I-11, I-19, MC-14630..14635, MC-14655..14660, MC-14216 (runner refuses `${NAME}`), MC-14640 (plugin models never refused), Q3/Q4/Q5 answers. Unpair (MC-14655): S3a-2 ships no UI and no page unpair function (no caller until S4b); the runner reacts to unpair through the heartbeat 403 (T3-7).

## Approach and stages (one coder, in order)

**Stage 1, runner page shell.** New `S/runnerPage.ts` (no heavy imports): `isRunnerPage()` reads `location.hash === '#risu-runner'` once per page life; `installRunnerHooks()` defines `window.__risuRunner` only at the marker: `enrol(code)` -> `{ok}`, `tick` (+1 every 10 s from install), `bootId` (random per life), `state` in `enrolling|running|parked|reloading|unpaired`. Installed at the top of bootstrap, before the first storage access. `nodeStorage.ts runAuthCheck`: at the marker, `unset`/`incorrect` never prompts, sets or logs in; it awaits the enrol promise (`POST /api/schedule/runner/enrol {code, publicKey}` with the page key; 400 answers `{ok:false}` and stays `enrolling`).
**Stage 2, no-commit and no-maintenance (critical).** `saveLoop.ts attemptRun`: after the park decision (`:2119-2121`) and before `requestOf`/`planOf` (`:2131-2137`), a context flag `noCommit` returns a new outcome (`withheld`) handled in `pass()` as: no `port.saved`, no `settleUnsavable`/`settleItems`, retries 0, not activity, marks not folded back (no spin). readCommit, judge, fast-forward, park and `ff-revert` order unchanged before it. Flag set in `bootDispatch.ts:444` beside `fastForward` from `isRunnerPage()`. `bootstrap.ts`: at the marker skip `startStore2Maintenance` (`:664`), `startAvatarThumbSweep`, `sweepVectorsAtBoot`, `startReminders`, `applyUsageRetention`, `reconcileChatDraftsAtBoot`, `handlePendingRealmLink`; the probe's attribution may add names. Headless prompts: at the marker `askPrompt` (`alertPrompts.ts:220`) answers each prompt type's cancel at once; notice waits (`alertEndMessage` waiters) resolve; `openURL` (`globalApi.svelte.ts:2554`) refuses.
**Stage 3, transport and runner boot.** New `S/nodeRunnerTransport.ts` mirroring `scheduleStateNode.ts call()` (timeout, rate-limit retry, test setter): runner GET, heartbeat, outbox append/list/body/consume. `scheduledRunBoot.ts bootPage`: Node + marker -> `bootNodeRunner`: GET runner; `isMe:false` -> `unpaired`, nothing else; `isMe` -> owner `{host:'node-runner'}` (verify against `resolveAbandonedClaims`), `createStateFileClaimPort` (routes to the Node backend through `updateScheduleState`, `scheduleState.ts:426-443`, VERIFIED), boot pass, runner with Node seams, heartbeat every 30 s (`zone`; 403 `replaced` -> `runner.stop()`, `unpaired`), cancel/`restoreGen` poll every 2 s while a ticket is held (new `S/nodeRunnerPoll.ts`, compares `runs.on`, `cancels[X]` slot+slotAt, `restoreGen` vs the grant view; calls `abortScheduledRuns`), idle reload (parked or `tree-replaced` via `saveLoop.ts:703-730`, no ticket and no `runClaimed` in flight, at most once per 30 s via `sessionStorage`). Registers no drain, intake, dropped drain or poller; `outcomes` is a no-op.
**Stage 4, run path** (`scheduledRun.ts`). `pass()` accepts `node` only with seam `nodeRunner:true`. Node seams: `isVisible:()=>true`, notify = `createNoticeNotifier` (S2), delivery seam (I-10 shape: `kind` union and optional `needs` in the type; S3a-2 produces only `reply`). Node: no `appendUserTurn`/`reloadOpenConversation`/`addUsageTo`/`settleAssistantTurn`/`saveAndWait`; prompt carries the schedule text (`promptMessages(copy, saved, item.text)`); `schedLast` and the end `utilityCannotSave` refusal Tauri-only; usage accumulated over attempts into `readRule.usage`; text bounded to `turnBudget`; append with the same key/bytes retried until min(240 s, minutes deadline) then settle `done` only after 200 (D-5 table, D-11). Pre-claim (Node only, after `staticReason`): `key-reference` via the Android step 5.2 rule on a preview request, extracted to a shared helper (`schedulePrepare.ts:371-382`), skipped for plugin models (MC-14640; the server refusal covers them); `stamp-unknown`; `outbox-full` from GET runner. I-9: `seams.loopFor(item, signal)` default `newToolFreeLoop`; I-19: the retry loop asks the loop `executedTool()` (tool-free: false) before retrying.
**Stage 5, intake.** `scheduleIntake.ts`: read-rule check (`:375`) becomes seam `acceptsReadRule` (Android: the four stream kinds; Node: `node-text` v1); `needs` check before import; Node `replay` (UTF-8, `rule.usage`); I-11 `afterImport(key, blob)` after the covered commit, before consume. Node host (D-6, listing cache E8). Dead discard (Q3, Node only, seam `discardDead`): hold `id` or conversation absent (scope per O-1) -> one notice then `outboxConsume` (`as=deliver`) then ack, only when the page is not parked and has no peer commit pending (a read exported from the save loop; a stale tree must not discard a live schedule's reply). New `S/nodeOutboxDrain.ts`: list `dropped`, show one notice per record (generic name when the schedule is gone), then `as=dropped` (MC-13930). Triggers: `bootNodeViewer` registers intake + drain when caps report `scheduleOutbox`; runs at boot, on visible (own listener; the Android hook needs the probe open), and inside the viewer drain on a revision change. Status accessor for the export: `registered|absent|pending`.
**Stage 6, copy and export.** `exportScheduledReplies.ts check()`: Node branch first: intake `absent` -> `none`; `pending` -> wait (inside the existing 30 s ceiling); else `runIntakeForCount('export')`, counted as today (dropped records are excluded: MC-14632 discards them). Android path unchanged. `runNotices.ts`/`runCopy.ts`: outcome headline by reason for `outbox-full` and `not-delivered`; `key-reference` reuses `prepareRefusedKey`. New en keys (drafts; ui-copy finalises): `scheduledRuns.outcomeSkippedOutboxFull` "Scheduled run skipped: too many replies are waiting", `scheduledRuns.outcomeFailedNotDelivered` "Scheduled reply wasn't delivered", `scheduledRuns.replyDroppedRestore` "A scheduled reply may not have been delivered because a restore was started" (true for a failed restore, L-n; no "absent" claim), `scheduledRuns.replyDiscardedGone` "A scheduled reply wasn't delivered because its schedule or conversation was deleted", `backupServerRepliesConfirm(total, unreadable)`, `backupServerRepliesUncheckedConfirm` (server, not "this device"). Then translator: 7 locales, localeParity.
**Stage 7, server (after P-1, see Invariants).** `checkAuth` stashes `req.authKeyHash = verdict.keyHash` (no second verify). New `server/node/runnerWriteGuard.cjs`: `decodeKeyName(hex)` (UTF-8, round-trip check), `refuseRunnerWrite(req, res, names, {allow})` (403 `runner-read-only`; `names` null for name-less routes; any refused name refuses the whole request; `allow` empty in S3a-2, the S3b-2 widening point). In-handler calls after the route's own path validation and before any lock or fs call: `handleWrite`, `handleRemove` (all names validated first), upload begin/append/commit/abort, touch, export begin/append/finalize/status/abort. Route lines untouched (nodews overlap). Substitution refusal: `applySecretRefs(req, res, request)` (3 call sites, `SRV:1612,1635,1757`) passes `isResolvableName: (n) => !callerIsRunner() && isResolvableEnvName(n)`, the binding read only on the first reference met; `SecretRefUnavailableError` gives the existing coded 400 (VERIFIED `envSecretRef.cjs:46-52`).

## Expected files (exact coder grant)
Prod: `S/runnerPage.ts` (new), `S/nodeRunnerTransport.ts` (new), `S/nodeRunnerPoll.ts` (new), `S/nodeOutboxDrain.ts` (new), `S/nodeIntakeHost.ts` (new), `S/scheduledRunBoot.ts`, `S/scheduledRun.ts`, `S/scheduleIntake.ts`, `S/scheduleHostLifecycle.ts`, `S/schedulePrepare.ts`, `S/scheduleNoticeViewer.ts`, `S/runNotices.ts`, `S/runCopy.ts`, `S/scheduleRunEvents.ts`, `src/ts/storage/store2/saveLoop.ts`, `src/ts/storage/store2/bootDispatch.ts`, `src/ts/storage/nodeStorage.ts`, `src/ts/bootstrap.ts`, `src/ts/alertPrompts.ts`, `src/ts/alert.ts`, `src/ts/globalApi.svelte.ts`, `src/ts/drive/exportScheduledReplies.ts`, `src/lang/en.ts`, `server/node/server.cjs`, `server/node/runnerWriteGuard.cjs` (new). Tests (new): `S/tests/nodeRunnerPage.test.ts`, `S/tests/nodeRunnerBoot.test.ts`, `S/tests/nodeRunnerRun.test.ts`, `S/tests/nodeIntake.test.ts`, `S/tests/nodeOutboxDrain.test.ts`, `src/ts/storage/tests/store2/saveLoopNoCommit.test.ts`, `src/ts/storage/tests/nodeRunnerBackstop.test.ts`, `src/ts/drive/tests/exportScheduledRepliesNode.test.ts`; edited: `S/tests/scheduledRunBootNode.test.ts`, `S/tests/scheduleIntake.test.ts`, `src/ts/drive/tests/exportScheduledReplies.test.ts` (only if a helper moves). Translator: `src/lang/{ko,cn,zh-Hant,ja,vi,de,es}.ts`. Probe scratch only under `%TEMP%\nodes3a2\probe\`.

## Invariants and compatibility (critical contracts, opus-reviewer)
| Contract | Failure scenario if broken |
|---|---|
| C-1 No-commit: a runner pass never commits, never fires next-commit callbacks, still fast-forwards and parks | `saved` returned early: `afterNextSaveCommit` waiters and `saveAndWait` report `covered` for data never stored; or the flag placed before judge: runner never parks, runs on a stale tree |
| C-2 D-5 order: `done` only after append 200; same key and bytes on retry | `done` with no record: reply lost silently (MC-13931) |
| C-3 Intake: consume only after a covered commit; dead discard only on a current tree, after the notice | a live schedule's reply discarded by a page that has not yet taken the peer's new schedule |
| C-4 Backstop: runner key 403 on every storage write route, viewer keys unaffected, batch whole | an attended save refused (outage) or a runner write lands and parks attended pages |
| C-5 Enrol hook: the marker page never sets the password or logs in | a runner profile sets the server password on a fresh server |
Compatibility: Android intake keeps its four stream kinds and keeps every hold (T3-26); Tauri run path byte-identical behaviour (existing `scheduledRun*` suites green); `.bin`/`.rtb` formats untouched (outbox is device-local, D-2); no persisted format change in S3a-2 (S3a-1 owns record v1); MC-350 unaffected (no Android storage change).
**P-1 gate (before Stage 7 merges).** Probe: scratch cwd `%TEMP%\nodes3a2\probe\cwd` holding a copy of this branch's `dist/` and an empty `save/`; the worktree's `server.cjs` started with `node --require %TEMP%\nodes3a2\probe\reqlog.cjs` (the `nodeServerFixture` `nodeArgs` form). `reqlog.cjs` wraps `http.Server.prototype.emit('request')`, decodes the `risu-auth` payload, keys each line by `sha256(JSON.stringify(pub))` (= `hashJSON`, `SRV:793`), and on `finish` appends `{t, method, path, status, keyHash, filePath decoded}`. Own Chrome under `%TEMP%`, mock model port, synthetic data, no external hosts (S0 setup). Phases: A attended login + runner enrol over CDP (request file, `__risuRunner.enrol`), 30 min idle; B attended module edit parks the runner, idle reload, 5 min; C same with Stage 7 on, 5 min. Must hold: zero write-class requests (`/api/write*`, `/api/remove*`, `/api/upload/*`, `/api/touch`, `/api/export/*`) from the runner hash in A-C, zero 403 `runner-read-only` in C, `state` `running` after C. Any runner write names a writer to gate in Stage 2 and the probe repeats. Fallback: O-4.

## Acceptance scenarios and required tests
No regression reproducers: no defect is reachable at `6191496ce` (Node runs refused at `scheduledRun.ts:631`, no Node intake). New-rule tests fail pre-change only by absence, so each is proven by its mutants. All DESIGNED, NOT DEMONSTRATED. Fixtures (MC-329): outbox records written by the S3a-1 server through `nodeServerFixture` from headers built by the Stage 4 delivery seam; keys via `nodeScheduleKeys.ts`; Android fixtures unchanged.

| Id | Scenario | Class | Fixture |
|---|---|---|---|
| N-1 | Marker: hooks exist only there; `tick` +1/10 s; `bootId` per life; `enrol` 200 -> auth settles, no `/api/login`, `/api/set_password` or prompt; 400 -> `{ok:false}`, `enrolling` | new rule | fake fetch, fake timers |
| N-2 | No-commit: zero commit calls; `port.saved` not called; next-commit waiter unresolved; descending peer still fast-forwards; non-descending parks; flag off = existing suites | new rule + compat guard (suites, before and after) | saveLoop test port |
| N-3 | Runner boot calls none of the skipped boot writers | new rule | boot spies |
| T3-3, T3-4, T3-5, T3-6, T3-7 (runner stop), T3-8, T3-9/10, T3-12, T3-14, T3-15, T3-19, T3-20, T3-21 (drain), T3-23, T3-27 | as D0 §9 | new rule | as D0 |
| T3-22 | Node run: zero `/api/write*`; runner page idle/parked: no commit, no sweep; server: runner key 403 on all 15 handler sites, viewer accepted | new rule | runner seams; fixture two keys |
| T3-25, T3-26 | as D0 | compat guard (before and after) + seam rule | as D0 |
| N-4 | Dead reply (O-1 scope): one notice, then `as=deliver` consume, then ack; parked page or peer pending: held, nothing consumed; Android seam off: held as today | new rule | intake seams over fixture |
| N-5 | Node export: absent intake -> no confirm; one waiting record -> server confirm names 1; listing 500 -> unchecked; Android branch unchanged | new rule + compat guard | export seams, fixture |
| N-6 | `refuseRunnerWrite` unit: name-less refused; batch with one refused name refused whole (allow injected); bad hex refused | new rule | unit |
| N-7 | Runner key `${NAME}` on `/proxy2` and stream jobs: coded 400, nothing forwarded; viewer key unchanged; no reference: no binding read | new rule | fixture, env with `RISU_X_KEY` |
| N-8 | I-9/I-11/I-19 seams: injected loop used; `afterImport` before consume; retry skipped when `executedTool()` | new rule | runner/intake seams |

## Mutants to kill
| Mutant | Must fail |
|---|---|
| Withheld pass calls `port.saved`; flag checked before judge; marks folded back (spin) | N-2 |
| Marker page calls `/api/login`, `set_password` or prompts | N-1 |
| A skipped boot writer re-enabled | N-3 |
| `appendUserTurn` or `addUsageTo` on the Node path; settle before append 200; retry with new bytes | T3-22, T3-15 |
| Plugin model refused by the `key-reference` check | T3-8 (plugin case) |
| Dead discard without the notice, before it, or on a parked/peer-pending page; read-only conversation discarded | N-4 |
| Export counts dropped records; absent intake gives unchecked | N-5 |
| Backstop on first name only; handler missing on upload commit, touch or export finalize; viewer key refused | N-6, T3-22 |
| Substitution refusal skipped for stream jobs; binding read on every proxy request | N-7 |
| Android seam accepts `node-text`; Node seam accepts a stream kind | T3-26 |
| D0 §9 mutants for the rows above | as D0 |

## Risks and trade-offs
- Critical store2 file (`saveLoop.ts`) touched; mitigated by the dedicated outcome and N-2. Local in-memory mutations on the runner (none after Stage 2's skips, INFERRED) could turn fast-forwards into parks; the probe and S4a soak count reloads.
- Binding read per storage write when Stage 7 is on: stat + small read (`scheduleRunnerBinding.cjs:178-215`); chosen over a cache (no stale-cache window; writes already fsync). INFERRED negligible.
- `server.cjs` hunks overlap nodews (W1b): in-handler only, named list above; rebase order per `PLAN-S3b-S4a.md:331`.
- Size is the top of SIZING's range; a split (Stage 7 as its own PR) is possible but not recommended (one auth change, small).
- Limitations (PR body): L-i (Q4), L-l, L-n, L-p, L-f, heartbeat-500 editorial; a person opening `/#risu-runner` gets a page that waits for enrol; prompts raised outside `askPrompt` are not covered (O-6).

## Rewrite alternative
Not required (first plan; no Gate 1 verdict).

## Premises
| Premise | Status |
|---|---|
| `port.saved` fires next-commit callbacks | REOPENED VERIFIED `saveLoop.ts:331-337,2436` |
| Auth check prompts on an unknown key | REOPENED VERIFIED `nodeStorage.ts:389-422` |
| Claim port reaches the Node backend | REOPENED VERIFIED `scheduleState.ts:426-443` |
| `checkAuth` can stash the hash; `verifyToken` returns it | REOPENED VERIFIED `SRV:894,1503-1505` |
| Mutating routes: 27 POST/PUT/DELETE + 2 GET remove in `server.cjs`, none elsewhere in `server/node` | REOPENED VERIFIED (grep, COMPLETE for literal route paths) |
| No exact-text guard pins the edited handlers | REOPENED, PARTIAL (grep of `src/ts/storage/tests` only) |
| `isResolvableName` false refuses every reference | REOPENED VERIFIED |
| Notices show headline + schedule name only | REOPENED VERIFIED `runNotices.ts:158-191` |
| Preview request makes no network call | INFERRED (Android prepare uses it), T3-8 proves |
| P-2 seam location (after park, before plan) | INHERITED FROM discovery, refined here |
| P-3, P-4, P-5 | INHERITED FROM SIZING (T3-25, T3-22 fixture, T3-19) |
| Runner owner host conversion in `resolveAbandonedClaims` | INFERRED, T3-3 |

## Open items
- **O-1 (product).** Q3 says "schedule or conversation was deleted". Recommended: discard only hold `id` and an absent conversation; read-only, workspace-bound and `full` stay held as on Android (they can recover). Alternative: all D-9 `id`/`conversation`/`full` holds. Kind: product ruling.
- **O-2 (error behaviour).** Storage backstop on `BindingIoError`: recommended treat as not the runner and log once (an unreadable binding must not stop attended saves; the no-commit mode is the primary rule); alternative 500 fail-closed as on runner routes (MC-14660 (1) covers only schedule routes). Kind: scope cut within MC-14660 or product ruling if the maintainer prefers.
- **O-3 (error behaviour).** Substitution on `BindingIoError`: recommended refuse with the coded 400 (nothing sent upstream; affects only requests carrying a reference).
- **O-4 (scope).** If the P-1 probe cannot run before the PR: recommended remove Stage 7 from this PR into a follow-up issue ordered before S4b, with the S4a soak's runner-key write count as its evidence (Kind: scope cut). Alternative: ship Stage 7 unprobed (dark until S4a).
- **O-5 (offer).** I-17 (failure names `slotAt` and attempt) and I-18 (claim answer carries remaining day tokens): "Include in this PR" (+40-80 prod, claim port and ledger touch) or "Build later with S3b-2" (recommended; I-17 waits on the journal run-id survey, `PLAN-S3b-S4a.md:450`). I-10 server widening and #2570 stay out (MC-14660, MC-14631 scope cuts; no producer exists, so no MC-329 fixture).
- **O-6 (survey).** Prompt types set on `alertStore` outside `askPrompt`: a code-searcher pass before Stage 2, or the coder greps in Stage 2.
- Device rows owed: none on phones (no Android behaviour change; T3-26, N-5 guards). PC: the P-1 probe (diagnostic, scratch). S4a owns end-to-end and the soak.
- Artifacts: this file only. No repository write; no git or index operation.

## Maintainer rulings after r1 (2026-12-22, asked by the ticket session)
- Q3 discard dead replies with one notice; Q4 accept L-i; Q5 Node backup warning in this PR.
- O-1: discard only when the schedule is gone or the conversation is gone; read-only, workspace-bound and `full` holds stay held (product ruling).
- O-2: an unreadable binding counts as "not the runner" for storage writes, logged once (product ruling).
- O-4: if the P-1 probe cannot run before the PR, Stage 7 (backstop) moves to a follow-up ticket ordered before S4b (scope cut). The substitution refusal is a separate part of Stage 7 and follows the same rule only if it depends on the probe (it does not: it stays).
- O-5: I-17 and I-18 build later with S3b-2 (scope cut). O-3 (substitution on an unreadable binding refuses with the coded 400) is judged inside MC-14660; no question asked.
