STATUS: ACCEPTED (Gate 1 r3 [EDITORIAL], r4 delta check `g1-r4.md` [EDITORIAL]: F29-F37 are stage obligations listed there). Open: QM-3 at S4a sizing, NQ6 at S3a sizing. Final revision r4: applies Gate 1 r3 [EDITORIAL] (`g1-r3.md`) and the senior-advisor's PROCEED WITH CHANGES (`ADVISOR.md`)

# #2395 D0: Node always-on runner shape, claim and placement design (r4)

To be committed as `Agents/stages/2395/D0-DESIGN.md`. Designer instance d0design-designer4, 2026-12-21. Reviews: `Agents/stages/2395/g1-r1.md` and `g1-r2.md` ([REJECT]), `g1-r3.md` ([EDITORIAL]), `ADVISOR.md` (PROCEED WITH CHANGES). Rulings: MC-14210..14219 and d0design-P1..P8 (`Agents/mc/d0design.md`, read in full). Docs only: source was read at worktree `d0design`, HEAD `c1ae63c43`; nothing was executed and no repository file was written. `S/` = `src/ts/process/utility/schedules/`.

**Labels.**
- VERIFIED: I opened the cited lines in r1-r4.
- INHERITED FROM SIZING: taken from `Agents/stages/2347/SIZING.md`.
- INFERRED: reasoned, not executed.
- DESIGNED, NOT DEMONSTRATED: a test that remains a claim until it is shown failing.

Sizes are judgement.

## Summary

