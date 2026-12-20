PROCEED WITH CHANGES: keep O4 and the server-held doc; before any S1 code run a viability spike, hold the lease only on servers that use schedules and release it on shutdown, and build the supervisor before the approval channel.

# Senior-advisor challenge: #2395 D0 (Node always-on), plan r3

Dispatch d0design-adv1, 2026-12-21. Trigger: expensive-to-reverse plan before implementation (standing use), so the dispatch is eligible. Direction only; no code, no repository write.

## Summary

- **Token: PROCEED WITH CHANGES.** 11 changes (C1-C11): 5 are plan edits now, 6 are stage-plan obligations. No RETHINK: no materially simpler design meets the rulings as recorded.
- **Blocking caveat.** The plan tests its two least-proven premises last: that a headless page stays healthy for hours with a real library, and that a runner's commit does not park an attended page. Both can be tested in one throwaway spike before S1 code (C1).
- **Three maintainer questions** (section "Maintainer questions"). QM-2 should be asked before the spike; QM-1 is optional; QM-3 waits for supervisor sizing.
- **What I did not do.** I executed nothing. I accepted Gate 1's mechanism findings (F1-F28, A1-A10) as given and did not re-derive them. Sizes are judgement.

## ROOT CAUSE

Why risk remains after three Gate 1 rounds: the rounds judged each mechanism against source and rulings (lock, CAS, approvals, enrol code). None judged the order in which evidence arrives, or what the plan does to servers and people who never use the feature.

- First real end-to-end run: T4-2 at S4, after about 1,850-2,650 prod and 3,450-4,750 test lines (sum of plan section 9) and five Tier 2 gates.
- N5-b is placed "before S3a"; the hour soak is at S4; the Pi row is S5. `Agents/stages/2260/INVESTIGATION.md:225` recommended a headless spike (N5-d) as its own step. Grep `N5-d|N5-b` in the worktree's `Agents/` (Archive excluded): 9 lines in 4 files, all proposals, no result document. COMPLETE for that scope.
- The only measurement of a headless page is 4 minutes, idle, empty profile, first-run screen, i9 PC: 360-410 MB private (`INVESTIGATION.md:196-211`). It ran no turn and loaded no library.

## MISSED INSIGHT

1. **The lease is charged to every Node server, not to runner users.** Plan section 5: acquire "after `listen`", refresh every 60 s by temp, sync, rename. From S1 that is 1,440 synced writes a day on every server, the Pi 3 floor included (SD wear, no disk spin-down), for a runner that is off by default (MC-14214). MC-14213 scopes the lock to arming, so nothing requires holding it on a server with no schedule state.
2. **L-g hits every restart, not only crashes.** `server/node/*.cjs` has no signal handler (grep `SIGTERM|SIGINT|process.on(`: 9 files, 0 matches), so the lock always outlives the process. With `restart: always` in `docker-compose.yml`, each image update costs 3 minutes in which arming, Stop, Off, pairing and restore are refused. The plan lists lock release on SIGTERM as an optional follow-up.
3. **During L-g nobody holds the lock, so the kill switch has no server to press it on.** P3 was framed as "use the server that holds the lock". After an unclean restart no process holds it for about 3 minutes. A run already in flight cannot be stopped, and its settle retries (3 tries; 2 s, 10 s, 30 s in r1) end before the lease does, so a finished reply is recorded `interrupted` (L-a) every time.
4. **The second-process case the lease guards already breaks the database.** store2's commit CAS uses an in-process `revisions` map (`server.cjs:2419-2452`). Two live processes on one `save/` can lose database writes whatever the schedule lock does. The lease is still ruled (MC-14213, P3, P6); this only says its running cost should be near zero in the one-process case, which C3 and C4 achieve.
5. **Opening the gate is the largest behaviour change and is sized as a flag flip.** `utilityAvailable()` refuses every Node page today (`utilityConversation.svelte.ts:518-520`). S4 turns Utility and Hybrid on for every browser of a paired server, with the runner as a permanent second store2 writer. #2235 L1 (unregistered drafts) and L4 (rescue leaves out Utility/Hybrid conversations) have never been reachable on Node; S4 is where they become reachable. The plan assigns the MC-13334 re-check to S3a only.
6. **Pairing is permanent and has two server-wide effects.** `__schedule-runner.json` has no unpair path. While it exists the MC-14217 gate stays open and #2414 narrows `/api/env-secret` (MC-14216). A server whose keys come only from the environment (the usual Docker way) has no usable key after pairing: attended pages lose `${NAME}` and scheduled runs skip with `key-reference`.
7. **The Docker deployment is the plan's own motivating case (P6) and has no runner story.** The image is `node:24-slim`, has no Chromium, runs one `CMD ["pnpm","runserver"]` as root (`Dockerfile`, runtime stage). Enrol is loopback-socket only, so a supervisor in a second container must share the server's network namespace and the save volume. Chromium refuses its sandbox as root.

