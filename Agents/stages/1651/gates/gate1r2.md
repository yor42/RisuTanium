[REJECT]

# #1651 Gate 1 round 2 (fresh opus-reviewer, dispatch 1651-g1-2), 2026-12-11

## Summary

- Plan reviewed: `C:\Users\yor42\AppData\Local\Temp\risu-b715\1651\plan4.md`, SHA-256 BAF154E7EBAB1E3373F1E1DF5C1A0218B2908870D064D0220C4278527A74DE78 (Get-FileHash; it matches the brief). Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\1651`, HEAD b97b1948a369aaa35b13defc1074924ad8cbbca1, `git status --short` empty.
- Round 1's F1 is fixed. R-a has explicit grouping (Group 1 AND Group 2), the always-true clause is gone, (D) has a 5 s anchor, X1 now carries the call marks, heap readings and MemoryInfo that R-a reads, and the M0 sentence matches. One narrow stale-mark ambiguity remains (F5, EDITORIAL).
- The plan reads the maintainer's OQ-1 answer reasonably: it judges each candidate on performance and memory benefit. The trigger-Lua source premises hold at source: the factory is never released, Lua runs on the main thread with no cap, 59 declarations give 39 synchronous card-visible APIs, the Note 9 has no SharedArrayBuffer, and wasmoon has one module per factory. The tool-script table matches the Stage A numbers. The plan leaves scope with the maintainer: trigger-Lua tickets versus a #1651 amendment is OQ-B, with "separate" recommended.
- Two SUBSTANTIVE defects, both small to fix:
  - F1. The deliverable is not self-contained. v4 becomes `Agents/stages/1651/PLAN.md` and replaces v3. But it carries the conditional native-host design only "by reference" to `%TEMP%` scratch files that no PR commits: Q1-Q7, I-N1 to I-N6, AC1-AC8, RT1-RT10, MU1-MU10, G0-G4, C-OQ-a to C-OQ-d, M0, R1, W1, OQ-5 and the advisor dispositions. That design is the containment and key-isolation contract under review, so AC0 cannot pass as specified.
  - F2. The plan bounds trigger Lua's resident memory with a PSS reading from the wrong process. The 229/225/199 MB values are `dumpsys meminfo` of the app process, not the WebView renderer that holds the wasm memory. That gives the maintainer a false "at most a few MiB" memory premise, on the exact question the maintainer asked.
- Eight EDITORIAL findings. Rejection streak: this is the second consecutive substantive [REJECT] (r1, r2). The mechanism (a benefit-based judgement per candidate) is sound. Both substantive defects are packaging and premise errors, not a mechanism failure, so I see no reason to change the mechanism. A third substantive rejection would require advisor escalation before a fourth revision.
- Round-1 rebuttals: none were made (v4: "No finding is rebutted"), so none carries.

## Findings

### F1. SUBSTANTIVE (fix-in-this-PR). The design record that will be committed leaves out the containment design it claims to carry.

- Observed: plan4.md:7 says "The conditional native-host design, R-a and the Gate 1 r1 dispositions are kept from v3 by reference". plan4.md:99-107 gives Q1-Q7 as one-line summaries reading "Unchanged from v3". Also by reference only:
  - plan4.md:184: I-N1 to I-N6;
  - plan4.md:205: AC1-AC8;
  - plan4.md:218: RT1-RT10 and DR;
  - plan4.md:227: MU1-MU10;
  - plan4.md:128-134: G0-G4;
  - plan4.md:316: C-OQ-a to C-OQ-d;
  - plan4.md:171: M0, R1, M2-1 and W1;
  - plan4.md:315: OQ-5;
  - plan4.md:258: advisor F1-F16.
- Expected files (plan4.md:179) commits "this plan as `Agents/stages/1651/PLAN.md`" plus `Agents/mc/1651.md`, and nothing else. plan3.md, plan1.md, gate1r1.md, advisor1.md and sizing.md stay in `%TEMP%\risu-b715\1651\`, and v4 cites them as `g1:`, `adv:`, `plan1.md:44`, `sizing.md:56` and `raw:`.
- Consequence: the merged record would leave out the Q3 kill and memory design, the I-N3 five-field boundary, the Q4 isolatedProcess/exported=false requirement, the I-N6 fixed-region latch (round-1 F8) and the RT/MU rows. Those carry the brief's contracts: MC-9730 10 s, MC-9731 32 + 128 MiB, the same end classes, one kill per call, no key or consent reach. The repository and PRs are the durable memory (AGENTS.md "Tickets and PRs"). A reopen under R-a, R-b or R-c would find only "unchanged from v3". AC0 (plan4.md:196-203: "the eleven answers", "every advisor and Gate 1 r1 disposition") cannot be met by the file as specified.
- Smallest correction: either (a) inline the v3 sections in PLAN.md (the containment sections are about 15 KB), or (b) add plan3.md and the cited gate, advisor and sizing files to Expected files under `Agents/stages/1651/` (the precedent is `Agents/stages/1619/gates/`), and rewrite every `%TEMP%` citation to a repository path. Define the `raw:` abbreviation either way (`Agents/Findings-2026-12-08-dev-p1c-raw.md`).

### F2. SUBSTANTIVE (fix-in-this-PR). The memory premise for trigger Lua uses the app process, not the renderer.

- Plan text (plan4.md:56): "Note 9 PSS after the send rows was 229 MB heavy against 225 MB light and 199 MB for an empty profile ... On this fixture trigger Lua therefore costs at most a few MiB of resident memory".
- Source of those numbers: `%TEMP%\risu-b715\1462\n9\run4\n9-result.md:20-22` reads "`dumpsys meminfo io.github.yor42.risutanium`, TOTAL PSS". `meminfo-after-heavy-send.txt` (same folder) has the header `** MEMINFO in pid 6462 [io.github.yor42.risutanium] **`, with Java 27,988 KB, Native 38,188 KB and Graphics 60,750 KB. That is the app (browser-side) process. The wasm linear memory lives in the WebView renderer, a separate sandboxed process: the plan's own table (a) and Stage A both measure the renderer by pid, through `ps ... | grep sandboxed` (`STAGE_A_HANDOFF.md:52`). `Findings-2026-12-07-lua-worker-kill-spike.md:109,115` records this exact trap: a package-name filter "never saw the ballast at all", and "The Worker does not live in that process". The light row also ran after a fresh launch (n9-result.md:22,31), so its process never held the heavy row's Lua memory, and the comparison would not isolate Lua even in the right process.
- Consequence: the design record tells the maintainer that trigger Lua costs "at most a few MiB" on the heavy fixture. The repository has no renderer measurement for this. This is the brief's failure scenario: a memory benefit dismissed on a wrong premise. C2's recommendation stands (GO-after-measurement), and TL-1 already names the right instrument (`dumpsys meminfo <renderer pid>`, plan4.md:161). But the soft framing at plan4.md:96 ("If L3 returns only a few MiB, C2 is a tidy-up") is anchored by this false bound.
- Smallest correction: replace the sentence with: "That PSS is the app process (`dumpsys meminfo <package>`); the renderer, which holds trigger Lua's wasm memory, was not measured in #1462. Trigger Lua's resident cost is UNMEASURED; TL-1 L0-L2 measure it by renderer pid." Optionally note that the heavy-profile Findings label "Note 9 PSS" is the app process.

### F3. EDITORIAL (fix in the same revision). The ladder omits wasmoon's main-thread timeout hook, and it credits the Worker alone with killable hangs.

- plan4.md:48 says that a trigger infinite loop "holds the main thread with no way to kill it", and plan4.md:68 lists "Hangs can be killed" as a Worker gain. The resolved wasmoon 1.16.0 already has an instruction-count hook timeout:
  - `LuaThread.setTimeout`, which installs `lua_sethook(..., LuaEventMasks.Count, INSTRUCTION_HOOK_COUNT)` and pushes `LuaTimeoutError` (`node_modules/wasmoon/dist/index.js:317-333`);
  - the per-call `options.timeout` in the run path (:145-178);
  - the engine option `functionTimeout` (:1187, :754-755).
- This cooperatively interrupts pure-Lua loops on the main thread, with no Worker. It does not cover a long synchronous JS callback, and it adds per-instruction-batch overhead. The #1447 spike also names a "count-hook early error" (`Findings-2026-12-07-lua-worker-kill-spike.md:125`).
- Why it matters: "freeze" is one of the maintainer's two symptoms. A cheap guard against the freeze class is relevant, and listing it keeps the case for the expensive TL-4 to the main-thread-time benefit only.
- Correction: add it as a lever (a rung 0, or under OQ-5). It is card-visible: a long legitimate trigger would now error (MC-175), so whether to adopt it and the limit are a maintainer question. Or reject it with reasons. Reword ":48" to "no cap is configured today".

### F4. EDITORIAL (for TL-2's own plan; recorded here so it is not carried as settled). I-T1 as written does not prevent a release racing a call, and MT4 cannot be killed.

- Race: `runScripted` awaits `ensureLuaFactory()` before it takes the mode mutex (`scriptings.ts:219-224`). `ensureLuaFactory` returns at once when `luaFactory` is set (:1525). A call that passes that check, then waits on a mode mutex held by the release, would find `luaFactory` undefined at `luaFactory.createEngine` (:257), because the release dropped every state, so `code !== state.code`. Taking every mode mutex (I-T1) is therefore not enough. TL-2 needs, for example, a factory check or rebuild inside the mutex, or a release generation that the release re-checks after it holds every mutex. TT2 (plan4.md:220) covers only an in-flight async handler.
- MT4 (plan4.md:232) is an equivalent mutant on today's code: `ensureLuaFactory` always sets `luaFactoryPromise = null` in `finally` (:1536-1541), so at idle there is no promise left to reset. The mutant that matters is "the release leaves `luaFactory` set", and TT1 already catches it.

### F5. EDITORIAL. R-a (C) can be met by a stale start mark from an earlier process.

- plan4.md:118 (C) reads "an X1 call-start mark without an end mark before the loss". X1 keeps its marks in a durable ring (plan4.md:152), and every renderer loss ends the process. A start mark left open by an earlier loss or kill would therefore still satisfy (C) at every later loss that meets Group 1.
- Correction: "(C) the latest call mark before the loss, in the same app process lifetime (or ordinal), is a start mark". R-a only re-asks the maintainer, so this does not block.

### F6. EDITORIAL. The open questions overlap.

- OQ-A(a) (plan4.md:303) includes "trigger-Lua work in new tickets", which pre-answers OQ-B. If the maintainer picks OQ-A(a) and OQ-B(b), the answers contradict each other. Remove that clause from OQ-A(a), or ask OQ-B first and make OQ-A(a)'s text depend on it.
- plan4.md:136 reads "scope per OQ-A"; it should read OQ-B.

### F7. EDITORIAL. Dispositions of maintainer answers.

- OQ-2 in v3 had five zero-cost follow-ups (plan3.md:294-299): installed build, meaning of "home", what was open (including "a card with Lua triggers"), frequency, and freeze recovery. v4 marks OQ-2 SETTLED on "home" alone and records the installed build as UNKNOWN. The other three items have no disposition. "Was a Lua-trigger card open" bears directly on the trigger-Lua freeze class. Carry them as observation questions, or record that they were dropped.
- X1 relay approval (plan4.md:155, :253): v3's OQ-3(a) text bundled approval of the relay (plan3.md:301). The brief relays the answer only as "Open X1 ticket (Recommended)". If the option text actually asked did not include the relay clause, then "relaying the record's text is approved" is a product decision the maintainer has not taken (`live-checks.md:35`). The Orchestrator should confirm the asked text, and `Agents/mc/1651.md` should quote it.

### F8. EDITORIAL. TL-1 is runnable only with a per-run maintainer route ruling for the fixture import.

- TL-1 (plan4.md:160) imports `heavy1462` "through the app's own `.bin` import". On the Note 9 that needs the system picker. Per `docs/workflow/live-checks.md:47`, "the CDP file-chooser intercept and an in-page `File` over CDP were each ruled per run, not standing policy. Rows do not promise those legs". #1462 needed exactly that ruling (`Findings-2026-12-07-heavy-profile.md:123`). State that TL-1's session asks for the route ruling, and that without it the rows are NOT RUN.

### F9. EDITORIAL. The post-#1464 framing understates what remains.

- #1464 step 2 sped up the readers and `onInput`+`onOutput`+`onStart` (4.1x, `stages/1464/STAGE_HANDOFF.md:44`). Before the change those three handlers took 1,342 ms of 6,970 ms of PC Lua per send, while `editOutput` took 5,141 ms (74 %) and is untouched (`Findings-2026-12-07-lua-api-cost.md:37,45`).
- Arithmetic (INFERRED, PC):
  - the Lua saving is about 1,015 ms (1,342 - 1,342/4.1);
  - Lua time stays about 85 % of its earlier total;
  - Lua's share of busy time falls only from 47.9 % to about 44 %.
- The chat-open `editDisplay` share (26-33 %) is also untouched. P5 ("the case for C3 may have shrunk") holds only for the pre-append window. The streaming and chat-open share probably remains.
- In the other direction, the fixture runs its script 4 times (`heavy-profile.md:16,110`), so a one-script card may pay about a quarter of that. State both, so the maintainer reads L1 against the right expectation.

### F10. EDITORIAL. Citation and coverage precision.

- plan4.md:47 cites "same rule as `scriptSandbox.ts:112-121`" for "wasm memory never shrinks". `growthRefusal` (:106-121) states no such rule. Label it RECALLED-platform (WebAssembly memory only grows). The claim itself is right.
- plan4.md:62 ("the wasm memory becomes garbage") assumes that no global keeps the emscripten module alive. Mark it INFERRED. L3's PSS delta tests it.
- Q8 (plan4.md:109-112) covers D1, D2, D4 and D5, but not D9 (the Worker kept about 1 core when the app was backgrounded and still ended at 10.9 s, `STAGE_A_HANDOFF.md:53`). D9 is relevant to how a separate process behaves under background scheduling. Carry v3's D9 reading inline (see F1).
- plan4.md:148 reads "under #1619 (R-5)". Round-1 F6 asked for "linked to #1619 (R-5)", because R-5 is a risk bullet, not a ticket.

## Round-1 F1 remediation check

| Item | Result | Evidence |
|---|---|---|
| R-a grouping | FIXED: explicit `Group 1 [(A) OR (B)] AND Group 2 [(C) OR (D)]` | plan4.md:118 |
| Always-true clause | FIXED: the "within 136 MiB of the loss point" clause is gone; (A) is anchored to the heap at the latest call mark; (D) has a 5 s anchor | plan4.md:118 |
| X1 fields | FIXED: call marks at start and end, every end class (field 4); heap and limit per mark (5); MemoryInfo at loss (3); exit reasons (1); durable RendererLoss (2) | plan4.md:149-153 |
| M0 consistency | FIXED: M0 runs no tool-script call, so Group 2 is false; matches plan3.md:101,133 | plan4.md:121 |
| Residual | the stale open start mark (F5, EDITORIAL) | plan4.md:118,152 |

## Premises checked at source (snapshot b97b1948a)

| Premise | Result | Source / command |
|---|---|---|
| One module-level `luaFactory`, assigned only at :1521, never released | CONFIRMED | Grep `luaFactory\b` in worktree `src`: declaration at :33, assignment only at :1521, checked at :1525, used at :257; `ensureLuaFactory` at :1524-1542 |
| One factory = one `LuaWasm.initialize`; every engine on the same module | CONFIRMED | `node_modules/wasmoon/dist/index.js:1663-1705` (version 1.16.0 at :1661 and in package.json) |
| Main thread; callers await | CONFIRMED | `triggers.ts:1765`, `scripts.ts:442`, `index.svelte.ts:2946,2953`, `scriptings.ts:1975,2014`; Grep `runScripted\(|runLuaEditTrigger\(` (non-test) |
| No caps configured | CONFIRMED for configuration (`createEngine({injectObjects: true, enableProxy: false})` at :257; Grep `functionTimeout|LuaTimeoutError` in `src`: 0 matches); "no way to kill it" is too strong (F3) | as cited; `wasmoon/dist/index.js:145-178,317-333,754-755,1187` |
| Cache floor 8 and `global.close()` on eviction | CONFIRMED | `scriptings.ts:177,1554-1599` |
| 59 declarations: 11 `async`, 4 promise-returning, 5 hidden, 39 synchronous card-visible | CONFIRMED (59 lines; I counted the same partition by hand: async = getTokens, similarity, request, generateImage, getCharacterImageMain, getPersonaImageMain, hash, LLMMain, simpleLLM, loadLoreBooksMain, axLLMMain; promise = alertInput, alertSelect, alertConfirm, sleep; hidden = `__risuMeasureNow`, `__risuMeasureNote`, `__risuChatRowsAt/Recent/Full`). COMPLETE for that pattern only; other `global.set` forms were not searched, as the plan says | Grep `declareAPI\(\s*'[A-Za-z_]+'\s*,\s*(async)?` in scriptings.ts: 59 matches; Read :296-331, :464-483 |
| Note 9 `crossOriginIsolated=false`, no SAB | CONFIRMED (WebView 156, 2026-10-30) | `Agents/Reports/689-s3a-data/m1-note9-mainthread-timings.md:6,17` |
| No COOP/COEP/SAB in app source | CONFIRMED: no header set; the only non-test `src` hit is `savePassMeter.ts`, which records `crossOriginIsolated` | Grep outside node_modules |
| Wasm memory never shrinks | TRUE (platform), but the citation is wrong (F10) | `scriptSandbox.ts:106-121` |
| Stage A: page answered within 60 ms; DedicatedWorker; +84.4-98.1 MiB; 136.1 MiB; back within 5 s; same pid; D1 ~200 ms | CONFIRMED | `STAGE_A_HANDOFF.md:47-52` |
| Engine ready 487 ms, then 248-345 ms; ≤ ~1.5 core-seconds run-on | CONFIRMED | `lua-worker-kill-spike.md:114,122` |
| 45.4 %; 2,190/2,543 ms; 24,077/10,177 ms; PC 50.9 % | CONFIRMED | `heavy-profile.md:8,12,70-73` |
| 47.9 %; 83 %; `editOutput` 74 %, 3,956 calls; `editDisplay` 26-33 %; `engine:create` 17 ms over 6 | CONFIRMED | `lua-api-cost.md:12,37,41,45,47,61` |
| 8.1x readers, 4.1x handlers; Note 9 row owed | CONFIRMED | `stages/1464/STAGE_HANDOFF.md:44,47` |
| Note 9 PSS 229/225/199 MB bounds trigger Lua | REFUTED: it is the app process (F2) | `%TEMP%\risu-b715\1462\n9\run4\n9-result.md:20-22,31`; `meminfo-after-heavy-send.txt` header |
| MC-9720 text | CONFIRMED ("Rust twins of hot paths ... are not adopted") | `Agents/mc/1619.md:1-5` |
| MC-9730/9732/9733 | CONFIRMED | `Agents/mc/1447-replan.md:1-15` |

## Benefit recommendation per candidate (check 3)

- C1: "No build on performance or memory" follows from the measured numbers. The main thread is already free. Renderer relief is transient, at most 10 s per approved call. Device memory grows by a process baseline (INFERRED, the baseline UNMEASURED and labelled so). Fault isolation goes to R-b and OQ-A(b). It is a recommendation, and OQ-A asks the maintainer.
- C2: GO-after-measurement is supported by the factory lifetime at source. Its framing leans on the false bound (F2).
- C3: the scoped spike, gated on L1, follows from the 39 synchronous APIs and the missing SAB. The "case may have shrunk" framing needs F9's arithmetic. The kill gain is not unique (F3).
- C4: the rejection follows from MC-9720, from per-callback IPC (about 10 ms per invoke, `Findings-2026-11-28-async-measurements.md:14`, against 1.3 ms per `editOutput` call, 3,956 calls), from parity and from `injectObjects`. The maintainer can revisit MC-9720, and the table shows the reasons.
- C5: the maintainer chose it.
- No scope is decided silently. Trigger-Lua placement is OQ-B, recommended (a) separate (but see F6). OQ-D and OQ-E are deferred to the owning sessions.

## Required-question coverage (check 4)

| Question | In v4 | Note |
|---|---|---|
| Process model | by reference (Q1) | F1 |
| IPC cost | by reference (Q2), numbers restated | F1 for durability |
| Memory and kill from outside | by reference (Q3) | F1: this is the contract under review |
| No key or consent reach | by reference (Q4) | F1 |
| Consent and audit unchanged | by reference (Q5), with the `scriptTool.ts:135-154` order (verified in round 1) | F1 |
| Second-build burden | by reference (Q6) | F1 |
| Web and Node keep the Worker | by reference (Q7) plus the binding constraint (plan4.md:20) | ok |
| Note 9 gain (D1-D5, D9) | Q8 updated; D9 missing | F10 |
| Go/no-go with deciding numbers | yes, per candidate | F2, F9 |
| Staged tickets | G0-G4 (by reference), TL-1 to TL-6 | F1, F4 |
| Measurement tickets runnable under live-checks | X1, TL-1, TL-3, M0, W1 | F8 |

Count: 11 of 11 addressed. 6 exist only by reference to a scratch file (F1). 1 is partial (Q8 omits D9).

## Containment (conditional C1, against the Worker)

- The text v4 states (plan4.md:20, :101-107) keeps `ScriptHost.run(req, signal)`, `SCRIPT_CAPS`, the seven end classes, single flight, one `terminate()` per call, the null port ending `unavailable`, page-side consent with no await before `host.run`, and X1's mark that adds no await (plan4.md:152). I found nothing in v4 that weakens containment compared with round 1's accepted v2/v3 design. The risk is omission from the committed record (F1), not weakening.

## Open questions (check 5)

- OQ-A, OQ-B and OQ-C each give the recommended option first. OQ-D and OQ-E are routed to the later sessions. Closing by hand is marked as asked (AC0b). Defects: the OQ-A/OQ-B overlap (F6) and the undisposed OQ-2 items (F7).

## Simpler path (advisory, MC-777)

- C1: the complexity comes from structure (a second process plus a second engine). Declining it is the simpler path. None found beyond that.
- Trigger Lua: the cheapest levers act on the main thread and need no new subsystem: release after idle (C2) and wasmoon's existing count-hook timeout (F3; card-visible, a maintainer question). A Worker offload is the bounded rewrite (TL-4) and should come only after both are weighed.
- The document itself: F1 comes from the by-reference chain (v4 to v3 to v1). A single self-contained PLAN.md removes that defect class.

## Evidence and artifacts

- Commands (all read-only):
  - Get-FileHash on plan4.md; Get-ChildItem of the 1651 scratch folder;
  - `git rev-parse HEAD` and `git status --short` in the worktree;
  - reads of the wasmoon version and `dist/index.js` lines 1656-1712, and a Select-String for timeout and hook names in it;
  - a Select-String of `%TEMP%\risu-b715\1462\n9\run4\n9-result.md`, and the head of `meminfo-after-heavy-send.txt`.
- Grep and Read as cited above. No test, device or PC run; no LSP; no repository write; no git or index write; no secret, keystore or Plugin Export read.
- Execution compared with reasoning: the counts and process identity are command results. The race in F4 and the arithmetic in F9 are reasoning from cited source and numbers.
- Artifacts: this file only.
