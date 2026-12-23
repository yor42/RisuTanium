# Stage handoff: #2605 Node always-on S4a-1 (runner supervisor)

Branch `claude/nodes4a1`, base origin/main 1a581ccc3. Plan: `PLAN-S4a1.md` (r3) in this folder, derived from `Agents/stages/2454/PLAN-S3b-S4a.md` r4 unit S4a. Rulings: MC-14481, MC-14690, MC-14699, and new MC-15520 and MC-15521 (`Agents/mc/nodes4a1.md`). MC IDs 15522 to 15529 are unused.

## What landed

- `server/node/scheduleRunner.cjs`: a new CommonJS supervisor that uses Node built-ins only. It runs headless Chrome over `--remote-debugging-pipe`.
  - The enrol code reaches the page only as a `Runtime.callFunctionOn` argument. It never appears in argv, the URL or the profile.
  - HTTPS uses an SPKI pin (`--ignore-certificate-errors-spki-list`). The supervisor never passes `--remote-debugging-port`, `--no-sandbox` or `--ignore-certificate-errors`.
  - The pid file is created exclusively. The profile is mode 0700 on POSIX. A profile inside `save/` is refused.
  - Hang detection: 180 s on the same bootId, or 3 failed evaluates.
  - Restart backoff: 1/5/30/300 s. MC-15521 gives up after 10 restarts with no 10-minute good run.
  - MC-15520: when the runner is unpaired or replaced, it prints one line and exits with status 4.
  - Signals exit with 128+n. On Windows the browser tree is killed with `taskkill /T /F` (resolved under SystemRoot), with a bounded wait and a direct kill of the root as fallback.
- `server/node/scheduleLease.cjs`: SIGHUP now releases the lock and exits 129.
- Development override:
  - `nodeDevOverride.ts` holds the key literal.
  - `nodeDevGate.ts` has no imports and loads the override only when `VITE_RISU_NODE_SCHEDULE_OVERRIDE === '1'`.
  - It is wired into `main.ts`, `scheduleStateNode.ts`, `runCommands.ts` and `utilityAvailable.ts`.
  - `util/checkReleaseDist.mjs` fails a dist whose `.js` or `.map` files carry either marker.
- `runnerPage.ts`: an `awaitingCode` hook tells the supervisor when to send the code.
- Readme sections "Stopping the server" and "Schedule runner supervisor".
- `.gitignore` and `.dockerignore` now ignore `runner-profile`.

## Tests and evidence

