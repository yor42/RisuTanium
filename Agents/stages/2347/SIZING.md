STATUS: SIZED, 6 maintainer questions open (Q1 and Q2 decide whether any code stage starts at all)

# #2347 sizing: Node state file toward always-on agents

Refs #2347, #2260, #2259, #2194, #2150. Docs only; read-only source tracing at `origin/main` 68bffb35c (worktree `nodestatesize`, clean tree). No code executed, no tests run. Line counts are my judgement, not measurements. Labels: VERIFIED = source opened by an investigator and the decision-critical lines re-read by the orchestrator (marked "re-read"); INFERRED = reasoned from source. Investigator packets (inputs, not accepted reports): scratch files `A-tauri-state-file.md`, `B-node-server.md`, `C-engine-portability.md` (not committed; claims used here are restated below with citations). `S/` = `src/ts/process/utility/schedules/`.

Governing rulings: MC-13676 (state file on Node is a follow-up; Node's goal is its own always-on agents; read-only list off the app until always-on ships), MC-13206 and MC-13334 (#2235 resolved for investigation; any second store2 writer is re-checked against L1-L4 and N1 at its own Gate 1), MC-13330 (MC-3370 stands: Utility/Hybrid stay hidden on Node pages until a runner exists), MC-13331 (a headless Chromium on the server counts as a page), MC-13332 (keys only from the enrolled page's own saved settings), MC-13207 (tool-free first), MC-350 (never overwrite unreadable data), MC-191/MC-874 (private-only, safe behind its password), MC-690/MC-003 (Pi 3 server floor).

## Summary

- **What "the state file" is today.** One JSON byte-store key, `consent/schedule-state.json` (`S/scheduleState.ts:23`), shape `{v:1, arms, runs, caps, day, ledger, remind, ...unknown}` (header `S/scheduleState.ts:5-22`). It is device-local, never in the database, `.bin` or `.rtb` (`S/scheduleState.ts:6`; `S/scheduleRecordGuard.ts:3-5`). VERIFIED.
- **Why it is Tauri-only.** Three writers refuse anything but `getAppStoreKind() === 'tauri'` and answer `unsupported` (`S/scheduleState.ts:177,226,284`; re-read :177); `scheduledRunsAtBoot` returns before building a port for any other kind (`S/scheduledRunBoot.ts:129-131`, re-read). The code above the store (ledger, claim-port rules, restore clear) is store-agnostic. VERIFIED.
- **The real gap is not the file, it is the runner and the claim.** Nothing on the Node server fires a schedule; the server has no scheduler, no shutdown hook and no single-instance lock (investigator B; `server/node/server.cjs:158-159` single-process comment re-read). The runner `scheduledRun.ts` is page-bound (DBState and about ten more hard imports beyond its nine seams; C section 2). A Node state file alone delivers no always-on behaviour; it is groundwork for one of four runner shapes (section 5), and which shape is chosen decides what the file must hold, who writes it, and whether it is a byte-store key or a server-owned file.
- **Recommendation.** Do not stage a code PR for #2347 as a standalone ticket. Stage a Tier 2 design ticket first that picks the runner shape and the claim mechanism (this is #2260's N5-a, extended), because the state file's format, owner and writer set follow from that choice and a persisted format is expensive to reverse (MC-350). If the maintainer wants groundwork anyway, the one stage with no product regret is S1 below (CAS-safe page-written key on Node, no runner, no user-visible change), about 150-250 prod / 350-500 test lines.

## REFUTED PREMISES / corrections

