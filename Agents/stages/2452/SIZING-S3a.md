STATUS: SIZED (r2; Gate 1 r2 of the delivery revision [EDITORIAL], `Agents/stages/2452/g1-r2.md`, editorials applied), OPEN PRODUCT QUESTIONS (5, for the S3a session)

# S3a sizing packet: Node runner role, tool-free, with outbox delivery (#2452, part of #2395)

Designer nodes3design-des-1, 2026-12-22. r2 answers `Agents/stages/2452/g1-r1.md` ([REJECT]) together with D0 r6, which `Agents/stages/2452/g1-r2.md` accepted [EDITORIAL]. Committed as `Agents/stages/2452/SIZING-S3a.md`. Source read at worktree `nodes3design`, `origin/main` `441e20a1c`; nothing executed except a read-only look at S0's raw request log. By reference: the design is D0 r6 (`Agents/stages/2395/D0-DESIGN.md`), cited as "r6 §x". `S/` = `src/ts/process/utility/schedules/`, `C/` = `src/ts/process/utility/conversations/`. Labels as in r6 (VERIFIED, MEASURED (S0), INFERRED, DESIGNED NOT DEMONSTRATED).

## 1. Summary

- S3a ships the Node runner role dark: commands stay closed (MC-14540, a scope cut), so nothing is reachable in production until S4b. Its evidence is test seams plus `nodeServerFixture` (r6 §9 obligations); the development-only override belongs to S4a.
- Delivery is outbox plus attended import (MC-14630): the runner never writes store2; pages import through the existing intake over a Node `IntakeHost` (r6 §3 D-1..D-13). With two or more attended pages open, each import parks every other open attended page (L-l). MC-14635 keeps the outbox and orders the conversation fast-forward fix (FF-conv, follow-up 18) as its own ticket before S4b; it is not part of S3a.
- Re-estimate: **1,260-1,710 prod / 2,150-2,850 test lines**, against D0 r4's 500-650 / 900-1,200. The same figures are in r6 §9.
- **Recommendation: split** into S3a-1 (server) and S3a-2 (page), each Tier 2 with `opus-reviewer`, S3a-1 first (section 4).
- Five product questions for the S3a session (section 6). Two premises need work before the S3a-2 plan: the attributed P-1 probe and a location survey (section 5).

## 2. Mechanism and subsystems touched

### 2.1 Server (S3a-1)

