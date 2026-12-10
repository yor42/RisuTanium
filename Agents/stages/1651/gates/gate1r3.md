[EDITORIAL]

# #1651 Gate 1 round 3 (fresh opus-reviewer, dispatch 1651-g1-3), 2026-12-11

## Summary

- Plan reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1651\plan5.md`. Its SHA-256 is A8BDB2CF3019398246EC1B4DE5EB0310DAFED5FB2F560E5E57B598C19C99B158 (Get-FileHash), which matches the brief. Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1651`, HEAD b97b1948a369aaa35b13defc1074924ad8cbbca1; `git status --short` printed nothing.
- Token note: the brief lists `[ACCEPT]`. The role and the review-change skill allow only `[APPROVE]`, `[EDITORIAL]` or `[REJECT]`, so I use `[EDITORIAL]`.
- Round 2's F1 is fixed. The committed record now carries the whole conditional C1 design inline: Q1-Q7, I-N1..6, AC1-8, RT1-10, MU1-10 (plus MU3b/3c), G0-G4, C-OQ-a..d, M0, R1, M2-1, W1, OQ-5, and the advisor and round-1 dispositions. I compared it with plan3.md section by section. Nothing in the containment design was dropped or weakened, and Q4 is more complete than in v3: v3 said "unchanged from v1", while v5 states the seccomp list, `env_clear()` and the per-OS sandboxes.
- Round 2's F2 is fixed. Trigger-Lua memory is UNMEASURED. HP:76 is labelled as the app process, which I re-confirmed from the #1462 header `** MEMINFO in pid 6462 [io.github.yor42.risutanium] **`. C2 now rests on the factory lifetime, and TL-1 measures memory by renderer pid.
- Round 1's F1 is still fixed. R-a keeps Group 1 AND Group 2, and (C) is now limited to the same app-process lifetime (round 2's F5).
- Every decision-critical premise I spot-checked holds at source (table below). All 9 maintainer answers are recorded verbatim. The device and symptom answers share one row, so the table has 8 rows. All 11 staging questions are answered inside the file. No product decision is taken silently.
- Nine EDITORIAL findings, none blocking. The most useful: E1, the X1 option text is now known and lacks the relay clause, so the record can settle that question now instead of leaving it "pending"; and E2/E3, a few provenance pointers still lead only to scratch files, or to an undefined "H1".
- Streak: an `[EDITORIAL]` round neither counts nor breaks the streak, so the record stays at two consecutive substantive rejections (r1, r2). No advisor escalation is triggered.
- Rebuttals: v5 rebuts no round-2 finding ("No finding is rebutted"), and rounds 1 and 2 had none either. No rebuttal carries.

## Findings

All are EDITORIAL. Follow-up class: known-limitation, or a wording correction in the copy that becomes `Agents/stages/1651/PLAN.md`. None needs a new Gate 1 round. A correction only needs the changed lines checked against source.

### E1. EDITORIAL. Settle the X1 relay question now that the asked option text is known, and record its wording.

- The brief gives the description of the chosen option verbatim: "A new ticket under #1619: exit reasons, renderer crashes, script-call marks and a memory reading, shown in a read-only copyable view." It has no relay clause.
- By the plan's own rule (Q11 X1 item 7: "approved only if the asked OQ-3 option said so"), relaying the record's text is therefore NOT approved, and X1's session asks before sizing the view (plan5.md:313).
- v5 still says "relay wording pending" (plan5.md:17, :33) and asks the Orchestrator to confirm the text (plan5.md:313). Nothing is misrecorded, but the committed record can state the outcome now.
- The option said "under #1619", while the plan says "linked to #1619 (R-5)" (plan5.md:16, :33, :177). Round 1's F6 asked for "linked to" because R-5 is a risk bullet. The maintainer's chosen text is "under #1619". The settled-answers row should quote the description verbatim, so that `Agents/mc/1651.md` and X1's ticketing follow the asked text.

### E2. EDITORIAL. Some provenance in the committed record points only at uncommitted files, or at the wrong line.