1. **"A Node state file is the same file on a different store."** Partly. The key and the shape would be identical (the key is a valid Node write key: 27 bytes against the 117-byte limit, `src/ts/storage/store/keyRules.ts:30`, re-read), and a page on Node would write it through the existing Node HTTP store with no new server code. But the Tauri writers write `'unconditional'` (`S/scheduleState.ts:158`) behind an in-process promise chain (`:45`), which protects one page life only. On a Node server two tabs, or a tab plus a runner, can both read "unclaimed" and both write: a duplicate run. A Node mirror needs the store's `ifVersion` compare-and-swap (`conditionalWrites` true on the Node store, `src/ts/storage/store/nodeHttpStore.ts:1272`, contract at `contract.ts:40-44`) or a server-side arbiter. VERIFIED (code), INFERRED (outcome).
2. **"The server sweeps or forgets files in the data dir (MC-283), so a state file could be deleted."** REFUTED. MC-283 item 5 is revision-record retirement, only for keys under `store2/` (`server/node/store2Keys.cjs:5,25`; `server.cjs:136-139,361-365`); no code path deletes files by directory scan. The startup sweep removes only `__upload-<32hex>` and `<hex>.tmp-<16hex>` (`server.cjs:315-325`). VERIFIED (B).
3. **"`store2Keys.cjs` maps keys to files."** It does not; the file name of any key is the lowercase hex of its UTF-8 bytes (`server.cjs:109-111`). A `__`-prefixed name is not hex, so no page route (`/api/read|write|list|remove`, hex-only) can see or touch it (`server.cjs:619,710-712,2222-2230`). VERIFIED (B).
4. **"The per-key mutex covers a server-owned file."** It does not; it is keyed by hex key and used only by the key routes (`server.cjs:435-456`). A `__` file needs its own serial queue. VERIFIED (B).
5. **"Reminders already work on Node, so the pattern exists."** Reminders on a Node page use browser `localStorage` under `navigator.locks` (`S/remindArmsLocal.ts:5-21`): per browser, not per server, and useless to a server runner. VERIFIED (A, C).
6. **"The state-file claim port is a port over any store."** It is a port over `updateScheduleState`, which dynamically imports the page's `appStore` and refuses non-Tauri kinds (`S/scheduleClaimPort.ts:11`; `S/scheduleState.ts:272-308`). A third port needs a small refactor (inject the step runner), not an interface change: the 7-method `ScheduleClaimPort` (`S/scheduleClaimPort.ts:55-68`) is host-neutral. VERIFIED (C).
7. **"The pure modules run in Node as is."** The logic is pure, but the static import graph is not: `scheduleArmHash.ts` reaches `assetHash` and `sha256Client.ts`, which carries Worker-using page code (`sha256Client.ts:1-4,172`); `assetHash.ts:39` uses `globalThis.crypto.subtle` first, so Node 20+ is expected to work at runtime. INFERRED, not executed; a scratch node-environment import settles it (section 8, T-0).

## 1. Mechanism today (what a Node counterpart would mirror)

| Part | Fact | Evidence |
|---|---|---|
| Key and store | `consent/schedule-state.json` via the page byte store; Tauri: one file under AppData, atomic write, `conditionalWrites:false` | `S/scheduleState.ts:23`; `src/ts/storage/store/tauriFilesStore.ts:26-27,182,208-213` |
| Members | `arms{id:{hv,hash,at}}`, `runs.on`, `caps{5 ranges}`, `day{date,runs,tokens}`, `ledger{id:{slot,slotAt,state,at,owner,attempts,prior}}`, `remind`, unknown members of newer builds | `S/scheduleState.ts:5-22`; `S/scheduleLedger.ts:6-26,37-43` |
| Writers | `writeScheduleArm`, `patchScheduleState`, `updateScheduleState` (the claim-port primitive), `clearScheduleArmsForRestore`; all page-side, serialised by one in-memory chain plus an in-memory seal | `S/scheduleState.ts:45,114,168,215,272,317` |
| Format guards | version 1 only; unreadable or newer file is refused and kept; only the restore clear may replace it; unknown members and unknown entry members survive | `S/scheduleState.ts:84`; header of `S/scheduleClaimPort.ts:17-19` (MC-350) |
| Record guard | refuses a new member whose name contains grant/handle/alias/approv | `S/scheduleRecordGuard.ts:15` |
| Excluded from | `.bin`, `.rtb`, database; restore clear (`.bin` import, `.rtb`/store restore, recovery) replaces `arms` with `{}` and keeps everything else; seal blocks writers during restore | `S/scheduleRestoreClear.ts:27`; callers `backuplocal.ts:3872,3933`, `rtbBootRestore.ts:159`, `rtbRestoreInstall.ts:123`, `storeRestore.ts:317`, `recoveryController.ts:75` (A section 5) |
| Exclusion mechanism | by omission: exporters enumerate known kinds; no deny-list names this key; tests cover grants/scripts/stdio, none names `schedule-state.json` | A section 4 (INFERRED for "by omission") |
| Off-app behaviour | Node page: writers `unsupported`, no runner, no Schedule button; the Settings list is read-only with a reason line (`offApp`) per MC-13676 and #2318 | `S/scheduledRunBoot.ts:129-131`; `ScheduledRunsSection.svelte:62-63,138-139,162,212`; `UtilityScreen.svelte:176-183,734-736` |