| Subsystem | Today (VERIFIED at `441e20a1c`) | S3a change |
|---|---|---|
| Schedule state module | `server/node/scheduleState.cjs` (510 lines): wrapper v1 with unknown wrapper members kept (`:38-48`, `:86-92`); `put` in one synchronous turn, guard before rename (`:342-378`, `:462-465`), rename as commit point (`:467-482`); `restore-clear` kind (`:21`, `:104-120`, `:384-401`); holder-only temp sweep (`:197-217`); lease callbacks (`:219-231`) | On a committed `restore-clear`, write a fresh server-owned wrapper member `outboxEpoch` in the same rename (r6 §3 D-10); expose `g(doc)` and the epoch to the outbox (memory on a valid holder, disk otherwise, `view()` `:243-249`) |
| Lease | `server/node/scheduleLease.cjs`: trigger names already include `__schedule-runner.json` (`:23`); `startIfTriggered` (`:275`), `ensure` (`:289`), `writeCheck` used by the guard (`scheduleState.cjs:353`) | Add the pairing request file as a trigger (D0 §2 Mint); outbox writes call the same `writeCheck` |
| New: outbox | none | `server/node/scheduleOutbox.cjs`: `save/__schedule-outbox/<recordKey>.rec` with a server line (epoch), the runner's header line and the body; append in the r6 D-2 order (lease, **equal-record check first**, doc state, caps, temp, S1's full `guard()`, rename, dir fsync); the in-memory epoch advances only after the clear's rename; both consume forms behind the full `guard()` (N2); 409 `schedule-unreadable` on either consume while the doc is unreadable (N3); key-shape validation on every route; list with classification `deliver`/`dropped`/`unreadable` by epoch and `restoreGen`; ranged body read with `len <= 64 KiB`; restore-safe consume (`as=deliver` with the listed `restoreGen`) and drain consume (`as=dropped`); totals recomputed on acquisition; temp sweep. No record is ever rewritten. Injectable fs like S1 |
| New: runner binding | none | `server/node/scheduleRunnerBinding.cjs`: code mint on the request file (10 s stat), in-memory sha256 and expiry, `__schedule-runner-code` (0600), consume order, `__schedule-runner.json`, heartbeat memory, unpair, `scheduleRunnerPaired()` (D0 §2) |
| Auth helpers | `verifyJwt` (`server.cjs:780-830`) computes `pubKeyHash` (`:822`) but returns only ok; `checkAuth` (`:1451-1473`); login appends a key hash and writes `__known_public_key_hashes.json` with a plain `writeFileSync` (`:130-133`, `:1805-1806`) | A variant returning the verified hash; one atomic known-keys writer (temp, fsync, rename) shared by login and enrol; a "runner key" predicate |
| Routes | `GET/PUT /api/schedule/state` (`server.cjs:2310-2332`), `scheduleRouteLimiter` (`:746-752`), `authBeforeBody` (`:86-96`), caps (`:2300-2306`: `scheduleRunner:false`) | Enrol (public, loopback socket, own bucket), `GET /api/schedule/runner` (`isMe`, `heartbeatAgeMs`, `zone`, `outboxFull`), heartbeat, unpair, the outbox routes (r6 §3 D-4), caps `scheduleOutbox:1` and live `scheduleRunner` (r6 §4). Plan detail (Gate 1 r2): adding `scheduleOutbox:1` changes two exact-equality caps assertions, `src/ts/storage/tests/nodeGuardedRoutes.test.ts:152` and `nodeListPrefix.test.ts:139` (reviewer-cited, not re-opened here) |
| Runner-key refusals | No password-change route exists (`server.cjs:1825-1857`), so that C9 item is moot | 403 for the runner key on outbox list, read and consume and on unpair. The storage-write backstop is **not** in S3a-1 (E1): it moves to S3a-2 after the P-1 probe |
| Startup sweep | Top-level `save/` only, two exact shapes (`server.cjs:315-329`); `__exports` precedent (`:116`, `:330-336`); key routes take hex names only (`:1908-1913`, `:2341-2349`, `:2404-2405`) | None: the `__schedule-outbox` directory is invisible to key routes by construction; its temps are swept by the holder |

### 2.2 Page (S3a-2)