- plan5.md:70 rests "HP:76 is the app process" on "the #1462 run record's command and header". That record lives only in `%TEMP%\risu-b715\1462\n9\run4\`; I grepped `Agents/` and no committed copy exists. The repository already shows the same distinction: `Agents/Findings-2026-12-08-dev-p1c-raw.md:210-211` polls `dumpsys meminfo io.github.yor42.risutanium` separately from `dumpsys meminfo <renderer pid>`, and reports "App (browser) process PSS 177-178 MB" against renderer PSS. Cite raw:210-211 next to the scratch provenance. The UNMEASURED conclusion stands either way.
- plan5.md:139: the idle renderer PSS figures 157,309-160,833 kB come from raw:234; raw:211 has only 160,801. v3 cited raw:211,234, and v5 dropped :234.
- plan5.md:139: "~11x the bound" compares PSS headroom with the 136.1 MiB bound. That bound comes from renderer RSS (`STAGE_A_HANDOFF.md:52`: "sampled renderer RSS"), so the two sides are not both PSS. The order of magnitude does not change. Say "RSS-derived bound".
- Labels "INHERITED FROM ADVISOR" (plan5.md:97, :298) and "INHERITED FROM SIZING" (plan5.md:298) point at scratch files. The facts themselves are stated inline, so the record is self-contained in content. For durability, relabel them by kind (RECALLED-platform for the JavaScriptSandbox, Binder and Android 12+ facts) and keep the scratch file only as provenance.

### E3. EDITORIAL. "Confirms H1" (plan5.md:184) uses a label the committed record never defines.

- In earlier versions, H1 is the page-heap OOM hypothesis that Q9 states ("supports a page-heap OOM", plan5.md:143). Name it in Q9 ("H1: page-heap OOM") or replace "H1" in M0.

### E4. EDITORIAL. OQ-F asks for free-text answers about the Fold 7, but the plan elsewhere reads that phone as yes/no only.

- `docs/workflow/live-checks.md:35`: for the Fold 7, "the maintainer answers yes/no". The plan applies that rule to X1 relaying (plan5.md:177, item 7).
- OQ-F(a) (plan5.md:308) asks for the "installed build (Settings version or date)" and "roughly how often", which are not yes/no.
- These are the maintainer's own observations asked through AskUserQuestion, so no safety rule is at stake. Still, make the sub-questions multiple choice (for example a frequency band, or build before or after a named date), or say the free text is the maintainer's to give.

### E5. EDITORIAL (carry into the rung-0 sizing). The engine's `functionTimeout` covers handler calls, but not the script's top-level chunk.

- Handlers are fetched with `luaEngine.global.get('onInput'|...|mode)` (`scriptings.ts:1370-1438`). They are called through wasmoon's function extension, which arms `functionTimeout` (`wasmoon/dist/index.js:754-755`).
- The script body runs through `engine.doString(...)` (`scriptings.ts:1330`). That path reaches `callByteCode` and then `thread.run(0)` with no options (`index.js:1207-1228`), so neither `functionTimeout` nor `options.timeout` applies to it. A top-level infinite loop in a card would still freeze the page under rung 0 as worded.
- The hook mechanism (`Thread.setTimeout`, `index.js:317-335`) can be armed on the global thread before `doString`. RECALLED-platform, not checked here: Lua 5.4 `lua_newthread` copies the creating thread's hook.
- OQ-1n's sizing ticket should name this gap, or accept it.

### E6. EDITORIAL (for TL-2's plan; the plan says TL-2 inherits I-T1..I-T5). I-T1 holds "every mode mutex", but a mode created during the release is not among them.

- `getOrCreateModeRecord` creates records synchronously on demand (`scriptings.ts:1545-1551`). A call in a new mode can run while the release is still acquiring the existing mutexes. That call keeps an engine of the old module after the release clears `luaFactory` and drops the states it holds.
- I-T2's in-mutex factory check prevents the crash. But the old module stays alive, and the next rebuild makes two Lua modules live at once: a memory regression in the very ticket meant to return memory.
- Add to I-T1: "the release re-reads the mode set after it holds every mutex, and repeats until no unheld mode exists". Or give every call a release-generation check, not only calls queued behind a held mutex. TT5 could take a new-mode arm.

### E7. EDITORIAL. G0-1 should check first that the sandbox can run WebAssembly at all.

- The A5 route stands or falls on running `glue.wasm` inside JavaScriptSandbox. RECALLED-platform, not verified here: androidx.javascriptengine gates WebAssembly and array-buffer hand-over behind feature flags (`JS_FEATURE_WASM_COMPILATION`, `JS_FEATURE_PROVIDE_CONSUME_ARRAY_BUFFER`) that depend on the WebView version.
- G0-1 (plan5.md:163) checks "missing web APIs and shims" but does not name this gate. State it as G0's first stop condition, so that G0-2..9 are not run against a sandbox without wasm, and record the WebView version with the result.

### E8. EDITORIAL. Lines meant for the dispatch would be committed by the verbatim copy.

- Two parts of plan5.md describe the scratch file, not the design:
  - line 1, "STATUS: PLAN READY, OPEN PRODUCT QUESTIONS";
  - line 315, "Artifacts: this file only (`%TEMP%\risu-b715\1651\plan5.md` ...) ... No repository write".
- Copied verbatim into `Agents/stages/1651/PLAN.md`, they become wrong (the file is then in the repository). Either allow the copy to drop those two parts, or reword them to describe the record.

### E9. EDITORIAL. TL-1's fixture import has a second route.

- plan5.md:178 makes the import depend on a per-run route ruling (`live-checks.md:47`), or the rows are NOT RUN.
- `live-checks.md:121` also allows the maintainer's own tap on the native file picker ("the session asks the maintainer to tap"). Name it as the other route, so that L1-L3 are not dropped when CDP routes are not ruled.

## Round-2 remediation check

| r2 finding | Result | Evidence |
|---|---|---|
| F1 SUBSTANTIVE (not self-contained) | FIXED | plan5.md:24 (contract), :93-135 (Q1-Q7 with full content), :196-203 (I-N1..6), :220 (AC1-8), :227-240 (RT), :250 (MU), :154-163 (G0-G4 and G0 rows), :312 (C-OQ-a..d), :184-187 (M0, R1, M2-1, W1), :311 (OQ-5), :286-292 (dispositions with content); `raw` defined at :9. Compared with plan3.md:27-81, 107-212, 315-318: same content, nothing dropped. Residual pointers: E2, E3 |
| F2 SUBSTANTIVE (app-process PSS) | FIXED | plan5.md:70 (UNMEASURED; app process; renderer separate; TL-1 by renderer pid), :76, :85, :178 ("app PSS ... never read as Lua memory"). Re-confirmed: `meminfo-after-heavy-send.txt:4` `** MEMINFO in pid 6462 [io.github.yor42.risutanium] **`; `n9-result.md:20` "`dumpsys meminfo io.github.yor42.risutanium`" |
| F3 count-hook | FIXED; scope nuance E5 | plan5.md:60, :75 |
| F4 I-T1 race, MT4 equivalent | FIXED (I-T2, TT5, MT5; MT4 replaced); further gap E6 | plan5.md:207-210, :245, :250 |
| F5 stale start mark | FIXED | plan5.md:145 (C) "same app-process lifetime (process ordinal)"; X1 marks carry it, :177 item 4 |
| F6 OQ overlap | FIXED (OQ-A/OQ-B gone, settled by the answers) | plan5.md:302-313 |
| F7 OQ-2 follow-ups; relay | FIXED (OQ-F; relay pending); the outcome can now be stated (E1) | plan5.md:308, :313 |
| F8 TL-1 import route | FIXED; second route E9 | plan5.md:178 |
| F9 post-#1464 framing | FIXED; arithmetic re-derived: 1,342 - 1,342/4.1 = 1,015 ms; (6,970 - 1,015)/6,970 = 85.4 %; 5,955/(6,970/0.479 - 1,015) = 44.0 % | plan5.md:68-69 |
| F10 citations, D9, "linked to" | FIXED | plan5.md:58 (RECALLED-platform), :76 (INFERRED, L3 tests it), :52, :139, :163 (D9), :177 |

Round-1 F1 check: still FIXED. R-a is `Group 1 [(A) OR (B)] AND Group 2 [(C) OR (D)]`, with no always-true clause, a 5 s anchor for (D), and M0 unable to fire it (plan5.md:145). The X1 fields R-a needs are present (plan5.md:177, items 1-5).

## Premises checked at source (snapshot b97b1948a, wasmoon 1.16.0)

| Premise | Result | Source / command |
|---|---|---|
| One module-level `luaFactory`, assigned only in `makeLuaFactory`, never released; `ensureLuaFactory` returns at once when set, and clears the promise in `finally` | CONFIRMED | Grep `luaFactory\b` in `scriptings.ts`: :33 declaration, :1521 only assignment, :1525 check, :257 use; :1536-1541 `finally` |
| One factory = one `LuaWasm.initialize`; `createEngine` reuses `luaWasmPromise` | CONFIRMED | `index.js:1664-1706` |
| `global.close()` on eviction; floor 8 | CONFIRMED | `scriptings.ts:177, 255, 1554-1557` |
| Lua runs on the main thread, awaited by its callers | CONFIRMED | `runScripted\(|runLuaEditTrigger\(` non-test: `triggers.ts:1765`, `scripts.ts:442`, `index.svelte.ts:2946,2953`, `scriptings.ts:1975,2014` |
| `runScripted` awaits `ensureLuaFactory` before the mode mutex (basis of I-T2) | CONFIRMED | `scriptings.ts:219-224` |
| No caps configured; wasmoon has a count hook, `options.timeout`, `functionTimeout` and `setMemoryMax` | CONFIRMED (scope nuance E5) | `scriptings.ts:257`; `index.js:82, 144-180, 317-335, 516-530, 754-755, 1187-1191, 1207-1228` |
| C1 contract: `ScriptHost.run(req, signal)`, `SCRIPT_CAPS` 10 s / 32 MiB / 128 MiB / 64 KiB, seven end classes, FIFO with a queued call's time from its own spawn, one `terminate()` per call, null port `unavailable`, 1 MiB input `unavailable`, sticky 128 MiB refusal; only five fields posted | CONFIRMED | `scriptHost.ts:7-21, 31-36, 45-47, 138-182` (`finish` is guarded by `ended`, `port?.terminate()` at :149; post at :172-178 carries `type, source, args, schema, caps`) |
| `SCRIPT_CAPS` is imported by the UI | CONFIRMED | Grep: `ScriptApprovalDialog.svelte`, `WorkspaceScripts.svelte` |
| `growthRefusal` formula | CONFIRMED | `scriptSandbox.ts:112-121` |
| Consent order: `scriptHash`, `lookupScriptApproval`, synchronous `unchanged()` under "Nothing is awaited ...", then `scriptHostOnce().run`; single creation point `host ??= createScriptHost()`; args limit 64 KiB | CONFIRMED | `scriptTool.ts:21, 27-29, 140-141, 144-145, 154` |
| Desktop keys plain (`VaultPlatform` `none` = everything but Android) | CONFIRMED | `keyVaultStore.svelte.ts:21-22`, `keyAccess.ts:37` |
| Stage A: page within 60 ms; ~1.0 core; run-on 0.4-0.55 core ~3 s; DedicatedWorker; +84.4-98.1 MiB vs 136.1 MiB; back within 5 s; same pid; D1 ~200 ms; D9 10.9 s; 16 MiB initial linear; 57.6 MiB A4(a) end | CONFIRMED (the bound is RSS-based, E2) | `STAGE_A_HANDOFF.md:30, 40, 47-53` |
| HP:76 229/225/199 MB is the app process | CONFIRMED (F2 fixed); provenance only in scratch (E2) | `%TEMP%\risu-b715\1462\n9\run4\meminfo-after-heavy-send.txt:4`, `n9-result.md:20-22` |
| Renderer loss record: `didCrash=true`, ~1.65 GB plateau ~23 s, heap limit 1.53 GB, cause UNCERTAIN | CONFIRMED | raw:209, 211, 222, 229; idle figures at raw:234 (E2) |
| 45.4 %, 2,190/2,543 ms, 4 copies, method of the #1462 import ruling | CONFIRMED | `heavy-profile.md:8, 10, 12, 16, 110, 123` |
| PC 47.9 %, 83 %, `editOutput` 74 % over 3,956 calls, handler 1,342 ms, `engine:create` 17 ms, `editDisplay` 26-33 % | CONFIRMED | `lua-api-cost.md:12, 37, 41, 45, 47, 61` |
| #1464 8.1x / 4.1x; Note 9 row not run; pairs() order | CONFIRMED | `stages/1464/STAGE_HANDOFF.md:35, 44, 47` |
| Spike: 487 ms then 248-345 ms; ≤ ~1.5 core-s | CONFIRMED | `lua-worker-kill-spike.md:114, 122` |
| `invoke` 16 B median 10.0 ms (p95 17.9), 1 MiB 192.4 ms | CONFIRMED at :15 | `async-measurements.md:15` |
| Note 9 `crossOriginIsolated=false`, SAB undefined, 8 cores | CONFIRMED | `m1-note9-mainthread-timings.md:17` |
| RendererLoss: `didCrash` null maps to false; EXIT paths; `commit()`; `exitProcess` in `finally`; `didCrash` only logged | CONFIRMED | `RendererLoss.kt:51, 73-77, 85-88, 138, 143-145`; `MainActivity.kt:410-411, 435` |
| R-5 is a risk bullet | CONFIRMED | `Agents/stages/1619/PLAN.md:163` |
| MC-9730..9737 texts (10 s; 32 + 128 MiB, catchable; page Worker, never a server process; re-check every call; 24 KiB, out of `.bin`; ask every call, audit unchanged; replaceable host, app-process thread rejected) | CONFIRMED; the plan's proposed amendments (plan5.md:148) match what MC-9732/9730/9731/9737 would need | `Agents/mc/1447-replan.md:1-31` |
| Fold 7 observation only, yes/no; picker route per run; leases are session procedure | CONFIRMED | `live-checks.md:35, 47, 117-121` |

Not re-executed (inherited, confirmed by round 2 at the same HEAD): the 59/39 `declareAPI` partition and the absence of COOP/COEP. RECALLED-platform claims (wasm memory only grows; JavaScriptSandbox, Binder and Android 12+ facts; hook inheritance in E5; the feature flags in E7) were not verified here and stay labelled as such.

## Maintainer answers (brief, verbatim) against plan5.md:28-37

| Answer in the brief | Plan | Result |
|---|---|---|
| crash device "Fold 7, release MVP"; symptom "freeze, and/or Crash to home." | row 1 | verbatim |
| OQ-1 free text | row 2 | verbatim; consequence (each candidate judged on benefit) follows |
| X1 "Open X1 ticket (Recommended)" | row 4 | verbatim label; description not recorded and relay left pending (E1) |
| home "Phone's home screen" | row 3 | verbatim |
| Fold 7 build "When X1 ships (Recommended)" | row 5 | verbatim |
| trigger-Lua "Separate tickets (Recommended)" (TL-1, TL-2, TL-3 conditional on TL-1) | row 6, Q10 Path 2 | verbatim. TL-3 condition matches. Placing TL-2 after TL-1's result is the plan's sequencing, flagged for confirmation (plan5.md:313); not a product decision |
| isolation "Yes, spike first" | row 7, Summary, Q9 R-b | verbatim; G1 needs a new decision |
| lease "Yes, in TL-1 (Recommended)" | row 8 | verbatim. G0's Note 9 use is ordinary PR-session leasing (`live-checks.md:119`), so it needs no separate approval |

Count: 9 of 9 recorded, 8 table rows. No misrecord found. E1 is a refinement.

## Staging-question coverage

| Question | Where | Result |
|---|---|---|
| Process model, Android vs desktop | Q1 (A5, A1, A2, A3, D1/D2) | answered |
| IPC cost | Q2 | answered (estimate; not decision-driving) |
| Memory and kill from outside, same limits and end classes | Q3, I-N4, I-N6, end-class line | answered |
| No key or consent reach | Q4, I-N3, AC5, RT5 | answered |
| Consent and audit unchanged | Q5 (order verified at source), AC7 | answered |
| Second-build burden | Q6, RT1, RT8 | answered |
| Web and Node keep the Worker | Requirements, Q7, I-N5 | answered |
| Note 9 gain using D1-D5, D9 | A table, Q8, G0-9 | answered (D3 is diagnostic, used in A) |
| Go/no-go with deciding numbers | D table, Q9 | answered |
| Staged tickets | Q10 (G0-G4, TL-1..6) | answered |
| Measurement tickets runnable under live-checks | Q11 (X1, TL-1, TL-3, M0, R1, W1), G0 rows | answered; E9 adds a route |

Count: 11 of 11, all inside the file. COMPLETE.

## Containment (conditional C1 against today's Worker)

- The binding contract (plan5.md:24) and I-N1..I-N6 restate today's `scriptHost.ts` contract exactly (checked above).
- The native design keeps these decisions page-side:
  - the JS timer decides `time-cap`;
  - one idempotent cancel per call;
  - token single flight;
  - the 128 MiB refusal stays catchable and latched (RT3b(2), MU3c);
  - an OS or RSS death ends `unavailable` through a binder death notice, else `time-cap`;
  - validation and the 1 MiB ceiling stay page-side (RT10);
  - only five fields cross the port.
- Consent and audit are untouched. X1's mark adds no await between `unchanged()` and `run`.
- C-OQ-a's recommended (b), fallback at selection, returns to the contained Worker under the same caps. It loses only the extra isolation, and the plan names that caveat.
- I found no weakening of MC-9730/9731/9733/9735, and no silent product decision.

## Open questions (plan5.md:302-313)

- Each question lists its recommended option first (the header states the convention):
  - OQ-1n(a) decide after TL-1;
  - OQ-G(a) next stage of #1651;
  - OQ-F(a) ask now;
  - OQ-5(a) none now;
  - C-OQ-a(b) and the first options of C-OQ-b, -c and -d.
- OQ-D and OQ-E are deferred to the owning sessions, and their first options are coherent with the settled answers.
- The questions are distinct, with no overlap left from round 2's F6.
- Closing #1651 by hand is marked as always asked (AC0b).
- Defects: E4 (free-text Fold 7 items) and E1 (relay can be settled).

## Benefit judgement (failure scenarios in the brief)

- Unsupported expensive build steered: no. C1 is "no build on performance or memory"; G1 waits for the maintainer after G0, and C4 is not proposed. TL-4..6 depend on TL-3 and on the maintainer.
- Real benefit dismissed on wrong premises: no. The F2 premise is withdrawn, and the trigger-Lua memory question goes to TL-1 by renderer pid. C1's renderer relief is stated as measured (+84.4-98.1 MiB for ≤10 s), set against an UNMEASURED device-memory cost that G0-3 measures.
- Containment weakened: no (above).
- Silent product decisions: none found. Caps, globals reset, G0 placement, the Fold 7 follow-ups, TL-3 and the C-OQs are all open questions.
- Maintainer answers misrecorded: no (E1 is a refinement).
- Committed record not self-contained: fixed in substance. E2, E3 and E8 are residual pointers and trailers.

## Simpler path (advisory, MC-777)

- C1: the complexity is structural (a second process, and on A1 a second engine). The simpler path, declining a build, is what the plan recommends. The maintainer chose a scratch spike (G0), which costs no repository change. None found beyond that.
- Trigger Lua: the cheapest levers stay on the main thread and add no subsystem: release after idle (C2) and wasmoon's existing count hook (rung 0, with E5's top-level-chunk gap). The Worker offload stays behind TL-1's measurement, and its blocker (39 synchronous APIs, no SharedArrayBuffer) is structural. None found beyond the plan's ladder.

## Evidence and artifacts

- Commands (read-only):
  - Get-FileHash on plan5.md; Get-ChildItem of the 1651 scratch folder;
  - `git rev-parse HEAD`, `git status --short` and `git log -1 origin/main` in the worktree;
  - the wasmoon `package.json` head;
  - PowerShell line reads of `wasmoon/dist/index.js` (:80-84, 143-181, 315-336, 514-532, 752-757, 1183-1191, 1661-1706) and a Select-String for `doString|callByteCode|thread.run|functionTimeout`;
  - line reads of raw (:200-232, plus a Select-String for the idle figures), heavy-profile, lua-api-cost, 1464 handoff, kill spike, async-measurements, m1-note9, RendererLoss.kt, MainActivity.kt, live-checks.md and 1619 PLAN.md;
  - a Select-String of the #1462 `n9-result.md` and `meminfo-after-heavy-send.txt`.
- Read: `scriptHost.ts` (whole), `scriptTool.ts:1-165`, `scriptings.ts:170-264, 1498-1562`, `scriptSandbox.ts:100-124`, `STAGE_A_HANDOFF.md:26-55`, `keyVaultStore.svelte.ts:12-26`, `keyAccess.ts:30-42`, `Agents/mc/1447-replan.md`, `live-checks.md:117-122`, gate1r2.md, plan3.md:27-81, and a Grep of plan3.md and advisor1.md.
- Grep: `luaFactory` and related names in `scriptings.ts`; `runScripted\(|runLuaEditTrigger\(` (non-test); `doString\(|global\.get\(` in `scriptings.ts`; `SCRIPT_CAPS` users; `6462|meminfo-after-heavy|dumpsys meminfo io.github` in `Agents/` (19 files, none the #1462 record); scratch and label references in plan5.md; `lease` and `emulator` in docs/workflow.
- Execution versus reasoning: the counts, line contents, hash and process identity are command results. E5 (call paths) is traced from source. E6 (a new mode during the release) and the F9 arithmetic are reasoning from the cited source. E7 and the hook inheritance in E5 are RECALLED-platform and were not verified.
- No test, device or PC run. No LSP; no repository, git or index write; no read of secrets, keystores, key.txt or Plugin Export.
- Artifacts: this file only (`C:\Users\yor42\AppData\Local\Temp\risu-b715\1651\gate1r3.md`).
