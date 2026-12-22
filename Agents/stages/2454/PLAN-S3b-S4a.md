STATUS: PLAN READY, OPEN PRODUCT QUESTIONS

# Plan r4: Node always-on S4a (#2453) and S3b (#2454), on the #2457/#2460 workspace design

Designer `nodes3b4a-designer-r4`, 2026-12-22. Revision after Gate 1 r2 [REJECT] (`g1-r2.md`: R2-F1, R2-E1..E5, two non-blocking improvements), on top of r3 (Gate 1 r1 [REJECT] `g1-r1.md` F1-F5, E1-E5; senior-advisor `ADVISOR.md` C1-C12). Self-contained: it replaces r1..r3 and refers to none of them for content. Base `origin/main` `8262c0059` (worktree `nodes3b4a-design`). Docs only; written to `%TEMP%\nodes3b4a\PLAN-S3b-S4a.r4.md` for the orchestrator to place at `Agents/stages/2454/PLAN-S3b-S4a.md`.

Inputs: sizing `Agents/stages/2454/SIZING-S3b-S4a.md`; D0 r6 `Agents/stages/2395/D0-DESIGN.md` ("D0"); S3a-1 plan r2 (`nodes3a1`); WS design r4 `nodews-design/Agents/stages/2457/DESIGN.md` ("WS"); rulings MC-14210..14219, MC-14240..14243, MC-14281..14284, MC-14480/14481, MC-14540..14543, MC-14630..14635, MC-14690..14699, MC-14760..14769, nodes3b4a-P1..P7 (`Agents/mc/nodes3b4a-design.md`). Paths: `U/` = `src/ts/process/utility/`, `Sch/` = `U/schedules/`, `M/` = `src/ts/process/mcp/`, `F/` = `M/folder/`, `S/` = `server/node/`.

## Change log

r1/r2 to r3:
1. S4a inlined (F5, C6) with the F2 marker fix, the C7 soak build and Gate 1's two S4a suggestions; S4a-D gated on the Docker spike (C8).
2. Schedule `restoreGen` dropped from grant rows (F1, C5): `assistant:*` file-change rows carry the server-minted epoch of the workspace switch turn-on, read fresh per call.
3. S3b re-cut (C4, C10): S3b-1a and S3b-1b are build plans; S3b-2 is direction plus interface requests.
4. P1-P6 applied: nine-route backstop (F3), reason codes (P4), no-reply carrier (P5), between-round day check (P6), run rules (C2).
5. T3b tests rebuilt so each mutant fails in one layer (F4).

r3 to r4 (Gate 1 r2):
6. R2-F1: the epoch gate moves out of `folderTierEligible` to K7 (row lookup) and K8 (`offerAlways`); the epoch is read in the async section beside the delete switch read; "always" stamps the epoch the call verified and re-reads it after the save; delete slot for `assistant:*` opened under the delete switch's epoch; a Node workspace off takes back both rows. T3b-20 and its mutants rewritten.
7. R2-E1: QA-6 answered by nodes3b4a-P7 (a); `restoreEpoch` branch dropped; no-stamp fallback kept.
8. R2-E2: consumed-interface table N-1..N-14 restored, updated to WS r4.
9. R2-E3..E5 and the two non-blocking improvements: T3b-1, T3b-3, T3b-7b, T4a-8b rows; S3b-2 outcome names; `.paired` timing.

## Summary