| Subsystem | Today (VERIFIED) | S3a change |
|---|---|---|
| Boot | `S/scheduledRunBoot.ts:229-239`: a Node page takes `bootNodeViewer` (`:197-210`, viewer only, no port, no runner) | At `#risu-runner` with `isMe`: a runner boot (owner, Node claim port, boot pass, notify seam, cancel and `restoreGen` poll, heartbeat, `__risuRunner` hooks `enrol`/`tick`/`bootId`/`state`); it registers no intake, drain or viewer poller (T3-6). Viewer boot also registers the Node intake and the dropped drain when caps report `scheduleOutbox` |
| Runner pass | `S/scheduledRun.ts:627-633` refuses all but `tauri`; store2 writes at `:394` (`appendUserTurn`), `:475` (`addUsageTo`), `:604` (`settleAssistantTurn`), `:612` (`saveAndWait`); `schedLast` checks `:444-448`, `:557`, `:576`, `:596`; end refusal on `utilityCannotSave()` `:599-601`; tool-free loop `:438` | Accept `node` on the runner page; a delivery seam: Tauri keeps today's code, Node appends the record then settles (r6 §3 D-5, D-11); prompt with the schedule text as an extra message (`promptMessages`, `:158-167`); `schedLast` and the end refusal Tauri-only; usage accumulated across attempts into the record; skips `key-reference` (Android rule `S/schedulePrepare.ts:371-381`), `stamp-unknown` (`:291-294`), `outbox-full` (pre-claim) |
| Intake | `S/scheduleIntake.ts` (671 lines): `IntakeHost` (`:56-62`), seams (`:65-86`), `blockedBy` guards (`:288-319`), import stretch and order (`:369-427`), `consume` hold (`:423-425`), rows required per occurrence (`:430-432`), pass order `listOutcomes` then records (`:482-486`), strays (`:511-522`), read-rule gate `isStreamParse` (`:162-164`, `:375`), production seams Android-only (`:620-651`) | The read-rule gate becomes a seam (Android: four stream kinds; Node: `node-text` v1); a `needs` check; a Node `IntakeHost` adapter with one cached listing per pass (E8), synthesised rows, ranged read, restore-safe consume, no-op ack; Node production seams (r6 §3 D-6). `importScheduledPair` (`C/conversationStore.ts:405-433`) reused unchanged |
| Triggers | Android visible hook returns unless the probe is open (`S/scheduleHostLifecycle.ts:119-130`); Node viewer poll every 5 s while visible (`S/scheduleNoticeViewer.ts`, `POLL_MS` 5000) | Node intake runs at boot, on visible, and when the poll sees the revision move |
| Dropped drain | none | Lists `dropped`, shows one notice per record (generic name when the schedule is gone), then consumes with `as=dropped` (MC-14632, MC-13930) |
| Restore clear | `nodeClear` (`S/scheduleStateNode.ts:381-420`): `arms` emptied, `restoreGen` raised (`nextGeneration`, `:369-373`); it runs before the store2 restore's `perform` (`src/ts/drive/storeRestore.ts:315-325`) | None on the page; the server renews the epoch in the clear's rename |
| Idle reload, no-commit, no maintenance | Fast-forward parks on conversations, task presets, workspaces (`src/ts/storage/store2/fastForward/prepare.ts:1077-1091`); Node only (`fastForward/index.ts:222-224`) | Runner reload when parked or `tree-replaced` and idle, spaced 30 s; no-commit mode and no store2 sweep or maintenance on the runner page (seams to locate, section 5) |
| Storage-write backstop (E1) | Storage routes accept any signed-in key | After the attributed P-1 probe: 403 `runner-read-only` for the runner key on `/api/write*`, `/api/remove*` (one server predicate, shipped in S3a-2) |
| Headless prompts | (r4 design) confirm/input/select answer cancel, `openURL` refuses | As r4 |
| Copy | `scheduledRuns.outcomesNotKept` (MC-14543) | New reasons (`not-delivered`, `outbox-full`, `stamp-unknown`), the dropped-reply notice, worded to be true also when a restore was started but did not complete (L-n); en plus 7 locales (translator, MC-058), ui-copy |
| Export | `src/ts/drive/exportScheduledReplies.ts:33-47` asks only an open Android host; Node is "never asked" (`:7-9`) | Only if Q5 answers "in S3a" |

Not in S3a: FF-conv (follow-up 18, MC-14635), a store2 ticket of its own that must merge before S4b.

## 3. Size estimate (judgement; the same figures as r6 §9)