- **Shape.** O4: a headless page runner (#2260 H1) started by an opt-in supervisor (MC-14214). A server-only CAS document `save/__schedule-state.json` with its own routes arbitrates it (MC-14211, P8). There is no byte-store key, and every ledger rule stays in page code.
- **Evidence first (C1).** A throwaway S0 spike comes before any S1 code. It runs a headless page with a real-scale synthetic library on the 4 GB host class (P7), three fast-forward probes, T-0 and a signal check, and its branch table can stop or reshape the plan.
- **Lease lock (P6), paid only by servers that use schedules (C3).** It is taken only when a doc or a pairing exists, or on first use. A clean stop releases it (C4). The lock declares its own periods (C5). Staleness is judged by unchanged raw bytes on the contender's monotonic clock (F23). The holder fences itself, and its guard sits immediately before the rename (F24).
- **Approvals.** Pending approvals live in the lock holder's memory, outside the doc and the record guard (MC-13207). Any signed-in page except the runner gives full answers (P1, F26). Waits end at the run's minutes limit (P2). Absent people are not notified (P4, scope cut; web push follow-up).
- **Enrol code.** It travels only over the CDP pipe (MC-14215). Every schedule write is refused on a non-holder (P3).
- **Order (C2).** S0, S1, S2, S3a, S4a (supervisor and 1 h soak, gate closed), #2414, S3b (approval channel), S4b (gate opens), then the Pi row. P5 holds: the gate opens only after S3b. All stages are Tier 2 with `opus-reviewer`.
- **Open.** QM-3 (Chromium sandbox in Docker) is asked at S4a sizing. NQ6 (builds older than the tools member) is asked at S3a sizing (C11).

## Advisor dispositions (`ADVISOR.md`)

| Item | Disposition | Where |
|---|---|---|
| C1 S0 spike before S1 | APPLIED: S0 stage with the advisor's branch table | §9 S0 |
| C2 split S4 | APPLIED: S4a (supervisor, PC end-to-end, 1 h soak, gate closed) after S3a; S4b (gate opening, reason lines, docs) last; P5 kept | §9 |
| C3 lease only where used | APPLIED | §5 Acquire |
| C4 release on SIGTERM/SIGINT | APPLIED to S1. `Dockerfile` runs `CMD ["pnpm","runserver"]` (`Dockerfile:52`, VERIFIED), and `runserver` is `node server/node/server.cjs` (`package.json:20`, VERIFIED). If S0 shows pnpm does not forward the signal, S1 changes `CMD` to run node directly | §5, S0, S1 |
| C5 declared periods | APPLIED, together with F23's raw-bytes rule | §5 |
| C6 MC-13334 re-checks; grants-file write rule | Stage obligation S3a, S3b, S4b | §9 obligations |
| C7 unpairing; `${NAME}` effect told before pairing | Stage obligation S3a, S4b, #2414 | §9 |
| C8 Docker form, browser binary, secure context | Stage obligation S4a; QM-3 | §9, §10 |
| C9 no lock holder during a run; runner key refused on routes it never needs | Stage obligation S3a; the refusal of approval answers is designed now (F26) | §9, §5b |
| C10 grant copy (per server, applies to unattended runs) | Stage obligation S3b (ui-copy) | §9 |
| C11 NQ6 at S3a sizing | APPLIED | §10 |
| QM-1 placement | Answered: d0design-P8 | §4 |
| QM-2 host class | Answered: d0design-P7 | §2, S0 |
| QM-3 Docker sandbox | OPEN, at S4a sizing | §10 |
| Follow-up additions | APPLIED; the SIGTERM release is promoted into S1 | §9 |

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
| F19 `scheduledRun.ts` changes | FIXED: the changes are listed (§3) |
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
| Remote approval channel (MC-14218, P1, P2, P5) | Notifying absent people, web push (P4, scope cut); any auto-approval (MC-12894) |
| #2414 interface (MC-14216) | #2414 implementation; reply recovery H5; Pi 3 as a runner host (P7) |

**Rulings applied:**
- MC-14211..14219 and d0design-P1..P3, P5..P8.
- MC-13330..13334, MC-13207, MC-13210, MC-13930, MC-13933, MC-13934, MC-13676, MC-12894, MC-3370, MC-3415, MC-9732, MC-350, MC-191/874 and MC-690/003.

MC-14210 and P4 are scope cuts and serve as background only.

## 2. Runner shape and what O4 needs

The O1-O4 comparison is unchanged from r1. O1-O3 each need a key held by the server, which MC-14212 blocks. O4 is coherent because the server arbitrates the whole state the claim reads (`S/scheduleClaimPort.ts:261-306`, VERIFIED).

| Need | Design |
|---|---|
| Supervisor (S4a) | `server/node/scheduleRunner.cjs`, opt-in and started by the operator (MC-14214); `server.cjs` spawns nothing. It starts Chromium with `--headless=new --remote-debugging-pipe`, the throttling flags off (A7), the disk cache off and `about:blank` as the start page. The profile lives outside `save/` (default `<cwd>/runner-profile`). The supervisor creates the profile folder with mode 0700, or refuses to start if its mode is wider (A5): the profile holds a full-access key |
| Hang signal (F27) | The page increments `__risuRunner.tick` every 10 s. The supervisor reads it over the pipe. No change for 3 min counts as a hang: the supervisor restarts Chromium with backoff of 1 s, 5 s, 30 s, then every 5 min, and gives up after 10 restarts in 10 min. No server route is involved, so a server restart (L-g) never reads as a hang |
| Time zone | The supervisor passes `TZ` to Chromium (MC-14219). The heartbeat reports the zone, and S4b shows "Times use the server's time zone (X)" |
| Runner URL | `RISU_RUNNER_URL`, default `http://127.0.0.1:${PORT or 6001}`. HTTPS mode (`server.cjs:3409-3419`, VERIFIED) needs the setting and SPKI-pinned trust (A6). A `HOST` bound to a non-loopback address (`:3405-3408`) cannot pair. A non-localhost `http` URL is not a secure context, so it cannot make a key (C8) |
| Mint (MC-14215) | The supervisor creates `save/__schedule-runner-code.request` with O_EXCL. The server stats for it every 10 s; the stat writes nothing. Seeing it is a lock trigger (§5). The holder deletes the request and mints 32 bytes from `crypto.randomBytes`. The sha256 and a 10 min monotonic expiry stay in memory only. The hex code goes to `save/__schedule-runner-code` (0600, atomic) |
| Delivery (CDP) | The supervisor reads the file. Over the pipe it calls `Page.navigate` to `<URL>/#risu-runner` (the marker only, no code), waits for load, then runs `Runtime.evaluate` of `__risuRunner.enrol("<code>")`. `__risuRunner` exists only when the marker is present. The code is never in argv, the environment, a URL, a fragment or the history |
| Enrol check | `POST /api/schedule/runner/enrol` accepts a loopback *socket* only (`req.socket.remoteAddress`, which `TRUST_PROXY` cannot change, `server.cjs:3-8`), then compares sha256 values with `timingSafeEqual`. Behind a same-host proxy the code's secrecy is the only barrier |
| Consume order | 1. Clear the in-memory hash before any await. 2. Unlink the code file. 3. Write `__schedule-runner.json` `{v:1,keyHash,pairedAt}` atomically. 4. In one atomic known-keys write (a helper shared with login; today login uses a plain `writeFileSync`, `server.cjs:1712-1713`), add the key and remove the previously bound key unless it is the same key (A2, A8). 5. Answer 200.<br>Crash after 1-2: no usable code. Crash after 3: a new code is needed. All failures get one uniform 400 |
| Role | `GET /api/schedule/runner` answers `isMe` from the caller's key hash. S3a adds an auth helper that returns the verified hash (`verifyJwt` returns only `{ok:true}`, `server.cjs:811`) |
| Park | The runner reloads itself when idle. Slots missed while parked are recorded `missed` (MC-14214) |
| Host class (P7) | The runner targets the 4 GB class (Pi 4/5, mini PC, NAS); S0's memory bar is set for it. Pi 3 is not a runner host. The runner is off by default |

## 3. Claim protocol

**Arbiter.**
- The lock holder keeps the doc, `rev` and the last 64 applied `writeId`s in memory, and serialises writes.
- A PUT carries `ifRev` and a 128-bit `writeId`; a mismatch answers 409.
- The server answers 200 only after the rename and the syncs (§4).

**The rules stay in the page.** `updateScheduleState`, `patchScheduleState`, `writeScheduleArm` and the clear get a backend seam:
- Tauri is unchanged.
- Node does GET, `decide`, PUT, and re-decides on a 409 up to 5 times, then answers `failed`.

| # | Seam obligation |
|---|---|
| 1 | Closure accumulators reset per attempt, or move into `result` (e.g. `dropped`, `S/scheduleClaimPort.ts:259,304`; `S/scheduleClaimRegistry.ts:123-151`) |
| 2 | `after` and `onEnd` run exactly once, after the final attempt, exhaustion included |
| 3 | The record guard (`S/scheduleState.ts:152-156`) and the encode check (`:252-255`) run before the PUT. No write needs an exception |
| 4 | The Node clear on an absent doc writes nothing and answers `ok:true` (`:335-337`), before any lock check (F28) |
| 5 | The Node backend loads on demand; the recovery screen's static graph is unchanged (`S/scheduleRestoreClear.ts:12-15`) |
| 6 | An indeterminate PUT is checked with GET `?writeId=` (applied or not, and at which `rev`). If the holder restarted: "`rev === ifRev+1` and the doc deep-equal", otherwise re-decide. `lookSlot` answers `resolved` before any owner check (`S/scheduleClaimPort.ts:107-109`), so nothing is granted twice |

**Port mapping.** All 7 methods keep their decides. `scheduledRun.ts` changes in S3a:
- the `storeKind` gate (`:626`) accepts `node` for the runner port;
- runner boot;
- the `${NAME}` skip before the claim;
- the parked reload;
- a visibility seam (`:45`);
- the Node notify seam.

**Roles (MC-14214).**
- The runner (`node-runner`, paired key) fires and runs the boot pass. It never arms, edits, drains or answers, and the server enforces the "never answers" part (§5b).
- Viewers (`node`) arm, edit, switch, set caps, Stop, drain and answer. They never fire or run the boot pass.

**Cancel and restore.** The runner polls every 2 s while it holds a ticket.

| Trigger | Writer | Runner effect |
|---|---|---|
| Switch Off (`runs.on:false`) | viewer | the held run is aborted `cancelled` |
| Stop on X | viewer CAS sets `cancels[X]={slot,slotAt}`, only while X is `claimed` for that slot | Aborted only when `slot` and `slotAt` match. `noteAttempt` X answers `{ok:false,reason:'cancelled',cause:'stopped'}` (`S/scheduleClaimPort.ts:39-40`). The settle and the boot-pass conversion remove the mark |
| Restore | Node clear: `arms:{}`, `restoreGen+1`, ledger kept | A `restoreGen` that differs from the grant's view aborts `restore`. The holder drops pending approvals in the same PUT handler |

**Notices.**
- Any report in `result.reports` that the resulting ledger no longer holds unshown goes into `notices[<id>].items` in **the same** CAS write. Keys are deterministic (`report:<slotAt>:<state>`, `clock:<slotAt>`).
- The cap is 8 items per id and 200 in total. Beyond it, `notices[<id>].more` counts.
- Viewers poll `GET ?since=rev` every 5 s while visible. Each item, and `more` as a notice of its own ("N more outcomes of <schedule> were not kept", F25), is shown, then removed in one CAS (MC-13930).
- **Notify seam:** the runner's `clock-changed` notice is queued and written by its own CAS. `seams.notify` answers true only once that write is confirmed (`S/scheduledRun.ts:676-677`), so `clockSeen` is never set early.

**Server unreachable.** Every method answers `failed`, and a failed `claim` runs nothing. For a held run while no process holds the lock, see C9 (S3a obligation).

## 4. Placement, format, routes

| Item | Writer | Notes |
|---|---|---|
| `arms`, `runs.on`, `caps`, `day`, `ledger` | as on Tauri | server-only file (MC-14211, P8) |
| `cancels`, `notices` (keyed by id) | viewer; runner | `ID_KEYED_MEMBERS` (`S/scheduleState.ts:145`) becomes `['arms','ledger','cancels','notices']` |
| `restoreGen` | Node restore clear | integer, never decreases |
| Pending approvals | not in the doc: lock holder memory (§5b) | never on disk, `.bin` or `.rtb` |
| `remind` | none on Node | browser localStorage (INHERITED FROM SIZING) |
| `__schedule-runner.json`, `__schedule-runner-code(.request)`, `__schedule.lock` | enrol; holder; supervisor; holder | §2, §5 |

**Format v1.** The file is `{"v":1,"rev":n,"doc":{...},...unknown}`.
- A wrapper `v>1`, or content that does not parse, reads `mode:'unreadable'` and is kept. Only the restore clear's `replaceUnreadable` may replace it (MC-350).
- Unknown wrapper members are copied on every write.
- The page judges the doc with `decode` (`S/scheduleState.ts:71-88`).

**Size.**
- The body limit is 4 MiB. Live schedules are capped at 50 (`S/scheduleLedger.ts:42`, VERIFIED).
- T2-13 asserts that the largest live doc stays under 2 MiB. Orphan ledger entries fall under the pruning follow-up.
- A 413 answers `failed`, and S4b shows a reason line.

**Write.** An injectable fs seam in `server/node/scheduleState.cjs` runs these steps:
1. `open(tmp,'wx',0o600)`, write, `sync`, close.
2. **Guard, immediately before the rename (F24):**
   - The lock still carries this process's nonce.
   - The last confirmed refresh is younger than `staleMs − refreshMs`.
   - The on-disk wrapper `rev` equals the in-memory one.
   - If the nonce is foreign or the fence has passed: unlink the temp, answer 423, drop the in-memory doc and approvals, and observe (§5). If the nonce is its own but the `rev` differs: reload from disk and answer 409, so the page re-decides.
3. `rename`. **Commit point (A9):** the in-memory doc, `rev` and `writeId` advance here.
4. Open `save/` and `sync`. EISDIR, EPERM or EINVAL (Windows) gives `flushed:false` with one warning per process. Any other throw answers 500, and the `writeId` read-back reports the write as applied. The fd is closed on every path.
5. Answer `{rev, flushed}`.

An equal doc writes nothing. Temps and the code file are swept after acquisition (`server.cjs:311-325` unchanged).

**Routes** (`scheduleRouteLimiter` 600/min unless noted).

| Route | Auth | Answers |
|---|---|---|
| `GET /api/schedule/state[?since][&writeId]` | `checkAuth` | `{mode, rev, doc, holder}`, `{same:true}`, `{applied, rev}` |
| `PUT /api/schedule/state` | `authBeforeBody(checkAuth)`, 4 MiB | 200 `{rev, flushed}`; 409; 423; 413; 500 |
| `GET /api/schedule/runner` | `checkAuth` | `{paired, isMe, heartbeatAgeMs, zone}` |
| `POST /api/schedule/runner/heartbeat` | runner key | 204, also on a non-holder (memory only, not a schedule change); 403 `replaced` |
| `POST /api/schedule/runner/enrol` | public, loopback socket, code; its own login-class bucket | 200; uniform 400 |
| `/api/schedule/approvals*` | §5b | §5b |
| `GET /api/caps` | existing | adds `scheduleState:1`, `scheduleLock`, `scheduleRunner` |

## 5. Single-instance lock: a lease (MC-14213, MC-14219, P3, P6)

| Item | Rule |
|---|---|
| Content | `{v:1, nonce (128-bit), lockBeat, refreshMs:60000, staleMs:180000, pid, host, startedAt}`. `pid`, `host` and `startedAt` are diagnostics only |
| Acquire (C3) | At start only if `__schedule-state.json` or `__schedule-runner.json` exists. Otherwise on the first schedule PUT, a restore clear on an existing doc, or a pairing request file. A server that never uses schedules never writes the lock. An absent lock is taken by temp, sync, `link` (exclusive and atomic, so no torn lock); if `link` is unsupported, `open('wx')` and the raw-bytes rule below |
| Refresh | Every `refreshMs`: write `lockBeat+1` to a temp and sync; re-read the lock; if the nonce is still its own, rename. Otherwise the process has lost the lock |
| Self-fence (F24) | Once its last confirmed refresh is older than `staleMs − refreshMs` (120 s) on its own monotonic clock, the holder refuses writes (423) until a refresh succeeds |
| Stale (F23, C5) | A contender reads the lock every 30 s and remembers when it first saw the current **raw bytes** on its own monotonic clock; any byte change resets that time. The lock is stale when unchanged for `max(own staleMs, declared staleMs)`, with the declared value capped at 30 min. An unparseable, empty or newer-format file uses this build's periods. Host, pid and container are never judged |
| Takeover | Temp with a new nonce, sync, rename, re-read. The contender holds the lock only if the nonce reads back as its own |
| Own-nonce rule (F24) | A `rev` mismatch under its own nonce means a stalled peer wrote (L-f). Keep the lease, reload from disk, answer 409. A foreign nonce means the lock is lost: answer 423, drop state, observe |
| Release (C4) | SIGTERM and SIGINT handlers unlink the lock if it carries this process's nonce, then exit with `128+signal`. S0 checks that `docker stop` reaches node; if not, S1 changes the `CMD` |
| Startup | Never refused |

**Process without the lock (P3).** Every schedule write is refused with 423. Reads come from disk with `holder:false`.

| Write class | Person sees |
|---|---|
| Arm, edit, switch on/Off, disarm, delete, Stop, caps | Read-only list: "Another server is using this save folder"; after an unclean restart, for up to about 3 min |
| Notice remove, approval add or answer | The item stays |
| Restore clear, doc absent (F28) | `ok:true`, no write: a fresh server stays restorable (MC-223) |
| Restore clear, doc present | `ok:false, detail:'schedule-lock'`, and each caller stops with nothing replaced (`S/scheduleRestoreClear.ts:27-66`; MC-14219). Reason line: "after a restart, for up to about 3 min" |
| Pre-S1 server: a **successful** `/api/caps` without `scheduleState` | `ok:true`, no write |
| Caps read fails (network, 5xx, unparseable) | `ok:false` |

## 5b. Remote approval channel (S3b; MC-14218, P1, P2, P4)

| Item | Design |
|---|---|
| Binding | `askToolApproval` (`toolApproval.ts:117-136`) has one production caller, `toolAuthorize.ts:719` (VERIFIED). The runner page installs an asker seam; the rest of `authorizeToolCall` is unchanged |
| What is asked (P1) | Exactly what an attended run asks: reads run without asking, and saved grants and allowances apply |
| Offers (P1) | The stored view is the runner's computed `offerAlways`/`offerRun` without `offerServer`. A server grant needs a chat on screen (`serverChatGrants.svelte.ts:30-46`), and P1 lists once, this reply and always only. The asker maps any answer it did not offer to `deny`, on top of `toolAuthorize.ts:733-736` |
| Where answers land (P1) | `run`: `grantAllowance` on the run's tool loop (`:741-746`). `always`: `addToolGrant` (`:747-759`) into `consent/workspace-tool-grants.json` (`toolGrants.ts:16`). On Node that file is in the server's shared Node HTTP store (`appStore.ts:67-76`), the same grant an attended page writes, cleared on restore (MC-3415). It is never part of a schedule record (MC-13207). A failed save falls back to `once` |
| Pending store | Lock holder memory, at most 4 entries of up to 64 KiB each: `{id, inc, runId, slotAt, restoreGen, request, answer?, lastPollAt}`. It holds no key (MC-14212) |
| Routes | `POST /api/schedule/approvals` (runner key; 409 `stale` on a `restoreGen` mismatch). `GET` (signed-in pages). `POST …/:id/answer`: signed-in pages **except the paired runner's key, 403** (F26, C9); the first answer wins and later ones get 409. `GET` and `DELETE …/:id` (runner key). Writes get 423 on a non-holder |
| Dropped (runner then answers `deny`) | Restart, lock loss, a PUT that changes `restoreGen`, a re-bind, 30 s without a poll, run end. **Never `once` without an answer** (MC-12894) |
| Runner wait (P2) | The runner polls every 2 s. A 404, an abort or the minutes cap (`S/scheduledRun.ts:407-410`) gives `deny` |
| Who sees it | Signed-in viewer pages poll every 5 s while visible; the runner page installs no poller (F26). **L-h (P4):** only open pages see a waiting approval |
| Headless prompts (S3a) | On the runner page, confirm, input and select answer cancel, `openURL` refuses, and notices go to the console. This covers the MCP OAuth paths (`mcplib.ts:755,820`; `library/mcpOAuthSignIn.ts:46-52`) |
| Tools member (P2) | Per run "may use tools", absent when tool-free, confirmed on the set-time card. The arm hash covers every member (`S/scheduleArmHash.ts:6-14`), so runs without the member keep their hashes. A Tauri runner skips such a run with `tools-node-only`; the Android preparer refuses it. It is a capability, not a grant (MC-13207). For older builds see NQ6 |
| Until S3b | Every Node run is tool-free (`S/scheduledRun.ts:433`) |

## 6. Credentials and the #2414 interface (MC-14216)

- **Keys.** The runner uses profile keys only. A `${NAME}` key is skipped with `key-reference` before the claim (`S/schedulePrepare.ts:379-381`). The runner never calls `/api/env-secret` (`secretRef.ts:79`).
- **#2414 trigger.** `scheduleRunnerPaired()` from `server/node/scheduleState.cjs` (S3a); `caps.scheduleRunner` mirrors it.
- **Order.** #2414 lands after S4a and before S3b/S4b.
- **C7.** Unpairing ends the narrowing. Pages say what pairing does to `${NAME}` keys before pairing completes.
- **Never.** No key in a `save/` file readable through `/api/read` (MC-14212).

## 7. Failure scenarios

| # | Scenario | Mitigation | Test |
|---|---|---|---|
| F1 | Two claimers | CAS: `resolved` | T1-2, T2-3 |
| F2 | Runner dies holding a claim | next incarnation converts it | T3-3 |
| F3 | Power loss after a 200 | file and directory sync | T1-4b |
| F4 | Second process; container recreate | lease, release on stop | T1-5 |
| F5 | Restore while a claim is held | `restoreGen`, lock refusal | T2-5, T2-9, T3-4 |
| F6 | Stale definition | arm hash | T3-5 |
| F7 | Key rotated | provider error | existing |
| F8 | Store2 second writer | S0 N5-b; MC-13334 re-checks (C6) | S0, S3a, S4b |
| F9 | Disk full, fsync stall | 500, `failed` | T1-6 |
| F10 | Stolen key or code | loopback, CDP only, 0700 profile, #2414 | T3-1, T4-1 |
| F11 | Viewer runs the boot pass | role table | T2-4 |
| F12 | `decide` re-run | accumulators | T2-2 |
| F13 | Lost 200 | `writeId` | T2-6 |
| F14 | Runner drains or answers | no poller; answer 403 | T3-6, T3b-2 |
| F15 | Re-pair | heartbeat 403; old key removed | T3-1, T3-7 |
| F16 | Stalled holder resumes | fence; guard before the rename | T1-5d/e/h |
| F17 | Runner parked | idle reload | T3-11 |
| F18 | Version skew | caps; `v`; declared periods | T1-8, T2-7, T2-9, T1-5i |
| F19 | Off or Stop mid-run | cancel members | T3-9, T3-10 |
| F20 | Displaced notice | same CAS; confirmed notify | T2-10, T2-14 |
| F21 | Approval left behind | memory drop rules | T3b-7, T3b-8 |
| F22 | Nobody answers | minutes cap | T3b-3 |
| F23 | Two pages answer | first wins | T3b-2 |
| F24 | Tool-flagged run elsewhere | skipped or refused | T3b-9 |
| F25 | A prompt waits on the runner | headless mode | T3-12 |
| F26 | Doc too large | caps; T2-13 | T2-13 |
| F27 | Torn or newer lock | raw bytes | T1-5g |

**Accepted limitations.**
- L-a: a run is recorded `interrupted` after its reply was stored, when the settle never reached the server (C9 narrows this).
- L-b: a dead runner's claim stays until the runner restarts.
- L-c: several viewers may each show a notice once (MC-13930).
- L-c2: past the cap, outcomes survive only as a shown count (MC-13930's "never lose it" holds for the count, not the detail).
- L-e: an operator deletes a live holder's lock.
- L-f: two writers can share one write window, through (a) a stalled holder, (b) a refresh-only error, (c) two contenders, or (d) a disk stall that delays both renames. The worst case is one lost 200; the guards prevent divergence.
- L-g: after an **unclean** stop (crash, kill, power loss) writes, claims, pairing and restores with a doc wait about 3 min (P6). A clean stop releases the lock (C4).
- L-h: only open pages see a waiting approval (P4).

## 8. Migration

Unchanged:
- The Tauri file is unchanged (T2-1/T2-1b). There is no Node file to migrate.
- The wrapper starts at v1, and a newer `v` is kept.
- A pre-S1 server ignores `__schedule-*`, and upstream lists `__` names as empty.
- `.bin` and `.rtb` are untouched (T2-8).

The tools member is a definition addition, a persisted-format contract checked at S3b Gate 1 together with NQ6 (asked at S3a). The lock's declared periods (C5) are the only cross-build protocol S1 introduces.

## 9. Staged build plan

Order: S0, S1, S2, S3a, S4a, #2414, S3b, S4b, S5 (Pi row). Stages run in series, sharing `server.cjs` and `scheduleState.ts`.

| Stage | Content | Size prod/test | Tier, reviewer | Depends |
|---|---|---|---|---|
| S0 | Throwaway spike: scratch, synthetic data, nothing committed. Delivers a result document only | one session | Tier 2 brief; the result is checked by an independent reviewer | Gate 1 |
| S1 | Server doc, fs seam, write with guard and syncs, lease (§5) with C3/C4/C5, sweep, GET/PUT with `writeId`, 423 for every class, caps; Docker `CMD` if S0 says so | 330-450 / 600-800 | Tier 2, `opus-reviewer` | S0 |
| S2 | Backend seam with the 6 obligations; CAS and read-back; notices and confirmed notify; viewers; Stop mark; Node clear; `ID_KEYED_MEMBERS` | 400-550 / 800-1,050 | Tier 2, `opus-reviewer` | S1 |
| S3a | Enrol, runner and heartbeat routes, key-hash helper, known-keys helper; runner boot; the `scheduledRun.ts` changes; headless prompts; `utilityAvailable` on the runner page only; poll aborts; `${NAME}` skip; `scheduleRunnerPaired()`; unpairing (C7); tool-free | 500-650 / 900-1,200 | Tier 2, `opus-reviewer` | S2, S0 N5-b, NQ6 asked |
| S4a | Supervisor (CDP delivery, tick, URL, TZ, flags, 0700, restart). A development-only override runs a paired runner with the gate closed. PC end-to-end and 1 h soak | 250-350 / 300-450 | Tier 2, `opus-reviewer` | S3a, QM-3 |
| #2414 | env-secret narrowing (its own ticket) | | | S4a |
| S3b | Approvals store and routes; asker seam; viewer dialog (en and 7 locales); tools member, card, Node tool loop, Tauri skip, Android refusal | 450-700 / 900-1,250 | Tier 2, `opus-reviewer` (security, format) | #2414 |
| S4b | Gate opens on servers whose caps report a paired runner (MC-14217); reason lines; operator docs; PC live row | 120-220 / 200-300 | Tier 2, `opus-reviewer` | S3b |
| S5 | Pi 4 class row | separate ticket | | S4b |

**S0 branch table** (the advisor's; PC, scratch server, synthetic library, no RisuAI or Realm services):

| Probe | Observation | Branch |
|---|---|---|
| N5-b (i): the runner appends a turn to a conversation an attended page has open | The attended page fast-forwards | S3a as planned |
| | The attended page parks | Before the S3a plan, a designer revises §3: a schedule-owned conversation in its own page unit, or delivery through an intake. S1 and S2 are unaffected |
| N5-b (ii): an attended page edits a schedule, preset or connection while the runner is open | The runner fast-forwards, or parks (record the rate) | As planned; idle reload covers parking |
| | Neither (silently stale) | S3a blocked |
| N5-b (iii): a restore lands under a live runner | The runner parks or reloads | As planned |
| | The runner keeps writing | S3a blocked |
| N5-d: headless page with the gate patched, a real-scale library, one tool-free turn per 5 min, a second page open, 1 h or more | Private memory flat and under the P7 bar; timers within a few seconds | S1 |
| | Memory grows steadily | S4a adds a periodic idle recycle |
| | Over the bar while idle | Stop: ask the maintainer to raise the bar or wait for key wrapping (MC-14212) |
| Signal: `docker stop` on the image | node receives SIGTERM | handler only |
| | It does not | S1 changes `CMD` to `node server/node/server.cjs` |
| T-0 | Pure modules import in Node | no change |

The S0 brief fixes the numeric memory bar for the 4 GB class (P7). The only baseline so far is 360-410 MB idle with an empty profile on an i9 PC (`Agents/stages/2260/INVESTIGATION.md:196-211`, per the advisor), so the measured figure is a lower bound.

**Stage obligations** (each stage plan must meet them, and its Gate 1 checks them):

| Stage | Obligation (source) | Closure |
|---|---|---|
| S1 | Lock rules as in §5, including the own-nonce rule and the fence (F23, F24, C3-C5); commit point (A9) | T1-5a-i, T1-4b |
| S2 | `more` shown and removed (F25) | T2-13 |
| S3a | Re-check MC-13334 L1-L4 and N1 for the runner as a writer (C6) | Gate 1 record |
| S3a | Unpairing: how it is done, what caps then report, what armed schedules show (C7) | T3-13 |
| S3a | C9, pick one: (a) the runner aborts a held run while the server reports no lock holder, or (b) settle retries outlast `staleMs` plus one refresh, bounded by the run's minutes limit. Recommended: (b), which keeps the reply; Stop and Off are unavailable during that window, and the run ends at its limit. If S3a sizing judges this a product choice, it is asked | T3-14 |
| S3a | The runner key is refused on routes it never needs (approval answer, password change) (C9) | T3-1 |
| S3a | Ask NQ6 at sizing (C11); the skip rule, if chosen, ships in S3a | §10 |
| S4a | Docker form (a second service sharing the network namespace and the save volume, or one image), the browser binary per platform, the secure-context rule (C8); QM-3 answered | S4a Gate 1 |
| S4a | SPKI-pinned HTTPS trust (A6); throttling flags and cadence (A7) | T4-2 |
| S3b | Settle the grants file's concurrent write rule on Node: a revoke lost to a racing write stays in force for unattended runs (C6) | T3b-10 |
| S3b | Re-check `restoreGen` before `addToolGrant` (A10) | T3b-11 |
| S3b | Copy on the set-time card and the dialog (C10): grants on a Node server are per server; an "always" given later also applies to tool-using scheduled runs nobody watches; name the schedule and the workspace (ui-copy) | S3b Gate 1 |
| S4b | Re-check MC-13334 for attended Utility/Hybrid with a permanent peer, #2235 L1 and L4 (C6); before pairing, say what pairing does to `${NAME}` keys (C7) | Gate 1 record; T4-4 |

**Tests.**
- No defect is reachable at `c1ae63c43` (Node paths answer `unsupported`), so there are no regression reproducers. New-rule tests are proven by their mutants.
- Every row is DESIGNED, NOT DEMONSTRATED.
- Fixtures follow the real producer (MC-329): docs and locks are written by the S1 server code or `nodeServerFixture`.
- Unchanged rows: T1-1, T1-2, T1-3, T1-6, T1-7, T1-8, T2-3, T2-4, T2-7, T2-8, T3-2, T3-3, T3-5, T3-6, T3-7, T3-8.

| Id | Scenario | Class | Fixture |
|---|---|---|---|
| T1-4 | Hard halt, restart, parses; sweep runs after acquisition | new rule | `nodeServerFixture` |
| T1-4b | Recording fs: temp sync, guard, rename, directory sync, in that order. A throwing directory sync gives `flushed:false`; any other throw gives 500 with the write applied and memory advanced | new rule | unit |
| T1-5 | (a) Raw bytes unchanged for 180 s of injected monotonic time: taken over, whatever host or pid; not at 179 s. (b) A refreshing holder keeps the lock for 10 min. (c) An absent lock is acquired at once. (d) A replaced nonce gives 423 on the next write, including after a refresh tick. (e) An on-disk `rev` ahead under its own nonce gives 409 and a reload, with no rename. (f) Startup is never refused. (g) A zero-byte lock is taken at 180 s, not at 179 s. (h) Refresh failing for 120 s fences writes. (i) A declared `staleMs` of 600 s is honoured; a declared 10 h is capped at 30 min | new rule | fixture second process, injected clock and fs |
| T1-9 | A server that never writes a schedule writes no lock over 10 min. A first PUT acquires the lock; a doc present at start acquires it | new rule | fixture |
| T1-10 | SIGTERM unlinks its own lock and exits with 143; a foreign nonce is left in place | new rule | fixture child process |
| T2-1 / T2-1b | Tauri suites green; a fake store refuses any write of the state key that is not `'unconditional'` | compatibility guard (passes before and after) | existing, fake store |
| T2-2 | Forced 409: `dropGranted` once per key | new rule | scripted transport |
| T2-5 | Node clear: arms empty, ledger kept, `restoreGen` +1, an absent doc writes nothing; the body passes the real guard with `[]` | new rule | fixture |
| T2-6 | `writeId` recognises an applied write at `rev+2`; not applied: re-decide; holder restarted: fallback | new rule | scripted transport |
| T2-9 | Non-holder with a doc: `ok:false`. Non-holder without a doc: `ok:true` with no PUT. Successful caps without the member: `ok:true`. Caps 5xx or network error: `ok:false` | new rule | fixture, mocked caps |
| T2-10 | A displaced unshown `prior` lands in `notices` in the same `rev`; it is drained and removed | new rule | fixture |
| T2-11 | Exhaustion runs `onEnd` once | new rule | scripted transport |
| T2-12 | The static graph of `scheduleRestoreClear.ts` excludes the Node backend | compatibility guard | module graph |
| T2-13 | The largest live doc stays under 2 MiB. A 9th item raises `more`; viewers show the count and remove it with the items in one CAS | new rule | producer-built doc |
| T2-14 | A failed notice write makes `notify` answer false, and it is retried | new rule | runner seams |
| T3-1 | Enrol binds then enrols and removes the old key, but keeps it on a same-key re-enrol. A reused, expired or wrong code and a non-loopback socket get a uniform 400. A code does not survive a restart. A throw after consume leaves no usable code. The runner key gets 403 on password change | new rule (security) | fixture |
| T3-4 | A restore with an earlier page clock still aborts | new rule | fake timers |
| T3-9 / T3-10 | Off aborts within one poll. Stop aborts X only; another `slotAt` is ignored; the mark is cleared by settle and the boot pass | new rule | fixture |
| T3-11 | Parked runner: idle reload; slots `missed` | new rule | runner seams |
| T3-12 | Runner prompts answer cancel; `openURL` refuses; nothing pending | new rule | unit |
| T3-13 | Unpairing: binding and key removed; caps `scheduleRunner:false` | new rule | fixture |
| T3-14 | No holder for 4 min during a run: per the C9 choice, the settle lands after takeover, or the run aborts | new rule | fixture, injected clock |
| T3b-1 | The asker seam is used on the runner page only | new rule | unit |
| T3b-2 | First answer wins, the second gets 409; the runner key's answer gets 403; the runner page installs no poller | new rule | fixture, unit |
| T3b-3 | Abort, 404 or the cap gives `deny`; never `once` | new rule | fake timers |
| T3b-4 | Offered `always` saves through `addToolGrant`; `run` grants the allowance; `server` or an unoffered answer gives `deny` | new rule | unit |
| T3b-5 | The runner asks exactly when an attended page asks | compatibility guard (P1; passes before and after) | unit table |
| T3b-7 / T3b-8 | Restart or lock loss empties the store and the runner denies; a `restoreGen` change drops entries; a stale POST is refused; 30 s without a poll drops the entry | new rule | fixture |
| T3b-9 | Tauri skips a flagged run; Android refuses it; hashes of runs without the member are unchanged | new rule and compatibility guard | seams, hash vectors |
| T3b-10 / T3b-11 | Grants-file rule per the S3b plan; an `always` after a `restoreGen` change is not saved | new rule | unit |
| T4-1 | Supervisor: argv, env and the launch URL hold no code; the code goes only through `Runtime.evaluate`; the profile is 0700 | new rule (security) | fake Chromium spawner |
| T4-2 / T4-3 | PC end-to-end (S4a: tool-free; S3b: approved from a second page); 1 h memory and poll cadence | diagnostic | scratch server, mock provider |
| T4-4 | The gate opens only with caps reporting a paired runner | new rule | unit |

T4-1's fake spawner does not prove native behaviour; the S4a PC row is the evidence.

**Mutants to kill.**

| Mutant | Must fail |
|---|---|
| Directory sync removed or moved before the rename; file sync removed; guard before the temp sync | T1-4b |
| Staleness by first sight, by wall clock, or by parsed fields only | T1-5a, T1-5g |
| No refresh | T1-5b |
| No nonce re-check before a write; refresh renames without its nonce check | T1-5d |
| No on-disk `rev` compare | T1-5e |
| No self-fence | T1-5h |
| Declared periods ignored or uncapped | T1-5i |
| Lock taken at start with no doc | T1-9 |
| No release on SIGTERM; foreign lock released | T1-10 |
| Conditional write on Tauri | T2-1b |
| Clear without the `restoreGen` bump, or writing an `approvals` member | T2-5 |
| Read-back ignores `writeId` | T2-6 |
| Lock check before the absent-doc rule; failed caps read treated as pre-S1 | T2-9 |
| Notices in a separate CAS | T2-10 |
| `onEnd` skipped | T2-11 |
| Notice cap removed; `more` never shown | T2-13 |
| `notify` true before confirmation | T2-14 |
| Code kept; compared unhashed; non-loopback accepted; old key kept; a same-key re-enrol removes the key | T3-1 |
| Poll compares times; ignores `runs.on`; ignores `slotAt` | T3-4, T3-9, T3-10 |
| A runner prompt left pending | T3-12 |
| Unpair leaves the key known | T3-13 |
| Runner key may answer; answer overwrites | T3b-2 |
| `once` on abort | T3b-3 |
| `server` honoured; `always` not saved | T3b-4 |
| Store kept across `restoreGen` | T3b-8 |
| Flagged run runs on Tauri or Android | T3b-9 |
| `always` saved after a `restoreGen` change | T3b-11 |
| Code in argv or URL; profile mode not checked | T4-1 |

**Follow-up tickets (proposed titles, not filed):**
1. #2395 S0: headless runner viability spike (N5-d, N5-b (i)-(iii), T-0, signal check).
2. #2395 S1: server-only schedule file and lease lock.
3. #2395 S2: Node page backend and viewers.
4. #2395 S3a: Node runner role, tool-free.
5. #2395 S4a: runner supervisor and 1 h soak (gate closed).
6. #2395 S3b: remote approval channel and tool-using Node runs.
7. #2395 S4b: open Utility and Hybrid on servers with a paired runner.
8. Docker packaging for the Node runner.
9. Unpairing the Node runner (if not wholly in S3a).
10. Grants-file write rule on the Node store.
11. Utility and Hybrid on Node readiness (#2235 L1, L4, "on this device" copy).
12. Periodic idle recycle of the runner page (decided from the soak).
13. Web push for waiting Node approvals (d0design-P4).
14. Orphan schedule-ledger pruning.
15. Pi 4 class runner measurement.
16. Recording who answered a remote approval.

N5-b is now part of S0. #2414 already exists.

## 10. Maintainer questions

**Answered:**

| Question | Answer |
|---|---|
| r1 Q1-Q9; r1 MQ1, MQ2 | MC-14214..14219 |
| NQ1, NQ3, NQ4 | P1 |
| NQ2, NQ-T | P2 |
| NQ5 | P3 |
| r2 MQ1 | P4 (scope cut) |
| r2 MQ2 | P5 |
| r2 MQ3 | moot |
| r2 MQ4 | P6 |
| Advisor QM-2 (host class) | P7 |
| Advisor QM-1 (placement) | P8 |

**Open (proposed Kind: product ruling; security for QM-3).**

- **QM-3, asked at S4a sizing.** "In Docker the server runs as root, and Chromium will not use its sandbox as root. The runner page loads your plugins and renders model and tool output. How should the runner run in Docker?"
  - (a) As a non-root user with Chromium's sandbox; hosts that cannot do this are not supported **(Recommended)**.
  - (b) With the sandbox off, stated in the operator docs.
  - (c) No Docker runner at first; bare host only.
- **NQ6, asked at S3a sizing (C11).** "A schedule marked 'may use tools' can reach a build older than the one that knows the mark. It keeps the mark and, once re-armed there, runs without tools (INFERRED; S3a sizing confirms)."
  - (a) Accept: an older build runs it tool-free, MC-13207's default, with no added capability **(Recommended)**.
  - (b) Older builds skip it: encode the mark so older builds do not recognise the run (for example a new run kind). This works only if the skip rule ships at least one stage before the member, so it would be in S3a.

## 11. Not established, premises, artifacts

**Not established:**
- S0's outcomes (memory at real scale, N5-b (i)-(iii), the signal, T-0).
- Whether `utilitySchedules` travels in `.bin` (S3b Gate 1).
- How older builds treat an unknown member or kind (NQ6).
- The grants file's concurrent write rule on Node (S3b).
- Maximal ledger entry size (T2-13).
- POSIX directory sync and `link` behaviour on every supported filesystem.
- Chromium CDP, visibility and throttling behaviour, and arm64 packaging.

**Premises:**
- REOPENED in r4: `Dockerfile:3,41,52`; `package.json:20`; `docker-compose.yml` `restart: always`; `Agents/stages/2260/INVESTIGATION.md:223-225`; `Agents/mc/d0design.md:73-79`; `g1-r3.md` and `ADVISOR.md`, whole.
- REOPENED in r3: `toolAuthorize.ts:700-769`; `toolGrants.ts:1-40,336-354`; `appStore.ts:47-76`; `serverChatGrants.svelte.ts:25-55`; `scheduleRecordGuard.ts:1-80`; `scheduledRun.ts:660-690`; `scheduleArmHash.ts:1-60`; `scheduleLedger.ts:32,42`; `server.cjs:3398-3433`; the prompt greps.
- REOPENED in r1 and r2, still relied on: `toolApproval.ts:1-137`; `server.cjs:3-8,811,1712-1713`; `scheduleState.ts`; `scheduleClaimPort.ts`; `scheduleClaimRegistry.ts`; `scheduleRestoreClear.ts`; `schedulePrepare.ts:379-381`; `secretRef.ts:79`.
- Taken from reviewers or the advisor, labelled as theirs:
  - `storeRestore.ts:315-317`;
  - Windows directory fsync EPERM (executed);
  - the guard probes (executed);
  - `STAGE_HANDOFF.md:31` (#2344);
  - the store2 in-process revision map (`server.cjs:2419-2452`);
  - the 360-410 MB baseline;
  - the Docker hostname default.
- INHERITED FROM SIZING: `remind` stays in localStorage.

**Open items for the Orchestrator:**
1. Brief S0 with the P7 memory bar as a number.
2. A location survey of the runner-page alert entry points before the S3a plan.
3. Ask NQ6 at S3a sizing and QM-3 at S4a sizing.
4. Lane A assigns IDs to d0design-P1..P8.

**Evidence and artifacts.** Drafts r1-r3 are kept beside this file in the session scratch folder (`%TEMP%/risu-b715/d0design/D0-DESIGN-r1.md` to `-r3.md`). No repository file was written, and no git or index operation was run.
