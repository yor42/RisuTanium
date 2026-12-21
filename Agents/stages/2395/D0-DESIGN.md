STATUS: r6 ACCEPTED (Gate 1 r2 of the delivery revision [EDITORIAL], Agents/stages/2452/g1-r2.md, editorials applied)

# #2395 D0: Node always-on runner shape, claim and placement design (r6)

Committed as `Agents/stages/2395/D0-DESIGN.md`. r5 and r6 by designer instance nodes3design-des-1, 2026-12-22 (r1-r4: d0design designers, 2026-12-20/21). Reviews of r1-r4: `Agents/stages/2395/g1-r1.md` and `g1-r2.md` ([REJECT]), `g1-r3.md` ([EDITORIAL]), `g1-r4.md` ([EDITORIAL]), `ADVISOR.md` (PROCEED WITH CHANGES). Review of r5: `Agents/stages/2452/g1-r1.md` ([REJECT]); r6 answers it under the orchestrator's binding rulings for that round and MC-14635. Review of r6: `Agents/stages/2452/g1-r2.md` ([EDITORIAL]); its N1-N5 are applied in place. Rulings: MC-14210..14219 and d0design-P1..P8 (`Agents/mc/d0design.md`); S0..S2 records MC-14370..14373, MC-14480/14481, MC-14540..14543; autonomy MC-14240..14244 and MC-14281..14284; r5/r6 rulings MC-14630..14635 (`Agents/mc/nodes3design.md`). Docs only: r5 and r6 source was read at worktree `nodes3design`, HEAD `441e20a1c` (origin/main); nothing was executed except read-only inspection of the S0 raw request log named in §11; no repository file was written. `S/` = `src/ts/process/utility/schedules/`, `C/` = `src/ts/process/utility/conversations/`, `F/` = `src/ts/storage/store2/fastForward/`.

**Labels.**
- VERIFIED: the cited lines were opened (r1-r4 by earlier designers; r5 and r6 mark their own re-opened lines REOPENED r5 or REOPENED r6 in §11).
- INHERITED FROM SIZING: taken from `Agents/stages/2347/SIZING.md`.
- MEASURED (S0): taken from `Agents/stages/2449/S0-RESULT.md`, independently checked (`Agents/stages/2449/STAGE_HANDOFF.md`).
- INFERRED: reasoned, not executed.
- DESIGNED, NOT DEMONSTRATED: a test or rule that remains a claim until it is shown failing.

Sizes are judgement.

## Summary