## RECOMMENDED STRATEGY

### Answers to the four questions

**(1) Shape.** O4 is forced by MC-14212. The server-held doc is defensible. Simplifications and their cost (line counts are my judgement):

| Simplification | Saves | Costs | Ruling |
|---|---|---|---|
| Doc as byte-store key `consent/schedule-state.json` with `ifVersion` | about 200-280 prod, 350-500 test (10-13 % of the build); no wrapper format, no GET/PUT, no `writeId` memory. The server already runs an atomic per-key CAS (`if-match-revision`, `server.cjs:2377-2452`; client `nodeHttpStore.ts:751-753`) | Key-specific branches (423 for a non-holder, fsync) inside `/api/write` and `/api/remove`, the routes all data uses; claims not power-loss durable unless fsync is added (revision append unsynced `server.cjs:351-355`, content unsynced `:2462-2463`); key listed and removable by pages | MC-14211 body says server-owned file; the issue text says "a byte-store key only if a headless-page runner wins". Ambiguous: QM-1 |
| No lock | about 120-180 prod, 250-350 test; L-e, L-f, L-g vanish | Two processes double-fire | Violates MC-14213, MC-14219, P3, P6 |
| Liveness lock (socket or pipe) instead of a lease | L-g becomes 0; no clocks | Not "from any host" | Violates P6 |
| No supervisor | about 150-250 prod | The CDP code delivery (F13) has no carrier | Violates MC-14214 |
| Defer S3b, open the gate tool-free | 450-700 / 900-1,250 deferred (about 25 %) | none technical | Violates P5, MC-14218 |
| Merge S1 and S2 | one gate cycle | One PR over 700 prod lines across two critical contracts | Not recommended |

Both placements are cheap to reverse: the doc is device-local, not backed up, and arms are re-armed by the person (MC-14213). I recommend keeping the server-owned file, because it keeps new code out of `/api/write`.

**(2) Most expensive to reverse, in order.**
1. The password-less enrol path and the standing runner credential. Adequately minimised (inert without a request file, loopback, single use, hashed, CDP only). Add C7 and C9.
2. The per-run tools member in the schedule definition: it lives in the database and reaches the Android MVP's live data (MC-350). Correctly held for S3b with `opus-reviewer`; see C11.
3. The lease constants (60 s, 180 s): from S1 they are a protocol between builds. C5.
4. Default behaviour on every server (heartbeat, L-g). C3, C4.
5. Wrapper format and routes: cheap, for the reason above.