Gate sites a Node build would change (all VERIFIED, A section 7): 3 in `scheduleState.ts` (:177,226,284), `runsSupported()` in `runCommands.ts:134-141`, `scheduledRunBoot.ts:129-131`, `storeKind` in `scheduledRun.ts:623-625,781`, plus the reminder store's kind switch (`remindStore.ts:37-51`). Lifting `runsSupported` would show the Schedule button; MC-13676 says it stays hidden until always-on ships, so any stage that lifts the three `scheduleState.ts` gates keeps `runsSupported` and the boot gate as they are.

## 2. What the Node server offers and lacks (B, VERIFIED unless marked)

- One process owns `save/` (`server.cjs:158-159`); no lock file, pid file, signal handler or `server.close`; termination is an abrupt kill. Module-load side effects (sweep, export-dir wipe, revision compaction) run before `listen` fails, so a second accidental process on the same working directory can already disturb a live one (`server.cjs:317-332,303,3416-3424`).
- Existing server-owned files with three durabilities: `__password` (temp, fsync, rename; the pattern to copy, `:1742-1757`), `__known_public_key_hashes.json` (plain `writeFileSync`; a torn write kills the next start at `JSON.parse`, `:126-129,1713`; do not copy), `__revisions.json/.log` (snapshot plus append log). Key value writes are rename-atomic but not fsynced, and no directory fsync exists anywhere (`:2460-2463`).
- Auth: ES256 key enrolled once with the password digest, known keys never expire, per-request token at most 3600 s (client uses 300 s) (`:736,761-782,1698-1719`; `nodeStorage.ts:99,121`). The server holds no long-lived credential for a page, so an always-on runner either acts on server-held state or on an enrolled script key (the test fixture already enrols one, `nodeServerFixture.ts:307-331`). Any enrolled key can read every `RISU_*_KEY`/`_TOKEN` environment variable through `/api/env-secret` (`:1640-1656,827-834`).
- No scheduler, cron, push or mail; timers are housekeeping only (`:626,2763,3002,3371,3436`). Outbound model calls from the server would go through the proxy policy (`:888,938-960`): private ranges only unless `RISU_PROXY_ALLOW_PRIVATE=1`, never public addresses for stream jobs; a runner calling a cloud provider is a new outbound surface (INFERRED; not traced).
- Tests: `src/ts/storage/tests/nodeServerFixture.ts` spawns the real server in a temp working directory, supplies `authHeader()`, `halt('hard'|'graceful')`, `restart()`, `saveDir`, `clearKeys()` (keeps `__*`); 63 test files reference it (Grep count by B). Nearest models: `nodeEnvSecret.test.ts`, `nodeSetPasswordWrite.test.ts`, `nodeRevisionLog.test.ts`, `nodeBodyBeforeAuth.test.ts`. `nodeRoutesUnchanged.test.ts` may pin the route list (not read: UNCERTAIN).
- Hardware: a few KB state write is negligible for RAM; fsync on an SD card can take tens to hundreds of ms and the sync API blocks the event loop, so recurring writes must be async and on change only. No Pi measurement exists (TODO(evidence); MC-13333 skipped Pi 4 measurement for now).

## 3. Persisted-format and migration impact (MC-350, byte-store rule)

Two placements for "the Node state file"; they differ in every column.