- **Shape.** O4: a headless page runner (#2260 H1) started by an opt-in supervisor (MC-14214). A server-only CAS document `save/__schedule-state.json` with its own routes arbitrates it (MC-14211, P8; built in S1/S2). There is no byte-store key, and every ledger rule stays in page code.
- **Delivery (r5/r6, MC-14630).** The runner never writes store2. It writes each finished reply to a server-only outbox (`save/__schedule-outbox/`, one file per record) and settles the claim `done` only after the record is durable. An open attended page imports the record into the target conversation through the existing intake (`S/scheduleIntake.ts`) over a Node `IntakeHost`, then consumes it. Each attended import parks the runner, which reloads itself when idle (MC-14214 Q8). With no page open, replies wait in the outbox (MC-14631, scope cut; runner self-import is a follow-up).
- **What the outbox does not remove (L-l, MC-14635).** A delivery never parks the page that imports it. But an import is a conversation write, so **with two or more attended pages of one server open, each import parks every other open attended page**, as a manual conversation write already does (`F/prepare.ts:1087-1091`). The parked pages refuse Utility starts and keep their held writes only until they reload (MC-13334, #2235 L3). The remedy is follow-up 18: store2 fast-forward takes a peer's change to a Utility conversation the page has not changed. By MC-14635 it is its own ticket and must merge before S4b opens Utility and Hybrid on Node pages.
- **Restore (r6, MC-14632).** Every record present at a committed restore clear is dropped (a server-owned outbox epoch changes in the clear's rename). A dropped record keeps its body until a page shows its notice and consumes it. A restore that fails after the clear still drops them, as it clears arms (L-n).
- **Evidence first (C1).** S0 ran (#2449): memory and timers under the P7 bar (MC-14371); N5-b (i) parked every attended page on runner delivery, which r5/r6 answer for the runner and MC-14635 orders for attended pages.
- **Lease lock (P6), paid only by servers that use schedules (C3).** Built in S1 (`server/node/scheduleLease.cjs`). Outbox writes are lease-gated like doc writes.
- **Approvals (S3b).** §5b's "authority only from a live answer" premise is superseded by MC-14240..14243; S3b is re-sized under #2454 (MC-14634, scope cut). The outbox record format has an additive path for S3b (§3 D-13).
- **Enrol code.** It travels only over the CDP pipe (MC-14215). Every schedule write, outbox append and consume included, is refused on a non-holder (P3).
- **Order (C2).** S0, S1, S2 done; S3a (proposed split S3a-1 server, S3a-2 page; sizing packet `Agents/stages/2452/SIZING-S3a.md`), S4a, (#2414 merged per MC-14284), S3b, the conversation fast-forward ticket (follow-up 18, MC-14635), S4b, S5. The fast-forward ticket touches store2, not the schedule modules, so it may run beside S3a..S3b, but it must merge before S4b. All stages Tier 2 with `opus-reviewer`.
- **Open.** QM-3 (Chromium sandbox in Docker) at S4a sizing. NQ6 is answered (MC-14633). The S3a session asks the product questions listed in §10.

## Gate 1 r2 dispositions (`Agents/stages/2452/g1-r2.md`, [EDITORIAL])

| Finding | Disposition | Where |
|---|---|---|
| N1 L-n does not name an import committed before the clear and consumed after it | ADDRESSED: L-n names the case (the reply may already be in the conversation); the D-10 sentence on the restore-safe consume is corrected; the copy obligation now requires wording that does not say the reply is absent ("may not have been delivered because a restore was started") | §3 D-10, §7 L-n, §9 obligations |
| N2 epoch commit point; disk-checked guard for append and consume | ADDRESSED: the holder's in-memory `outboxEpoch` advances only after the clear's rename, as `rev` and `doc` do; append step 6 and both consume forms use S1's full `guard()` (doc on disk equals memory, then `writeCheck()`), and a mismatch answers 409 and stamps or unlinks nothing. T3-21 and T3-18 gain cases and the mutants "epoch set in memory before the rename" and "consume classifies without the disk check" | §3 D-2, D-4, D-10; §9 T3-18, T3-21, mutants |
| N3 `DELETE` forms while the doc is unreadable | ADDRESSED: 409 `schedule-unreadable`, record kept; T3-18 case | §3 D-4, §9 T3-18 |
| N4 which S3a question blocks which half | ADDRESSED: Q1 and Q2 before the S3a-1 plan; Q3-Q5 before the S3a-2 plan, or all five at once in the S3a-1 session; Q3 (a) consumes held records through the `as=deliver` form | §10, sizing §6 |
| N5 draft-path wording | ADDRESSED: committed paths only; restored row definitions cite the §9 row text; the Evidence paragraph cites repository paths and says the drafts stay in the session scratch folder | header, §9 tests, §11, sizing header and §9 |
| Improvement: force a write on a clear | ADOPTED as one line: a committed `restore-clear` always renames (it renews the epoch), never taking the unchanged-doc path | §3 D-10 |
| Improvement: list filter (`?class=dropped`, header-less items) | LEFT to the S3a-1 plan as an option (advisory; one query parameter) | §11 Open items |
| Improvement: name the two caps equality assertions that change with `scheduleOutbox:1` | ADOPTED in the sizing packet (S3a-1 plan detail) | sizing §2.1 |
| Improvement: mention L-n in the S3a question batch | Passed to the orchestrator (not required) | §11 Open items |

## Gate 1 r1 (r5) dispositions (`Agents/stages/2452/g1-r1.md`)

| Finding | Disposition | Where |
|---|---|---|
| F1 multi-page park not disclosed against MC-14630's stated property | ADDRESSED. MC-14635 (product ruling): the outbox stays; with two or more open attended pages each import parks the others (L-l, stated plainly); follow-up 18 is its own ticket and must merge before S4b (order line, S4b Depends). The S4b MC-13334 obligation now covers attended pages parked by automatic imports. Every "never parks an attended page" wording is corrected to "never parks the page that imports it" | Summary, §3 D-1, D-7, D-12, §7 L-l, §9 order, table and obligations, follow-up 18 |
| F2 a restore that fails after the disarm drops replies irreversibly, with a false notice | ADDRESSED by the reviewer's Simpler path (orchestrator ruling): no tombstone rewrite; a dropped record keeps its body until the drain shows its notice and consumes it; "every record present at a restore-clear commit is dropped" is decided server-side by a server-owned `outboxEpoch` renewed in the clear's rename (this also closes the generation collision). The failed-restore case is named as L-n; ui-copy obligation that the notice is true when a restore was started but did not complete. Restore-safe consume adopted | §3 D-2, D-4, D-6, D-10; §4; §7 F31, F35, L-n; §8; §9 T3-21, obligations |
| F3 caps checked before the equal-record check | ADDRESSED: the equal-record and conflict check runs first, after the lease check only, before the doc and cap checks and before any temp write. T3-16 case "an equal re-append at the cap answers `exists`" and mutant "caps checked before the equal-record check" | §3 D-2, D-3, D-4, D-5; §9 T3-16 |
| F4 six S3a rows without a home | ADDRESSED: T3-2, T3-3, T3-5, T3-6 (extended to the new drains), T3-7 and T3-8 restored in §9 with scenarios, classes and mutants, and assigned to S3a-1 or S3a-2 in §9 and the sizing packet | §9 tests, mutants; sizing §7 |
| E1 which stage ships the storage-write backstop | ADDRESSED: moved to S3a-2, after its attributed P-1 probe | §3 D-12, §4, §9 |
| E2 size figures disagree | ADDRESSED: one set in both documents (S3a-1 570-750 / 1,000-1,300; S3a-2 690-960 / 1,150-1,550) | §9, sizing §3 |
| E3 survey omits the store2 maintenance seam | ADDRESSED: the location survey also names the store2 sweep and maintenance entry points | §3 D-12, §11 Open item 2, sizing P-2 |
| E4 route parameter validation | ADDRESSED: lowercase UUID key shape on every route before any path join; the file name is the header's key; `offset`/`len` non-negative safe integers, `len` at most 64 KiB; malformed and traversal cases in T3-17/T3-18 | §3 D-2, D-4; §9 |
| E5 append on an unreadable or absent doc | ADDRESSED: 409 `schedule-unreadable` (unreadable) or 409 `schedule-outbox-stale` (absent); the run ends per D-5 step 4 | §3 D-2, D-5 |
| E6 Q4 options duplicate | ADDRESSED: the reviewer's set | §10, sizing §6 |
| E7 S4a override and the attended side | ADDRESSED, chosen: S4a's development-only override, absent from production bundles, also opens arming and the Utility view on the attended page, for the soak only. Seams not chosen (they would not exercise the attended path the soak measures) | §9 S4a inputs |
| E8 two listings per pass | ADDRESSED, chosen: the Node host caches one listing per pass (fetched in `listOutcomes()`, served to `outboxList()`); the convergence without the cache is stated as well | §3 D-6, T3-19 |
| Non-blocking: restore-safe consume | ADOPTED (orchestrator ruling) | §3 D-4, D-10 |
| Non-blocking: generation collision | CLOSED by the server epoch | §3 D-10 |
| Non-blocking: S4a soak counts runner-key storage writes | ADOPTED: expected zero | §9 S4a soak |
| Non-blocking: unreadable records against the cap | ADOPTED: S4b operator docs name the path (stop the server, move the files out) | §9 obligations |

## r5 dispositions (S0 result and the 2026-12-22 rulings)

| Input | Disposition | Where |
|---|---|---|
| S0 N5-b (i): any runner write to `db.utilityConversations` parks every open attended page, both directions (MC-14370, MC-14373) | REVISED: delivery through an outbox and the existing intake (MC-14630). The runner writes no store2 unit; the attended import parks the runner, covered by the idle reload. r6: with two or more attended pages open each import parks every other open attended page (L-l); MC-14635 orders the fix before S4b | §3 Delivery (r5), §2 Park |
| S0 N5-b (ii): task-preset edits park the runner 8/8 | Covered by the idle reload, now mandatory and specified | §2 Park, §3 D-12 |
| S0 N5-b (iii): a restore parks the runner `tree-replaced`; it never reloads itself | Covered by the idle reload; the restore also makes every older outbox record undeliverable (MC-14632) | §3 D-10, D-12 |
| S0 N5-d memory bar | MC-14371 applies to S4a's soak, which now includes reload churn and outbox drain | §9 S4a |
| S0 T-0 `import.meta.env` define | Needed only where `src/ts` modules are bundled for Node. r5 keeps every server module CommonJS with no `src/ts` import, so S3a needs no define; S4a's supervisor must not import page modules either | §9 S4a inputs |
| S0 item 6 (autonomy): an approval pending in a reloaded runner | Not settled here: S3b sizing (#2454, MC-14634). Fact for it: the idle reload never runs while a run is in flight, and §5b's pending store is server memory, not page memory | §5b |
| MC-14630 Outbox, pages import | APPLIED | §3 D-1..D-13 |
| MC-14631 runner self-import (scope cut) | Out of this design's S3a; follow-up 17 | §1, §9 follow-ups |
| MC-14632 restore discards undelivered records, one notice each | APPLIED: undeliverable at the clear's commit point; r6: every record present at the commit, by a server epoch; body kept until shown, then consumed | §3 D-10 |
| MC-14635 multi-page park; follow-up 18 before S4b (r6) | APPLIED | Summary, §3 D-1, D-7, §7 L-l, §9 |
| MC-14633 NQ6 accept | APPLIED: nothing ships in S3a for it | §5b, §10 |
| MC-14634 S3b items deferred to #2454 (scope cut) | §5b premise marked superseded; outbox `needs`/`kind` path reserved | §5b, §3 D-13 |
| MC-14540 command writes closed until S4b | S3a does not open them; S3a evidence uses test seams (`setNodeCommandsOpenForTests`); the development-only override stays S4a's | §9 S3a |
| C9 (runner key refused on routes it never needs) | Password change: there is no password-change route (`server.cjs:1825-1857`, `set_password` refuses once set; REOPENED r5), so that part is moot. The runner key is refused on outbox list, read and consume, on unpairing and (S3b) on approval answers | §4, §5 |

## Advisor dispositions (`ADVISOR.md`)

| Item | Disposition | Where |
|---|---|---|
| C1 S0 spike before S1 | APPLIED and run (#2449) | §9 S0 |
| C2 split S4 | APPLIED: S4a (supervisor, PC end-to-end, 1 h soak, gate closed) after S3a; S4b (gate opening, reason lines, docs) last; P5 kept | §9 |
| C3 lease only where used | APPLIED (built in S1) | §5 Acquire |
| C4 release on SIGTERM/SIGINT | APPLIED in S1; the image runs node directly (MC-14480) | §5 |
| C5 declared periods | APPLIED (S1), together with F23's raw-bytes rule | §5 |
| C6 MC-13334 re-checks; grants-file write rule | Stage obligation S3a (now: the runner writes no store2 unit, so the S3a check is the no-commit rule of §3 D-12), S3b, S4b | §9 obligations |
| C7 unpairing; `${NAME}` effect told before pairing | Stage obligation S3a (mechanism; S3a session question), S4b (copy) | §9, §10 |
| C8 Docker form, browser binary, secure context | Stage obligation S4a; QM-3 | §9, §10 |
| C9 no lock holder during a run; runner key refused on routes it never needs | Stage obligation S3a; (b) chosen in r5 (§3 D-11); refusals per the r5 table above | §3, §5 |
| C10 grant copy | Stage obligation S3b, re-sized under #2454 | §9 |
| C11 NQ6 at S3a sizing | ANSWERED: MC-14633 | §10 |
| QM-1 placement | Answered: d0design-P8 | §4 |
| QM-2 host class | Answered: d0design-P7; bar MC-14371 | §2, S0 |
| QM-3 Docker sandbox | OPEN, at S4a sizing | §10 |
| Follow-up additions | APPLIED | §9 |

## Gate 1 r3 dispositions (`g1-r3.md`)

| Finding | Disposition | Where |
|---|---|---|
| F23 unparseable or newer lock | FIXED: staleness is judged on raw bytes; an unparseable file falls back to this build's periods; T1-5g | §5 |
| F24 L-f window, guard placement | FIXED: the guard runs after the temp sync, immediately before the rename, and the refresh re-checks its nonce the same way. The holder fences itself at `staleMs − refreshMs`. Own-nonce rule stated. L-f lists all four triggers. New mutant on T1-5d | §4, §5, §7 |
| F25 notice cap silently drops outcomes | FIXED: `more` is shown as a notice of its own and removed in the same CAS; limitation L-c2 cites MC-13930; T2-13 asserts the count is shown | §3, §7 |
| F26 the runner could answer its own approvals | FIXED: the answer route refuses the paired runner's key with 403, and the runner page installs no viewer poller; T3b-2 cases and mutants | §5b |
| F27 hang signal; "beat" ambiguity | FIXED: the supervisor reads a page tick over CDP. The lock counter is `lockBeat`; the runner route is the "heartbeat". A heartbeat is answered on a non-holder too | §2, §5 |
| F28 restore during L-g; precedence of the absent doc | FIXED: absent doc means `ok:true` before the lock check; restore is added to L-g and to its reason line; T2-9 case | §5, §7 |
| A5 profile folder 0700 | TAKEN: S4a creates or checks the folder; T4-1 asserts it | §2 |
| A6 HTTPS trust | S4a obligation: SPKI-pinned trust, no blanket ignore | §9 |
| A7 background throttling | S4a obligation: throttling flags off; T4-2 checks poll cadence | §9 |
| A8 re-enrol with the same key | TAKEN: the helper never removes the key it adds; T3-1 case | §2 |
| A9 in-memory commit point | TAKEN: the rename is the commit point | §4 |
| A10 restore against an in-flight `always` | S3b obligation: re-check `restoreGen` before `addToolGrant` | §9 |

## Gate 1 r2 dispositions (all CLOSED in `g1-r3.md`)

| Finding | Disposition |
|---|---|
| F4 Docker recreate leaves a permanent non-holder | FIXED by the lease (P6); identity rules removed (§5) |
| F12 `approvals` refused by the guard | FIXED: approvals held in the holder's memory; the guard is untouched (§5b); executed probe in `g1-r3.md` |
| F13 code passed through argv | FIXED: CDP pipe only (§2, T4-1) |
| F14 NQ5 also holds S1 | P3; S1 builds the 423 rule |
| F15 failed caps read treated as pre-S1 | FIXED (§5, T2-9) |
| F16 `notify` is synchronous | FIXED: answers true only once confirmed (§3, T2-14) |
| F17 cancel residue, guard keys | FIXED: id-keyed `cancels` and `notices` (§4) |
| F18 loopback and reachability | FIXED (§2) |
| F19 `scheduledRun.ts` changes | FIXED: the changes are listed (§3; r5 extends the list for delivery) |
| F20 other prompts; Android refusal | FIXED: headless prompt mode (S3a); Android refusal (S3b) |
| F21 framing; F22 split | CLOSED by P2; by P5 |
| A1-A4 | `writeId`; old key removed; moot; caps and T2-13 |

**Gate 1 r1 (all CLOSED by round 2; F8 rebuttal ACCEPTED).**
- F1: cancel marks.
- F2: `restoreGen`.
- F3: directory sync.
- F4: replaced by the lease.
- F5: notices in the same CAS.
- F6: restore refused on a non-holder.
- F7: code lifecycle.
- F8: seams and the dropped host mutant.
- F9: read-back.
- F10: six obligations.
- F11: no check-then-act takeover.

## 1. Requirements and scope

| In scope | Out of scope |
|---|---|
| Runner shape, claim, placement, lock, routes, restore, enrolment, S0 spike | Key wrapping (MC-14212) |
| Delivery of finished replies: server-only outbox, attended import through the intake, restore discard (MC-14630, MC-14632) | Runner self-import when no page is open (MC-14631, scope cut; follow-up 17) |
| Remote approval channel (MC-14218, P1, P2, P5): shape only; its authority model is re-sized at S3b (#2454) | S3b items under MC-14240..14243, workspace (MC-14283, #2457): MC-14634 scope cut. Notifying absent people, web push (P4, scope cut); any auto-approval (MC-12894) |
| #2414 interface (MC-14216) | #2414 implementation (merged, MC-14284); reply recovery H5; Pi 3 as a runner host (P7) |

**Rulings applied:**
- MC-14211..14219 and d0design-P1..P3, P5..P8; MC-14371; MC-14630, MC-14632, MC-14633, MC-14635.
- MC-13330..13334, MC-13207, MC-13210, MC-13930, MC-13931, MC-13933, MC-13934, MC-13676, MC-12894, MC-3370, MC-3415, MC-9732, MC-350, MC-191/874 and MC-690/003.
- S1/S2 session decisions MC-14480, MC-14481, MC-14540..14543 (scope cuts: background that bounds what those stages built, cited as such).

MC-14210, P4, MC-14370, MC-14372, MC-14373, MC-14631 and MC-14634 are scope cuts and serve as background only. MC-14240..14243 are product rulings applied at S3b sizing (#2454), not here.

## 2. Runner shape and what O4 needs

The O1-O4 comparison is unchanged from r1. O1-O3 each need a key held by the server, which MC-14212 blocks. O4 is coherent because the server arbitrates the whole state the claim reads (`S/scheduleClaimPort.ts:261-306`, VERIFIED r1-r4).

| Need | Design |
|---|---|
| Supervisor (S4a) | `server/node/scheduleRunner.cjs` (S4a's supervisor script; the S3a server module gets its own name, see §4), opt-in and started by the operator (MC-14214); `server.cjs` spawns nothing. It starts Chromium with `--headless=new --remote-debugging-pipe`, the throttling flags off (A7), the disk cache off and `about:blank` as the start page. The profile lives outside `save/` (default `<cwd>/runner-profile`). The supervisor creates the profile folder with mode 0700, or refuses to start if its mode is wider (A5): the profile holds a full-access key |
| Hang signal (F27) | The page increments `__risuRunner.tick` every 10 s and exposes `__risuRunner.bootId` (random per page life). The supervisor reads both over the pipe. A changed `bootId` is a reload, not a hang (r5: idle reloads are routine). No tick change within one `bootId` for 3 min counts as a hang: the supervisor restarts Chromium with backoff of 1 s, 5 s, 30 s, then every 5 min, and gives up after 10 restarts in 10 min. No server route is involved, so a server restart (L-g) never reads as a hang |
| Time zone | The supervisor passes `TZ` to Chromium (MC-14219). The heartbeat reports the zone, and S4b shows "Times use the server's time zone (X)" |
| Runner URL | `RISU_RUNNER_URL`, default `http://127.0.0.1:${PORT or 6001}`. HTTPS mode needs the setting and SPKI-pinned trust (A6). A `HOST` bound to a non-loopback address cannot pair. A non-localhost `http` URL is not a secure context, so it cannot make a key (C8). Server line citations as r4 (not re-opened in r5) |
| Mint (MC-14215) | The supervisor creates `save/__schedule-runner-code.request` with O_EXCL. The server stats for it every 10 s; the stat writes nothing. Seeing it is a lock trigger (§5). The holder deletes the request and mints 32 bytes from `crypto.randomBytes`. The sha256 and a 10 min monotonic expiry stay in memory only. The hex code goes to `save/__schedule-runner-code` (0600, atomic) |
| Delivery of the code (CDP) | The supervisor reads the file. Over the pipe it calls `Page.navigate` to `<URL>/#risu-runner` (the marker only, no code), waits for load, then runs `Runtime.evaluate` of `__risuRunner.enrol("<code>")`. `__risuRunner` exists only when the marker is present. The code is never in argv, the environment, a URL, a fragment or the history |
| Enrol check | `POST /api/schedule/runner/enrol` accepts a loopback *socket* only (`req.socket.remoteAddress`, which `TRUST_PROXY` cannot change), then compares sha256 values with `timingSafeEqual`. Behind a same-host proxy the code's secrecy is the only barrier |
| Consume order | 1. Clear the in-memory hash before any await. 2. Unlink the code file. 3. Write `__schedule-runner.json` `{v:1,keyHash,pairedAt}` atomically. 4. In one atomic known-keys write (a helper shared with login; today login appends and calls a plain `writeFileSync`, `server.cjs:1805-1806`, REOPENED r5), add the key and remove the previously bound key unless it is the same key (A2, A8). 5. Answer 200.<br>Crash after 1-2: no usable code. Crash after 3: a new code is needed. All failures get one uniform 400 |
| Role | `GET /api/schedule/runner` answers `isMe` from the caller's key hash. S3a adds an auth helper that returns the verified hash: `verifyJwt` computes `pubKeyHash` (`server.cjs:822`) but returns only `{ok:true}` (`:780-830`, REOPENED r5) |
| Park (r5) | The runner parks on every peer change it cannot fast-forward: an attended page's import or any other change to a Utility conversation, a task preset, a workspace, a module or a plugin (`F/prepare.ts:1077-1091`, REOPENED r5; MEASURED S0 2.1-2.3), and a restore (`tree-replaced`). Each attended import therefore parks the runner, and every other open attended page (L-l). The idle reload is mandatory (MC-14214 Q8; S0 item 3) and specified in §3 D-12. Slots missed while parked are recorded `missed`; with the 15 min grace (`S/scheduleGrace.ts`, REOPENED r5) and a reload of about 1 s (MEASURED S0 2.2) that is rare |
| Host class (P7) | The runner targets the 4 GB class (Pi 4/5, mini PC, NAS); bar MC-14371 (600 MB steady, 800 MB boot peak, 20 MB/h, server 150 MB). Pi 3 is not a runner host. The runner is off by default |

## 3. Claim protocol

**Arbiter.** (Built in S1/S2.)
- The lock holder keeps the doc, `rev` and the last 64 applied `writeId`s in memory, and serialises writes.
- A PUT carries `ifRev` and a 128-bit `writeId`; a mismatch answers 409.
- The server answers 200 only after the rename and the syncs (§4).

**The rules stay in the page.** `updateScheduleState`, `patchScheduleState`, `writeScheduleArm` and the clear get a backend seam (built in S2, MC-14541):
- Tauri is unchanged.
- Node does GET, `decide`, PUT, and re-decides on a 409 up to 5 times, then answers `failed`.

| # | Seam obligation |
|---|---|
| 1 | Closure accumulators reset per attempt, or move into `result` |
| 2 | `after` and `onEnd` run exactly once, after the final attempt, exhaustion included (as read by MC-14541) |
| 3 | The record guard and the encode check run before the PUT. No write needs an exception |
| 4 | The Node clear on an absent doc writes nothing and answers `ok:true`, before any lock check (F28) |
| 5 | The Node backend loads on demand; the recovery screen's static graph is unchanged |
| 6 | An indeterminate PUT is checked with GET `?writeId=` (MC-14541) |

**Port mapping.** All 7 methods keep their decides. `scheduledRun.ts` changes in S3a (r5 list; line numbers REOPENED r5 at `441e20a1c`):
- the `storeKind` gate (`S/scheduledRun.ts:627-633`, refuses all but `tauri`) accepts `node` only on the runner page with a confirmed role (`isMe`);
- a delivery seam replaces the store2 writes on Node: no `appendUserTurn` in the stretch (`:393-399`), no `addUsageTo` in the usage sink (`:473-476`), no `settleAssistantTurn`/`saveAndWait` (`:602-616`); the Node seam appends an outbox record and only then lets the settle write `done` (§3 D-5). The Tauri seam is today's code, unchanged;
- the prompt carries the schedule text as an extra user message, as the skip check already builds it (`promptMessages(copy, saved, item.text)`, `:158-167`, `:244`), because no user turn is appended;
- the `schedLast()` checks (`:444-448`, `:557`, `:576`, `:596`) are Tauri-only: on Node no turn is appended and the runner cannot see attended edits without reloading (L-j);
- the end-of-run `utilityCannotSave() !== null` refusal (`:599-601`) is Tauri-only: a Node run that parked mid-flight still delivers, since the outbox needs no store2 save; a parked runner still refuses to *start* a run (`waitReason` `cannot-save`, `:265-267`), so no run starts on a stale tree;
- runner boot (§2 Role; §9 S3a); the `${NAME}` skip before the claim (`S/schedulePrepare.ts:371-381`, REOPENED r5, the Android rule); a skip `stamp-unknown` when `bootBaselineStamp()` is not known (Android parity, `S/schedulePrepare.ts:291-294`); a pre-claim skip `outbox-full` (§3 D-3);
- the parked reload (§3 D-12); a visibility seam (`isVisible`, `:66`, `:788`); the Node notify seam (`createNoticeNotifier`, `S/scheduleStateNode.ts:467`, built in S2); the cancel and `restoreGen` poll every 2 s while a ticket is held (S2 handoff).

**Roles (MC-14214).**
- The runner (`node-runner`, paired key) fires and runs the boot pass. It never arms, edits, drains, imports or answers. The server enforces "never answers" (§5b) and "never imports": the runner key is refused on outbox list, read and consume (§4).
- Viewers (`node`) arm, edit, switch, set caps, Stop, drain, import and answer. They never fire or run the boot pass.

**Cancel and restore.** The runner polls every 2 s while it holds a ticket.

| Trigger | Writer | Runner effect |
|---|---|---|
| Switch Off (`runs.on:false`) | viewer | the held run is aborted `cancelled` |
| Stop on X | viewer CAS sets `cancels[X]={slot,slotAt}`, only while X is `claimed` for that slot | Aborted only when `slot` and `slotAt` match. A Stop that arrives after the reply text is complete does not undo it: the append and settle go on (as on Tauri, where the store precedes the settle) |
| Restore | Node clear: `arms:{}`, `restoreGen+1`, ledger kept; the server renews `outboxEpoch` in the same rename, so every outbox record present becomes undeliverable at that commit (§3 D-10) | A `restoreGen` that differs from the grant's view aborts `restore`. An append carrying the old `restoreGen` is refused 409 `schedule-outbox-stale` and the run settles `failed: interrupted`. The holder drops pending approvals in the same PUT handler (S3b) |

**Notices.** (Built in S2, MC-14543.)
- Any report in `result.reports` that the resulting ledger no longer holds unshown goes into `notices[<id>].items` in **the same** CAS write.
- The cap is 8 items per id and 200 in total. Beyond it, `notices[<id>].more` counts.
- Viewers poll `GET ?since=rev` every 5 s while visible; each item and `more` is shown, then removed in one CAS (MC-13930).
- **Notify seam:** the runner's `clock-changed` notice is queued and written by its own CAS. `seams.notify` answers true only once that write is confirmed (`S/scheduledRun.ts:681`), so `clockSeen` is never set early.

**Server unreachable.** Every method answers `failed`, and a failed `claim` runs nothing. A held run whose reply is complete retries the append and the settle per §3 D-11.

### Delivery (r5)

#### D-1 Shape (MC-14630, MC-14635)

| Option | Fact | Verdict |
|---|---|---|
| A. Schedule-owned conversation in its own store2 unit | A unit outside `fixed.utilityConversations` needs a new manifest list, REQ token and readers across about 17 files; nothing in the fast-forward picks it up; and an attended page's own conversation edits would still park the runner (packet Q3; `F/prepare.ts:1087-1091`) | Not chosen: a storage-format change (MC-350) that still parks |
| Config-root carriage | Config-root fields fast-forward, but they share one unit bounded like `SCHEDULE_LIST_MAX_BYTES` (96 KiB, `S/scheduleList.ts:16`, REOPENED r5); a reply may be 256 KiB by default and up to `HARD_TURN_BYTES` (4 MiB − 64 KiB, `C/conversationModel.ts:19-20`, REOPENED r5) | Not chosen |
| B. Outbox, pages import (chosen, MC-14630) | The intake already turns a stored reply into a user+assistant pair exactly once, keyed by record (`S/scheduleIntake.ts:369-427`; `C/conversationStore.ts:405-433`, REOPENED r5) | Chosen. The runner no longer writes the save, so "every delivery parks every attended page" becomes: the importing page never parks from its own import; the runner parks on every import (the idle reload covers it); and with two or more attended pages open, **each import parks every other open attended page** (L-l), the existing rule for a conversation write, now driven by automatic imports |
| Teach fast-forward to merge | Taking a peer's change to a conversation this page has not changed would end both the runner's reload churn and L-l at their source (Gate 1 r1 "Simpler path") | Not chosen for S3a (MC-14630). MC-14635 makes it its own ticket (follow-up 18) that must merge before S4b |

**Correction (r6).** r5 and the MC-14630 question said a delivery never parks an attended page. That holds only while one attended page is open (Gate 1 r1 F1). MC-14630's text now reads "never parks the page that imports it", and MC-14635 rules on the rest.

#### D-2 Placement and format

- **Directory.** `save/__schedule-outbox/`, created by the holder at the first append with mode 0700. A `__` name is never a key: `/api/list`, `/api/list-prefix`, `/api/read` and `/api/remove` take only whole hex names (`server.cjs:2341-2349`, `:2404-2405`, `:1908-1913`, REOPENED r5), and `__exports` is the existing precedent for a `__` directory under `save/` (`server.cjs:116`, `:330-336`). The startup sweep touches only two exact top-level name shapes (`server.cjs:315-329`). Device-local: not in `.bin` or `.rtb` (MC-14213).
- **One file per record, chosen over one file.** A reply is up to `turnBudget(turnBytes)` (default 256 KiB, `C/conversationLimits.ts:22`; ceiling `HARD_TURN_BYTES`, 4 MiB − 64 KiB). One shared file would be rewritten whole on every append and consume (as the doc is, `server/node/scheduleState.cjs:427-488`) and would pass 4 MiB with one large reply. Per-record files make an append and a consume O(record), let a rename be each record's commit point, and let a reader read one record by range without loading the others. The `ENTRY_MAX_BYTES` 1 MiB cap (`C/conversationModel.ts:37`) bounds a conversation's page entry (record and chunk references), not a turn, so it does not bound a reply.
- **Name and key shape (E4).** `<recordKey>.rec`, where `recordKey = schedRecordKey(id, slot, slotAt, attempt)` (`S/scheduleRecordKey.ts`, REOPENED r5; a lowercase UUIDv5). Every outbox route accepts a key only in the lowercase UUID shape `^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`; anything else answers 400 `schedule-outbox-key` before any path is joined or any fs call is made. The append takes the key from the posted header, and the file name is built from that key, so a stored record's header `key` always equals its file name. Temps are `<recordKey>.rec.tmp-<16 hex>`. The callers hold full-trust keys, so this is hygiene, not an escalation.
- **Record v1.** Three parts, `\n`-separated:
  1. the **server line**, written by the server only: `{"v":1,"epoch":"<32 hex, or empty>","storedAt":ms,...unknown}`. `epoch` is the doc wrapper's `outboxEpoch` at the append (D-10);
  2. the **header line**, the runner's header exactly as posted (one line of JSON, at most 32 KiB): `{"v":1,"kind":"reply","key":<recordKey>,"restoreGen":n,"at":ms,"bodyBytes":n,"blob":{...},"needs":[...]?,...unknown}`;
     - `blob` is the intake ticket the importer reads (`S/scheduleIntake.ts:117-158`): `{kind:'sched', v:1, id, slot, slotAt, conversationId, stamp, text, preset, format, readRule}` with `readRule: {kind:'node-text', v:1, usage}`, where `usage` is the run's token usage over all its attempts (L-m);
  3. the **body**: the reply text as UTF-8, already bounded by the runner to `turnBudget(turnBytes)`.
  - No key, connection or header is in any member (MC-14212; §6).
  - The server-owned epoch sits on its own line so the equal-record check compares exactly the runner's bytes (header line and body).
- **Write (append), one synchronous JS turn after the body is parsed and validated** (shape, sizes, key; 400 or 413 at this point). The order is load-bearing (F3, E5):
  1. lease `writeCheck()` own and unfenced, otherwise 423;
  2. **target present**: compare its stored header line and body with the posted ones. Equal: 200 `{exists:true}`. Different, or the target cannot be parsed: 409 `schedule-outbox-conflict`, and the target is kept. Nothing is written in either case, and no cap or doc check runs first;
  3. doc state: unreadable gives 409 `schedule-unreadable`; absent gives 409 `schedule-outbox-stale`; header `restoreGen` other than `g(doc)` gives 409 `schedule-outbox-stale`;
  4. caps (D-3): 409 `schedule-outbox-full`;
  5. `openSync(tmp,'wx',0o600)`, write server line, header line and body, `fsyncSync`, close (the S1 pattern, `scheduleState.cjs:447-460`, REOPENED r6);
  6. S1's full `guard()` again, immediately before the rename (`:462-465`): the doc on disk equals the holder's memory in mode and `rev`, then lease `writeCheck()` (`:342-378`). A mismatch answers 409 (423 for the lease) and stamps nothing (N2);
  7. `renameSync`, then `fsync` of the outbox directory (EISDIR, EPERM or EINVAL give `flushed:false`, as S1). The rename is the commit point; the holder's in-memory totals advance there.
  Because every step is synchronous in one turn, no other request can change the outcome of steps 2-4 before step 7.

#### D-3 Caps

| Cap | Value (proposed; S3a session question Q2) | At the cap |
|---|---|---|
| Per record | header line at most 32 KiB (schedule text is at most 4,000 code points, `S/scheduleList.ts:17`); body at most `HARD_TURN_BYTES`; request body limit 6 MiB (base64) | 413 `schedule-outbox-too-large`; the run settles `failed: not-delivered` (reported, MC-13931) |
| Count | 256 records, dropped and unreadable ones included | 409 `schedule-outbox-full` |
| Bytes | 64 MiB total on disk (256 replies at the 256 KiB default), dropped records included: a dropped record keeps its body until the drain consumes it (D-10) | 409 `schedule-outbox-full` |
| Pre-claim | `GET /api/schedule/runner` answers `outboxFull` for the runner | the slot is recorded `skipped: outbox-full` before any request, so no tokens are spent (reported, MC-13931) |

The holder recomputes the totals from `readdir` and `stat` on acquisition. A full outbox persists until a page imports or drains dropped records. An equal re-append is answered before the caps (D-2 step 2), so a retry after a lost 200 at the cap answers `exists` (F3).

#### D-4 Routes (S3a-1; `scheduleRouteLimiter` 600/min)

| Route | Auth | Answers |
|---|---|---|
| `POST /api/schedule/outbox` | `authBeforeBody` with the runner key only (viewer keys 403); body `{header, body64}` | 200 `{stored:true, flushed}`; 200 `{exists:true}` (checked first, D-2 step 2); 400 `schedule-outbox-key` or a malformed header; 409 `schedule-outbox-conflict`, `schedule-unreadable`, `-stale`, `-full`; 413; 423 on a non-holder; 500 |
| `GET /api/schedule/outbox[?cursor&limit]` | signed-in pages **except** the runner key (403) | `{restoreGen, items:[{key, class:'deliver'|'dropped'|'unreadable', header?}], next}`, where `restoreGen` is `g(doc)` at the listing; served from disk on a non-holder; 409 `schedule-unreadable` while the doc is unreadable |
| `GET /api/schedule/outbox/:key/body?offset&len` | as above | `{b64, total}` over the body part only. `offset` and `len` are non-negative safe integers, `1 <= len <= 65536` (the intake's `RANGE_BYTES`, `S/scheduleIntake.ts:53`), `offset <= total`; otherwise 400. 404 absent; 400 on a malformed key |
| `DELETE /api/schedule/outbox/:key?as=deliver&restoreGen=n` (importer) | as above | **Restore-safe consume.** 409 `schedule-outbox-dropped` when the record now lists `dropped` or `n` is not the doc's `g`, and the record stays for the dropped drain; otherwise `{result:'removed'|'absent', flushed}` |
| `DELETE /api/schedule/outbox/:key?as=dropped` (dropped drain) | as above | 409 `schedule-outbox-deliverable` when the record lists `deliver` (a drain never removes a deliverable reply); otherwise `{result:'removed'|'absent', flushed}` |
| Both `DELETE` forms | | 409 `schedule-outbox-unreadable` for an `unreadable` record, which is kept (MC-350); 409 `schedule-unreadable` while the doc is unreadable, the record kept (N3); 423 on a non-holder; 400 on a malformed key. S1's full `guard()` (the doc on disk equals memory, then `writeCheck()`), the classification and the unlink run in one synchronous turn; a guard mismatch answers 409 and unlinks nothing (N2); the directory is synced after |
| `GET /api/caps` | existing | adds `scheduleOutbox:1`; `scheduleRunner` becomes true while a runner is paired |

**Classification.** `g(x)` is `x.restoreGen` when it is a safe integer at least 0, otherwise 0; an absent doc has `g = 0`. `E` is the doc wrapper's `outboxEpoch`, or the empty string when the member is absent. A readable record lists as `deliver` when its server line's `epoch` equals `E` **and** its header's `g` equals `g(doc)`; otherwise `dropped` (§3 D-10). With the doc absent, every readable record lists `dropped` (L-k). A server line or header that cannot be parsed, a `v` other than 1 on either line, a `kind` other than `reply` or a `needs` token this build does not know lists as `unreadable` and is never consumed by this build (MC-350; D-13).

#### D-5 Runner write order and the settle

Order of one Node run after the reply text is complete:
1. The interruption checks as today (cause, seal), then bound the text to `turnBudget(turnBytes)`.
2. Append the record with key `schedRecordKey(id, slot, slotAt, n)`, where `n` is the attempt that produced the text, and `restoreGen` from the grant's view. Retry an indeterminate or 423/5xx answer with the **same** key and bytes, within the window of D-11. An equal record answers `exists` before any cap or doc check (D-2 step 2), so a retry at the cap still lands.
3. Only after a 200 (`stored` or `exists`), settle `done` through the port. On Node, `done` means "the reply is durable in the outbox"; MC-13931 still reports no `done`.
4. Answers that end the run without a record: 409 `-stale` gives `failed: interrupted`; 409 `schedule-unreadable`, `-full`, `-conflict` (not reachable with a correct runner: one key is one attempt's bytes) and 413 give `failed: not-delivered`; the window passing gives `failed: not-delivered`. With the doc unreadable the settle cannot land either (the port's CAS needs a readable doc), so the claim stays `claimed` until the doc is readable or cleared and the next boot pass converts it; with the doc absent there is no claim left to settle (E5).

| Crash or loss point | State left | What happens |
|---|---|---|
| Before the append's rename | no record (a temp at most, swept on acquisition); claim `claimed` | The next runner incarnation's boot pass converts it `failed: interrupted` (as today). Nothing is delivered; one notice |
| After the rename, before the 200 reaches the runner | record present; claim `claimed` | The runner retries: `exists` (also at the cap), then settles `done` |
| After the append, before the settle lands | record present; claim `claimed` | The reply is imported normally and the boot pass reports `interrupted`: **L-a unchanged in kind**, as on Tauri where the store precedes the settle. D-11 narrows it |
| Import committed, before consume | pair in the conversation; record present | The next pass imports to `exists` (turn ids `${recordKey}/u` and `${recordKey}/a`, `S/scheduleIntake.ts:399-400`; `C/conversationStore.ts:416-418`), adds no usage again (`:406-409`), then consumes |

A `done` never precedes a durable record (the Tauri invariant "a `done` entry never precedes a committed reply", `S/scheduledRun.ts:52`, carried to Node).

#### D-6 The Node `IntakeHost` and the importer guards

The intake core is reused; its host and two seams are Node-specific.

| `IntakeHost` method (`S/scheduleIntake.ts:56-62`) | Node implementation |
|---|---|
| `listOutcomes()` | Fetches the whole outbox listing (every cursor page) and caches it for this pass (E8). Synthesises one row `{claimKey: key, id, slot, slotAt, state:'done', at}` per `deliver` item, because the core defers an occurrence that has no row (`:430-432`). `done` is never reportable (`isReportable`), so the core never offers it |
| `outboxList(cursor, limit)` | Pages of the listing cached by this pass's `listOutcomes()`, never a second server listing. `deliver` items map to `{key, state:'terminal', outcome:'done', status:200, blob: JSON of header.blob}` (verdict V1, `S/scheduleVerdict.ts:31-36`); `unreadable` items map to `{key, state:'unreadable'}` with no blob (they have no row, so the core counts them as strays: held, never consumed, `:511-522`); `dropped` items are left to the dropped drain (D-10) |
| `outboxRead(key, offset, len)` | `GET …/:key/body` |
| `outboxConsume(key)` | `DELETE …/:key?as=deliver&restoreGen=<the cached listing's restoreGen>`. A 409 `schedule-outbox-dropped` is a failed consume: the core holds the occurrence `consume` (`:423-425`), and the next listing hands the record to the dropped drain |
| `ack(keys)` | no-op `ok`: on Node the consume is the delivery mark; the ledger's `done` is already written |

**Listing cache (E8, chosen).** The core calls `listOutcomes()` and then lists the records (`S/scheduleIntake.ts:482-486`, REOPENED r6). Serving both from one fetch makes each pass one snapshot of the server. Without the cache the two divergences would still converge: a record that appears between the calls is deferred, and one consumed between them becomes record-less with a `done` row, acknowledged unshown (`:353`) through the no-op ack. The cache is chosen because it removes the reasoning and halves the list requests; the next pass refetches.

Seam changes in `S/scheduleIntake.ts` (S3a-2): the read-rule check at `:375` (`isStreamParse`) becomes a seam, so Android keeps exactly its four stream kinds and Node accepts only `node-text` v1; the Node `replay` seam decodes UTF-8 and returns `rule.usage`. The record header's `needs` list is checked before import (D-13). No Node listener is attached to `onStaleScheduleIds` or `onIntakeSettled`; they stay wired only in `S/scheduleNativeSync.ts`.

| Guard (`blockedBy`, `:288-319`) | Node meaning | Status |
|---|---|---|
| sealed, restoring | as on Android (`scheduleStateSealed`, `restoreInProgress`) | VERIFIED source |
| same db root | `DBState.db` identity across the awaits (`:295-297`, `:634`) | VERIFIED source |
| can-save | `utilityCannotSave()` is null: a parked or stopped attended page never imports (`utilityConversation.svelte.ts:714-716`) | VERIFIED source |
| baseline stamp | `bootBaselineStamp()` is the `replaced` stamp of the commit key the boot opened (`src/ts/storage/store2/baselineStamp.ts:20-31`; `bootDispatch.ts:269-272`, `:290`; `commitKey.ts:166-169`). Only an import, a restore or an install stamps a key, so own saves keep it (`baselineStamp.ts:3-7`). Every page of one server booted since the last replacement therefore holds the same stamp, the runner included; a Node page carries a lineage, so the stamp is known after a normal boot (`bootDispatch.ts:441-446`) | Semantics VERIFIED source; "pages of one server share it" INFERRED, proven by T3-25 |
| run id present | the schedule still exists in `db.utilitySchedules` | VERIFIED source |
| conversation | exists, not read-only, not workspace-bound | VERIFIED source |
| busy | a live run on that conversation, or it is open and preparing or running on this page (`:638-639`) | VERIFIED source |

The runner stamps each record with its own `bootBaselineStamp()` and skips `stamp-unknown` before the claim when that is not known, so a record never carries an unknown stamp.

**Triggers on a Node attended page.** The intake is registered on a viewer page whose caps report `scheduleOutbox` (in `bootNodeViewer`, `S/scheduledRunBoot.ts:197-210`) and runs at boot, on each visible event, and when the viewer poll sees the doc revision move (`S/scheduleNoticeViewer.ts`; every append is followed by a settle CAS, so a delivered reply moves the revision). The Android visible hook is not reused: it returns unless the host probe is open (`S/scheduleHostLifecycle.ts:119-130`).

#### D-7 Two or more attended pages (L-l, MC-14635)

- **One record, two importers.** Two visible attended pages may run the intake on one revision change. Each imports in memory; store2 lets one commit, and the other parks on the peer change to the conversation list, holds `not-saved` and never consumes (`S/scheduleIntake.ts:418-422`). No duplicate pair and no loss (INFERRED from the store2 base check; T3-19 case).
- **Any import parks the other pages.** Independent of a race, every import by one page is a peer change to `utilityConversations` for every other open attended page, which parks on it without checking which conversation is open or whether it is dirty (`F/prepare.ts:1087-1091`). A parked page refuses Utility starts and keeps its held writes only until it reloads (MC-13334, #2235 L3). With the runner delivering periodically, this is no longer an occasional manual collision. Stated as L-l and ruled by MC-14635: accepted for S3a and S4a (S3a ships dark; S4a's soak uses one attended page), and follow-up 18 must merge before S4b opens Utility and Hybrid on Node pages.

#### D-8 Consecutive occurrences before import

The runner builds each prompt from the conversation as its own page sees it. A reply waiting in the outbox is therefore absent from the next occurrence's prompt, from its token-cap check and from its size check (`fullReason`, `S/scheduledRun.ts:206-216`). This matches Android, whose host prepares each occurrence's request from the page's state at preparation, while earlier replies wait in the host outbox (INFERRED from `S/schedulePrepare.ts:285-329`). The importer sorts by `slotAt` (`S/scheduleIntake.ts:531`), so the pairs land in order. Accepted as **L-i** until runner self-import (follow-up 17) narrows it. A "pending overlay" rule (the runner adds its own undelivered records for that conversation to the prompt) is an alternative the S3a session may ask about (§10 Q4); r6 does not design it in.

#### D-9 Held records

| Hold reason | On Node |
|---|---|
| `busy`, `cannot-save`, `sealed`, `restore`, `root`, `not-saved`, `consume` | Transient: retried by the next pass. A `consume` hold caused by a restore clear becomes a dropped record at the next listing (D-10) |
| `stamp` | Only reachable when a tree was replaced without the schedule clear (L-k); kept |
| `id` (schedule deleted), `conversation` (gone, read-only, workspace-bound), `full` | Kept and counted against the caps; one `intake-held` event per page life (`:321-331`). Android parity. Whether Node discards these with a notice is an S3a session question (§10 Q3) |
| `parse`, `unreadable`, unknown `needs` | Kept (MC-350) |

#### D-10 Restore discard (MC-14632; r6 per Gate 1 r1 F2, the reviewer's Simpler path)

- **Rule.** Every record present at a committed restore clear is dropped. This is decided by the server, not by the generation a page chooses.
- **Mechanism: a server-owned outbox epoch.** The doc wrapper carries `outboxEpoch` (32 hex from `crypto.randomBytes(16)`). Only the server writes it, never a page: a PUT carries only `doc`, and the server builds the wrapper (`scheduleState.cjs:38-48`, `:428`, REOPENED r6). A committed `restore-clear` PUT, which the server identifies by its `kind` (`:21`, `:104-120`, `:384-401`), writes a fresh epoch in the same rename that raises `restoreGen` and empties `arms`. The holder's in-memory `outboxEpoch` advances only after that rename, as `rev` and `doc` do (`scheduleState.cjs:467-482`), so a failed rename leaves appends stamped with the epoch on disk (N2). A committed `restore-clear` always renames, never taking the unchanged-doc path (`:434-445`), because it renews the epoch; today `restoreGen` always rises anyway. Each append stamps the current epoch on its server line (D-2 step 5). From the clear's rename on, every earlier record lists `dropped` (D-4), and every later append carries the new epoch. The discard and the arms clear share one commit point in one lease-held handler; no record is both deliverable and older than the restore.
- **Why not `restoreGen` alone.** `nodeClear` replacing an unreadable doc writes `restoreGen = max(seen)+1`, or 1 when the page has seen none (`S/scheduleStateNode.ts:369-373`, `:397-401`, REOPENED r6). That can equal the generation older records carry, so they would list `deliver` (the stamp guard would still hold them, L-k). A random server epoch cannot collide. The `restoreGen` equality stays as a second condition, so a restore clear written by an S1/S2 build, which copies `outboxEpoch` unchanged as an unknown wrapper member (`:86-92`), still drops the records.
- **No rewrite.** A dropped record keeps its server line, header and body until a viewer's dropped drain has shown its notice and consumed it. Nothing is irreversible before a page has shown the notice. There is no tombstone path, no rename over a record, and no finish-on-acquisition step.
- **Late appends.** An append whose header carries the old `restoreGen` is refused 409 `-stale` in the same synchronous turn as its rename would be, so no old record can arrive after the clear. An append with the current `restoreGen` is stamped with the current epoch.
- **Restore-safe consume.** An importer that listed before a clear and consumes after it gets 409 `schedule-outbox-dropped` (D-4) and leaves the record, so the drain shows its notice. Its imported pair went into the tree the restore replaces, or, when the restore fails after the clear, stays in the conversation (L-n).
- **Notice.** A viewer's dropped drain lists `dropped` records, shows one notice per record, then consumes it with `as=dropped`: show then consume, so a crash may show it twice and never loses it (MC-13930). The drain does not use the intake's report path, which acknowledges unshown any row whose schedule the database no longer holds (`S/scheduleIntake.ts:347-358`), the usual case after a restore. When the schedule is gone, the notice uses a generic name. Wording: MC-14632 rules the content; ui-copy finalises it in S3a-2. **Obligation (F2, N1):** the wording must be true when a restore was started but did not complete, since the clear runs before the restore commits, and must not say the reply is absent, since an import committed before the clear may have put it in the conversation (for example "may not have been delivered because a restore was started").
- **Failed restore (L-n).** The clear is the last step before the store2 restore's commit (`src/ts/drive/storeRestore.ts:315-325`, REOPENED r6; the other profile-replacing paths call the same step), and `perform` can still end `failed` with nothing replaced (`:341-343`) or `unknown` (`:332-340`). The records present at the clear are then dropped, as the arms are cleared, and their notices show. Arms can be re-armed; reply text cannot. Accepted as L-n (orchestrator ruling for this round). Until the drain consumes them, the bodies are still on the server's disk; no page offers to import them.
- **Unreadable records.** Neither the importer nor the drain consumes them (MC-350). S4b's operator docs name the manual path (§9 obligations).
- **Absent doc.** A clear on an absent doc writes nothing (F28). Records cannot exist without claims, and claims need a doc; a doc deleted by hand with records left lists them all `dropped` (L-k).

#### D-11 The C9 window: (b)

C9 asked what a held run does while no process holds the lock. r5 picks **(b)**: the append and then the settle retry until `staleMs` plus one refresh has passed (180 s + 60 s by default, the declared periods of S1), bounded by what is left of the run's minutes limit. The outbox does not change the argument for (b); it strengthens it: the reply is complete and its tokens spent, so (a), aborting, would discard a reply only to avoid a 4 min wait. During the window Stop and Off cannot be written either (they need the holder) and the run ends at its limit. A run with a 1 min limit has no room for the window; when the window cannot be met the run ends `failed: not-delivered` if no append landed, or lands in L-a if the append landed and the settle did not. D0 had flagged that S3a sizing may ask this as a product choice; r5 judges it error behaviour inside MC-14214 and MC-13930 and does not ask.

#### D-12 The runner never writes store2; park and idle reload

- **Run path.** With D-5's seam the run writes no store2 unit (no conversation, usage, record field or save request). VERIFIED by reading the Tauri path's only store2 writers in `S/scheduledRun.ts` (`appendUserTurn`, `addUsageTo`, `settleAssistantTurn`, `:394`, `:475`, `:604`), all moved behind the seam.
- **Boot and idle.** The runner page must commit nothing else either. Evidence so far: in S0's idle `ndmin` run (75 min, two pages) the raw request log shows no `store2-commit` after the second page's login at 14.5 s; one unattributed `other`-class write at 37.1 s and one `store2-sweep` at 40.5 s (read-only inspection of `%TEMP%\risu-b715\nodes0\c806\data\ndmin\requests.jsonl`; requests are not attributed to a page; Gate 1 r1 re-ran the same read with the same result). This is diagnostic, not proof. S3a-2 therefore:
  1. puts the runner page's save loop in a no-commit mode that still fast-forwards and still parks (DESIGNED; Gate 1 r1 located a likely place before `committer.commit` and `committer.saveMine`, `saveLoop.ts:2220`, INFERRED; the survey confirms it);
  2. runs no store2 maintenance on the runner page (the location survey names the store2 sweep and maintenance entry points, E3);
  3. after its attributed probe (premise P-1) shows the booted runner page needs no storage write route, has the server refuse the paired runner key on `/api/write*` and `/api/remove*` with 403 `runner-read-only`, as a backstop. The backstop is one route predicate and ships in S3a-2, not S3a-1 (E1).
- **Idle reload.** When the runner page is parked or `tree-replaced` and no run is in flight (no claimed ticket, no pass inside `runClaimed`), it reloads itself (`location.reload()` at the `#risu-runner` URL; the key persists in the profile, so no re-enrol). At most one reload per 30 s; a due slot that waits on `cannot-save` during the spacing stays within the 15 min grace. A reload never interrupts a run. MC-14214 Q8.
- **Consequence.** The MC-13334 re-check (C6) for the runner as a writer becomes: the runner is a store2 reader; the S3a-2 Gate 1 record shows the no-commit rule, the probe and (if adopted) the backstop. The attended import is an ordinary attended write, the same class as an attended Utility send on that page: it parks the runner and every other open attended page (L-l); S4b re-checks MC-13334 for those pages (§9).

#### D-13 Additive path for S3b (MC-14634)

- A new piece of information goes either in a new `kind` (an older build lists the record `unreadable` and keeps it) or on a `reply` record together with a `needs` token naming it (an older build that does not know the token keeps the record unconsumed). A plain unknown member must never carry information whose loss matters, because an older importer consumes the record and the member with it.
- Reserved for S3b sizing (#2454), not designed here: `kind:'exception-report'` (MC-14242 outcomes, MC-14281 notify) and a `needs:['tool-outcomes']` member for tool-run outcomes. `v` stays 1 on both lines.

## 4. Placement, format, routes

| Item | Writer | Notes |
|---|---|---|
| `arms`, `runs.on`, `caps`, `day`, `ledger` | as on Tauri | server-only file (MC-14211, P8) |
| `cancels`, `notices` (keyed by id) | viewer; runner | `ID_KEYED_MEMBERS` gained both in S2 |
| `restoreGen` | Node restore clear | integer, never decreases |
| Outbox records `save/__schedule-outbox/<key>.rec` (r5) | append: holder on the runner's request; consume: holder on a viewer's request (import or dropped drain); never rewritten (r6) | §3 D-2..D-4; never in `.bin` or `.rtb`; no key |
| `outboxEpoch` (doc wrapper member, r6) | the server only, at a committed `restore-clear` | Never in `doc`, so no page can set it; S1/S2 builds keep it as an unknown wrapper member; §3 D-10 |
| Pending approvals | not in the doc: lock holder memory (§5b) | never on disk, `.bin` or `.rtb` |
| `remind` | none on Node | browser localStorage (INHERITED FROM SIZING) |
| `__schedule-runner.json`, `__schedule-runner-code(.request)`, `__schedule.lock` | enrol; holder; supervisor; holder | §2, §5. `__schedule-runner.json` is already a lease trigger name (`server/node/scheduleLease.cjs:23`, REOPENED r5) |

**Format v1 (doc).** As built in S1: `{"v":1,"rev":n,"doc":{...},...unknown}`; unreadable kept; unknown wrapper members copied on every write (`server/node/scheduleState.cjs:38-94`). r6 adds the server-owned wrapper member `outboxEpoch` (additive). **Format v1 (outbox record).** §3 D-2, D-13.

**Size.** The doc body limit is 4 MiB (`scheduleState.cjs:17`). Live schedules are capped at 50. T2-13 asserts that the largest live doc stays under 2 MiB (a test assertion, not a code constant). Outbox caps: §3 D-3.

**Write.** Doc: as built in S1 (`scheduleState.cjs:384-489`). Outbox: the same steps per record (§3 D-2), with the outbox directory synced after the rename. Temps of both are swept by the holder after acquisition only.

**Server modules.** S3a-1 adds `server/node/scheduleOutbox.cjs` (records, caps, classification, epoch stamping, restore-safe consume, sweep; injectable fs as S1) and `server/node/scheduleRunnerBinding.cjs` (code mint and consume, binding file, heartbeat memory, unpair). Neither imports `src/ts` (§9 S4a inputs).

**Routes** (`scheduleRouteLimiter` 600/min unless noted).

| Route | Auth | Answers |
|---|---|---|
| `GET /api/schedule/state[?since][&writeId]` | `checkAuth` | `{mode, rev, doc, holder}`, `{same:true}`, `{applied, rev}` (S1) |
| `PUT /api/schedule/state` | `authBeforeBody(checkAuth)`, 4 MiB | 200 `{rev, flushed}`; 409; 423; 413; 500 (S1). A committed `restore-clear` also writes a fresh `outboxEpoch` in the same rename (§3 D-10) |
| `GET /api/schedule/runner` | `checkAuth` | `{paired, isMe, heartbeatAgeMs, zone, outboxFull}` |
| `POST /api/schedule/runner/heartbeat` | runner key | 204, also on a non-holder (memory only); 403 `replaced` |
| `POST /api/schedule/runner/enrol` | public, loopback socket, code; its own login-class bucket | 200; uniform 400 |
| `DELETE /api/schedule/runner` (unpair; mechanism per §10 Q1) | signed-in pages except the runner key; lease-gated | 200; 423; 403 for the runner key |
| `POST`, `GET`, `DELETE /api/schedule/outbox…` | §3 D-4 | §3 D-4 |
| `/api/schedule/approvals*` | §5b | §5b |
| `GET /api/caps` | existing | `scheduleState:1`, `scheduleLock:1`, `scheduleRunner` (false until paired), `scheduleOutbox:1` |
| Storage write routes | existing | 403 `runner-read-only` for the runner key (§3 D-12 (3); S3a-2, after the P-1 probe) |

## 5. Single-instance lock: a lease (MC-14213, MC-14219, P3, P6)

Built in S1 (`server/node/scheduleLease.cjs`); rules unchanged from r4.

| Item | Rule |
|---|---|
| Content | `{v:1, nonce (128-bit), lockBeat, refreshMs:60000, staleMs:180000, pid, host, startedAt}`. `pid`, `host` and `startedAt` are diagnostics only |
| Acquire (C3) | At start only if `__schedule-state.json` or `__schedule-runner.json` exists. Otherwise on the first schedule PUT, a restore clear on an existing doc, or a pairing request file. An outbox append needs a claim, so it never comes first |
| Refresh | Every `refreshMs`: write `lockBeat+1` to a temp and sync; re-read the lock; if the nonce is still its own, rename |
| Self-fence (F24) | Once its last confirmed refresh is older than `staleMs − refreshMs` on its own monotonic clock, the holder refuses writes (423), outbox writes included |
| Stale (F23, C5) | Raw bytes unchanged for `max(own staleMs, declared staleMs)` on the contender's monotonic clock, declared value capped at 30 min |
| Takeover | Temp with a new nonce, sync, rename, re-read |
| Own-nonce rule (F24) | A `rev` mismatch under its own nonce: keep the lease, reload, answer 409. A foreign nonce: 423, drop state, observe. The outbox totals are recomputed on any reload |
| Release (C4) | SIGTERM and SIGINT unlink an own-nonce lock and exit `128+signal` (S1; MC-14481 leaves SIGHUP to S4a) |
| Startup | Never refused |

**Process without the lock (P3).** Every schedule write is refused with 423. Reads come from disk with `holder:false`.

| Write class | Person sees |
|---|---|
| Arm, edit, switch on/Off, disarm, delete, Stop, caps | Read-only list: "Another server is using this save folder"; after an unclean restart, for up to about 3 min |
| Notice remove, approval add or answer | The item stays |
| Outbox append (runner) (r5) | Nobody directly: the runner retries within D-11's window, then the run ends `failed: not-delivered` (a notice) |
| Outbox consume, dropped-record consume (viewer) (r5) | The pair is already imported; the record stays; the next pass answers `exists` and consumes it. A dropped notice may show again (MC-13930) |
| Outbox list and body read (r5) | Served from disk (reads, not writes) |
| Unpair (r5) | Refused with the read-only reason |
| Restore clear, doc absent (F28) | `ok:true`, no write: a fresh server stays restorable (MC-223) |
| Restore clear, doc present | `ok:false, detail:'schedule-lock'`; each caller stops with nothing replaced (MC-14219) |
| Pre-S1 server: a **successful** `/api/caps` without `scheduleState` | `ok:true`, no write |
| Caps read fails (network, 5xx, unparseable) | `ok:false` |

## 5b. Remote approval channel (S3b; MC-14218, P1, P2, P4)

**Superseded premise (r5).** This section was written on the premise that an unattended run gets authority only from a live person's answer. MC-14240 replaces that premise (assistant-scoped grants plus a per-schedule row that only narrows; the asker becomes an optional escalation channel), MC-14241 sets operation classes, MC-14242 makes "deny, continue, report" the default with an `onException` member (MC-14281 amends MC-14040 for `notify`), and MC-14243 makes revocation reach the next call. The workspace is MC-14283 (#2457). None of these is settled here: S3b is re-sized at #2454 (MC-14634, scope cut). The rows below remain the r4 design of the asker and its routes, kept as input to that sizing; any row that conflicts with MC-14240..14243 yields to them. One fact for #2454 from r5: the idle reload never runs while a run is in flight, so a run waiting on an approval is never reloaded away; the pending store is server memory, not page memory (S0 item 6).

| Item | Design (r4, input to #2454) |
|---|---|
| Binding | `askToolApproval` has one production caller, `toolAuthorize.ts:719` (VERIFIED r1-r4). The runner page installs an asker seam; the rest of `authorizeToolCall` is unchanged |
| What is asked (P1) | Exactly what an attended run asks: reads run without asking, and saved grants and allowances apply |
| Offers (P1) | The stored view is the runner's computed `offerAlways`/`offerRun` without `offerServer`; any answer not offered maps to `deny` |
| Where answers land (P1) | `run`: `grantAllowance`. `always`: `addToolGrant` into `consent/workspace-tool-grants.json`, cleared on restore (MC-3415). Never part of a schedule record (MC-13207) |
| Pending store | Lock holder memory, at most 4 entries of up to 64 KiB each; no key (MC-14212) |
| Routes | `POST /api/schedule/approvals` (runner key; 409 `stale` on a `restoreGen` mismatch). `GET` (signed-in pages). `POST …/:id/answer`: signed-in pages **except the paired runner's key, 403** (F26, C9); first answer wins. Writes get 423 on a non-holder |
| Dropped (runner then answers `deny`) | Restart, lock loss, a `restoreGen` change, a re-bind, 30 s without a poll, run end. **Never `once` without an answer** (MC-12894) |
| Runner wait (P2) | Superseded as the default by MC-14242; #2454 decides |
| Who sees it | Signed-in viewer pages poll every 5 s while visible; the runner page installs no poller (F26). L-h (P4) |
| Headless prompts (S3a) | On the runner page, confirm, input and select answer cancel, `openURL` refuses, and notices go to the console (MCP OAuth paths included) |
| Tools member (P2) | Per run "may use tools", absent when tool-free; the arm hash covers every member, so runs without it keep their hashes. Older builds: MC-14633 (accept; an older build runs it tool-free; nothing ships in S3a) |
| Exception reports and tool outcomes in the outbox | Reserved additive path, §3 D-13 |
| Until S3b | Every Node run is tool-free (`S/scheduledRun.ts:438`, `newToolFreeLoop`) |

## 6. Credentials and the #2414 interface (MC-14216)

- **Keys.** The runner uses profile keys only. A `${NAME}` key is skipped with `key-reference` before the claim (the Android rule, `S/schedulePrepare.ts:371-381`). The runner never calls `/api/env-secret`; the route now answers 404 to everyone (`server.cjs:1739-1749`, REOPENED r5).
- **#2414 trigger.** `scheduleRunnerPaired()` from the S3a binding module; `caps.scheduleRunner` mirrors it.
- **C7.** Unpairing ends the narrowing. Pages say what pairing does to `${NAME}` keys before pairing completes (S4b copy).
- **Outbox (r5).** A record holds the schedule's text, the target conversation id, the preset id and name, a usage figure, the stamp and the reply. It holds no key, connection, header or URL (MC-14212). The directory is not reachable through the key routes (§3 D-2).
- **Never.** No key in a `save/` file readable through `/api/read` (MC-14212).

## 7. Failure scenarios

| # | Scenario | Mitigation | Test |
|---|---|---|---|
| F1 | Two claimers | CAS: `resolved` | T1-2, T2-3 |
| F2 | Runner dies holding a claim | next incarnation converts it | T3-3 |
| F3 | Power loss after a 200 | file and directory sync | T1-4b, T3-16 |
| F4 | Second process; container recreate | lease, release on stop | T1-5 |
| F5 | Restore while a claim is held | `restoreGen`, lock refusal, stale append refused | T2-5, T2-9, T3-4, T3-21 |
| F6 | Stale definition | arm hash | T3-5 |
| F7 | Key rotated | provider error | existing |
| F8 | Store2 second writer | r5: the runner writes no store2 unit; no-commit mode and server backstop (§3 D-12) | T3-22 |
| F9 | Disk full, fsync stall | 500, `failed`; outbox caps | T1-6, T3-17 |
| F10 | Stolen key or code | loopback, CDP only, 0700 profile, #2414; outbox holds no key | T3-1, T4-1 |
| F11 | Viewer runs the boot pass | role table | T2-4 |
| F12 | `decide` re-run | accumulators | T2-2 |
| F13 | Lost 200 | `writeId`; outbox `exists` | T2-6, T3-16 |
| F14 | Runner drains, imports or answers | no poller; answer 403; outbox list/read/consume 403 | T3-6, T3-18, T3b-2 |
| F15 | Re-pair | heartbeat 403; old key removed | T3-1, T3-7 |
| F16 | Stalled holder resumes | fence; guard before the rename (doc and outbox) | T1-5d/e/h, T3-17 |
| F17 | Runner parked | idle reload | T3-23 |
| F18 | Version skew | caps; `v`; declared periods; outbox `needs` | T1-8, T2-7, T2-9, T1-5i, T3-24 |
| F19 | Off or Stop mid-run | cancel members | T3-9, T3-10 |
| F20 | Displaced notice | same CAS; confirmed notify | T2-10, T2-14 |
| F21 | Approval left behind | memory drop rules | T3b-7, T3b-8 (S3b, #2454) |
| F22 | Nobody answers | MC-14242 default (S3b) | #2454 |
| F23 | Two pages answer | first wins | T3b-2 |
| F24 | Tool-flagged run elsewhere | skipped or refused; older builds run tool-free (MC-14633) | T3b-9 |
| F25 | A prompt waits on the runner | headless mode | T3-12 |
| F26 | Doc too large | caps; T2-13 | T2-13 |
| F27 | Torn or newer lock | raw bytes | T1-5g |
| F28 (r5) | Crash between the append and the settle | record first; `exists` on retry; boot pass converts (L-a) | T3-15 |
| F29 (r5) | Crash between the import and the consume | turn ids from the record key; `exists`; no second usage | T3-19 |
| F30 (r5) | Two attended pages import one record | store2 base check; loser holds `not-saved` | T3-19 |
| F31 (r5) | Restore while records wait | r6: every record present at the clear's commit dropped (server epoch); stale append refused; restore-safe consume; body kept until shown; one notice each | T3-21 |
| F32 (r5) | Outbox full | pre-claim skip; 409 `-full` | T3-17, T3-27 |
| F33 (r5) | Record from a newer build | `unreadable`, kept, never consumed | T3-24 |
| F34 (r5) | Runner parked by an import while a run is in flight | the run still delivers; the reload waits until it ends | T3-23 |
| F35 (r6) | Restore started, then failed after the clear | records dropped as arms are cleared; notice wording true either way (L-n) | T3-21; S3a-2 copy obligation |
| F36 (r6) | Lost 200 on an append that filled the outbox | equal-record check before the caps: `exists` | T3-16 |
| F37 (r6) | Second attended page open during an import | it parks (L-l); follow-up 18 before S4b (MC-14635) | S4b Gate 1 (MC-13334 re-check) |

**Accepted limitations.**
- L-a: a run is recorded `interrupted` after its reply was stored (Node: appended to the outbox), when the settle never reached the server (D-11 narrows this).
- L-b: a dead runner's claim stays until the runner restarts.
- L-c: several viewers may each show a notice once (MC-13930); this includes dropped-reply notices.
- L-c2: past the cap, outcomes survive only as a shown count.
- L-e: an operator deletes a live holder's lock.
- L-f: two writers can share one write window (four triggers as r4). The worst case is one lost 200; the guards prevent divergence.
- L-g: after an **unclean** stop, writes, claims, pairing, appends and restores with a doc wait about 3 min (P6).
- L-h: only open pages see a waiting approval (P4; S3b re-sizes).
- L-i (r5): with no page open, replies wait in the outbox (MC-14631), and each later occurrence's prompt, token-cap and size checks lack the replies still waiting (Android parity, INFERRED; D-8).
- L-j (r5): a reply lands after any turns a person added to the conversation while the run was in flight (Android parity; D-5).
- L-k (r5): a tree replaced without the schedule clear, or a doc deleted by hand while records exist, leaves records held (`stamp`) or dropped with the restore wording.
- L-l (r5, r6 corrected, MC-14635): **with two or more attended pages of one server open, each scheduled-reply import parks every other open attended page.** They refuse Utility starts and keep held writes only until they reload (MC-13334, #2235 L3). It is the existing rule for a conversation write, now driven by automatic, periodic imports. Accepted for S3a and S4a; follow-up 18 is its own ticket and must merge before S4b.
- L-n (r6): a restore that starts and then fails after the schedule clear (nothing replaced, or the outcome unknown) still drops every reply waiting at the clear, as it clears the arms; one notice each, worded to be true in that case. The bodies stay on the server's disk until the drain consumes them, but nothing imports them. A reply a page imported and committed before the clear, but had not consumed, also gets the notice although it is in the conversation (the consume answers 409 `schedule-outbox-dropped`); no loss and no duplicate, so the wording must not say the reply is absent (N1).
- L-m (r5): a Node run that fails adds its tokens to the daily cap (ledger) but not to the conversation's usage, since only a delivered record carries usage to the importer.

## 8. Migration

- The Tauri file is unchanged (T2-1/T2-1b). There is no Node file to migrate.
- The doc wrapper starts at v1, and a newer `v` is kept.
- Outbox records start at v1 (r5). A newer `v`, an unknown `kind` or an unknown `needs` token lists as `unreadable`: kept, counted, never consumed or imported by this build (MC-350). No record is ever rewritten (r6), so unknown members on either line survive until the record is consumed. The doc wrapper gains the server-owned member `outboxEpoch`; S1/S2 builds keep it as an unknown wrapper member (`scheduleState.cjs:38-48`, `:86-92`), and a clear they write still drops records through the `restoreGen` condition. Nothing migrates; a build without S3a ignores the `__schedule-outbox` directory, and no key route lists it.
- A pre-S1 server ignores `__schedule-*`, and upstream lists `__` names as empty.
- `.bin` and `.rtb` are untouched (T2-8); the outbox is device-local (MC-14213).
- The tools member is a definition addition checked at S3b Gate 1; older builds run it tool-free (MC-14633). The lock's declared periods (C5) and the outbox `needs` rule (D-13) are the cross-build protocols.

## 9. Staged build plan

Order: S0, S1, S2 (done), S3a (proposed as S3a-1 then S3a-2), S4a, S3b (#2454), FF-conv (follow-up 18, MC-14635), S4b, S5 (Pi row). #2414 merged before S3b (MC-14284). The schedule stages run in series, sharing `server.cjs` and `scheduleState.ts`. FF-conv touches store2 fast-forward, not the schedule modules, so it may run beside S3a..S3b, but it must merge before S4b.

| Stage | Content | Size prod/test | Tier, reviewer | Depends |
|---|---|---|---|---|
| S0 | Done (#2449): `Agents/stages/2449/S0-RESULT.md` | | | |
| S1 | Done (#2450) | | | |
| S2 | Done (#2451) | | | |
| S3a-1 (r5/r6) | Server: outbox module and routes (§3 D-2..D-4: key shape, equal-record check first, server epoch stamping, restore-safe consume), the `outboxEpoch` write on a committed `restore-clear` (D-10), runner binding module (mint, enrol, binding file, heartbeat, unpair route), key-hash helper, atomic known-keys helper shared with login, runner-key refusals on outbox reads and consume and on unpair, `GET /api/schedule/runner` with `outboxFull`, caps | 570-750 / 1,000-1,300 | Tier 2, `opus-reviewer` (security: enrol; format: outbox v1 and the wrapper epoch; durability and commit order) | S2 |
| S3a-2 (r5/r6) | Page: runner boot at `#risu-runner` (`__risuRunner` enrol, tick, bootId), role check, Node claim port wiring, cancel and `restoreGen` poll, Node notify seam, the `scheduledRun.ts` changes of §3, delivery seam and append order (D-5, D-11), no-commit mode and no store2 maintenance (D-12), the attributed P-1 probe and then the storage-write backstop (one server predicate, E1), idle reload, headless prompts, `${NAME}` and `stamp-unknown` skips, `outbox-full` pre-claim skip, Node `IntakeHost` with the listing cache and the intake seams (D-6), viewer triggers, dropped drain (D-10), new reason and notice copy (en plus 7 locales, translator), tool-free | 690-960 / 1,150-1,550 | Tier 2, `opus-reviewer` | S3a-1 |
| S4a | Supervisor (CDP delivery, tick and bootId, URL, TZ, flags, 0700, restart, SIGHUP per MC-14481). A development-only override (inputs below) runs a paired runner with the gate closed and opens the attended side for the soak. PC end-to-end and 1 h soak (inputs below) | 250-350 / 300-450 | Tier 2, `opus-reviewer` | S3a-2, QM-3 |
| S3b | Re-sized at #2454 under MC-14240..14243, MC-14281, MC-14283 (#2457), MC-14634 | #2454 | Tier 2, `opus-reviewer` (security, format) | S4a |
| FF-conv (r6) | Follow-up 18, its own ticket (MC-14635): store2 fast-forward takes a peer's change to a Utility conversation this page has not changed, instead of parking | its own sizing | Tier 2, `opus-reviewer` (critical: dirty tracking, fast-forward) | none; must merge before S4b |
| S4b | Gate opens on servers whose caps report a paired runner (MC-14217); replaces `nodeCommandsOpen()` (MC-14540); reason lines; operator docs; PC live row | 120-220 / 200-300 | Tier 2, `opus-reviewer` | S3b, FF-conv (MC-14635) |
| S5 | Pi 4 class row (#2456) | separate ticket | | S4b |

S3a total: 1,260-1,710 prod / 2,150-2,850 test, against D0 r4's 500-650 / 900-1,200 (judgement; the growth is the outbox, the Node intake host, the dropped drain, the no-commit mode, the idle reload and the six restored rows). The S3a split, its sizes and its premises are in the S3a sizing packet (`Agents/stages/2452/SIZING-S3a.md`), which carries the same figures.

**S0 branch table** (kept as run; outcomes in `S0-RESULT.md` §1): N5-b (i) landed on "the attended page parks" (answered by §3 for the runner; MC-14635 for other attended pages); N5-b (ii) on "fast-forwards, or parks" (idle reload); N5-b (iii) on "parks" (idle reload); N5-d on "flat and under the bar" (S1); signal UNMEASURED (S1 runs node directly, MC-14480); T-0 "no change" (define needed only for Node bundling of `src/ts`).

**S4a inputs from S3a** (what S4a consumes; contracts S3a must ship and S4a must not re-decide):

| S3a output | Contract S4a relies on |
|---|---|
| Enrol route and code files | `save/__schedule-runner-code.request` created with O_EXCL by the supervisor; the holder answers with `save/__schedule-runner-code` (0600, hex, 10 min); `POST /api/schedule/runner/enrol` loopback-socket only; uniform 400; the code file is unlinked on consume |
| `#risu-runner` marker and `__risuRunner` | `__risuRunner` exists only at the marker; `enrol(code)` resolves `{ok}`; `tick` increments every 10 s; `bootId` changes on every page life; `state` is one of `enrolling`, `running`, `parked`, `reloading`, `unpaired` |
| Idle reload | The page reloads itself (no supervisor step), at most once per 30 s, never during a run; S4a treats a `bootId` change as progress, not a hang |
| Heartbeat | The page POSTs the heartbeat (cadence fixed by S3a-2, for example every 30 s); `GET /api/schedule/runner` reports `heartbeatAgeMs`, `zone` and `outboxFull`; a 403 `replaced` means unpaired or re-paired |
| `caps.scheduleRunner` | True while a binding exists (`scheduleRunnerPaired()`); `caps.scheduleOutbox:1` |
| Outbox growth | Bounded by D-3 caps; the soak reports file count and bytes over the hour |
| Build define | Not needed: no server or supervisor module imports `src/ts`. If S4a's supervisor ever did, it would need the `import.meta.env` define (S0 T-0) |
| Development-only override (E7, chosen in r6) | S4a ships one development-only switch, absent from production bundles (S4a's Gate 1 checks that a production build cannot turn it on). It runs a paired runner with the command gate closed and, on the attended page the soak uses, opens schedule arming and the Utility view, for the soak only. Production keeps MC-14540's closed gate (a scope cut, background) until S4b. Seams were not chosen: the soak measures the real attended import and reload path, which a seam would bypass |

**S4a soak now includes:** a runner parked by attended imports and reloaded (at least 6 imports in the hour, so at least 6 reloads); memory per MC-14371 across the reloads (boot peak each time at most 800 MB, steady at most 600 MB, growth at most 20 MB/h); no reload during a run (asserted from `state`); tick continuity across `bootId` changes; outbox drain (every appended record consumed by the attended page by the end; empty directory and zero totals); and runner-key storage writes over the hour, counted from the server's request log by key hash (expected zero: native evidence for P-1 whether or not the backstop ships). One attended page is open during the soak; L-l is not exercised there.

**Stage obligations** (each stage plan must meet them, and its Gate 1 checks them):

| Stage | Obligation (source) | Closure |
|---|---|---|
| S3a | Re-check MC-13334 L1-L4 and N1 for the runner (C6): with r5 the runner is a store2 reader; the S3a-2 Gate 1 record shows the no-commit mode, the absence of store2 maintenance on the runner page, the attributed probe (premise P-1) and, if adopted, the backstop. The attended import is an ordinary attended write (L-l) | Gate 1 record; T3-22 |
| S3a | Unpairing: mechanism per §10 Q1, what caps then report, what armed schedules show, what happens to waiting records (they stay importable) (C7) | T3-13 |
| S3a | C9: (b), per §3 D-11 | T3-14 |
| S3a | The runner key is refused on routes it never needs: outbox list, read, consume and unpair (S3a-1); storage writes after the P-1 probe (S3a-2) (C9). No password-change route exists | T3-1, T3-18, T3-22 |
| S3a | Copy for `not-delivered`, `outbox-full`, `stamp-unknown` reasons and the dropped-reply notice (MC-14632), with ui-copy; the dropped-reply wording stays true when a restore was started but did not complete and does not say the reply is absent (L-n; Gate 1 r1 F2, Gate 1 r2 N1); finalise `outcomesNotKept` (MC-14543) | S3a-2 Gate 1 |
| S3a | Evidence without opening commands (MC-14540): test seams (`setNodeCommandsOpenForTests`, `setNodeScheduleTransportForTests`) and `nodeServerFixture`; no development override in S3a (S4a's) | S3a Gate 1 |
| S4a | Docker form, browser binary, secure context (C8); QM-3 answered | S4a Gate 1 |
| S4a | SPKI-pinned HTTPS trust (A6); throttling flags and cadence (A7); the development-only override absent from production bundles; the soak items above | T4-2, T4-3 |
| S3b | Re-sized at #2454 (MC-14634): MC-14240..14243, MC-14281, MC-14283; carry C6 grants-file rule, A10, C10 and D-13 as inputs | #2454 Gate 1 |
| FF-conv | Its own sizing and Gate 1 (MC-14635); after it, an import no longer parks other attended pages whose own conversation is unchanged | its Gate 1 |
| S4b | Re-check MC-13334 for attended Utility/Hybrid with a permanent peer, #2235 L1 and L4 (C6), now with a peer that reads and parks, **and for attended pages parked by automatic imports** (L-l): held writes on a page parked by another page's import, with FF-conv merged (MC-14635); before pairing, say what pairing does to `${NAME}` keys (C7) | Gate 1 record; T4-4 |
| S4b | Operator docs name the manual path for outbox records this build lists `unreadable` (they hold cap slots until an upgrade): stop the server, then move or delete the named files under `save/__schedule-outbox/` | S4b Gate 1 |

**Tests.**
- No defect is reachable at `441e20a1c` (Node runs answer `unsupported`; no Node page imports), so there are no regression reproducers. New-rule tests are proven by their mutants.
- Every row is DESIGNED, NOT DEMONSTRATED.
- Fixtures follow the real producer (MC-329): docs, locks and outbox records are written by the S1/S3a server code through `nodeServerFixture`; record headers and blobs are built by the S3a-2 runner seam, never hand-written; Android intake fixtures stay the existing host-shaped ones.
- r4 rows for S1/S2 were built or mapped by those stages (see their handoffs). Every r4 T3 row is listed below: T3-2, T3-3, T3-5, T3-6, T3-7 and T3-8 were dropped by r5 and are restored in r6 (Gate 1 r1 F4; the definitions of the r1-r4 rows, carried in the row text below, which is their durable source). r4's T3-11 (parked runner: idle reload; slots `missed`) is superseded by T3-23.

| Id | Stage | Scenario | Class | Fixture |
|---|---|---|---|---|
| T3-1 | S3a-1 | Enrol binds then enrols and removes the old key, but keeps it on a same-key re-enrol. A reused, expired or wrong code and a non-loopback socket get a uniform 400. A code does not survive a restart. A throw after consume leaves no usable code | new rule (security) | fixture |
| T3-2 (r6 restored) | S3a-1 | `GET /api/schedule/runner` answers `isMe:true` only for the paired key; a second signed-in key gets `isMe:false`; no binding gives `paired:false, isMe:false` | new rule (security) | fixture, two keys |
| T3-3 (r6 restored) | S3a-2 | Runner incarnation 2's boot pass converts incarnation 1's `claimed` entry to `failed: interrupted` and reports it once | new rule | Node claim port over `nodeServerFixture` |
| T3-4 | S3a-2 | A restore with an earlier page clock still aborts | new rule | fake timers |
| T3-5 (r6 restored) | S3a-2 | An arm hash from an edited definition against the runner's older input answers `unarmed`; no run, no append | new rule | runner seams |
| T3-6 (r6 restored, extended) | S3a-2 | The runner boot registers no report drain, no intake, no dropped drain and no viewer poller, and marks nothing shown | new rule | boot spy |
| T3-7 (r6 restored) | S3a-1 (server answer), S3a-2 (runner stop) | A heartbeat from a replaced key answers 403 `replaced`; the runner then stops firing and its `state` is `unpaired` | new rule (security) | fixture; runner seams |
| T3-8 (r6 restored) | S3a-2 | A `${NAME}` connection gives `skipped: key-reference` before the claim and makes no `/api/env-secret` call | new rule | runner seams, fetch spy |
| T3-9 / T3-10 | S3a-2 | Off aborts within one poll. Stop aborts X only; another `slotAt` is ignored; the mark is cleared by settle and the boot pass. A Stop after the reply text is complete does not prevent the append | new rule | fixture |
| T3-12 | S3a-2 | Runner prompts answer cancel; `openURL` refuses; nothing pending | new rule | unit |
| T3-13 | S3a-1 | Unpairing: binding and key removed; caps `scheduleRunner:false`; heartbeat 403; waiting records stay listable and importable | new rule | fixture |
| T3-14 | S3a-2 | No holder for 4 min after the reply is complete: per (b) the append and the settle land after takeover; with a 1 min limit the run ends `not-delivered` | new rule | fixture, injected clock |
| T3-15 (r5) | S3a-2 | Append then settle: `done` is written only after a 200; an append that fails leaves the claim, not `done`; a crash after the append and before the settle gives `interrupted` from the boot pass and the record still imports; a 409 `schedule-unreadable` ends the run `not-delivered` | new rule | runner seams over `nodeServerFixture` |
| T3-16 (r5, r6 cases) | S3a-1 | Append durability and idempotence: recording fs shows temp fsync, guard, rename, directory fsync in that order; an equal re-append answers `exists` with one file; other bytes under the same key answer 409 `-conflict` and leave the first file. **r6 (F3):** with the outbox at the count cap and again at the byte cap, an equal re-append answers `exists` and a different-bytes re-append answers `-conflict`, never `-full`; the existence check makes no temp (recording fs) | new rule | unit, recording fs |
| T3-17 (r5, r6 cases) | S3a-1 | Append gates: a viewer key 403; non-holder 423; fenced holder 423; `restoreGen` mismatch 409 `-stale`; doc unreadable 409 `schedule-unreadable`; doc absent 409 `-stale`; count and byte caps 409 `-full`; oversize 413; totals recomputed after takeover. **r6 (E4):** header keys that are uppercase, short, `../x`, `..%2fx`, `x.rec` or contain a path separator answer 400 with no fs call; a stored file's name equals its header `key`; the server line carries the current epoch | new rule | fixture, injected fs |
| T3-18 (r5, r6 cases) | S3a-1 | List, body read and consume refuse the runner key 403; consume answers `removed` then `absent`; consume on a non-holder 423. **r6:** body read with `len` 0, 65537, negative or fractional, or `offset` beyond the body answers 400; malformed and traversal-shaped `:key` on body read and both `DELETE` forms answer 400 with no fs call; `as=deliver` on a record now `dropped`, or with a stale `restoreGen`, answers 409 `schedule-outbox-dropped` and the file stays; `as=dropped` on a `deliver` record answers 409 and the file stays; an `unreadable` record answers 409 to both and stays; while the doc is unreadable both forms answer 409 `schedule-unreadable` and the file stays (N3); with the doc changed on disk by another writer (L-f window), both forms answer 409 and unlink nothing (N2) | new rule (security) | fixture |
| T3-19 (r5, r6 case) | S3a-2 | Node intake: a `deliver` record imports as turns `${key}/u` and `${key}/a`, a covered commit, then the consume; a crash after the commit re-imports to `exists`, adds no usage, consumes; two pages on one record give one pair. **r6 (E8):** one pass makes exactly one list request series, and `outboxList` pages come from it; a restore clear between the import and the consume leaves the record (consume 409, hold `consume`) | new rule | intake seams, Node host over fixture routes |
| T3-20 (r5) | S3a-2 | Node guards: stamp mismatch, parked page, busy conversation, deleted schedule and read-only conversation each hold without consuming | new rule | intake seams |
| T3-21 (r5, r6 rewritten) | S3a-1 (classification, epoch), S3a-2 (drain) | Restore: after a committed `restore-clear` every record present lists `dropped` at the new `rev`, including a record whose `restoreGen` equals the new doc's (the unreadable-doc replacement case); a record appended after the clear lists `deliver`; a `restore-clear` written by the S2 code path (no epoch change) still drops records by `restoreGen`; dropped bodies stay readable until consumed; a late old-generation append is refused `-stale`; the drain shows one notice per dropped record before it consumes it, also when the schedule is gone; a viewer crash between show and consume shows it again; a clear whose rename fails leaves the in-memory epoch unchanged, so a following append still lists `deliver` after a reload (N2) | new rule | fixture, injected crash, viewer seams |
| T3-22 (r5) | S3a-2 | The Node run path issues no store2 write (recording backend: zero `/api/write*`); the runner page under the no-commit mode issues no commit and no store2 sweep while parked and while idle; with P-1 adopted the server answers 403 `runner-read-only` to the runner key on storage write routes and accepts a viewer key | new rule | runner seams; fixture |
| T3-23 (r5) | S3a-2 | Idle reload: a parked runner reloads only with no run in flight, at most once per 30 s; a run in flight when the park lands still appends; a slot due during the spacing is not `missed` | new rule | runner seams, fake timers |
| T3-24 (r5, r6 case) | S3a-1 | Format skew: header `v:2`, server line `v:2`, unknown `kind`, unknown `needs` token and an unparseable line each list `unreadable` and are never consumed; a record with unknown members on both lines lists `deliver` and its file is never rewritten | new rule | records from the S3a writer, then edited by the test as a newer producer would add members |
| T3-25 (r5) | S3a-2 | Two pages booted on one fixture server report equal `bootBaselineStamp()`; after a restore through one, a fresh boot reports a different stamp | compatibility guard (premise check; passes before and after) | `nodeServerFixture`, two page boots |
| T3-26 (r5) | S3a-2 | Android intake suites green; the Android read-rule seam refuses `node-text`, and the Node seam refuses the four stream kinds | compatibility guard (Android, passes before and after) plus new rule (seam) | existing suites; unit |
| T3-27 (r5) | S3a-2 | `outboxFull` true makes a due slot `skipped: outbox-full` before any request and reports it | new rule | runner seams |
| T3b-* | S3b | Re-sized at #2454 | | |
| T4-1 | S4a | Supervisor: argv, env and the launch URL hold no code; the code goes only through `Runtime.evaluate`; the profile is 0700 | new rule (security) | fake Chromium spawner |
| T4-2 / T4-3 | S4a | PC end-to-end (tool-free, with attended imports and reloads); 1 h memory, cadence, outbox drain and runner-key storage-write count | diagnostic | scratch server, mock provider |
| T4-4 | S4b | The gate opens only with caps reporting a paired runner | new rule | unit |

T4-1's fake spawner does not prove native behaviour; the S4a PC row is the evidence.

**Mutants to kill** (r4 rows for S1/S2 were handled by those stages). Each breaks one rule and names the test that must fail.

| Mutant | Must fail |
|---|---|
| Code kept; compared unhashed; non-loopback accepted; old key kept; a same-key re-enrol removes the key | T3-1 |
| `isMe` true for every signed-in key; `isMe` compared on the token instead of the verified key hash | T3-2 |
| The runner boot pass skips the conversion of a previous incarnation's `claimed` entry | T3-3 |
| Poll compares times; ignores `runs.on`; ignores `slotAt` | T3-4, T3-9, T3-10 |
| Arm hash check skipped on the runner | T3-5 |
| The runner boot registers the intake, the report drain or the dropped drain | T3-6 |
| A heartbeat from a replaced key answered 204; the runner keeps firing after a 403 | T3-7 |
| `${NAME}` check removed, or `/api/env-secret` called | T3-8 |
| A runner prompt left pending | T3-12 |
| Unpair leaves the key known | T3-13 |
| Append and settle retries stop before `staleMs` plus one refresh; the run aborted while no process holds the lock | T3-14 |
| Settle `done` before the append's 200; settle `done` after a failed append | T3-15 |
| Directory fsync removed or moved before the rename; an existing record overwritten; **caps checked before the equal-record check (F3)**; existence checked after the temp write | T3-16 |
| `restoreGen` check removed or done before the temp write in another turn; caps not enforced; non-holder accepted; key shape not checked (a traversal key reaches fs); an unreadable doc treated as `g = 0` | T3-17 |
| Runner key accepted on list, read or consume; `len` bound removed; `as=deliver` ignores the classification (restore-safe consume removed); `as=dropped` removes a deliverable record; consume classifies without the disk check (N2) | T3-18 |
| Consume before the covered commit; usage added on `exists`; `outboxList` fetches a second listing | T3-19 |
| Stamp guard removed; `cannotSave` guard removed | T3-20 |
| Epoch not renewed on a committed `restore-clear` (the equal-generation record still lists `deliver`); `restoreGen` condition removed from the classification (an S2-written clear keeps records deliverable); drain consumes before showing; drain skips records of deleted schedules; body removed at the clear; epoch set in memory before the rename (N2) | T3-21 |
| `appendUserTurn` or `addUsageTo` left on the Node path; no-commit mode off on the runner page; runner key accepted on storage writes (when adopted) | T3-22 |
| Reload while a run is in flight; no spacing; run aborted by the park | T3-23 |
| `needs` ignored; an `unreadable` record consumed; a record rewritten on listing | T3-24 |
| Android seam accepts `node-text` | T3-26 |
| Pre-claim check ignored | T3-27 |
| Code in argv or URL; profile mode not checked | T4-1 |

**Follow-up tickets (titles; issue numbers per MC-14284 where filed).**
1-7. Stages S0..S4b, filed as #2449..#2455; S5 #2456.
8. Docker packaging for the Node runner (S4a).
9. Unpairing UI if not wholly in S3a (§10 Q1).
10. Grants-file write rule on the Node store (#2454 input).
11. Utility and Hybrid on Node readiness (#2460).
12. Periodic idle recycle of the runner page (decided from the soak).
13. Web push for waiting Node approvals (#2459, d0design-P4).
14. Orphan schedule-ledger pruning and approval audit (#2458).
15. Pi 4 class runner measurement (#2456).
16. Recording who answered a remote approval (#2458).
17. (r5) Node runner imports undelivered replies itself when no page is open (MC-14631; lane A files it). It would also narrow L-i.
18. (r5; r6 per MC-14635) **FF-conv:** store2 fast-forward takes a peer's change to a Utility conversation this page has not changed, instead of parking. It ends L-l between attended pages and the runner's park on every import. Its own ticket, filed by lane A at fold; **must merge before S4b** (S4b Depends). A store2 change, Tier 2 critical (dirty tracking, fast-forward).
19. (r5) Node export confirm naming undelivered replies, if §10 Q5 answers "later".

## 10. Maintainer questions

**Answered:**

| Question | Answer |
|---|---|
| r1 Q1-Q9; r1 MQ1, MQ2 | MC-14214..14219 |
| NQ1, NQ3, NQ4 | P1 |
| NQ2, NQ-T | P2 (NQ2's default superseded by MC-14242 at S3b) |
| NQ5 | P3 |
| r2 MQ1 | P4 (scope cut) |
| r2 MQ2 | P5 |
| r2 MQ4 | P6 |
| Advisor QM-2 (host class) | P7; bar MC-14371 |
| Advisor QM-1 (placement) | P8 |
| S0 N5-b (i) delivery shape | MC-14630 (outbox, pages import) |
| Runner self-import | MC-14631 (scope cut, later) |
| Restore and undelivered replies | MC-14632 |
| NQ6 (builds older than the tools member) | MC-14633: accept; an older build runs a tools-marked schedule tool-free; nothing ships in S3a |
| Multi-page park (Gate 1 r1 F1) | MC-14635: outbox stays; follow-up 18 is its own ticket and merges before S4b |

**Open (proposed Kind: product ruling; security for QM-3).**

- **QM-3, asked at S4a sizing.** Unchanged from r4: (a) non-root with Chromium's sandbox **(Recommended)**; (b) sandbox off, stated in the operator docs; (c) no Docker runner at first.

**For the S3a session to ask** (details, options and recommendations in the S3a sizing packet; none decided here). Q1 and Q2 before the S3a-1 plan; Q3-Q5 before the S3a-2 plan, or all five at once in the S3a-1 session (N4):
- Q1 Unpairing (C7): route plus operator path now, button in S4b; operator only; or not in this ticket, build later.
- Q2 Outbox caps (256 records, 64 MiB; pre-claim skip `outbox-full`): fixed constants; operator setting; or not in this ticket, build later.
- Q3 Held records whose schedule or conversation is gone: discard with one notice; keep (Android parity); or not in this ticket, build later.
- Q4 Consecutive occurrences (L-i): accept, the runner self-import follow-up narrows it; pending overlay in S3a; or not in this ticket, build the overlay later.
- Q5 Node `.bin`/`.rtb` export confirm naming undelivered replies (Android does it, `src/ts/drive/exportScheduledReplies.ts:1-47`; Node is "never asked" today): in S3a; not in this ticket, build later; or no.

Not asked (judged inside existing rulings): C9 window (b) (§3 D-11); the restore-discard wording (MC-14632 rules the content; ui-copy finalises the words under the L-n obligation); the S4a override's attended side (§9 S4a inputs; MC-14540 is a scope cut, so this is a design choice).

## 11. Not established, premises, artifacts

**Not established:**
- P-1: that a booted, idle runner page needs no storage write route (S0's log is unattributed; §3 D-12). S3a-2 runs an attributed probe before adopting the server backstop; the S4a soak counts runner-key storage writes natively.
- P-2: the no-commit seam and the store2 sweep and maintenance entry points on the runner page (location survey before the S3a-2 plan; Gate 1 r1 named a likely place before `committer.commit`/`committer.saveMine`, `saveLoop.ts:2220`, not re-opened in r6).
- That pages of one server share the baseline stamp (INFERRED; T3-25).
- That a parked page's requests to `/api/schedule/*` still go out (INFERRED: those routes are not store2; S0 2.3 shows only that store2 writes stop).
- Headless `document.visibilityState` under `--headless=new` (S0's timers were on time; visibility not recorded).
- That one dropped-reply wording reads true for a completed and for a failed restore (ui-copy, S3a-2; L-n).
- Whether `utilitySchedules` travels in `.bin` (S3b Gate 1).
- The grants file's concurrent write rule on Node (S3b).
- POSIX directory sync and `link` behaviour on every supported filesystem; the outbox directory sync on Windows (expected `flushed:false`, as S1).
- Chromium CDP, visibility and throttling behaviour, and arm64 packaging.

**Premises:**
- REOPENED r6 (`441e20a1c`): `server/node/scheduleState.cjs:21,36-95,104-120,384-493` (kinds, wrapper encode and decode, unknown wrapper members, `put` order and commit point); `src/ts/drive/storeRestore.ts:305-355` (clear before `perform`; `failed` and `unknown` outcomes); `S/scheduleStateNode.ts:364-408` (`nextGeneration`, `nodeClear`); `S/scheduleIntake.ts:340-427` (`offerReports`, import stretch, `consume` hold), `:470-524` (pass order, stray records).
- REOPENED r5 (`441e20a1c`): `S/scheduleIntake.ts:1-671`; `S/scheduledRun.ts:1-798`; `S/scheduledRunBoot.ts:1-282`; `S/scheduleHostLifecycle.ts:60-139`; `S/scheduleVerdict.ts:1-77`; `S/scheduleRecordKey.ts:1-95`; `S/scheduleGrace.ts`; `S/scheduleList.ts:16-17`; `S/schedulePrepare.ts:280-389`; `S/scheduleNativeSync.ts:120-164`; `S/scheduleRevoke.ts:1-60`; `S/scheduleStateNode.ts:27-81,155-168,376-420,467`; `S/scheduleNoticeViewer.ts` (poll); `C/conversationStore.ts:290-305,405-433`; `C/conversationModel.ts:14-22,37`; `C/conversationLimits.ts:22`; `src/ts/storage/store2/baselineStamp.ts:1-36`; `bootDispatch.ts:269-300,425-450`; `saveLoop.ts:955-994`; `commitKey.ts:166-187`; `F/prepare.ts:1074-1093`; `F/index.ts:20-35,218-230`; `src/ts/android/schedHost.ts:153-201,281-314` (signatures); `src/ts/drive/exportScheduledReplies.ts:1-89`; `utilityConversation.svelte.ts:714-716`; `server/node/scheduleState.cjs:1-511`; `server/node/scheduleLease.cjs:23,275-289` (triggers); `server/node/server.cjs:24-25,80-133,315-375,740-830,1451-1473,1739-1857,1895-1913,2296-2420`; S0 raw log `ndmin/requests.jsonl` (read-only: write-request timeline).
- From Gate 1 r1 (`Agents/stages/2452/g1-r1.md`), taken as the reviewer's VERIFIED reading and not re-opened in r6: `saveLoop.ts:2193-2201,2220,2733-2771`; `commitWait.ts:15,104`; `scheduleClaimPort.ts:282-307` (stranded `claimed` dropped by the next claim's `lookSlot`); the other profile-replacing paths calling the same disarm step (`backuplocal.ts`, `rtbRestoreInstall.ts`, `rtbBootRestore.ts`, `recoveryController.ts`).
- Taken from S0/S1/S2 records (MEASURED or as built, not re-executed): S0 2.1-2.6; the S1 lease and state module behaviour named in `Agents/stages/2450/STAGE_HANDOFF.md`; the S2 page store named in `Agents/stages/2451/STAGE_HANDOFF.md` and MC-14540..14543.
- From the investigation packet `%TEMP%/risu-b715/nodes3design/packet-delivery.md` (an input, not evidence): every line I relied on was re-opened, except the 17-file count of Option A sites (packet Q3; not decision-critical, since A is not chosen).
- REOPENED in r1-r4 and not re-opened in r5/r6, still relied on: `toolApproval.ts`, `toolAuthorize.ts:700-769`, `toolGrants.ts`, `appStore.ts:47-76`, `serverChatGrants.svelte.ts`, `scheduleRecordGuard.ts`, `scheduleArmHash.ts`, `scheduleClaimPort.ts`, `scheduleClaimRegistry.ts`, `scheduleRestoreClear.ts`, `secretRef.ts:79`, `Dockerfile`, `docker-compose.yml`, `server.cjs` HTTPS and `HOST` lines. Their line numbers may have moved after S1/S2.
- INHERITED FROM SIZING: `remind` stays in localStorage.
- Restored test-row definitions: the r1-r4 rows; the row text in §9 is now their durable source.

**Open items for the Orchestrator:**
1. Lane A files the MC-14631 follow-up (§9 follow-up 17) and the MC-14635 FF-conv ticket (§9 follow-up 18) at fold, and adds FF-conv to S4b's dependencies on the board.
2. A location survey before the S3a-2 plan: the runner page's no-commit mode (§3 D-12 (1)), the store2 sweep and maintenance entry points (D-12 (2), E3), and the runner-page alert entry points (r4 item 2, still open).
3. Ask the S3a session questions Q1-Q5 (§10) at S3a sizing; QM-3 at S4a sizing.
4. Lane A assigns IDs to d0design-P1..P8 (r4 item, if still pending).
5. The "every record present at a restore-clear commit is dropped" rule deletes reply files at the drain, after the notice, rather than at the clear itself. MC-14632 says the clear "deletes every outbox record not yet imported"; r6 reads the ruling's intent (discard decided at the clear, one notice each) as met by the drop at the clear's commit, following the orchestrator's F2 ruling. If the maintainer reads MC-14632 as requiring the bytes gone at the clear, that is a product question for the orchestrator, not decided here. (Gate 1 r2 agreed with r6's reading.)
6. Gate 1 r2 advisory items left open: an outbox list filter (`?class=dropped`, header-less items) for lighter passes, for the S3a-1 plan to take or leave; and, optionally, mentioning L-n to the maintainer in the same batch as Q1-Q5.

**Evidence and artifacts.** This design is `Agents/stages/2395/D0-DESIGN.md`; its S3a sizing packet is `Agents/stages/2452/SIZING-S3a.md`; the Gate 1 reports of the delivery revision are `Agents/stages/2452/g1-r1.md` ([REJECT], r5) and `Agents/stages/2452/g1-r2.md` ([EDITORIAL], r6). Drafts r1-r6 stay in the session scratch folder, outside the repository. The designer wrote no repository file and ran no git or index operation.