Decide now, not in stage plans: C3, C4, C5 (they are S1's content) and the order (C1, C2).

**(3) Risks the rounds did not examine.**
- **Hardware.** C1, C3; QM-2.
- **Operator burden.** C3, C4, C7, C8.
- **Security under P1.** A signed-in page gains no new authority from remote answers: it can already write `consent/workspace-tool-grants.json` through `/api/write` (keys under `consent/` are creatable on Node, `keyRules.ts:116-126`; the grants file is written `'unconditional'`, `toolGrants.ts:311`). What is new is execution with nobody watching under standing grants: a grant given later, on any page, for an attended purpose, also widens every tool-using schedule, and injected content in a read result can drive a granted tool unseen. P1 rules this; C10 makes it visible. The runner profile folder is a copyable server credential (A5).
- **#2414.** Insight 6; C7.
- **#2235.** Insight 5; C1, C6.
- **Upstream data.** No new exposure found: `__` files are outside `.bin`, the runner writes ordinary turns, and the tools member is additive in fork-only data. One edge: an upstream `.bin` import is refused during L-g when a doc exists (F28); C4 shrinks that to crashes.

**(4) Order.** S0 spike, S1, S2, S3a, S4a supervisor and soak, #2414, S3b, S4b gate opening, then the Pi row.

### Changes

| # | Change | Reason | When |
|---|---|---|---|
| C1 | Add S0 before any S1 code: one throwaway spike (scratch, synthetic, not committed) covering N5-d, a widened N5-b and T-0. Branches below | Insight "Root cause" | Plan edit now |
| C2 | Split S4. S4a: supervisor, PC end-to-end and 1 h soak under a development-only override, gate closed, placed after S3a. S4b: gate opening, reason lines, operator docs, last. P5 is kept: the gate still opens after S3b | S3b, the largest and most security-sensitive stage, would otherwise be built on a runner nobody has run for an hour | Plan edit now |
| C3 | Hold the lease only where there is something to protect: acquire at start if a doc or a pairing exists, otherwise on the first schedule write, restore clear with a doc, or pairing request. A server that never uses schedules never writes the lock | Insight 1 | Plan edit now (section 5) |
| C4 | S1 removes the lock on SIGTERM and SIGINT when the nonce is still its own, and checks that the signal reaches node under `pnpm runserver`; if it does not, the Docker `CMD` change is part of S1 | Insight 2 | Plan edit now (section 5, follow-up list) |
| C5 | The lock file carries the holder's refresh and stale periods; a contender honours the declared values within a bound. With F23's raw-bytes rule | A later build that changes 60 s would be taken over by an older one | Plan edit now (section 5) |
| C6 | Re-check MC-13334 (L1-L4, N1) twice: at S3a for the runner as a writer, and at S4b for attended Utility and Hybrid on a Node page with a permanent peer. S3b settles the grants file's concurrent write on Node (a lost revoke stays in force for unattended runs) instead of leaving it "not established" | Insight 5 | Stage obligation S3a, S3b, S4b |
| C7 | Define unpairing: how, what caps then report, what armed schedules show. Before pairing completes, the supervisor and the pages say what pairing changes for `${NAME}` keys | Insight 6 | Stage obligation S3a, S4b, #2414 |
| C8 | S4a names the Docker form (second service sharing the network namespace and the save volume, or one image with both), the supported browser binary per platform, and that a non-localhost `http` runner URL is not a secure context, so the key cannot be made there | Insight 7 | Stage obligation S4a; QM-3 |
| C9 | While its server reports no lock holder, the runner claims nothing and aborts a held run; or the settle retries outlast the lease wait. Pick one. Refuse the runner key on routes it never needs (approval answer per F26, password change) | Insight 3 | Stage obligation S3a |
| C10 | The set-time card and the remote approval dialog say: grants on a Node server are per server, not per browser; an "always" given later anywhere also applies to tool-using scheduled runs with nobody present; and they name the schedule and the workspace | P1's consequence must be seen by the person who grants | Stage obligation S3b (ui-copy) |
| C11 | Ask NQ6 at S3a sizing, not S3b | Its option (b), older builds skip, only works if the skip rule ships at least one stage before the member it guards | Stage obligation S3a |

Follow-up list additions: S0 spike; Docker packaging for the runner; unpairing; grants-file write rule on Node; Utility and Hybrid on Node readiness (L1, L4, "on this device" copy); a periodic idle recycle of the runner page (decided from the soak). Promote the SIGTERM release from optional to S1.

## NEXT INVESTIGATION

One spike session, PC, scratch server, synthetic library, no RisuAI or Realm services.

| Probe | Observation | Branch |
|---|---|---|
| N5-b (i): runner appends a turn to a conversation an attended page has open | Attended page fast-forwards | S3a as planned |
| | Attended page parks | Before the S3a plan, the designer revises section 3: a schedule-owned conversation in its own page unit, or delivery through an intake the attended page settles. S1 and S2 are unaffected |
| N5-b (ii): attended page edits a schedule, a preset or a connection while the runner is open | Runner fast-forwards | as planned |
| | Runner parks | Idle self-reload covers it; record the rate |
| | Neither (silently stale) | Blocker for S3a: the arm hash covers only the definition |
| N5-b (iii): a restore lands under a live runner page | Runner parks or reloads | as planned |
| | Runner keeps writing | Blocker for S3a |
| N5-d: headless page, gate patched, library at the maintainer's real scale, one tool-free turn per 5 min, second page open, 1 h or more | Private memory flat and under the bar from QM-2; timers within a few seconds | Proceed to S1 |
| | Memory grows steadily | S4a adds a periodic idle recycle; proceed |
| | Over the bar when idle | Stop. Ask the maintainer: raise the bar, or wait for a key-wrapping design (MC-14212) |
| Signal check (C4): `docker stop` on the image | node receives SIGTERM | handler only |
| | It does not | S1 changes `CMD` to run node directly |
| T-0 (sizing section 7) | pure modules import in Node | no change |

## DO NOT

- Do not start S1 code before the spike answers. S1 and S2 are 700-950 prod lines that deliver nothing if the headless page fails its bar.
- Do not reopen placement, the lease, the supervisor or the S3a/S3b split on the designer's or my authority. Each is a ruling; only QM-1 is offered, and it is optional.
- Do not treat S4's gate opening as a flag flip (C6).
- Do not ship the 60 s heartbeat to servers that have no schedule state (C3).
- Do not move the doc into `/api/write` to save lines without QM-1: it puts key-specific branches in the route all data depends on.
- Do not count T4-1's fake Chromium spawner as proof of native behaviour; S4a's PC row is the evidence.

## UNCERTAINTY

- Nothing was executed. Every behaviour prediction above is INFERRED from source.
- Whether pnpm forwards SIGTERM to node as PID 1: UNKNOWN (C4 checks it).
- Fast-forward behaviour in all three N5-b cases: UNKNOWN.
- Headless page memory with a real library: UNKNOWN; 360-410 MB is an idle, empty-profile lower bound on best-case hardware.
- Chromium packaging on arm64 and the sandbox rules in containers are from general knowledge, not from a pinned source.
- Under the byte-store alternative: whether a Node restore leaves `consent/` keys in place is INFERRED from the explicit clears (`toolGrants.ts:449-485`, `scheduleState.ts:317-345`), not traced; whether `/api/read` has a cheap revision probe was not read.
- What #2414 does to attended `${NAME}` use is that ticket's design; insight 6 states the worst reading of MC-14080 row 6.
- The saving figures for each simplification are judgement, not measurement.

## Maintainer questions (AskUserQuestion-ready, recommended option first)

**QM-1 (optional, before S1; product).** "The Node schedule state can live in a new server-only file with its own routes (the current plan), or in the same saved-data key the desktop app uses, written through the existing save route with its built-in conflict check. Your earlier ruling can be read either way now that the headless page was chosen. Which?"
- "Server-only file (Recommended)": new code stays out of the route all saved data uses; about 200-280 more lines.
- "Same key as desktop": no new file format and two fewer routes; the save route gains two special cases for this key.

**QM-2 (before the spike; product).** "Which machine must the Node runner fit? It is a headless Chromium kept open on the server host; the only measurement so far is 360-410 MB idle with empty data on a fast PC."
- "4 GB class: Pi 4 or 5, mini PC, NAS (Recommended)": the spike's memory bar is set for it.
- "8 GB or more only": a looser bar.
- "It must also fit the Pi 3 floor": the headless page cannot; the runner waits for a key-wrapping design.

**QM-3 (at S4a sizing; security).** "In Docker the server runs as root, and Chromium will not use its sandbox as root. The runner page loads your plugins and renders model and tool output. How should the runner run in Docker?"
- "As a non-root user with Chromium's sandbox; hosts that cannot do this are not supported (Recommended)".
- "With the sandbox off, stated in the operator docs".
- "No Docker runner at first; bare host only".

## Evidence

Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/d0design`, HEAD `c1ae63c43934bf1f2e8b3d5440ddf75097cda290`, one untracked file `Agents/mc/d0design.md`. Main checkout not read. Windows 11.

Read in full: `D0-DESIGN.md` (r3), `g1-r3.md`, `Agents/mc/d0design.md`, `Agents/stages/2347/SIZING.md`. Read in part: `D0-DESIGN-r1.md:1-110`; `Agents/stages/2260/INVESTIGATION.md:47-88,186-260`; `Agents/stages/2235/STAGE_HANDOFF.md` (L1-L4 lines 31-35); `Agents/Maintainer-Context.md` MC-191, MC-874, MC-3370, MC-13206, MC-13207, MC-13210, MC-13330..13334; `Agents/mc/auditanswers.md:17`. `g1-r1.md` and `g1-r2.md` were searched, not read whole.

Source opened by me:
- `server/node/server.cjs:1-12` (trust proxy), `:351-386` (revision append has no sync; only the compaction snapshot syncs), `:1640-1656` (`/api/env-secret`), `:1695-1716` (login adds a key with plain `writeFileSync`), `:2350-2489` (`if-match-revision` CAS, bump before content, temp and rename without sync), `:3396-3433` (listen, `HOST`, HTTPS); static serving is `dist` only (`:52`).
- `src/ts/storage/store/nodeHttpStore.ts:736-775`, `contract.ts` (grep), `keyRules.ts:60-135`.
- `src/ts/process/utility/schedules/scheduleState.ts:1-60,140-165,268-345`.
- `src/ts/process/mcp/toolGrants.ts:300-312,440-493`.
- `src/ts/process/utility/utilityConversation.svelte.ts:505-530`.
- `src/ts/storage/tauriDurableWrite.ts:43-53` (grep: a key-specific durability class exists on Tauri).
- `Dockerfile` (first 60 lines, whole runtime stage), `docker-compose.yml`, `package.json:20`.

Commands: `gh issue view 2395 --repo yor42/RisuTanium` (title, state OPEN, body: the placement ruling's issue wording quoted in the table above).

Not checked: `nodeRoutesUnchanged.test.ts`, the fast-forward code, `storeRestore.ts`, the supervisor's CDP behaviour, any Docker run.

Artifacts: this file only. No repository file written; no git or index operation.