Full reports are in scratch, `C:\Users\yor42\AppData\Local\Temp\nodes4a1\`.

- Stage A (`stageA-result.md`):
  - T4a-9 failed on the base, then passed with the change.
  - T4a-8a/8b/10/10b, T4a-13 (POSIX only) and T4a-15 added.
  - Mutants M8 to M12, M22a and M22b were all killed.
  - `scheduleModuleGraph.test.ts` amendment (approved): `nodeDevGate` added, with a row pinning that it has no value imports.
- Stage B (`stageB-result.md`): 44 tests pass and 1 is skipped (the win32 row skips on POSIX). 31 mutants killed. A pipe smoke test ran against real headless Chrome.
- Stage C (`stageC-result.md`): the Windows tree kill no longer blocks the supervisor.
- Gate 2 r1 remediation (`remed1\remed1-result.md`):
  - S1 (taskkill spawn without a pid), S2 (pairedThisRun read from page states; mutant K9 killed) and S3 (stale pid on win32) fixed.
  - The new S1 and S3 rows failed on the pre-fix code and pass now.
  - A native WM_CLOSE on the supervisor console removes the Chromium tree in 1.55 s.
- PC rows, CDP only, synthetic data, own ports (`pc-result.md`, `pc2-result.md`):
  - T4a-8c: the override build fails `check:dist` naming both markers; the plain build passes.
  - A1: paired in about 15 s.
  - A2: the code appears in no Chrome command line, supervisor output, proxy URL or profile file.
  - A3: each refusal exits 2.
  - A4: a restart after a kill or a suspend works.
  - Closing the server console releases the lock.
  - T4a-12: the SPKI pin pairs; a different certificate never loads.
- 70-minute soak on a production-mode bundle (`pc\soak\full-result.md`):
  - All 9 scheduled runs and imports completed, and the outbox drained.
  - Heartbeat: max 30 s, no poll gap over 45 s, 1 bootId, 0 restarts.
  - Runner-key traffic: 2824 requests, 0 write-class, 0 403s.
  - Memory at steady state: Chrome 329 MB (peak 452 MB), server 78 MB, supervisor 22 MB, growth about 4 MB/h.
  - h1 (unpair): exit 4 after 11 s.
  - h2 (re-pair): paired again in 20 s.
  - h3 (a second supervisor replaces the first): exit 4 after 49 s.

- Full set of suites that import a changed module (72 files, run after the remediation):
  - 1601 tests passed and 6 were skipped.
  - One test in `utilityConversation.test.ts` failed once: a `vi.waitFor` with the default 1 s timeout ran out at 1010 ms while another test run was using the machine.
  - That file then passed 4 times in a row on its own (66/66 each time).
  - Log: `full-suites.txt` in scratch.

- Red CI on the first PR head (dc0eb9d3b) and its fix:
  - Three unit tests failed with `window is not defined`: `utilityConversationNodeLoad`, `utilityConversationSpeechNodeLoad` and `usageCallSites`. They load `utilityAvailable.ts` with no window. This PR had made `utilityAvailable.ts` import `platform.ts`, which reads `window` as soon as it loads.
  - Fix: `utilityAvailable.ts` reads the same `globalThis.__NODE__` flag itself, and `nodeDevOverride.test.ts` sets that flag directly instead of mocking `platform.ts`.
  - The branch was merged with origin/main first. On the merged tree the three tests failed before the fix and pass after it.
  - Independent re-check: [APPROVE]; verdict in `ci-r1.md` (scratch). It confirmed the flag is set before the page's module script loads, and a mutant proved the "without the server platform flag" row still guards the rule.
  - `pnpm check`: 0 errors.
  - Full unit run on the fixed tree: 4984 files and 97323 tests passed, 4 files failed. Three of them pass on rerun (load flakes, including the known `presetOpenrouter` one). `packBase.svelte.test.ts` fails locally only because the worktree's offline install lacks the native `@tailwindcss/oxide` binary; CI installs it normally.
  - Lesson: a sweep of the test files that name a changed module directly misses tests that reach it through another import, so run the whole suite.

## Limitations and open items

- **Switch off at boot (inherited from S3a-2).** A runner that boots before the device switch is on does not pick up scheduled runs until it boots again. The soak armed the schedules and turned the switch on before starting the supervisor. A later stage should make the runner react to the switch turning on.
- **Runner reloads not exercised.** No park happened in 70 minutes, so the "reloads" part of A7 is unmeasured.
- **h3 took 49 s against the plan's 45 s.** This is treated as a soft bar (agent-suggested time bar): about 15 to 20 s of it is the second runner pairing.
- **One runner-key read, GET /api/list-prefix.** It is a read, so it passes. Note it if S4a-2 narrows the runner key's routes.
- **Stage C under CPU load.** The tree-kill fix was checked idle (tree gone in about 1.9 s) and by WM_CLOSE after remediation (1.55 s). The original defect reproduced only under CPU load, and the fix's benefit under load was not measured.
- **Only WM_CLOSE was driven natively for the Windows console path.** Ctrl+C was not.
- **Signal reset is inferred, not tested.** F-7, Node resetting an inherited SIG_IGN, was settled from Node's source (ResetSignalHandlers).
- **The readme "Stopping the server" exit codes stay provisional until T4a-13w** (the Windows signal row).
- **Arming on Node goes through page-level module calls only**, because the Utility UI is closed on Node without the dev override. The runner itself needs no override.

## Gates

- Gate 1:
  - r1 [REJECT] (G1-S1: the exit line was chosen by pairedThisRun).
  - r2 [APPROVE]. Both verdicts are in this folder.
- Gate 2:
  - r1 [REJECT] (S1 to S3 substantive; E1 to E3 editorial).
  - r2 [APPROVE] with no findings (`g2-r2.md` in this folder).

## Next stage

S4a-2 per `Agents/stages/2454/PLAN-S3b-S4a.md`. Read this file, the plan and the repository. The rulings that bind the supervisor's behaviour are MC-15520 and MC-15521.