| | **A. Byte-store key (same `consent/schedule-state.json`)** | **B. Server-owned `save/__schedule-state.json`** |
|---|---|---|
| Format | Identical v1 file; no new format; Tauri and Node files interchangeable in shape | New server-private format (own `v`), plus its own migration story |
| Writer | Pages through the existing Node HTTP store; a server process reads the same hex file directly (read-only) or writes it only if it adds its own CAS peer | Server process only; pages reach it through new `/api/<state>` routes |
| Byte-store rule (`AGENTS.md`: persisted kinds use the page's byte store, "do not add platform bypasses") | Complies by construction | New page-to-server-disk transport outside `ByteStore`. Whether a server-owned file the page never persists is a "persisted kind" is an interpretation B flagged as needing a ruling (Q3). Precedent for non-store routes exists (`/api/env-secret`, `/api/caps`, `/api/store2-feed`) |
| Visibility to list/GC/export/restore | A hex key: listed by `/api/list`; swept only if an enumerator names it (by omission, none does). Restore clear already calls it on any store (`S/scheduleState.ts:317`, no kind check) | `__` names invisible to every page route, GC, asset sweep, `.bin`/`.rtb` export and restore (`server.cjs:2215-2230,2286`) |
| Survives restore | Arms cleared by the restore clear; ledger kept | Not touched by restore; a fresh server restore does not carry it. Product answer needed (Q5) |
| Concurrency | Page writers `ifVersion` CAS loop (new); server arbiter absent | Single process arbiter; needs own serial queue and an instance guard against a second process |
| Crash recovery | Rename-atomic per store write | Copy `__password` pattern (fsync, rename), add `__schedule-state.json.tmp-*` to the startup sweep (otherwise orphans survive, `server.cjs:315-325`) |
| Upstream compatibility | Upstream ignores an unknown key | Upstream ignores unknown `__` files (INFERRED; `__password` exists there too) |
| Downgrade | Newer-version file kept untouched (MC-350 behaviour exists) | Same, needs a version member from day one |

No stored format changes under placement A (same v1). Under B a new server-private format ships with a forward migration rule from its first release (MC-350 applies to the first release-signed Android MVP install; a Node server file is not that, but the fork-wide rule "data a build cannot read is kept, never overwritten" is the safe default). Fork-local data is not published, so no recovery for already-corrupted state is designed (MC-011).

## 4. Failure scenarios

| # | Scenario | Which placement | Consequence | Mitigation to specify in the design |
|---|---|---|---|---|
| F1 | Two tabs (or tab plus runner) read the ledger, both see the slot unclaimed, both write | A (unconditional write) | Duplicate run, duplicate spend | `ifVersion` retry loop around `updateScheduleState`'s decide step, or a server-side arbiter (B) |
| F2 | Runner dies holding a `claimed` entry | both | Another host's claim is `foreign` and never converted; stays `claimed` until that host's own boot pass (`S/scheduleLedger.ts:112-119`); the ledger carries no lease or expiry (`:18-26`) | A lease/heartbeat member (new format member, so Q2 territory) or a boot-time conversion by the same host id |
| F3 | Server killed mid-write (no shutdown hook) | B | Torn file refuses the next start or loses state | `__password` pattern; never plain `writeFileSync` |
| F4 | Second server process on the same cwd | B (and server runner) | Both arm and fire; module-load sweep disturbs the live one | Single-instance lock before any module-load side effect; this is a pre-existing hazard a runner makes expensive |
| F5 | Restore on a Node server while a runner holds a claim | A, B | `.bin`/`.rtb` restore replaces the profile; arms for the old profile must not fire | Restore clear plus seal already exist for page code; a server runner has no seal and needs a revoke path (new route or key-watching) |
| F6 | Stale arm: user edits a schedule in a tab | O1 push model | Server fires the old definition until the next sync; arm hash is an equality token the runner cannot recompute (needs the page's db and model resolution, C section 6) | Push-sync on every edit with `rev` token as Android does; expiry of due slots (31 days) forces periodic page refresh |
| F7 | Key rotated or removed after arming | all runners | Silent failure or a spend on a revoked key | Same fail-closed behaviour as Android's envelope check; Node credential source is Q4 |
| F8 | Server runner appends a turn while a tab edits the same page unit | any store2 writer | CAS loser parks or fast-forwards; #2235 L3 can lose a held write on Reload; N-3 same-page-unit behaviour is untraced (#2260 section 9) | Schedule-owned conversation, N5-b fast-forward check first; MC-13334 re-check at Gate 1 |
| F9 | Disk full or SD fsync stall | B | State write fails or event loop stalls | Async fsync, write on change only, surface failure as a run `failed` outcome; Pi 3 numbers unknown |
| F10 | Enrolled key stolen | all | Attacker can read env secrets, and with a runner, arm spend | Per-schedule caps and the existing `caps` ranges; narrowing `/api/env-secret` is a separate security decision (#2260 N-9); private-only posture is MC-191 |

## 5. Runner shapes the file must serve (decided by the design ticket, not here)

Evidence for each is in `Agents/stages/2260/INVESTIGATION.md` sections 4-5 and investigator C section 6; numbers below are only what the state file implies.

- **O1 push-sync (Android model).** A page computes self-contained due entries with the existing `prepareDueEntry` and posts them; the server fires with no page code and a server-side claim arbitrates. The state file is then **server-owned (B)**, plus an entries/outbox store. Costs: a Node credential source (the Android envelope is Keystore-wrapped; `${NAME}` references are refused by the preparer, `S/schedulePrepare.ts:379-381`), 31-day slot refresh, and a page-side intake for replies that is what Android's B-2b2 sized at about 650 prod lines. Closest precedent, largest build.
- **O2 server reads the store2 tree.** Needs the store2 codec and preset/model/key resolution in Node (the full run loop import graph was counted 589-824 files in #2260). Heavy; freshness depends on a page-visibility peer feed.
- **O3 sidecar-owned definitions.** New second source of truth for schedules; contradicts the database-owns-definitions line and needs its own format ruling.
- **O4 headless page.** Counts as a page (MC-13331), so no porting: definitions, runner and claim code run unchanged once the Node boot gate and `storeKind` check are relaxed, and the state file is placement **A** with a CAS. Costs: MC-3370 stays hidden until a runner exists (MC-13330), roughly 360-410 MB committed per #2260's probe on a best-case PC, not a Pi 3 option (N-10).

If O4 wins, #2347 is mostly S1 plus gate relaxation. If O1 wins, #2347 is the server-owned file, routes and instance lock (S3 below) and the runner is a separate large ticket. This is why Q1 comes first.

## 6. Security (private-only hosting, LAN/VPN)

- Hosting stays private-only with barebones security (MC-191, MC-874): the state file must not widen what a stolen password or enrolled key can reach beyond spend. A state file holding no secrets needs no file mode; one holding tokens or keys needs `mode: 0o600` set explicitly because the server never sets modes (B).
- Keys: MC-13332 allows only keys from the enrolled page's own saved settings. A server-held key for an unattended run is a copy of that key outside the page's profile; the file must hold a reference or a server-wrapped credential, never plaintext in a file that is readable through any enrolled page's `/api/read` (placement A is readable that way). This favours B for anything credential-bearing (Q4).
- New routes follow the existing pattern: auth before body parse (`authBeforeBody`, `server.cjs:82-92`; `nodeBodyBeforeAuth.test.ts`), a uniform refusal like `/api/env-secret`, a body limit, a rate limiter class, and an `/api/caps` flag so an older server is detected by absence (`:2207-2213`).
- Unattended consent stays tool-free first (MC-13207); a parked tool approval cannot be answered with nobody present (#2260 N-6), so a first runner must be tool-free by construction as the Android runner already is (`S/scheduledRun.ts:427-429`).
- No new network probes of external services (project rule); tests use the fixture server and synthetic data on scratch ports.

## 7. Tests

- **T-0 (precondition, about 40 lines, scratch).** Node-environment import of `scheduleLedger`, `scheduleClaimPort`, `scheduleDue`, `scheduleArmHash` with `scheduleState` mocked, to turn "pure" from INFERRED into VERIFIED. Outside the tree.
- **Contract suite over a third port.** The `ScheduleClaimPort` contract is already parametrised over two ports (`runCommandsParity.test.ts`, `scheduleNativeBoot.test.ts`; names seen, contents not opened: UNCERTAIN); add the Node port to it. Regression reproducers: F1 (two interleaved claims on one slot yield exactly one grant; must fail on the unconditional writer) is a regression reproducer, not a compatibility guard.
- **Fixture-server tests (`// @vitest-environment node`).** CAS loser retries and does not double-grant; `halt('hard')` then `restart()` keeps the file and sweeps a stray temp; `/api/list` does not list a `__` file and `/api/read` of its name answers 400; unauthenticated 401/400, body-before-auth, body size limit; a second process on the same cwd refuses to start (S3).
- **Compatibility guards.** A newer-version or non-object `ledger` file is kept untouched by every writer (MC-350); export `.bin`/`.rtb` contains no `consent/` or `__` file (the existing guards cover grants/scripts/stdio only; add one naming `schedule-state.json`); restore clear on a Node page clears `arms` only.
- Mutants: removing the `ifVersion` argument, the version check and the instance lock must each fail a named test. Mocked success does not prove the server path; at least one test runs the real `server.cjs`.
- Documentation-only edits do not trigger CI; the stages below carry CI-covered paths (`src/**`, `server/node/**` tests).

## 8. Proposed stages and sizes (prod / test lines are judgement)

| Stage | Content | Size | Depends on |
|---|---|---|---|
| **D0 design ticket (Tier 2, critical contract: `opus-reviewer`)** | Pick the runner shape (O1-O4), the claim mechanism (CAS vs server arbiter vs lease), the state placement (A vs B) and the credential source; fold in #2260 N5-a/N5-b; outputs a PLAN with required tests | docs only, 1 designer plus Gate 1; not code | Q1, Q3, Q4 answers |
| **T-0** | Scratch node-environment import of the pure modules (section 7) | 40 test lines, no tree change; can run with D0 | none |
| **S1 placement A groundwork** | Inject the step runner into `updateScheduleState` (`S/scheduleState.ts`, `S/scheduleClaimPort.ts`), allow kind `node` for writers with an `ifVersion` retry loop, keep `runsSupported` and the boot gate closed; contract suite over both stores | about 150-250 prod, 350-500 test; Tier 1 to Tier 2 (touches a critical contract: durability and dirty-tracking neighbours; reviewer `opus-reviewer`) | Q2 (is groundwork wanted before D0) |
| **S2 gate relaxation for O4** | `storeKind` accepts node in the runner, boot builds the Node port, MC-3370 gate untouched | about 80-150 prod, 200 test | D0 picks O4, Q1 |
| **S3 server-owned state file (placement B)** | `server.cjs`: `__schedule-state.json` atomic write, startup sweep pattern, single-instance lock, 3 routes (read, patch, claim) behind auth, `/api/caps` flag; page client | about 250-400 prod (server 200-300, page 80-100), 450-650 test | D0 picks B/O1, Q3, Q5 |
| **S4 O1 runner and intake** | Kotlin-free analogue of B-2b1/B-2b2: server sender, preparer reuse, intake chain, credential source, outbox | not sized here; Android's B-2b2 alone was 2,400-3,000 prod / 3,200-3,800 test (`Agents/stages/2344/SIZING.md`), expect the same order; own sizing ticket | D0, Q4 |
| **S5 hardening** | `/api/env-secret` narrowing, per-schedule caps UI, device and Pi rows | separate tickets | Q4, MC-13333 |

Dependency order: T-0 and D0 first (parallel); S1 only if Q2 says yes, and then it can precede D0 because it is shape-neutral; S2 or S3/S4 after D0. Do not start two storage-writer stages in parallel (shared files `scheduleState.ts`, `server.cjs`). A state-file-only PR on its own adds no user-visible behaviour, so its Gate 2 evidence is contract and fixture-server tests plus the compatibility guards, no device rows (Node is not a device track); the Raspberry Pi row waits for a runner design (MC-13333).

Tier assessment (MC-2746): S1 is Tier 2 if it changes `updateScheduleState`'s write protocol (a durability contract), otherwise Tier 1; S3 is Tier 2 (server persistence, new routes, new format); D0 is Tier 2 by definition. Uncertain scope takes the higher tier.

## 9. Product questions for the maintainer (not decided here; recommendations only)

1. **Q1 Runner shape first or state file first?** MC-13676 calls the state file groundwork, but its shape depends on the runner (O1 server-owned file, O4 shared key). Recommendation: **design ticket D0 first** (it settles shape, claim and placement, folds #2260 N5-a/N5-b), no standalone state-file PR until it lands.
2. **Q2 Is shape-neutral groundwork (S1) worth shipping before D0?** It makes the Node page's state writers safe under concurrency but gives no user-visible gain and no always-on behaviour. Recommendation: **no, unless a near-term consumer needs it**; the cost of waiting is zero because MC-13676 keeps the Node UI read-only until always-on ships.
3. **Q3 Placement and the byte-store rule.** A: same byte-store key, page-written, complies with "no platform bypasses" but readable by any enrolled page. B: server-owned `__` file reached through new routes, invisible to export/GC/restore, a page-to-disk transport outside `ByteStore`. Does the byte-store rule cover a server-private file the page never persists itself? Recommendation: **B for server-held claim/ledger state, A only if O4 wins**; and record the answer as an MC so Gate 1 does not re-litigate it.
4. **Q4 Credential for an unattended Node run.** MC-13332 allows only keys from the enrolled page's saved settings. For O1 the server needs a usable key with no page present; Node has no Keystore. May the page push a server-wrapped copy to a server-owned file (a copy outside the profile), or must the runner be a page (O4)? Recommendation: **O4 until a wrapping design is ruled**; never a plaintext key in a file any enrolled page can read.
5. **Q5 Does the state survive a restore or backup?** `.bin`/`.rtb` carry none of it today and the restore clear drops arms. A server-owned file would also not travel with a restore onto a fresh server. Recommendation: **device-local like Tauri: not backed up, arms cleared on restore, rebuilt by re-arming**; the Settings list shows it as turned off (the existing MC-13679 "Turn on again" wording applies).
6. **Q6 Single-instance guard.** A server runner makes the existing second-process hazard (module-load sweep before `listen` fails) a duplicate-spend hazard. Is a lock file with a refuse-to-start behaviour acceptable for the Node server (a behaviour change for operators who run two servers from one cwd by mistake)? Recommendation: **yes, scoped to the new state file only** (refuse to arm, not refuse to start), leaving existing startup behaviour as is.

## 10. What this sizing did not establish

- Whether the Node server's write route restricts key prefixes (`consent/` accepted): the key passes `keyRules.ts` creatable rules (B, C); the server-side route not read. UNCERTAIN, settled by a fixture write of that key.
- Whether any `.bin`/`.rtb` exporter enumerates something other than the list routes (B traced the list routes only).
- Whether `nodeRoutesUnchanged.test.ts` pins the route list.
- Same-page-unit fast-forward behaviour for a runner's turn append (#2260 N-3), Pi 3/4 numbers, and the Node credential design; all belong to D0 or later tickets.
- The 2194 PLAN claim ledger and 2193 DESIGN were not re-read; ledger facts above come from source.

## 11. Evidence

Sources read: `Agents/Maintainer-Context.md` MC-13206, MC-13207, MC-13676..13679; `Agents/stages/2260/INVESTIGATION.md` and `STAGE_HANDOFF.md`; `Agents/stages/2344/SIZING.md`; `S/scheduleState.ts`, `S/scheduledRunBoot.ts`, `src/ts/storage/store/keyRules.ts`, `server/node/server.cjs` (spot re-reads at :158-159, :2222) plus three native investigator reports (dispatch ids nodestatesize-a, -b, -c; scout, medium effort, base 68bffb35c). No application code changed; no tests executed.
