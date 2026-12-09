# #1447 stage handoff: Stage A (sandbox, allocator, Worker, host, MEASURE entry), 2026-12-09

## What this stage was

Stage A of the accepted re-plan (`PLAN.md`, `STAGE_REPLAN_HANDOFF.md`): pure Lua 5.4 (wasmoon 1.16.0) in a fresh module Worker per call, behind a replaceable script host, with the MC-9730 time bound and the MC-9731 memory bounds, plus a MEASURE-only entry and the `Agents/Tools/lua-worker/` harness. Nothing calls the host yet: tool registration, consent and UI are Stages B, C1 and C2. The PR uses `Refs #1447`.

## Completed in this stage

- Branch `claude/1447-stage-a`, one commit on `origin/main` (rebased on a6037ffb2). Files:
  - New `src/ts/process/mcp/script/`: `scriptPrelude.ts`, `scriptSandbox.ts` (`runSandbox`, `installBoundedAllocator`, `growthRefusal`, `blockClass`, request validation), `script.worker.ts`, `scriptHost.ts` (`createScriptHost`, `SCRIPT_CAPS`, `createScriptWorkerPort`), `scriptMeasure.ts` (`installScriptMeasure`, `__risuScriptMeasure.run`), and `tests/` (8 test files, `luaFixtures.ts`, `nodeScriptWorker.mjs`).
  - New `Agents/Tools/lua-worker/` harness (P1 over CDP, device row driver).
  - Glue: `src/ts/storage/store2/maintenance.ts` (one static import and one call inside the existing `if (MEASURE && session !== null)` block); `util/checkReleaseDist.mjs` (marker `__risuScriptMeasure`).
  - `Agents/stages/1447/stageA/`: the consolidated Stage A plan, the MC-329 checklist, the Gate 1 and both Gate 2 verdicts. The plan copy has its bidi character class written as `\u` escapes (Gate 1 F6); nothing else in it was changed.
- Not touched: database.svelte.ts, bootstrap.ts, bootDispatch.ts, rtb/sealed/restore files, vite.config.ts, ci.yml, locales.

## Gates

| Gate | Reviewer | Verdict | Notes |
|---|---|---|---|
| Plan | Opus designer | consolidated v4 chain into `stageA/stageA-plan.md` | C-1..C-5 conflicts and O-1 with recommendations |
| Gate 1 | fresh opus-reviewer | `[EDITORIAL]` | F1-F9 plus O-1 and C-4 conditions carried as `stageA/checklist.md` (12 items); C-1..C-5 agreed |
| Gate 2 r1 | fresh opus-reviewer | `[REJECT]` | SUBSTANTIVE: allocator read Lua's `size_t` sizes as signed i32, so a request of 2 GiB or more (one multi-operand `..`) skipped `growthRefusal`; only wasmoon's 2 GiB heap maximum stopped it. Four editorial items |
| Gate 2 r2 | fresh opus-reviewer (fix touches the memory contract, MC-3767) | `[EDITORIAL]` | finding closed; reproducer (A14(4) stub row and the 140-operand concat leg) verified red on the pre-fix file; two wording slips fixed and checked |

Reject streak: one substantive reject (Gate 2 r1); no escalation was due.

## Architectural decisions and derived rules (no maintainer question was needed; no MC entries were written)

- Section 7 stop rule taken: Vite 8.3.5 emits a worker chunk for a dead referrer (both `script.worker-*.js` and, before the stop rule, `scriptMeasure.worker-*.js` appear in a normal build with no referrer). The measurement Worker, `runWithMemory` and the `risu-measure-script-memory` marker were removed. D5 records RSS and the ending only; the Worker's linear end size and refusal counts come from the in-process A4 rows for the same fixtures (on-device equality INFERRED). Gate 1's F5 premise ("Vite drops dead worker bundles") is refuted; C1's C11(a) should match the worker by entry name `script.worker-*.js`.
- `runSandbox` validates the request before `createEngine` (O-1): shape, argument keys and types against the schema, positive safe-integer caps (a NaN cap would silently disable a bound), and a 1 MiB UTF-8 ceiling on source plus argument keys and string values, so the `_malloc` input copies fit the initial 16 MiB linear memory. Failures end `unavailable`.
- Allocator sizes are read as unsigned (`>>> 0`) before any arithmetic.
- C-4: the MEASURE entry is installed from the store2 maintenance block; D-pre passed on the Android MEASURE APK, so the `src/main.ts` fallback was not used and A12 names maintenance.ts as the only caller.
- One running Worker per host instance: C1 must hold one module-level host (scriptHost.ts module comment).

## Test results