| Part | Prod | Test |
|---|---|---|
| `scheduleOutbox.cjs` (format, append order, key shape, list and classification, ranged read, both consume forms, totals, sweep) | 270-350 | 480-620 |
| `scheduleRunnerBinding.cjs` (mint, enrol, binding, heartbeat, unpair) | 150-200 | 280-360 (T3-1, T3-2, T3-7 server, T3-13) |
| `server.cjs` routes, auth helpers, known-keys writer, refusals, caps; `scheduleState.cjs` epoch on `restore-clear` | 150-200 | 240-320 |
| **S3a-1 total** | **570-750** | **1,000-1,300** |
| Runner boot, hooks, heartbeat, poll, idle reload, no-commit and no-maintenance modes, storage-write backstop | 240-340 | 380-500 (incl. T3-3, T3-6, T3-7 page) |
| `scheduledRun.ts` delivery seam and Node variant | 140-200 | 300-400 (incl. T3-5, T3-8) |
| Intake seams, Node `IntakeHost` with listing cache, triggers, dropped drain | 200-260 | 320-440 |
| Headless prompts, skips, copy keys (en plus 7 locales) | 110-160 | 150-210 |
| **S3a-2 total** | **690-960** | **1,150-1,550** |
| **S3a total** | **1,260-1,710** | **2,150-2,850** |

Q5 "in S3a" adds about 30-60 prod and 60-100 test lines to S3a-2. Against the first packet, the r6 changes roughly cancel on the server (tombstones removed; epoch, key validation and the consume forms added; backstop moved out) and add the listing cache and backstop to the page; the test growth is mostly the six restored rows (F4) and the new F3/E4/F2 cases.

## 4. Split recommendation