- **S4a-1**: supervisor `S/scheduleRunner.cjs` driving Chromium over `--remote-debugging-pipe`; enrol code passed only as a `Runtime.callFunctionOn` argument; hang rule, backoff, TZ, SPKI pin, 0700 profile, SIGHUP in lease and supervisor. Override compiled only into bundles built with `VITE_RISU_NODE_SCHEDULE_OVERRIDE=1`; dist markers that no other non-test source file holds (F2); soak on that production-mode bundle (C7).
- **S4a-D**: after the Docker spike and QA-3: one `runner` image (MC-14699), Chromium as uid 10001 with its sandbox (MC-14690), tini as PID 1.
- **S3b-1a** (base only): `tools`/`onException` members, arm `auth` (MC-14693), card switches with the P4 limits text, Tauri skip, Android refusal, en + 7.
- **S3b-1b** (after W2b): conditional grant writes (C6, reproducer T3b-8), epoch-stamped `assistant:*` rows checked at K7/K8 with eligibility unchanged (R2-F1), delete slot opened under its switch epoch, settings switch and "Always for this assistant" (MC-14697, P7), grants list status (E5).
- **S3b-2** (direction): unattended decision with reason codes; `needs:['tool-outcomes']` and `kind:'exception-report'` decided now (C1, P3, P5); run rules and day check (C2, P6); backstop widening (P1, F3); native PC row (C11).
- Reproducers: T4a-9 (defect shown by Gate 1's scratch driver) and T3b-8. All other rows are new rules or guards, DESIGNED, NOT DEMONSTRATED.
- Open: QA-3 (blocks S4a-D), QA-5 and QS-7 (conditional, S3b-2). S4a-1, S3b-1a and S3b-1b are not blocked by a product question.

## Requirements and scope

In: sizing §3 rows S4a, S3b; D0 §9 S4a obligations (A5, A6, A7, C8, E7, F33, F34, F37 item 4); S3b obligations (C6, A10, C10, D-13); MC-14481 SIGHUP; MC-14690, MC-14692, MC-14693, MC-14696..14699; P1-P7; the S3b side of MC-14760..14768.
Out: #2457 (W1a, W1b, W2a, W2b) and #2460 (M1, M2); remote asker (MC-14692); tool steps in the imported turn (MC-14698); HTTP MCP for scheduled runs (P2); own unattended change limit and large moves (P4); pause (#2323); S4b (MC-14540); FF-conv (#2571); web push (#2459); unattended Iris writes (MC-14282); delete, external transfer, execution for schedules (MC-14693, MC-14241); Tauri/Android tool runs (#2322).

## Consumed interfaces (N-1..N-14, WS r4)

Assumptions on #2457/#2460 as WS r4 designs them (`DESIGN.md:139`: "N-1..N-14 stand, changed as follows"). S3b-1b's implementation brief rechecks the rows it uses against the merged code (C10).

| # | Interface S3b consumes | WS r4 | Status |
|---|---|---|---|
| N-1 | Scope key `assistant:<uuid>` and canon `node-workspace:<uuid>`, produced and parsed only by `U/nodeWorkspace/nodeWorkspaceAddress.ts` (`nodeWorkspaceScopeKey`, `parseNodeWorkspaceScope`, `nodeWorkspaceCanon`) | `:39` | assumed |
| N-2 | `folderRootKey(canon)` Node branch `sha256(JSON(['node-workspace', uuid]))`, so an assistant row's `root` is computable without the OS plugin | `:42` | assumed |
| N-3 | `advertisedFor` input `assistantFolder?: ToolLoopFolder`: folder read and write tools with or without a virtual workspace; read-only requests none | `:41`, `:139` | assumed; R-5 (pure and delegate kept) |
| N-4 | `resolveNodeRunFolder(assistantId, policyWorkspaceId)` in `U/nodeWorkspace/nodeWorkspace.ts`, importable without the attended conversation module: `unavailable | off | missing | bound`; the runner passes `policyWorkspaceId` null (D-6) | `:40`, `:139` | assumed |
| N-5 | `nodeWorkspaceAvailable()` = Node page, store2, caps `workspace === 1` | `:126` | assumed |
| N-6 | Server-owned per-assistant switch (`save/__workspace-state.json`), checked when an op leaves the queue; a running op completes; off, delete or restore-clear answers `not-consented` | `:97`, `:105`, `:133`, `:139` | assumed |
| N-7 | Row `grants['assistant:'+X]['internal:folder'][slot]`, key unchanged; W2a closes it with `nodeTierOpen(ws)` at K7 (row lookup, `M/toolAuthorize.ts:639`) and K8 (`offerAlways`, `:775`) only, eligibility as on desktop; S3b-1b replaces the predicate at K7 and K8 | `:70-73`, `:139` | assumed; S3b-1b (ii) adds the epoch |
| N-8 | Codes `workspace-full` `{outcome:'refused'}` and `not-consented` (refused, no-folder) | `:80`, `:84` | assumed |
| N-9 | Journal in `consent/folder-undo/`, conditional index writes, 10-minute foreign-entry grace on server clock (`serverClockOffset`) for stamps, ids and sweeps; runner writes only the P1 families; `deps.runnerPage` skips `folderJournalAtBoot` | `:127-132`, `:139` | assumed; D0 D-12 conflict settled by P1 |
| N-10 | Assistant delete step removes the folder, then `removeWorkspaceToolGrants` and `removeWorkspaceFolderUndo` for the scope key | `:135` | assumed; S3b adds no delete step |
| N-11 | Restore through `clearFolderConsentForRestore`'s Node branch calling `POST /api/workspace/restore-clear` (all switches off, one state write); `clearToolGrantsForRestore` clears `assistant:*` rows; files and journal stay | `:119`, `:136`, `:139` | assumed |
| N-12 | Runner key may call `fs/*` including `fs/bound` (`{on:[uuid]}`; R-1 adds `epochs`); 403 on the four page routes | `:110-121`, `:139` | assumed; R-1 |
| N-13 | Tickets W1a, W1b, W2a, W2b (and M1, M2) before S3b-1b | "Build tickets" `:387` | assumed |
| N-14 | HTTP MCP through the server (MC-14768) built by #2460; not advertised to scheduled runs (P2) | `:139`, `:163` | R-4 |

## Approach and stages

### S4a-1: supervisor (#2453)

**Process.** `S/scheduleRunner.cjs`, started by the operator, never by `server.cjs` (MC-14214); Node built-ins only, no `src/ts` import (D0 §9).

| Setting (env) | Default | Rule |
|---|---|---|
| `RISU_RUNNER_URL` | `http://127.0.0.1:${PORT or 6001}` | `http` only with host `127.0.0.1`, `::1`, `localhost`; any `https`. Non-loopback `http` refused: not a secure context (C8); the enrol route takes a loopback socket only |
| `RISU_RUNNER_BROWSER` | first existing of a per-platform list (`chromium`, `chromium-browser`, `google-chrome`; Windows/macOS Chrome paths) | missing binary refuses |
| `RISU_RUNNER_PROFILE` | `<cwd>/runner-profile` | created 0700; POSIX: existing folder wider than 0700 refused (A5); Windows mode unchecked (readme) |
| `RISU_RUNNER_SAVE` | `<cwd>/save` | request and code files |
| `RISU_RUNNER_TZ` | inherited `TZ` | checked with `Intl.DateTimeFormat`; passed to Chromium (MC-14219) |
| `RISU_RUNNER_CERT` | `S/ssl/certificate/server.crt` with `https` | SPKI pin (A6) |

POSIX euid 0 without a drop user (S4a-D's setting) refuses `root-without-user`.

**Chromium argv** (pure `chromiumArgs`): `--headless=new --remote-debugging-pipe --user-data-dir=<profile> --no-first-run --no-default-browser-check --disable-background-networking --disable-component-update --disable-background-timer-throttling --disable-renderer-backgrounding --disable-backgrounding-occluded-windows --disk-cache-size=1 --media-cache-size=1 about:blank`; HTTPS adds `--ignore-certificate-errors-spki-list=<base64 sha256 of the DER SPKI>` (`new crypto.X509Certificate(pem).publicKey.export({type:'spki',format:'der'})`). Never `--no-sandbox`, `--ignore-certificate-errors` or `--remote-debugging-port` (a port lets any local process evaluate in a page holding a full-access key, D0 §2). S0's dead proxy flag is not carried. `stdio: ['ignore','ignore','pipe','pipe','pipe']` (fd 3 in, fd 4 out, NUL-separated JSON); POSIX `detached:true` and `process.kill(-pid)`; Windows `taskkill /T /F /PID`.

**Life cycle.**
1. Settings refusals print one reason line, exit 2.
2. `<profile>/.supervisor.pid` created `wx`; a live pid refuses; a stale one is replaced.
3. Spawn; `Target.setDiscoverTargets`; attach flat to the first page; navigate `<URL>/#risu-runner`; wait for load.
4. Every 10 s `Runtime.evaluate` of `({tick,bootId,state})` from `__risuRunner` (`state` per D0 §9).
5. **Enrol** on `enrolling`/`unpaired`, at most once per 60 s: create `save/__schedule-runner-code.request` `wx` (EEXIST: wait); poll `save/__schedule-runner-code` every 2 s up to 60 s; check `^[0-9a-f]{64}$`; take the object id of `globalThis.__risuRunner`, then `Runtime.callFunctionOn({functionDeclaration:'function(c){return this.enrol(c)}', objectId, arguments:[{value:code}], awaitPromise:true, returnByValue:true})`; drop the string. The code is never script source, argv, env, URL, log line or a supervisor-written file. Three failures in a row: log, wait 10 min.
6. Before the first enrol on a profile (no `<profile>/.paired`): the pre-pairing line (C7/F34): pairing stops this server handing `${NAME}` values to browser pages (#2414), runs skip connections using them; unpair with `DELETE /api/schedule/runner` or by removing `save/__schedule-runner.json` (S3a-1 r2 §3). English operator text, ui-copy. `.paired` is written (`wx`, empty) after the first enrol that answers `{ok:true}`; a failed enrol writes nothing, so the line prints again on the next attempt.
7. **Hang:** no `tick` change within one `bootId` for 180 s, or 3 failed evaluates in a row, restarts Chromium; a new `bootId` is progress. Backoff 1, 5, 30, then 300 s; over 10 restarts in 10 min exits 1. Chromium exiting takes the same path.
8. **Signals:** SIGTERM, SIGINT, SIGHUP kill the tree and exit 128+n; nothing written.

**Lease SIGHUP (MC-14481).** `installReleaseOnSignals` (`S/scheduleLease.cjs:506-521`, list `:514`) adds `SIGHUP`: release, `exit(129)`. `S/readme.md` names 129 and Windows console close.

**Override (D0 E7, F33, F2, C7).**
- New `Sch/nodeDevOverride.ts`: `nodeDevOverrideOn()` = `localStorage.getItem('risu-dev-node-schedules') === '1'` (throwing storage reads off). The key literal exists only here among non-test sources.
- Readers reach it only inside `if (import.meta.env.VITE_RISU_NODE_SCHEDULE_OVERRIDE === '1') { (await import('./nodeDevOverride')).nodeDevOverrideOn() }`, the shipped precedent `moduleLoader.ts:127-128` (`VITE_RISU_MODULE_FAULT`). Readers: `nodeCommandsOpen()` (`Sch/scheduleStateNode.ts:81`), `runsSupported()` (`Sch/runCommands.ts:135`), `utilityAvailable()` (`U/utilityConversation.svelte.ts:525`), on a Node store2 page; `commandsOpenOverride` (test seam) still wins; synchronous readers use a flag loaded once at boot inside the branch.
- **Markers (F2).** `util/checkReleaseDist.mjs` gains `OVERRIDE_MARKERS = ['risu-dev-node-schedules', 'nodeDevOverride.ts']`, scanned in executable and `.map` files in both modes. A reader's source text in a map (`import('./nodeDevOverride')`, the env name) holds neither: specifiers carry no extension and the key lives only in the module. `nodeDevOverride.ts` reaches a map's `sources` only when the module is bundled (the `moduleFaultFlag.ts` precedent, `checkReleaseDist.mjs:15-16`). A test pins that no non-test `src` file other than `nodeDevOverride.ts` holds either marker (tests are never bundled; T4a-8a and T4a-10 fixtures name both).
- **Real-build proof (F2).** CI's `pnpm build` (`vite build --sourcemap`, `package.json:13`) then `pnpm check:dist` (`ci.yml:143`) proves the clean half on every PR. At Gate 2 the session builds into `%TEMP%` with the variable set and runs `node util/checkReleaseDist.mjs <dir>`: exit 1 naming both markers; a plain build into another scratch dir: exit 0 (T4a-8c, evidence in the Gate 2 packet).
- No caps member, server setting or runtime env reads it; a build-time variable is reachable only by building from source on purpose (proportional; private server).
- **Soak build (C7).** The soak serves the bundle built with the variable through `node S/server.cjs` (the operator form), not `pnpm dev:server`.

**Soak (T4a-11).** Scratch harness under `%TEMP%` (ported from `nodes0\h\lib.mjs`) and a scratch loopback proxy logging `{t, method, path, keyHash}` (hash of the `risu-auth` token's JWK, as `verifyJwt`). No production request log. The proxy counts runner-key requests on the nine byte-store write routes (S3b-2 item 6); expected zero (D0 §9; no tool runs in S4a).

### S4a-D: Docker runner image (after the spike and QA-3)

**Precondition: Docker spike (C8)**, scratch, recorded before S4a-D's Gate 1: runtime image plus Debian `chromium`, headless as uid 10001 with the sandbox; amd64 (arm64 if available).

| Probe | Observation | Branch |
|---|---|---|
| (i) default settings, (ii) seccomp profile allowing user namespaces, (iii) `--cap-add SYS_ADMIN` | (i) starts | S4a-D as below, no operator option in the readme |
| | (i) fails, (ii) starts | ship the profile with the compose variant (QA-3 a) |
| | only (iii) starts | ask QA-3 with that fact (the root server also gets `SYS_ADMIN`) |
| | none starts | stop S4a-D; ask the maintainer (follow-up 9) |
| Kill the Chromium tree 10 times, entry as PID 1 | no defunct processes | entry may be PID 1 |
| | defunct processes | tini as PID 1 (planned anyway) |

**Form (MC-14699, MC-14690).** `Dockerfile` target `runner` FROM `runtime` plus `chromium` and `tini`, user `risu` (10001), `ENTRYPOINT ["/usr/bin/tini","--"]`, `CMD ["node","server/node/runnerContainer.cjs"]`. The entry starts `server.cjs` and the supervisor as root children, forwards SIGTERM/SIGINT/SIGHUP, exits 128+n. Supervisor setting `RISU_RUNNER_CHROMIUM_UID`/`_GID` spawns Chromium with that uid/gid and `HOME`/`XDG_CONFIG_HOME`/`XDG_CACHE_HOME` under the profile (Gate 1 suggestion); profile volume owned by 10001, 0700. The root supervisor keeps S3a-1's root-owned 0600 code file and `save/` request file. The server stays root, so WS's `save/__workspaces` needs no migration (WS X-3). Default image and `CMD` (`Dockerfile:52`) untouched. Stderr `No usable sandbox` exits 3 `sandbox-unavailable`; the readme names QA-3's shipped option, never `--no-sandbox`. Compose gains a commented `runner` variant; `docker-check.yml` gains the build, D-3 (starts, `/api/caps` 200, stop 143 under 10 s) and a sandbox-positive row as uid 10001.

### S3b-1a: definition members, arm authority, card (#2454 part 1a; base only)

- **Members.** `tools: true` only when the schedule is meant to use tools: an intent marker for hosts without tools (D0 F24), not authority (MC-14240). `onException: 'deny'|'skip'|'notify'`; absent or unknown string = `deny` (MC-14242); a non-string `onException` or non-`true` `tools` makes the entry inert (`runRule.read`, `Sch/scheduleRunRule.ts:57`); `pause` not offered before #2323. The arm hash covers the whole item (`Sch/scheduleArmHash.ts:26-47`, Gate 1 CONFIRMED): entries without the members keep their hashes; setting either re-confirms by saving. `RunInput` (`Sch/runCommands.ts:69`), `buildRunItem`, `applyRunEdit` write or delete them; unknown members survive edits. Guard fragments (`Sch/scheduleRecordGuard.ts:15-21`) match none of `tools`, `onException`, `auth`, `files`.
- **Arm `auth` (MC-14693).** `ScheduleArm` (`Sch/scheduleState.ts:31`) gains optional `auth: {tools, files}`; `files` only with `tools`. Written only by `writeArm` (`Sch/runCommands.ts:419-425`, sole run-arm writer; `makeArm` gains optional `auth`); `armsOf` (`Sch/scheduleState.ts:108-119`, copies `hv/hash/at` at `:114`) returns it; malformed reads both off. Device-local, confirmed in the arm's write (`runCommands.ts:40-43`), never hashed (`scheduleArmHashInput(definition, model)` takes no arm, `Sch/scheduleArmHash.ts:26`), emptied with arms by a restore clear (MC-14213, MC-14243); an older build re-arming writes none, so the run is tool-free (MC-14633; `isArmed` ignores extra members, Gate 1 CONFIRMED). Remind arms untouched.
- **Hosts without tools.** Tauri page runner: `tools:true` is `skipped: needs-tools` before the claim and reported (MC-13931). Android preparer: `refuse('needs-tools')` (`Sch/schedulePrepare.ts:425`) also fires on `tools:true`.
- **Card** (`src/lib/Utility/ScheduleRunCard.svelte`). On a tool host (new seam `scheduleToolHost()` in `Sch/scheduleToolHost.ts`: a Node store2 page where `nodeCommandsOpen()` holds, which the S4a override or S4b opens; false on Tauri and Android): "May use tools", "File operations" (disabled while the first is off), "When something isn't allowed": stop it and report (default), skip it, report and notify me (MC-14697). "File operations" shows only when `fileOperationsAvailable()` (same module) answers true: `() => false` here, wired by S3b-1b to WS's `nodeWorkspaceAvailable()`. With it on, the card states the P4 limits (the person's per-reply change limit per run, default 20, at most 50; no file over 5 MB, moves included; no program or script names; never delete). C10 copy: names the schedule and assistant; authority comes from the assistant's settings, is per server, applies with nobody present, needs the workspace on, and is cleared by a restore (MC-14243, MC-14766). One save writes the members and `auth`. en + 7 (MC-058), ui-copy.
- Dark: Node commands stay closed until S4b (MC-14217, MC-14540); a Node `tools:true` item still meets `tools requested` (`Sch/scheduledRun.ts:495`, `:523`) until S3b-2.

### S3b-1b: assistant file authority on Node (#2454 part 1b; after W2b)

- **(i) Conditional grant writes (C6).** `applyDelta` (`M/toolGrants.ts:366-411`, `'unconditional'` at `:387`) writes `{ifVersion}` from its own read where `store.capabilities.conditionalWrites` (Node, `nodeHttpStore.ts:1272`), re-reading and re-applying on conflict up to 5 times, then `false`; other stores (Tauri, `tauriFilesStore.ts:182`) unchanged. The audit's rule (`M/toolAudit.ts:513-518`). `clearToolGrantsForRestore` stays unconditional: a full overwrite has no lost update (Gate 1 suggestion). W2a may absorb (i) (R-7).
- **(ii) Epoch rows (F1, C5, P7).** The row `grants['assistant:'+X]['internal:folder']['folder-write']` (N-7) carries `epoch`, the 32-hex epoch of the turn-on of X's workspace switch, minted by the server (R-1: W1b's state row `{at, epoch}`, minted at each off-to-on, kept on on-to-on, dropped on off, DELETE and `restore-clear`; `POST /api/workspace/fs/bound` answers `epochs:{<uuid>:hex}` beside `on`). Page seam: `readNodeWorkspaceEpoch(assistantId)` in `U/nodeWorkspace/nodeWorkspace.ts`, one fresh `fs/bound` call, answering the hex or `null` (switch off, id absent, failed or malformed answer). Precedent: the delete row's epoch (`M/toolGrants.ts:20-24`, `:37`, `:322`). Accepted keys for `assistant:*` file-change rows: `at, cap, exp, root, epoch`; `lookupFolderTierGrant` (`:307-328`) answers `active` for such a row only when its epoch equals the passed epoch; missing or malformed on either side is not `active`. Desktop rows unchanged; older builds read the row `stale` (`:33-35`) and keep it (Gate 1 CONFIRMED).
  - *Eligibility unchanged (R2-F1).* `folderTierEligible` (`F/folderTier.ts:99-106`) and `folderDeleteEligible` stay as on desktop and synchronous, so `tier` is set (`M/toolAuthorize.ts:607-613`) and the card offers once and "this reply" for an eligible `assistant:*` change with no row (`offerRun`, `:770-777`; honoured by `hasAllowance(tier.loop, tier.key)`, `:648`) (MC-14697, MC-14762).
  - *Epoch read (R2-F1).* For a `folder-write` tier whose `tier.ws` parses as `assistant:<uuid>` (N-1), the call reads `readNodeWorkspaceEpoch` once after eligibility, in the async section beside the delete switch read (`:624-637`), after the limit read; the result is the call's verified epoch. It is never read in eligibility and never from a page cache.
  - *Readers: K7 and K8 (R2-F1, N-7).* S3b-1b replaces W2a's `nodeTierOpen(ws)` at exactly two sites. **K7** (row lookup, `:639`): with a non-null verified epoch the lookup is passed that epoch (a row of another epoch reads `stale` and is audited once, as a desktop delete row of an older epoch); with `null` the lookup is skipped and reads `'none'` (no stale audit), as W2a's skip did. **K8** (`offerAlways`, `:775`): holds for an `assistant:*` `folder-write` tier only with a non-null verified epoch; "this reply" is unaffected. An unoffered "always" answer is a denial (`:838`), so no row is written. The S3b-2 runner reaches the same K7 through `decideToolCall` (S3b-2 item 3 (b)).
  - *"Always" writer at the card (non-blocking improvement adopted).* The "always" row is stamped with the verified epoch (`:861` passes it as `tierEpoch` does for a delete) and the epoch is read again after the save, as the delete row is (`:865`): a different epoch makes the answer a single approval (`answered = 'once'`) and leaves the row dead (its epoch is not the current one); a failed re-read (`null`) also records a single approval, and the row, stamped with the current epoch, may still cover later calls, as the desktop delete row does (`folderDeleteSwitch.ts:93-95`, `:865-869`; Gate 1 r3 E2). A card offered before an off/on and answered after it so gives one approval (P7: the person gives the grant again).
  - *Delete slot for `assistant:*` (WS `DESIGN.md:427`, MC-14762 "as on desktop").* Opened as on desktop under the delete switch's own epoch: K7 and K8 no longer close the `folder-delete` slot for `assistant:*`; the existing device-wide delete switch read (`:627-636`) gives `tierEpoch`; "this reply" and "always" are offered only with the switch on; the "always" row carries that epoch and is re-read after the save (`:861`, `:865`); a restore writes the switch off (`writeFolderDeleteSwitchOff`, `F/folderDeleteSwitch.ts:181`). The delete row carries the delete switch's epoch only, exactly the desktop row (`M/toolGrants.ts:20-24`, `:37`). Unattended runs never delete (MC-14693; S3b-2 gate). MC-7191 is a scope cut satisfied by the shipped delete opt-in #2465 (MC-14286; Open items).
  - *Workspace off (WS `DESIGN.md:428`).* The Node workspace switch off (W2b's `setSwitch(id, false)`) also calls `removeFolderTierGrant('assistant:'+id)`, which takes back both slots and ends the reply permissions beside them (`M/toolGrants.ts:456-460`), the counterpart of desktop's unbind (`dropBinding` -> `dropFolderTierRow`, `F/folderConsent.ts:372-380`, `:422`). Best effort as on desktop: a failed removal is logged; a file-change row is dead anyway by its epoch (P7); a delete row that survives a failed removal stays bound to the delete switch's epoch, as on desktop.
  - *Writers* (settings switch and card) write nothing when the epoch read fails or reads `null`.
  - *Why A10 holds.* Every Node restore runs `restore-clear` (N-11), turning every switch off and dropping every epoch; a switch is on again only through a turn-on that mints a new epoch, so a row landed after the clear can never match, in any order. An absent `__workspace-state.json` means all off, no epoch, nothing honoured; the schedule doc plays no part. Delete rows die with the delete switch's epoch, which a restore writes off.
  - *Off/on (P7, answered).* Turning the workspace off and on ends "Make file changes without asking": the new turn-on mints a new epoch, so the earlier row is never honoured again; the person gives the grant again. If W1b can carry no epoch (R-1 declined and S3b-1b cannot add it): no stamp, A10 rests on the server clears and the off-time removal, residual proposed as L-u (advisor C5 fallback; maintainer to accept).
- **(iii) Writers (MC-14697).** Switch "Make file changes without asking" in `src/lib/Manager/ManagerAssistantDetail.svelte` beside WS's workspace switch (W2b), shown when `nodeWorkspaceAvailable()`, disabled while the workspace is off: on reads the epoch fresh, writes `addFolderTierGrant('assistant:'+id, folderRootKey(canon))` with it and reads it again after the save (a different epoch shows the switch off; a failed re-read shows the switch in its last known state, and the row may still cover later calls, as above); off calls `removeFolderTierGrant('assistant:'+id)`; it shows the row's fresh state and is the revoke path. The attended folder card's tier "always" for an `assistant:*` folder reads "Always for this assistant" and writes the same row (ii). ui-copy, en + 7.
- **(iv) Grants list (E5).** `listToolGrants`/`viewEntry` (`M/toolGrants.ts:557-574`) compare the epoch for `assistant:*` rows; the list (`src/lib/Setting/Pages/Advanced/WorkspaceToolGrants.svelte:64-69`) shows a dead row as stale with remove, never active.
- **(v)** `fileOperationsAvailable()` wired to `nodeWorkspaceAvailable()`.

### S3b-2: unattended tool runs (#2454 part 2; direction and interface requests)

Not a build plan (C10): its revision and Gate 1 follow the merges of S3a-2, W2a and S3b-1b, preceded by the QA-5 survey and the Undo-carriage survey (E1). Decided now because they fix formats or other tickets' seams:

1. **Record format (C1, P3, P5; D0 D-13).** A reply record of a run that made tool calls carries `needs:['tool-outcomes']` (the token D-13 reserved) and `tools:{ran, exceptions:[{tool, cap, outcome:'denied'|'skipped', reason, n}] (at most 16, aggregated by tool, outcome, reason), policy, folder?:'off'|'missing', undo?:{ws, run}, end?}`; a tool-free run's record is byte-identical to S3a-2's. The record's `outcome` names the policy result: `denied` for `deny` and `notify`, `skipped` for `skip`; it is not the tool loop's outcome (item 3). **No-reply carrier (P5):** a tool-bearing run that ran a call or raised an exception and ends without a reply while still holding its claim (timeout, Stop, `cap-tokens`, day limit, exhausted transient failures) appends `kind:'exception-report'` (D-13's reserved kind; an older importer lists it `unreadable` and keeps it) with the same `tools` member and `end`. A run killed with its runner cannot append; its `failed: interrupted` outcome is the carrier: the journal run id of attempt n is a pure function of `schedRecordKey(id, slot, slotAt, n)` (D0 D-2) shared by runner and page, so the next page finds that run's journal entries and offers Undo with "may have changed files" (I-17). Runs ended by a restore: QS-7.
2. **Reason codes (P4, C3).** `tools-off`, `files-off`, `class` (delete, instruction write, network, stdio, code, data, memory, unknown), `no-row` (no `active` epoch row), `change-limit`, `no-undo-copy` (over 5 MB, moves included), `runnable-name`, `log-unwritable` (awaited audit failed), `workspace-full`, `workspace-off` (`not-consented`, `no-folder`), `folder-missing`, `refused` (floor, deny list, hook, unadvertised). A later code needs a new `needs` token (D-13).
3. **Decision shape (F4, E3).** `decideUnattended(info, snapshot)` wraps `decideToolCall`: (a) pure gate `unattendedGate(cls, url, snapshot)` (`tools`, `files`, fail-closed class list); (b) `decideToolCall` with `unattended` set, where the slot (`M/toolAuthorize.ts:730`) and the dialog (`:807-828`) return an `ask-needed` refusal carrying the tier's miss reason instead of asking; (c) every refusal on an unattended loop, including the early folder pre-checks (`folderTargetHolds` `:468`, `folderTargetCheck` `:515-521`) and backend `workspace-full`/`not-consented` (N-8), is mapped once to the policy: `deny`/`notify` "Not allowed in this scheduled run: <tool>", tool-loop outcome `denied`; `skip` "Skipped in this scheduled run: <tool>", tool-loop outcome `refused`; reason carried; `onException` called; the run continues (MC-14242). Tool-loop outcomes are the loop's existing values (`denied` `:835`, `refused` N-8); the record maps them to its own `denied`/`skipped` by the policy (item 1). The snapshot (arm `auth` and the epoch, both read fresh) is per call and travels in the call's info, not on the shared `ToolLoopState` (Gate 1 suggestion). `askToolApproval` is unreachable (MC-12894, MC-14692); the later asker adds a branch at (b).
4. **Advertised set (E4, C9).** A scheduled conversation has no virtual workspace (D-6), so the run is in `advertisedFor`'s `workspace === null` branch (`U/advertisedFor.ts:50-56`): `auth.tools` gives `pure` and `delegate` (QA-5), never `checklist` or `remind`; `auth.files` with `resolveNodeRunFolder` = `bound` (N-4, `policyWorkspaceId` null) adds WS's `assistantFolder` read and write tools minus `folder_delete` (MC-14693). Assumption N-3 (R-5): `assistantFolder` adds tools in that branch without dropping pure or delegate. The scope comes from the shared assembly function (R-2), not a second copy.
5. **Run rules (C2, P6).** A transient failure is retried (`MAX_ATTEMPTS`, `Sch/scheduledRun.ts:60`, `:546-583`, INHERITED FROM ADVISOR) only when the attempt executed no tool call; otherwise the run ends `failed` with its carrier. A fresh loop state per attempt (cover count per attempt). Round limit: `newToolLoop`'s default. Timeout or Stop: nothing new starts; an executing call completes, journal commit included. **P6:** between rounds the loop compares its usage with the remaining day tokens the claim answer gave (I-18); reaching it ends the run keeping and reporting what it did (`end:'day-tokens'`).
6. **Runner writes (P1, F3).** S3a-2's D-12 backstop (I-6/I-16) covers the paired runner key on all nine byte-store write routes: `POST /api/write` (`S/server.cjs:2644`), `/api/write-checked` (`:2646`), `GET /api/remove` (`:2296`), `/api/remove-checked` (`:2297`), `POST /api/upload/begin` (`:2899`), `/append` (`:2988`), `/commit` (`:3125`), `/abort` (`:3194`), `POST /api/touch` (`:3158`). S3b-2 admits write and remove (both forms) only for decoded key names equal to `consent/tool-audit.json` or starting with `consent/folder-undo/`; a `$$` remove batch (`:2045`) passes only if every entry does; upload and touch stay refused (Undo keys never use upload, Gate 1 CONFIRMED). Request: also refuse `/api/export/*` (`:3293-3329`) to the runner key.
7. **Importer (MC-14696, MC-14697).** After the covered commit, before the consume (MC-13930): one toast per record with `denied` exceptions; `notify` adds one `Notification` when `pageCanNotify` allows; `skip` none; an `exception-report` shows the changes with Undo. The imported reply carries `undo` (P3); if no turn member fits, the new one is a format change reviewed as such (survey).
8. **Runner page.** `deps.runnerPage` skips `folderJournalAtBoot` (WS X-6, N-9); the runner writes the audit (P1).
9. **Native row (C11)** before S4b: real Chromium on the override bundle, real server, Scenarios A, C, D, and one timed-out run with changes (carrier and Undo).

## Expected files

- **S4a-1:** `S/scheduleRunner.cjs` (new), `S/scheduleLease.cjs`, `S/readme.md`, `Sch/nodeDevOverride.ts` (new), `Sch/scheduleStateNode.ts`, `Sch/runCommands.ts`, `U/utilityConversation.svelte.ts`, `util/checkReleaseDist.mjs`; tests `src/ts/storage/tests/scheduleRunner*.test.ts` (new), the lease test, `Sch/tests/nodeDevOverride.test.ts` (new).
- **S4a-D:** `Dockerfile`, `S/runnerContainer.cjs` (new), `S/scheduleRunner.cjs`, `docker-compose.yml`, `.github/workflows/docker-check.yml`, `S/readme.md`, a seccomp profile only if QA-3 picks it; tests.
- **S3b-1a:** `Sch/runCommands.ts`, `Sch/scheduleState.ts`, `Sch/scheduleArmHash.ts`, `Sch/scheduleRunRule.ts`, `Sch/scheduledRun.ts`, `Sch/schedulePrepare.ts`, `Sch/scheduleToolHost.ts` (new), `src/lib/Utility/ScheduleRunCard.svelte`, `src/lang/en.ts` + 7; tests.
- **S3b-1b:** `M/toolGrants.ts`, `M/toolAuthorize.ts` (epoch read, K7, K8, the "always" stamp and re-read), `U/nodeWorkspace/nodeWorkspace.ts` (`readNodeWorkspaceEpoch`, switch-off removal), `src/lib/Manager/ManagerAssistantDetail.svelte`, the folder card label site, `WorkspaceToolGrants.svelte`, `Sch/scheduleToolHost.ts`, `src/lang/en.ts` + 7; `S/workspaceState.cjs`, `S/server.cjs` only if R-1 is not in W1b; tests. `F/folderTier.ts` is not changed (eligibility as on desktop).
- **S3b-2 (direction):** `Sch/scheduledRun.ts`, `M/toolAuthorize.ts`, `src/ts/process/request/toolLoop.ts`, new `Sch/unattendedDecide.ts`, S3a-2's header builder and importer, `runNotices.ts`, `S/server.cjs`; final list at its revision.

## Invariants and compatibility

1. The enrol code exists only as a `callFunctionOn` argument; no debugging port, no `--no-sandbox`, no blanket certificate ignore.
2. No release bundle contains the override; only `nodeDevOverride.ts` among non-test sources holds the markers; maps are scanned for them.
3. Definitions without the members keep their hash; `auth` is never hashed; absent or unknown `onException` is `deny`.
4. A restore empties arms with `auth`, turns every workspace switch and the delete switch off and clears `assistant:*` rows; no earlier-stamped row is honoured again.
5. Authority is read fresh per call (MC-14243); a `null` epoch is never honoured. The epoch gate sits at K7 and K8 only; tier eligibility stays as on desktop, so "this reply" is offered without a row.
6. An unattended loop never asks and never deletes (MC-12894, MC-14692, MC-14693).
7. The runner key writes nothing outside the two P1 families on any of the nine routes.
8. No provider check anywhere (2026-12-22 ruling).
9. `.bin`/`.rtb` unchanged: arms device-local, grants not exported (`grantsNotExported`), workspace files not in backups (MC-14283); upstream data and upstream-to-fork import untouched (MC-175, MC-223). The grants change is additive (older builds read `stale` and keep the row), so no migration (MC-350); the Android MVP never writes `assistant:*` rows. Outbox `v` stays 1; new information rides a `needs` token or a new `kind` (D-13).

## Acceptance scenarios

- **S4a-1.** A1 pairs a fresh server within 90 s; `GET /api/schedule/runner` `paired:true`, heartbeat under 60 s. A2 argv, env, URLs, script sources and logs hold no code; no `--remote-debugging-port`, no `--no-sandbox`. A3 0755 profile (POSIX), non-loopback `http`, bad TZ, missing binary, root without drop user each exit 2. A4 a 180 s stall in one bootId restarts; a bootId change never does; the 11th restart in 10 min exits 1. A5 SIGHUP to `server.cjs` releases and exits 129; to the supervisor kills the tree. A6 a release build passes `check:dist`; an override build fails on both markers; no other non-test `src` file holds one. A7 the 1 h soak on the override bundle via `server.cjs` meets D0 §9 (MC-14371 memory, at least 6 imports and reloads, no reload during a run, tick continuity, outbox drained, zero runner-key requests on the nine routes).
- **S4a-D.** A8 spike recorded; Chromium as uid 10001 with its sandbox under the shipped configuration; otherwise exit 3 `sandbox-unavailable`; no defunct processes after 10 restarts; stop 143 within 10 s.
- **S3b-1a.** A9 hash unchanged without the members, changed with either, unchanged by an arm's `auth`, the save re-arms. A10 `grant*`, `handle`, `alias`, `approv*` still refused; `tools`, `onException`, `auth` pass. A11 `auth` written only with the arm, read back, malformed or `files` alone reads off, removed by a restore clear. A12 Tauri skips and Android refuses `tools:true`. A13 switches only on a tool host; "File operations" only with the seam true, never while tools is off; limits stated.
- **S3b-1b.** A14 concurrent add and revoke on two Node pages both apply. A15 a row is honoured only under the current epoch read fresh in the call; after a restore (state file present or absent), or a workspace off/on (P7), no earlier row is honoured; a failed read writes nothing. A16 the settings switch writes and revokes; "Always for this assistant" is offered only with a fresh epoch and writes the same row stamped with the epoch the call verified; the list never shows a dead row active. A20 (R2-F1) on an attended Node page with the workspace on and no row, a `folder-write` change offers once and "this reply", and "this reply" covers the next call; a delete with the delete switch on offers "this reply" and "always" under the switch's epoch, as on desktop; a workspace off takes back both rows.
- **S3b-2 (finalised at its revision).** A17 no unattended call asks or deletes; every refusal takes the policy with a reason; each mutant fails in one layer. A18 a run that changed files and failed reports them with Undo; the day limit ends a run keeping its work; a run with executed calls is not retried. A19 the runner key writes only the two families on all nine routes; a mixed remove batch is refused whole.

## Required tests

RR regression reproducer, NR new rule, CG compatibility guard, DG diagnostic. Every NR/RR row is DESIGNED, NOT DEMONSTRATED. Format fixtures come from the real producer (MC-329). Fakes do not prove native behaviour; T4a-8c, T4a-11..13, TD-3 and T3b-30 are the native evidence.

**S4a-1**

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T4a-1 | Code only as `callFunctionOn` `arguments[0].value`; absent from argv, env, URLs, every evaluate expression, log lines | NR (security) | n/a | fake spawner, fake pipe recording CDP |
| T4a-2 | Profile 0700; existing 0755 refused (POSIX; win32 skipped with reason) | NR (security) | n/a | tmp dir |
| T4a-3 | Stall restarts; bootId change does not; backoff 1/5/30/300 s; 11th in 10 min exits 1 | NR | n/a | fake pipe, fake timers |
| T4a-4 | Non-loopback `http`, bad TZ, missing binary, root without drop user exit 2; loopback `http` and `https` accepted | NR | n/a | unit |
| T4a-5 | HTTPS argv carries the SPKI hash of a CA-signed cert made as `ssl/Generate Certificate.sh` does; never `--ignore-certificate-errors` | NR | n/a | generated cert (MC-329) |
| T4a-6 | Second supervisor refused; stale pid replaced | NR | n/a | tmp dir |
| T4a-7 | Request `wx`; code passed once; three failures wait 10 min; pre-pairing line before the first enrol; `.paired` written only after an `{ok:true}` enrol, so a failed enrol prints the line again and a paired profile never does | NR | n/a | fake fs, pipe |
| T4a-8a | `checkReleaseDist`: `nodeDevOverride.ts` in a map's `sources` exits 1; the key in a `.js` exits 1; a map whose source text holds a reader (`import('./nodeDevOverride')`, the env name) exits 0; clean dir exits 0 | NR (reader and clean rows CG: pass before and after) | n/a | tmp dist fixtures |
| T4a-8b | No non-test `src` file except `nodeDevOverride.ts` holds either marker: a walk of `src/**` skipping `tests/` folders and `*.test.ts`/`*.spec.ts` (tests are never bundled; T4a-8a and T4a-10 fixtures name both markers); the walk also asserts it found `nodeDevOverride.ts` and the three reader files, so an empty walk cannot pass | NR | n/a | repository walk over non-test sources (new; no existing precedent) |
| T4a-8c | Real vite build: override build fails `check:dist` on both markers; plain build passes | DG (session at Gate 2; CI repeats the clean half) | n/a | scratch outDirs |
| T4a-9 | `installReleaseOnSignals` with an EventEmitter `proc`: `SIGHUP` releases and exits 129 | **RR** | base `8262c0059`: no `SIGHUP` listener (`S/scheduleLease.cjs:514`), `releaseSync` and `exit` never called; assertion failure. Defect shown by Gate 1 r1's scratch driver (`{"released":0,"code":null}`); the repository test must still be run red at base | injected proc, lease double |
| T4a-10 | `nodeDevOverrideOn`: `'1'` on, other values off, throwing storage off | NR | n/a | unit |
| T4a-11 | PC end to end and 1 h soak (A7) | DG | n/a | scratch harness, proxy, mock provider |
| T4a-12 | PC: HTTPS pairs with the pin; another cert does not load | DG (native) | n/a | scratch server, certs |
| T4a-13 | SIGHUP to a real `server.cjs` child releases the lock (POSIX) | DG | n/a | scratch |

**S4a-D**

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| TD-1 | `No usable sandbox` exits 3; entry forwards signals to both children, exits 128+n | NR | n/a | fake child streams |
| TD-2 | Drop user: spawn uid/gid 10001, `HOME`/XDG under the profile | NR | n/a | fake spawner |
| TD-3 | docker-check D-3 and sandbox-positive row | DG (CI, not required; link in hand-back, MC-14480) | n/a | docker-check |
| TD-4 | Spike (precondition) | DG | n/a | scratch image |

**S3b-1a**

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T3b-1 | Item from `buildRunItem` without the members hashes to a golden computed at base; either member changes it; page (`runArmHashOf`) and runner (`scheduleArmHashInput`) inputs equal; an item armed through the real `writeArm` with `auth: {tools:true, files:true}`: page and runner hashes and inputs equal the auth-less golden, and `isArmed` holds | CG (first half) + NR | n/a | real `buildRunItem`, real `writeArm`, both hash paths |
| T3b-2 | `runRule.read`: unknown or absent `onException` is `deny`; non-string inert; non-`true` `tools` inert; edits keep unknown members | NR | n/a | unit |
| T3b-3 | Guard: `tools`, `onException`, `auth`, `files` pass `isForbiddenMemberName`; every fragment stays refused through the existing `scheduleRecordGuard.test.ts` forbidden rows (`grant`, `handle`, `alias`, `approv` each, `:10-13`), which stay green; a run item carrying `tools`/`onException` and a state file carrying an arm with `auth` give no `introducedForbidden` path | CG (refusals: existing suite, pass before and after) + NR | n/a | `scheduleRecordGuard`; real `buildRunItem` and `writeArm` output |
| T3b-9 | `writeArm` writes `auth`; `armsOf` returns it; malformed or `files` alone reads off; no `auth` reads off; restore clear removes it (clear suites green) | NR + CG | n/a | `nodeServerFixture`, Tauri-like store |
| T3b-10 | Tauri `skipped: needs-tools` before the claim; Android refuses `tools:true` | NR | n/a | `scheduledRunHarness.ts`; preparer unit |
| T3b-14 | Card (jsdom): switches only with `scheduleToolHost()`; "File operations" hidden with the seam false, disabled with tools off; limits text; one save writes members and `auth` | NR | n/a | component test |
| T3b-15 | Locale parity | CG | n/a | `localeParity` |

**S3b-1b**

| Id | Scenario | Class | Pre-fix base and expected failure | Fixture |
|---|---|---|---|---|
| T3b-8 | **Lost revoke:** two Node pages (two module graphs, one store); A's add reads, B's revoke reads and writes, A writes; B's row stays revoked, A's row present | **RR** | base `8262c0059`: `applyDelta` writes `'unconditional'` (`M/toolGrants.ts:387`); A's write resurrects the revoked row; `lookupToolGrant` answers `active`; assertion failure. If a Node page cannot load grants at base, the row becomes NR and says so | `nodeServerFixture`, store gate seam |
| T3b-8b | Store without `conditionalWrites` writes `'unconditional'`; restore clear stays unconditional; grant suites green | CG (passes before and after) | n/a | existing suites |
| T3b-7a | Current epoch `active`; other epoch `stale`; missing or malformed epoch on row or caller not `active`; desktop rows unchanged | NR (security) + CG | n/a | rows from the real `addFolderTierGrant` |
| T3b-7b | Restore with `__workspace-state.json` present, then absent: no earlier-stamped row is `active` after any later turn-on. Off/on without a restore: a row written under the epoch of the first turn-on is not `active` after the switch is turned off and on again | NR (security) | n/a | W1b routes over `nodeServerFixture` |
| T3b-7c | Writer answered before a restore, landed after: dead after re-enable | NR (security) | n/a | two page graphs, gated write |
| T3b-7d | Failed `fs/bound` read writes nothing; a writer holding an older epoch in memory stamps the fresh one | NR (security) | n/a | fetch seam |
| T3b-7e | Strict-key reader reads an epoch row `stale` and keeps it on rewrite | CG | n/a | row from the real writer |
| T3b-16 | Settings switch writes the row (root from N-2, fresh epoch, re-read after the save), off removes it, disabled with the workspace off; "Always for this assistant" writes the same row; workspace switch off takes back both `assistant:*` slots (file changes and delete) | NR | n/a | page seams over fixture |
| T3b-19 | List shows a dead `assistant:*` row as stale with remove | NR | n/a | `viewEntry` unit, list jsdom |
| T3b-20 | Attended card on a Node page, `decideToolCall` with an `assistant:*` folder target, `fs/bound` fetch seam, rows from the real `addFolderTierGrant`: (1) `folder-write`, workspace on, no row: card offers once and "this reply" (`offerRun`); a "run" answer covers the next eligible call without a card. (2) `offerAlways` true only when the call's epoch read is non-null; with the read failing or the switch off, `offerAlways` false, "this reply" still offered, an "always" answer is a denial and writes no row. (3) Seam answers E1 at the call's read and E2 on every later read: an "always" answer writes a row stamped E1, the post-save read makes the answer a single approval (`once` in the audit), and the next call (epoch E2) does not honour the row. (4) A row stamped with the current epoch covers at K7; a row of another epoch reads `stale`, is audited once and does not cover; with a `null` epoch the lookup is skipped (no stale audit). (5) Delete slot: with the delete switch on, an `assistant:*` delete offers "this reply" and "always"; the "always" row carries the delete switch's epoch; with the switch off, the base card. (6) A desktop workspace's tier rows and card are unchanged | NR (security) + CG (row 6: passes before and after) | n/a | run harness, fetch seam, planted rows from the real writer |

**S3b-2 (direction; one layer per mutant, F4)**

| Id | Scenario | Class | Fixture |
|---|---|---|---|
| T3b-21 | `unattendedGate` alone: each class x (`tools`, `files`) gives continue or exactly `tools-off`/`files-off`/`class` | NR (security) | pure unit |
| T3b-22 | `decideUnattended` with an advertised set containing the class under test, an active `assistant:*` delete row and the delete switch on: for each gate-refused class, spies on `previewFolderWrite`, tier lookup, backend, slot and `askToolApproval` at zero; reason is the gate's | NR (security) | `decideToolCall` seams |
| T3b-23 | Tier misses (`no-row`, `change-limit`, `no-undo-copy`, `runnable-name`, `log-unwritable`) reach (b) with their own reason; slot and dialog spies at zero | NR (security) | folder plan seam |
| T3b-24 | Pre-checks and backend `workspace-full`/`not-consented` take the policy with `workspace-off`/`workspace-full` | NR | W1 fixture, low caps |
| T3b-25 | Policy map alone: deny/notify give tool-loop outcome `denied`, record outcome `denied`, `onException` called; skip gives tool-loop outcome `refused`, record outcome `skipped`; run continues | NR | unit |
| T3b-26 | Revocation between two calls (settings switch, workspace off, card narrowed, disarm, assistant delete, restore): second call takes the policy | NR (security) | runner seams, `nodeServerFixture` |
| T3b-27 | Reply header from the real seam carries `needs:['tool-outcomes']`; `exception-report` from the real seam; S3a-2's classification lists both `unreadable` before S3b; tool-free record byte-identical | NR + CG | real runner seam, S3a-1 server code |
| T3b-28 | No retry after an executed call; loop per attempt; day limit between rounds; timeout lets the executing call finish | NR | loop seams, fake clock |
| T3b-29 | Runner key on each of the nine routes: families 200 on write/remove, other keys 403, upload and touch 403, mixed batch 403 whole; page key unaffected | NR (security) | `nodeServerFixture`, two keys |
| T3b-30 | C11 native PC row | DG | real Chromium, server, mock provider |

## Mutants to kill

| Mutant | Must fail |
|---|---|
| Code in argv, env, URL or an evaluate expression; code logged | T4a-1 |
| Profile mode unchecked | T4a-2 |
| bootId change treated as a hang; backoff reset; no give-up | T4a-3 |
| Non-loopback `http` accepted; root without drop user accepted | T4a-4 |
| SPKI list replaced by `--ignore-certificate-errors` | T4a-5 |
| Pid file check removed | T4a-6 |
| Request file without `wx`; pre-pairing line skipped; `.paired` written before the enrol answers | T4a-7 |
| Override markers not scanned in `.map`; marker shortened to bare `nodeDevOverride` | T4a-8a (reader-map row) |
| Key literal copied into a reader | T4a-8b |
| `SIGHUP` dropped | T4a-9 |
| Any value but `'1'` reads on | T4a-10 |
| `--no-sandbox` fallback; signals not forwarded | TD-1 |
| No uid drop; root `HOME` | TD-2 |
| Hash input gains `auth` (at either path) | T3b-1 (arm-with-`auth` row) |
| Item drops `onException` | T3b-1 |
| Unknown `onException` read as `skip` | T3b-2 |
| Guard fragments trimmed | existing `scheduleRecordGuard.test.ts` forbidden rows (cited in T3b-3) |
| `armsOf` drops `auth`; malformed `auth` on; `files` without `tools` | T3b-9 |
| Tauri runs a tools item tool-free; Android ignores the marker | T3b-10 |
| `files` settable with tools off; "File operations" shown with the seam false | T3b-14 |
| `ifVersion` dropped; no re-apply on conflict | T3b-8 |
| Conditional write on an incapable store; restore clear made conditional | T3b-8b |
| Epoch compare removed for `assistant:*` | T3b-7a |
| `restore-clear` keeps epochs | T3b-7b (restore rows) |
| Epoch kept across off/on | T3b-7b (off/on row) |
| Epoch from a page cache; write after a failed read | T3b-7d |
| Switch writes without epoch or under the virtual workspace id; workspace off leaves the delete row | T3b-16 |
| `viewEntry` ignores epoch | T3b-19 |
| Epoch gate placed in eligibility (`folderTierEligible` needs an active row): "this reply" lost | T3b-20 (1) |
| `offerAlways` without a non-null fresh epoch | T3b-20 (2) |
| "Always" stamped with an epoch read at answer time, or no re-read after the save | T3b-20 (3) |
| Row honoured at K7 without the epoch compare | T3b-20 (4), T3b-7a |
| Delete slot left closed for `assistant:*` | T3b-20 (5) |
| Gate lets `folder-delete`, `network-mcp` or `stdio-call` continue; gate ignores `files` | T3b-21, T3b-22 |
| Slot or dialog reached on a tier miss; miss reason lost | T3b-23 |
| Pre-check refusal returned plain on an unattended loop | T3b-24 |
| `skip` ends the run | T3b-25 |
| Snapshot cached per run | T3b-26 |
| `needs` token omitted; no `exception-report` on timeout | T3b-27 |
| Retry after an executed call; day limit checked only at the claim | T3b-28 |
| Backstop misses upload or touch; batch judged by its first key | T3b-29 |

## Risks and trade-offs

- **S3a-2 unplanned.** S4a-1 needs `__risuRunner` (I-3); S3b-2 needs I-6, I-9..I-11, I-15..I-19. Requests below; S3b-2 re-planned after S3a-2 merges (C10).
- **nodews may decline R-1.** S3b-1b then adds the epoch in `S/workspaceState.cjs` (+40-70 prod), or the no-stamp fallback with L-u.
- **Off/on ends standing authority (P7).** A person who switches the workspace off and on gives "Make file changes without asking" again; the settings switch then reads off.
- **One extra `fs/bound` call per `assistant:*` file-change call** (async section) and one after an "always" save; the delete tier already pays the same for its switch.
- **Delete row and a failed off-time removal.** As on desktop, such a row stays bound to the delete switch's epoch until that switch turns off.
- **Docker.** Default seccomp may stop the sandbox; the spike decides; no `--no-sandbox` path.
- **Override variable in an operator's `.env`** compiles it in, as the fault switch would; private server; `check:dist` flags any scanned build.
- **Attended limits on unattended runs (P4).** Change 21, files over 5 MB and script names are refused and reported; lifting them is the P4 follow-up.
- **Size.** S3b exceeds the sizing's 600-1,000: carrier, reason codes, card and grants work were not in it.

## Rewrite alternative

Not required: Gate 1 r2's "Simpler path" found none (R2-F1 is a placement error closed with the existing delete-slot shape); r1's structural point (epoch instead of `restoreGen`) is adopted in the patch path.

## Build tickets

| Ticket | Content | Prod / test lines | Tier, reviewer | Depends | Order |
|---|---|---|---|---|---|
| S4a-1 (#2453) | Supervisor, lease SIGHUP, override + markers + pin, soak build, readme, soak and PC rows | 400-500 / 450-600 | Tier 2, `opus-reviewer` (code handling, override absence, process lifecycle) | S3a-2 (`__risuRunner`) | after S3a-2 |
| S4a-D (new issue; D0 follow-up 8) | Runner target, tini, entry, drop user, compose variant, docker-check rows, readme | 140-230 / 80-140 + CI | Tier 2, `opus-reviewer` (sandbox, root supervisor) | S4a-1; spike; QA-3 | after S4a-1 |
| S3b-1a (#2454 part 1a) | Members, arm `auth`, Tauri skip, Android refusal, card + limits copy, seams, en + 7 | 220-330 / 380-520 | Tier 2, `opus-reviewer` (persisted member, arm format) | base only | any time |
| S3b-1b (#2454 part 1b) | Conditional grant writes, epoch rows, K7/K8 readers and the epoch read, delete slot, switch-off removal, settings switch, "Always for this assistant", list status, seam wiring, en + 7 | 200-320 / 380-540 | Tier 2, `opus-reviewer` (security enforcement, grants durability) | W1b (R-1), W2a, W2b | right after W2b |
| S3b-2 (#2454 part 2) | Direction above; plan revision + Gate 1 | est. 480-700 / 800-1,100 | Tier 2, `opus-reviewer` (security, format, durability) | S3a-2, W2a, S3b-1b merged; S4a-1; surveys; QA-5, QS-7 | after those |
| nodews: W1a, M1; W1b; W2a; W2b; M2 | WS "Build tickets and order" | per WS | per WS | W1b after W1a and S3a-1; W2a after W1b; W2b after W2a; M2 after M1 | per WS |

Order: S3a-1; W1a and M1 any time; S3a-2 and W1b (serialise `S/server.cjs` hunks); S3b-1a any time; S4a-1 after S3a-2; spike, QA-3, S4a-D; W2a, W2b; S3b-1b; S3b-2 revision and build; FF-conv (#2571) beside any; S4b (#2455) after S3b-2, W2b, M2, FF-conv.

## Requests to other sessions

To the nodews session (#2457/#2460):
- **R-1 (F1, C5)** W1b state row `{at, epoch}`: `epoch` = 32 hex from `crypto.randomBytes(16)`, minted at each off-to-on, kept on on-to-on, dropped on off, DELETE and `restore-clear`; `fs/bound` adds `epochs:{<uuid>:hex}`. A row without `epoch` (if W1b ships first) gets one minted and written at the next state load.
- **R-2 (C9)** W2a moves run-scope assembly (pure/delegate gates, folder resolution, `advertisedFor` input) out of the attended run owner (`U/utilityConversation.svelte.ts:1909-2014`) into one function the runner calls with flags.
- **R-3 (C12)** Journal caps protect only the evicting page's in-flight and pinned entries and are global (50 entries, 50 MiB, 30 days): a nightly 20-change run can evict an attended page's pinned entries and keeps "Undo this reply" valid for two or three runs. P3/MC-14762 copy and acceptance should say Undo may no longer be available; per-root Node caps as a #2457 follow-up.
- **R-4 (E2)** N-14: under P2 scheduled runs never advertise HTTP MCP; M2-T10 stays a sender row.
- **R-5 (E4)** N-3: `assistantFolder` adds tools in the `workspace === null` branch without dropping pure or delegate.
- **R-6 (E5)** Site C7 (`WorkspaceToolGrants.svelte:69`): S3b-1b adds epoch status.
- **R-7 (C4)** W2a may absorb S3b-1b (i) if its Gate 1 prefers.
- **R-8 (R2-F1)** W2b's `setSwitch(id, false)` leaves a hook (or accepts S3b-1b's call) for taking back both `assistant:*` tier rows after the off is saved; W2a's K7/K8 predicate stays a single replaceable function so S3b-1b swaps it for the epoch read.

To the S3a-2 designer (no session yet; for its brief):
- **I-3** `__risuRunner` only at `#risu-runner`: `enrol(code) -> Promise<{ok}>`, `tick` every 10 s, `bootId`, `state` in D0 §9's set; `enrolling` = waiting for a code.
- **I-6/I-16 (F3, P1)** Backstop on all nine write routes for the runner key, by decoded key name, a remove batch refused whole if any entry fails, one predicate S3b-2 widens by family; also refuse `/api/export/*`. Where a route checks auth in its handler (upload begin/commit/abort, touch: no `authBeforeBody` on the route line, INFERRED) the predicate runs there after auth.
- **I-9** One loop-factory seam replacing `newToolFreeLoop` per item (`Sch/scheduledRun.ts:438`).
- **I-10 (C1)** Delivery seam accepts reply header members with `needs` tokens and a `kind:'exception-report'` record without reply text, append order unchanged (D-5). Do not freeze the seam without it.
- **I-11** Importer per-record hook after the covered commit, before the consume.
- **I-15** Runner knows the claimed item's conversation and assistant (INFERRED, `U/utilityConversation.svelte.ts:1285-1292`).
- **I-17 (P5)** A Node failure outcome seen by the page names `slotAt` and attempt `n`.
- **I-18 (P6)** The claim answer carries the remaining day tokens.
- **I-19 (C2)** `produce` asks the loop whether the attempt executed a tool call before retrying.

## Follow-ups

1. Remote asker (MC-14692, scope cut; lane A files at fold), at decision step (b).
2. Tool steps in the imported turn (MC-14698, scope cut; new issue with the S3b tickets).
3. HTTP MCP tools for scheduled runs (P2, scope cut; new issue with the S3b tickets).
4. Own unattended change limit and large moves (P4, scope cut; new issue with the S3b tickets).
5. Delete class for schedules (#2465); external transfer and execution classes (MC-14241).
6. Pause outcome (#2323).
7. Tools on Tauri and Android scheduled runs (#2322).
8. Per-root journal caps on Node (R-3; #2457 follow-up).
9. Bare-host-only runner if no sandbox starts in the spike.

## Questions for the maintainer

Answered: QS-1, QS-2 (MC-14697), QS-3 (MC-14698), QD-1 (MC-14699), QS-4 (P1), QS-5 (P2), QS-6 (P3), QA-1 (P4), QA-2 (P5), QA-4 (P6), QA-6 (P7: (a), off/on ends the grant). Open, AskUserQuestion-ready, recommended first, proposed Kind in brackets:

- **QA-3 (security, packaging; ask after the spike with its result; blocks S4a-D).** "Chromium's sandbox usually cannot start in a container with Docker's default settings. Which does the runner image's example configuration ship?" (a) A security profile file shipped with the example, allowing only what the sandbox needs **(Recommended)** [product ruling]; (b) the broader `SYS_ADMIN` permission, documented; it also applies to the server in the same container [product ruling]; (c) Not in this ticket, build later: bare-host runner first [scope cut, follow-up 9]; (d) Never / no Docker runner [product ruling]. Offer the options the spike's branch allows.
- **QA-5 (scope; condition: the pre-S3b-2 survey finds sub-tasks write saved data; blocks S3b-2's `delegate`).** "Sub-tasks inside a scheduled run turn out to need saved-data writes the runner must not make. Include them in the first build?" (a) Not in this ticket, build later **(Recommended)** [scope cut]; (b) Build them in S3b-2 with the extra work [product ruling]; (c) Never / not wanted [product ruling].
- **QS-7 (product; condition: S3b-2's revision confirms the outbox refuses an append after a restore, D0 D-2 stale rule).** "A scheduled run stopped by a restore cannot leave its report. Its Undo copies stay, and the workspace is off after a restore." (a) Accept: no report for a run a restore ended **(Recommended)** [product ruling]; (b) Not in this ticket, build later [scope cut]; (c) Report it from the journal on the next page [product ruling].

The delete slot is opened as WS asks, so Gate 1 r2's conditional maintainer question does not arise.

## Finding dispositions

### Gate 1 r1 (carried from r3)

| Finding | Disposition | Change | Where |
|---|---|---|---|
| F1 `gen` source, absent-doc restore | ADDRESSED | Server-minted switch epoch read fresh at answer and check time; failed read writes nothing; `null` never honoured; restore turns switches off, schedule doc irrelevant; three restore/writer rows and the cache mutant; fallback stated (reader site corrected in r4, R2-F1) | S3b-1b (ii); T3b-7a..e; R-1 |
| F2 map marker | ADDRESSED | Markers `nodeDevOverride.ts` and the key, held by no other non-test `src` file; pin; reader-map fixture exits 0; real-build proof | S4a-1 Override; T4a-8a..c |
| F3 touch and upload | ADDRESSED | Nine routes enumerated from `S/server.cjs`; upload and touch refused; write/remove by decoded key; batch whole; export refused | S3b-2 item 6; I-6/I-16; T3b-29; A7 |
| F4 masked mutants | ADDRESSED | Gate, decide, tier-miss and policy layers tested alone; advertised set holds the class; active delete row and switch on; zero-call spies; reason codes name the raising layer | T3b-21..25 |
| F5 S4a missing | ADDRESSED | S4a inlined | S4a-1, S4a-D |
| E1 status, S3b-2 readiness | ADDRESSED | Answered questions listed; S3b-2 is direction with its own revision and Gate 1; Undo-carriage survey named | S3b-2; Questions |
| E2 N-14 | ADDRESSED | WS §4 acknowledged; R-4 | Requests; N-table |
| E3 pre-check routes | ADDRESSED | Early refusals mapped to the policy (`workspace-off`) | S3b-2 item 3 (c); T3b-24 |
| E4 advertised set | ADDRESSED | `workspace === null` branch keeps pure and delegate; N-3 | S3b-2 item 4; R-5 |
| E5 list status | ADDRESSED | Epoch status in `viewEntry` | S3b-1b (iv); T3b-19; R-6 |
| Suggestions: `callFunctionOn`; Chromium `HOME`; unconditional restore clear; per-call snapshot | ADDRESSED (all adopted) | | S4a-1 step 5; S4a-D; S3b-1b (i); S3b-2 item 3 |

### Gate 1 r2 dispositions

| Finding | Disposition | Change | Where |
|---|---|---|---|
| R2-F1 epoch in `folderTierEligible` | ADDRESSED | Eligibility unchanged; epoch read once after eligibility in the async section beside the delete switch read; K7 passes it to `lookupFolderTierGrant` (skipped on `null`); K8 `offerAlways` only with a non-null epoch; "always" stamps the verified epoch and re-reads it after the save (`:861`, `:865`); delete slot for `assistant:*` opened under the delete switch's epoch (WS `:427`, MC-14762; MC-7191 is a scope cut satisfied by #2465, MC-14286); workspace off takes back both rows (WS `:428`); T3b-20 rewritten in six parts; mutants "gate in eligibility", "`offerAlways` without an epoch", "row honoured at K7 without the compare", plus "stamp at answer time / no re-read" and "delete slot closed" | S3b-1b (ii), (iii); A16, A20; T3b-16, T3b-20; Mutants; R-8 |
| R2-E1 QA-6 still open | ADDRESSED | QA-6 answered by P7 (a); `restoreEpoch` branch dropped; no-stamp/L-u fallback kept; QA-6 removed from S3b-1b's heading, dependencies and Open items; inputs P1..P7. The stale "cite them as nodes3b4a-P1..P3" line is in `Agents/mc/nodes3b4a-design.md:69`, a file this role does not own: Open items | Header; Summary; S3b-1b (ii); A15; Build tickets; Questions; Risks |
| R2-E2 N-table dropped | ADDRESSED | N-1..N-14 restored, updated to WS r4: N-3 `ToolLoopFolder`, N-4 location and `policyWorkspaceId`, N-6 dequeue, N-7 K7/K8, N-9 server clock and `deps.runnerPage`, N-11 `clearFolderConsentForRestore`, N-12 `fs/bound` | Consumed interfaces |
| R2-E3 rows not killing their mutants | ADDRESSED | T3b-1 arm-with-`auth` row; T3b-7b off/on row; T3b-3 cites the existing `scheduleRecordGuard.test.ts` rows covering all four fragments and adds `files` and real-producer records | Required tests; Mutants |
| R2-E4 T4a-8b pin | ADDRESSED | Walk scoped to non-test `src` files; non-empty-walk assertion; the `moduleFaultFlag.test.ts` precedent dropped | S4a-1 Override; A6; T4a-8b |
| R2-E5 outcome names | ADDRESSED | Tool-loop outcome `denied`/`refused` and record outcome `denied`/`skipped` named apart and mapped by the policy | S3b-2 items 1 and 3; T3b-25 |
| Non-blocking: stamp the verified epoch, re-read after save | ADDRESSED (adopted) | | S3b-1b (ii), (iii); T3b-20 (3) |
| Non-blocking: when `.paired` is written | ADDRESSED (adopted) | After the first `{ok:true}` enrol | S4a-1 step 6; T4a-7 |
| Maintainer question (conditional on keeping the delete slot closed) | Not needed | The slot is opened | S3b-1b (ii) |

## Advisor change dispositions

| Change | Disposition | Where |
|---|---|---|
| C1 no-reply carrier | Accepted (P5): `exception-report`; derived journal id for interrupted runs; I-10, I-17 | S3b-2 item 1 |
| C2 run rules | Accepted, with P6 between rounds; I-18, I-19 | S3b-2 item 5 |
| C3 limits, reason codes | Accepted (P4): code list; card states limits | S3b-1a card; S3b-2 item 2 |
| C4 re-cut | Accepted with variation: S3b-1a base-only; grants work in S3b-1b right after W2b; R-7 offers (i) to W2a | Build tickets |
| C5 epoch | Accepted: switch epoch (R-1); QA-6 answered (a) by P7, so no `restoreEpoch`; no-stamp fallback with L-u | S3b-1b (ii) |
| C6 self-contained | Accepted | whole file |
| C7 soak build | Accepted: env-gated production bundle served by `server.cjs` | S4a-1 |
| C8 Docker spike | Accepted: precondition with branch table; sandbox-positive row; tini | S4a-D |
| C9 one scope assembly | Accepted as R-2 | S3b-2 item 4 |
| C10 plans now vs direction | Accepted with variation: S3b-1b is also a build plan (inputs designed in WS r4); its implementation brief rechecks N-1, N-2, N-5, N-7 and R-1 against merged code and returns to Gate 1 only if one differs. The N-7 move to K7/K8 is absorbed in r4 | Build tickets; Consumed interfaces |
| C11 native PC row | Accepted | S3b-2 item 9; T3b-30 |
| C12 journal eviction | Accepted as R-3 | Requests |

## Premises

- REOPENED this pass (r4, base `8262c0059`, worktree `nodes3b4a-design`): `M/toolAuthorize.ts:595-884` (eligibility `:607-613`, delete switch read `:624-637`, K7 `:639`, cover `:648-688`, K8 `:770-777`, unoffered answer `:838`, "always" stamp and re-read `:859-870`); `F/folderTier.ts:78-132` (`folderTierEligible` synchronous, `:99-106`); `M/toolGrants.ts:15-44`, `:236-328` (`viewEntry` epoch for the delete slot `:241-250`, `lookupFolderTierGrant` `:307-328`), `:456-460` (`removeFolderTierGrant` takes both slots); `F/folderDeleteSwitch.ts` header and exports (device-wide switch, "for a reply or always", restore off `:181`); `F/folderConsent.ts:350-380` (`dropFolderTierRow`); `Sch/scheduleArmHash.ts:20-67`; `Sch/scheduleRecordGuard.ts:1-40`; `Sch/tests/scheduleRecordGuard.test.ts:1-22`; WS r4 `DESIGN.md:18`, `:39-48`, `:60-73`, `:84`, `:97-139`, `:163`, `:228`, `:278-279`, `:339`, `:387`, `:409`, `:420-431`; r2 N-table (`%TEMP%\nodes3b4a\PLAN-S3b-S4a.r2.md:48-65`); `Agents/mc/nodes3b4a-design.md:1-111` (P7 `:107-111`); `Agents/Maintainer-Context.md:45338-45340` (MC-7191).
- REOPENED in r3 at the same base, not re-read: `S/server.cjs` mutating routes (lines in S3b-2 item 6, export `:3293-3329`, schedule state `:2323`; COMPLETE for the r3 patterns); remove batch split `:2045`; `util/checkReleaseDist.mjs:1-84`; `moduleLoader.ts:126-129`; `package.json:12-17`; `U/advertisedFor.ts:30-64`; `M/toolAuthorize.ts:425-524`; `S/scheduleLease.cjs:500-521`; `Dockerfile` stages and `CMD`; arm copiers; `needs-tools`/`tools requested` sites; D0 `:253`, `:283`, `:297`, `:356`, `:381`, `:385-388`, `:433`.
- REOPENED in r1/r2 at the same base, not re-read: `toolCapability.ts`; `turnScope.ts`; `toolLoop.ts:95-131`; `scheduleState.ts:31, 100-119`; `runCommands.ts:40-79, 135, 175-191, 405-430`; `scheduledRun.ts:153, 438, 495, 523`; `schedulePrepare.ts:425`; `scheduleStateNode.ts:55-90`; `utilityConversation.svelte.ts:515-533, 1270-1292`; `nodeHttpStore.ts:1272`; `toolAudit.ts:513-518`; `ci.yml:143`. Gate 1 r1 CONFIRMED the hash, guard, `isArmed`, `applyDelta`, conditional-write, Undo-key and audit-key claims.
- INHERITED FROM GATE 1 (executed): T4a-9 defect at base; vite 8.3.7 folds a gated dynamic import and keeps the reader's text in the map (r1); a stand-in override build carries both markers and a plain build neither (r2).
- INHERITED FROM ADVISOR: retries (`scheduledRun.ts:60`, `:546-583`); day cap at the claim (`scheduleClaimPort.ts:295-339`); tier limits (`folderTier.ts:29-31`, `:39-77`, `:103`, `:118-125`; `folderGate.ts:263-294`); journal caps (`folderUndo.ts:221-229`; `folderUndoPlan.ts:532-550`); run-owner scope block (`utilityConversation.svelte.ts:1909-2014`).
- INHERITED FROM SIZING / SURVEYS: grant writers; `freshGrants`; `runNotices.ts`; `pageCanNotify.ts`; compose and docker-check; S0 launcher flags.
- UNVERIFIED: `--remote-debugging-pipe` with `--headless=new` (Linux, Windows); SPKI list in headless mode; `callFunctionOn` on the runner page's object; Chromium sandbox in Docker (spike); vite folding of the `VITE_RISU_NODE_SCHEDULE_OVERRIDE` comparison in the real build (T4a-8c checks); in-handler auth on upload and touch; whether a Node page loads grants at base (T3b-8); where an imported reply can carry `undo` (survey); W2b's `setSwitch` shape (R-8).

## Gate 1 r3 dispositions ([EDITORIAL], `g1-r3.md`)

| Finding | Change |
|---|---|
| R3-E1 MC-7191 open item | Open item and R2 disposition cite MC-14286 and #2465; confirmation request and conditional question removed |
| R3-E2 null re-read | S3b-1b (ii) and (iii) say a different epoch leaves the row dead and a failed re-read records a single approval while the row may still cover later calls, as the desktop delete row does |

## Open items

- QA-3 after the spike (S4a-D); QA-5 and QS-7 at S3b-2's revision. S4a-1, S3b-1a and S3b-1b are not blocked by a product question.
- **MC-7191 (answered, Gate 1 r3 E1).** MC-7191's delete sentence is a scope cut (MC-14286, `Agents/mc/maintaineranswers.md:41-50`) whose follow-up, the opt-in delete class behind the device-wide delete switch, shipped as #2465 (`F/folderDeleteSwitch.ts`). Under MC-14060 a scope cut binds no later ticket, and MC-14762 says "as on desktop", so the `assistant:*` delete slot opens under the delete switch's epoch as planned; no question arises. Schedules never delete (MC-14693).
- `Agents/mc/nodes3b4a-design.md:69` still says "cite them as nodes3b4a-P1..P3"; P1..P7 now exist. That file's owner updates the line.
- R-1..R-8 go to the nodews session; I-3, I-6/I-16, I-9..I-11, I-15, I-17..I-19 go into the S3a-2 brief.
- Location survey (code-searcher) before S3b-2's revision: what `delegate` writes during a run (QA-5); where an attended reply keeps its Undo `{ws, run}` and what an imported turn can carry (P3, E1); the journal run-id grammar (I-17).
- F37 item 4: `__risuRunner` is visible to scripts in the runner page, which already holds the key; no added exposure (S4a-1 Gate 1 confirms).
- L-u is proposed only if the no-stamp fallback is taken; no limitation is recorded on the designer's authority.
- Artifacts: `C:\Users\yor42\AppData\Local\Temp\nodes3b4a\PLAN-S3b-S4a.r4.md` only. No repository write; no git or index operation.