- Targeted: `src/ts/process/mcp/script`, 8 files, 187 tests pass (T1 runs in Vitest's fork pool; hang shapes A, B, C', D end `time-cap` with one terminate).
- Repo-wide source-scan set (every `readFileSync` test file, areaParts, localeParity, fieldRegistry, StudioPresetAdvancedForm.provider) plus the script folder: 206 files, 6883 passed, 3 skipped on the rebased head.
- svelte-check (8 GB heap): 0 errors. Normal build: exit 0; `check:dist`: exit 0.
- Pre-gate stop rules (plan section 11), real sandbox: A4(a) corpus all `ok`, zero linear refusals, highest end 57.6 MiB; staircase `memory-cap` at 119.6 MiB; churn under a 36 MiB bound `memory-cap` at 25.1 MiB (unbounded peak 41.1 MiB, so 36 MiB stays). No threshold or class tuning.
- Mutants run against the real tests and restored: M54, M55, M57, M64, M65, M66, M74 killed; also M56, M60, M61, M68 killed; Gate 2 r2 killed its own M6/M7 (factory throw). Not run: the designed-only kills listed in the plan.

## PC and device rows

- P1 (PC, Chrome over CDP, production harness build, loopback-only proxy): all 8 legs PASS after a harness fix (a Worker target rejects `Fetch.enable`; the old harness swallowed that and left the Worker paused, which had made the hang legs pass vacuously). Control `4` in ~25 ms; hang shapes end `time-cap` at ~1.2 cores during the hang; glue fetched from the loopback origin; no request left it. Limitation: Worker requests are covered by page-session Fetch (observed) plus Network observation, not a Worker-session Fetch.
- Device (Note 9 phone 1, MEASURE release APK built from c98342a5, SHA-256 D041C3A37FD1E2046984044723DAB85E162C603BD82386D025E7CDC8AD675FB5, test key; the build's glue asset equals `node_modules/wasmoon/dist/glue.wasm`, 95F3F19D...):
  - D-pre PASS (`__risuScriptMeasure` present). D1 PASS (Wi-Fi and data off, `ok "4"`, ~200 ms).
  - D2 PASS: A, B, C', D each `time-cap` at ~10.00 s, renderer ~1.0 core during the hang, the page answered within 60 ms; after the kill ~0.4-0.55 core in the first ~3 s window (sample taken ~0.5 s after the end), then < 0.02 core.
  - D3 (diagnostic): the only busy thread is `DedicatedWorker`; it is gone by the next sample after the row ends (cadence ~3.3 s).
  - D4 (sensitivity): 20 kill cycles, RSS peak +86.6 MiB over baseline, all `time-cap` at ~400 ms.
  - D5(iv) PASS (`lines` x20000 ok in ~1.0 s; 1 MiB text ok in 0.27 s). D5(v) PASS (`memory-cap`; ok `survived:false:not enough memory`; churn ok `8388608` in 4.0 s, soft). Renderer survived every row.
  - D5(i)/(ii) PASS: the staircase ends `memory-cap` in ~1.2 s, so the first run's 2 s RSS sampling missed the peak; a targeted rerun sampled renderer RSS every ~180 ms (guard `ps -A -o PID,RSS,NAME | grep sandboxed`). Three `stair` and two `stair-caps` runs: peak above baseline 84.4-98.1 MiB (86468-100452 KiB) against the binding limit of control (+8.1 MiB) plus 128 MiB = 136.1 MiB; RSS back to baseline within 5 s; same renderer pid throughout. `memory-cap` came first at the real caps.
  - D9 (recorded): backgrounded during `hang:D`, the Worker kept ~1 core and the call still ended `time-cap` at 10.9 s (not late), so the conditional maintainer question (end a running script when the app goes to the background) was not asked.

## Unresolved and leftovers

- Known limitation: no glue-test leg pins that argument key bytes count toward the 1 MiB ceiling (the code counts them; Gate 2 r2 New finding 2).
- Harness: `rss.mjs` and `device-procstat.mjs` use shell forms the device guard refuses (`cat /proc/<pid>/status`, `sh -c` loops). Device runs used the guard's `ps -A -o PID,RSS,NAME | grep sandboxed`, `cat /proc/<pid>/stat` and the `proc-tasks` verb instead. Fix the two scripts when the harness is next touched.
- Foreign forward `tcp:6280` on phone 1 was seen during the device run and never used.

## Instructions for the next stage

- Stage B can run in parallel (it never depended on A). Stage C1 may start once the maintainer approves it; it needs A merged and B merged. C1 holds one module-level script host, matches the worker chunk by entry name, and keeps the production reply protocol unchanged.
- Read this file, `stageA/stageA-plan.md` (sections 4, 5 and 6 for the host contract and what the Worker can reach), `PLAN.md` and `STAGE_REPLAN_HANDOFF.md`; not this session's transcript.