**Recommended: two PRs, S3a-1 then S3a-2.**
- S3a-1 is server-only CommonJS with its own critical contracts (enrol security; outbox format v1 and the wrapper epoch; durability and commit order; restore discard). It is testable alone through `nodeServerFixture`, needs no page change, and S3a-2's plan can cite its shipped contract instead of a design.
- S3a-2 is page-only apart from the storage-write backstop predicate, and depends on S3a-1's routes. Its contracts (append-then-settle order, intake guards, no-commit) are reviewed against a merged server, and its P-1 probe runs against S3a-1's server.
- Each half is close to one prior stage in size (S1: 330-450 prod; S2: 400-550 prod by D0's estimate). A single S3a would be about three times S1, which the earlier gates handled in three rounds.
- Alternative (not recommended): one PR. It saves one Gate 1 and one Gate 2, but the review covers two runtimes and two critical-contract classes at once.

If a smaller first slice is wanted, the runner binding (enrol, heartbeat, unpair) could move into S4a's PR, since only S4a's supervisor uses it, leaving S3a-1 at about 420-550 prod. Not recommended: S3a-2's role check needs `isMe` and the key-hash helper.

## 5. Decision-critical premises still unverified

| Id | Premise | Status | Needed before | How to settle |
|---|---|---|---|---|
| P-1 | A booted, idle runner page makes no storage write (store2 commit, maintenance sweep or other key write) | Partial: S0's `ndmin` log (75 min, two pages) shows no `store2-commit` after the second login at 14.5 s, one `other`-class write at 37.1 s and one `store2-sweep` at 40.5 s, unattributed (`%TEMP%\risu-b715\nodes0\c806\data\ndmin\requests.jsonl`, read only; Gate 1 r1 repeated the read with the same result) | S3a-2 plan (the backstop ships only after it) | An attributed probe (per-page key hash in the request log) on a scratch server running S3a-1: boot the runner page, idle 30 min, list every write by the runner key. Natively again in the S4a soak (expected zero) |
| P-2 | A no-commit mode and a no-maintenance mode can be placed on the runner page's save loop so that it still fast-forwards and parks | Not located. Fast-forward runs "only inside a save pass" (`fastForward/index.ts:25-29`); Gate 1 r1 named a likely place before `committer.commit`/`committer.saveMine` (`saveLoop.ts:2220`, INFERRED) | S3a-2 plan | Location survey (code-searcher): the save pass and commit split in `saveLoop.ts`; **the store2 sweep and maintenance entry points (E3)**; the runner-page alert entry points (r4 item) |
| P-3 | Pages of one server share `bootBaselineStamp()` | INFERRED from `baselineStamp.ts:3-31`, `bootDispatch.ts:269-290`, `commitKey.ts:166-169` | S3a-2 Gate 1 | T3-25 (compatibility guard) |
| P-4 | A parked page's `/api/schedule/*` requests still go out | INFERRED (not store2; S0 2.3 shows only store2 writes stop) | S3a-2 Gate 1 | Fixture case in T3-23 |
| P-5 | Two attended pages importing one record give one pair (store2 base check) | INFERRED | S3a-2 Gate 1 | T3-19 case |
| P-6 | Headless `--headless=new` reports `visible` | Not recorded in S0 | S4a | S4a PC row |

## 6. Product questions for the S3a session (none decided here)

Ask with AskUserQuestion; the recommended option is listed first. Proposed Kind for the answers: product ruling, unless "Not in this ticket, build later" is chosen (then scope cut, naming the follow-up). The multi-page park is no longer a question: MC-14635 answered it.

**When to ask (N4).** Q1 and Q2 change S3a-1's server code and tests (T3-13, T3-17), so ask them before the S3a-1 plan. Q3, Q4 and Q5 change S3a-2, so ask them before the S3a-2 plan, or ask all five at once in the S3a-1 session. Optionally, L-n (a restore that fails after the clear still drops waiting replies) can be mentioned in the same batch; it is an orchestrator ruling within MC-14632, not a question.

**Q1 Unpairing (C7).** "How should the Node runner be unpaired?"
- (a) A server route now (signed-in pages, not the runner key) plus an operator path; the Settings button arrives with S4b when Node pages show Utility **(Recommended)**.
- (b) Operator only: stop the server and delete `save/__schedule-runner.json`.
- (c) Not in this ticket, build later (follow-up 9).
Either way waiting replies stay importable, `caps.scheduleRunner` turns false and armed schedules stop firing until a runner is paired again.

**Q2 Outbox caps.** "Undelivered replies are kept on the server until a page opens. When 256 replies or 64 MiB are waiting, should new scheduled runs skip (with a notice) instead of running?"
- (a) Yes, fixed limits; each skipped run is reported "skipped: too many replies waiting" **(Recommended)**.
- (b) Yes, with the limits settable by the operator (environment variables).
- (c) Not in this ticket, build later (no cap until then; appends fail only on disk errors).

**Q3 Replies that cannot be imported for good.** "A waiting reply whose schedule or conversation was deleted cannot be imported. What should happen to it?"
- (a) Discard it with one notice ("not delivered: its schedule or conversation was deleted") **(Recommended: it keeps the waiting list from filling up)**. The intake consumes such a record through the existing `as=deliver` consume form, after the notice.
- (b) Keep it, as Android does today, until a restore.
- (c) Not in this ticket, build later (keep until then).

**Q4 Consecutive runs before a page opens (L-i).** "If a schedule runs twice before any page opens, the second run does not see the first reply. What should happen?" (E6: options as Gate 1 r1 suggested.)
- (a) Accept it; the runner self-import follow-up (MC-14631) narrows it later **(Recommended; Android behaves the same)**.
- (b) Build a "pending overlay" in S3a: the runner adds its own waiting replies for that conversation to the next prompt.
- (c) Not in this ticket, build the overlay later.

**Q5 Backup warning on Node.** "Android warns before a backup that replies waiting outside the database are not in it. Should a Node backup warn the same way?"
- (a) Yes, in S3a: the export runs one import pass first and then names what is still waiting **(Recommended; small, and the omission is otherwise silent)**.
- (b) Not in this ticket, build later (follow-up 19).
- (c) No.

Not asked (judged inside existing rulings, see r6): C9 window (b) (r6 §3 D-11); the restore-discard wording (MC-14632 rules the content; ui-copy finalises it, true also for a failed restore, L-n); the S4a override's attended side (r6 §9 S4a inputs).

## 7. Tests and evidence (by reference)

- Rows T3-1..T3-10, T3-12..T3-27 and their mutants: r6 §9. No regression reproducers exist (no defect reachable at `441e20a1c`); every row is DESIGNED, NOT DEMONSTRATED; mutants prove the new rules.
- **S3a-1 rows:** T3-1, T3-2 (restored), T3-7 (server answer; restored), T3-13, T3-16 (with the F3 cap cases), T3-17 (with the E4 key cases and the unreadable/absent doc), T3-18 (with the `len`, traversal and restore-safe consume cases), T3-21 (classification and epoch part), T3-24.
- **S3a-2 rows:** T3-3 (restored), T3-4, T3-5 (restored), T3-6 (restored, extended to the intake, drains and poller), T3-7 (runner stop; restored), T3-8 (restored), T3-9/10, T3-12, T3-14, T3-15, T3-19 (with the listing-cache case), T3-20, T3-21 (drain part), T3-22 (incl. the backstop), T3-23, T3-25, T3-26, T3-27.
- Compatibility guards: T3-25 (stamp premise) and T3-26 (Android intake suites green), labelled as passing before and after.
- Fixtures per MC-329: records written by the S3a-1 server code; headers and blobs built by the S3a-2 runner seam.
- PC evidence: none required in S3a; S4a's end-to-end and soak (r6 §9 S4a inputs, including the runner-key storage-write count) are the native evidence. An optional diagnostic PC row may reuse S0's scratch gate patch (`%TEMP%\risu-b715\nodes0\LOGS\gate-patch.json`), outside the repository.

## 8. Risks

| Risk | Effect | Mitigation |
|---|---|---|
| Reload churn: every attended conversation write and import parks the runner | Boot peaks near 477 MB (PC) repeat; memory bar MC-14371 | 30 s spacing; S4a soak counts reloads and peaks; FF-conv removes the cause before S4b |
| Multi-page park (L-l) | Other open attended pages park on each import | Dark until S4b; FF-conv must merge before S4b (MC-14635); S4b re-checks MC-13334 for pages parked by automatic imports |
| P-1 fails (the runner page writes at boot) | The runner's writes would park attended pages; the backstop would break the runner | The probe before the S3a-2 plan; the no-commit and no-maintenance modes; backstop only after the probe |
| Failed restore after the clear (L-n) | Waiting replies dropped although nothing was replaced | Named limitation; notice wording true in that case; bodies kept until the drain |
| Outbox fill while nobody opens a page | Skipped runs | Q2 caps and notices; MC-14631 follow-up |
| Windows rename EPERM while a reader holds a record (as MC-14541 for the doc) | Transient 500 on append or consume | Runner retries within D-11's window; intake retries next pass. No rename-over exists any more (no tombstones) |
| Intake seam change touches the Android path | Android regression | T3-26 compatibility guard; the Android seam is today's check moved, not changed |

## 9. Inputs read

`Agents/stages/2395/D0-DESIGN.md` (r4, whole, and its r5/r6 revisions); `Agents/stages/2452/g1-r1.md` and `g1-r2.md` (whole); `Agents/mc/nodes3design.md` (MC-14630..14635); `Agents/stages/2449/S0-RESULT.md`, `STAGE_HANDOFF.md`; `Agents/stages/2450/STAGE_HANDOFF.md`; `Agents/stages/2451/STAGE_HANDOFF.md`; `Agents/mc/nodes0.md`, `nodes1.md`, `nodes2.md`, `d0design.md`, `autonomy.md`, `maintaineranswers.md`; the r1-r4 test rows (restored row definitions, now carried in D0 §9); the investigation packet on delivery (input; relied-on lines re-opened, see r6 §11). Drafts stay in the session scratch folder, outside the repository. Source lines as cited above; r6 re-opened `scheduleState.cjs:36-95,384-493`, `storeRestore.ts:305-355`, `scheduleStateNode.ts:364-408`, `scheduleIntake.ts:340-427,470-524`.
