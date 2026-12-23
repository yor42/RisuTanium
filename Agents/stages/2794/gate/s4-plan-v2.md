STATUS: PLAN READY

# RapidCBS S4 (#2814) plan v2: display engine, tiers, backstop, cache, breaker, differentials

## Summary
- Revision of v1 (`%TEMP%/risu-b715/rcbs4/s4-plan-v1.md`) after Gate 1 r1 (`gate1-r1.md`, [REJECT], one substantive finding F1). Scope is DESIGN.md (Agents/stages/2794/DESIGN.md, v8) S4, display group only. Base: worktree rcbs4 at 88eba0c0d. The plan works by reference to DESIGN and v1 and does not restate them; every section below is complete for v2.
- Mechanism (unchanged from v1): once the loader is `ready`, `engine.ts` installs the S1 hook. Every hooked dispatch calls `sync(DBState.db)` first, and leaving `ready` uninstalls it. While the setting is not effective, the engine chunk is never imported and `dispatchParse` takes its `!hook` branch byte for byte.
- v2 changes:
  - F1: new never-cached `RefusalKind` `'no-chat'`, with test T15-nc and mutant M-S4k.
  - F2: the cache key carries the `rmVar`/`runVar` bits.
  - F3: the marker is computed once per script pass, with no spread.
  - F4: the context wrapper is stated, with a narrowed parameter type.
  - F5: the re-entry flag lifecycle is pinned.
  - F6: T34 is capped by case count.
  - F7: the breaker and cache tests include one error from the host.
  - G3 is settled by MC-15820 (Kind: scope cut). G1, G2, G4 and G5 are applied per the Gate 1 rulings.
- No en.ts keys, no protected paths, no open product question. Every test is DESIGNED, NOT DEMONSTRATED.

## Requirements and scope
- In: DESIGN S4 (host, Tier A display refusals, Tier B rows, kept-tag backstop, display marker, engine, negative cache, breaker, diagnostic). Acceptance: T12-T17, T19, T24, T25, T26b, T29, T31, T32, T33 (display and display-script columns), T34, T35 (display half) and D3, plus the owed rows L2-L4 (STAGE_HANDOFF-S3).
- Out (S5, #2815): the prompt marker, pending map, commits, hidden and greeting throws, pre-route throws, `no-write-target`, and T18, T20-T23, T28, T30. Per **MC-15820 (Kind: scope cut, 2026-12-24)**, the T33 prompt-options column and the T35 `runVar` (prompt-write) half are S5 acceptance (#2815 amended by comment). The #2814 PR body names both as moved, citing MC-15820.
- One deliberate move from S5 to S4 (DESIGN :158 lists no-chat under S5): the **no-chat** Tier A throw. The reason is a necessary technical prerequisite (MC-091). Display parses reach a no-chat subject, and the prototype records that the fork prints `''` for `lastmessage`/`lastmessageid` there (zzDadapter.ts:5, :139), so without the throw display would differ silently (DESIGN I2). Its kind is `no-chat`, never cached, as DESIGN :262 requires (F1). M29 moves to S4 with it. T22's hidden and greeting cases stay in S5.
- Rulings (Kind: product ruling): MC-15700/01/02/05/06/08 and MC-15780/82/83. MC-15790 (the S1 hook, a scope cut) lets S4 change the hook, but S4 keeps the hook signature. MC-15820 is cited only as the scope cut binding S4.

## Approach and stages
Steps 1-12 are v1's, amended where marked.

1. **parser.svelte.ts.** As v1: `RisuChatParserArg.engineGroup?: 'display'`, `isRegisteredCbsName(name)`, `CBS_BLOCK_NAMES` and `hasParseEngineHook()`.
2. **cbs.ts (G1 ACCEPTED; F4).** Behaviour is identical. Two type-only changes:
   - Export `resolveTargetContext` with its first parameter narrowed from `matcherArg` to `Pick<matcherArg, 'subject'>`. Its body reads only `matcherArg.subject` (cbs.ts:210-218), and `matcherArg` stays assignable, so the `targetCtx` call at cbs.ts:260 is unchanged.
   - Lift the closure `personaChatArg` (cbs.ts:263-264) to an exported module-level `personaChatOf(arg: Pick<matcherArg,'subject'>): Chat | null | undefined` and use it in `registerCBS`, at the two uses (:297, :420), so one definition remains. It reads only `subject`, so it needs no binding.
3. **displayParseOptions.ts:** add `engineGroup: 'display'`, as v1, and update the `toEqual` shape in ttsModes.test.ts.

   **scripts.ts (F3).** Compute the marker once per pass, with no spread and no new object:
   - In `runScriptPass`, compute `const engineGroup = mode === 'editdisplay' && promptView === undefined ? 'display' as const : undefined` once and add `engineGroup` as a plain property to the four option literals (:486, :563, :665, :742).
   - `generateScriptCacheKey` gets the same local and adds it to its literal (:200).
   - The `promptView === undefined` gate changes nothing today: both `editdisplay` callers pass no promptView (parser.svelte.ts:939; translator.ts:525-533). It stops a prompt-time `editdisplay` pass ever carrying the marker.
   - G2 ACCEPTED: the translator display pass is marked.
4. **rcbs/refusal.ts (F1).** `RefusalKind` = `'unsupported'|'date-family'|'write-not-allowed'|'host-text'|'kept-tag'|'re-entry'|'no-chat'|'engine'`. `RefusalStage` is as v1, and so is `HostRefusal` (host-defined; SDK d.ts 0.3.2 exports none).
   - Export `CACHEABLE_KINDS: ReadonlySet<RefusalKind> = {'engine','unsupported','write-not-allowed','kept-tag'}`. This is the single list that `negativeCache` consults.
   - `no-chat` is not in it, and S5 may reuse the kind.
5. **rcbs/route.ts.** As v1: Tier B rows `comment`, `opener-chain`, `call`, `denied-name`, `date` and `options`, plus `DENIED_NAMES = []`, `tierBHit` and `optionsRowHit`. The options row tests `(copy.callStack ?? 1) > 1`, the entry callStack after the S1 increment.
6. **rcbs/backstop.ts.** As v1: `SYMBOL_NAMES`, `keptTagHit`, with `isRegisteredCbsName` as the only name source.
7. **rcbs/host.ts.** `createHost(): RCBSHost<HostArgs>`, seeded from `%TEMP%/risu-b715/rcbs4/scratch/zzDadapter.ts` (typed, no `any`). Changes from the prototype:
   - (a) **F4.** Context comes through one local wrapper, `ctxOf(arg) = resolveTargetContext(arg, getDatabase, () => get(selectedCharID))`. These are the same two bindings the parser hands `registerCBS` (parser.svelte.ts:1361, :1377-1379). The cache owner id (step 8) uses the same `ctxOf`.
   - (b) The persona and `userName` go through `personaChatOf(arg)` (M18).
   - (c) `speaker` = `resolveParseChara`, and `isCharGroup` comes from it (M19, M20).
   - (d) The unimplemented keys and the module callbacks throw `('unsupported','evaluation')`, as v1.
   - (e) `utcOffset` throws `('date-family','evaluation')`.
   - (f) `setChatVar` throws `('write-not-allowed','evaluation')`.
   - (g) **F1.** `getListLen` throws `HostRefusal('no-chat','evaluation')` when `ctxOf(arg).chat` is undefined. Its other uses of the chat keep the prototype's behaviour (zzDadapter.ts:170 returns `undefined`).
   - (h) Ingress `tierBHit` is as v1 (`('host-text','ingress')`).
8. **rcbs/negativeCache.ts (F2).**
   - `cacheKey(group, flags, text, ownerId)`, with `flags` = `${copy.rmVar?1:0}${copy.runVar?1:0}`. The key string is group, flags, FNV-1a-53 hash, length and owner.
   - Display (`rmVar:true`) and display-script (neither flag) therefore never share an entry.
   - `remember(key, kind)` stores only if `CACHEABLE_KINDS.has(kind)`.
   - LRU of 256, plus `isCached`, `clearCache` and `cacheSize`, as v1.
   - Owner = `ctxOf(arg).char?.chaId`, a group's own id, or `''`.
   - DESIGN fixes the key as group, hash, length and owner. The flag bits refine it without breaching it (Gate 1 F2).
9. **rcbs/breaker.ts.** As v1: three errors within 600,000 ms trip it.
10. **rcbs/diag.ts.** As v1: counts only under `MEASURE`, never persists, never logs (MC-15706).
11. **rcbs/engine.ts.** As v1 (`loadEngine(source?)`, `dropEngine()`, the reset hook, `attempt`, `lastAttempt`, and the `engineHook` order 1-10), plus **F5**:
    - `attempt` sets `running = true` and `abandoned = false` at its start. A `try/finally` clears `running` on every exit: success, HostRefusal, engine error and the abandoned path.
    - The re-entry check (order step 1) runs before `running` is set, so the outer attempt sees `abandoned`. The inner call throws and does not touch the flag.
    - **F7, conforming to DESIGN.** Any non-HostRefusal throw counts as `engine`, whether it comes from the SDK or from the host (for example a TypeError while reading store state). It is remembered and counts toward the breaker. Tests make this explicit (T15, T16).
12. **advancedSettingsData.ts (G4 ACCEPTED).** `setValue` that writes the field and calls `syncRcbs(db)` on both `adv.exp.rapidCbs` and `adv.useExp`. `bindKey` is kept, as v1.

**G5 ACCEPTED.** `sync` runs on every hooked dispatch only. The hookless path does no extra work.

### Dispatch split (one writer at a time in the rcbs4 checkout; coder and test writer count together)
**W1: sonnet-coder.** Steps 1-12 and the unit tests below, which use a mocked SDK and no wasm. Allowed files, checkout-relative:
- src/ts/parser/parser.svelte.ts
- src/ts/cbs.ts
- src/ts/process/displayParseOptions.ts
- src/ts/process/scripts.ts
- src/ts/process/ttsModes.test.ts
- src/ts/setting/advancedSettingsData.ts
- src/ts/setting/advancedRapidCbsRow.test.ts
- src/ts/parser/rcbs/engine.ts
- src/ts/parser/rcbs/refusal.ts
- src/ts/parser/rcbs/route.ts
- src/ts/parser/rcbs/backstop.ts
- src/ts/parser/rcbs/host.ts
- src/ts/parser/rcbs/negativeCache.ts
- src/ts/parser/rcbs/breaker.ts
- src/ts/parser/rcbs/diag.ts
- src/ts/parser/rcbs/tests/rcbsEagerGraph.test.ts
- src/ts/parser/rcbs/tests/install.test.ts
- src/ts/parser/rcbs/tests/host.test.ts
- src/ts/parser/rcbs/tests/route.test.ts
- src/ts/parser/rcbs/tests/cache.test.ts
- src/ts/parser/rcbs/tests/breaker.test.ts
- src/ts/parser/rcbs/tests/eligibility.test.ts
- src/ts/parser/rcbs/tests/dataGuards.test.ts

W1 tests: T5c-upd, T9b, T9c-upd, T12, T13, T14, T15 (including T15-nc and T15-flags), T16, T25 and T31. W1 runs only those targeted files and `pnpm check`.

**T1: test-warrior, after W1's hand-back.** Real-wasm and differential tests, the pre-fix demonstrations, and every mutant run (scratch copies only: `%TEMP%/risu-b715/rcbs4/mut-*`, `node vitest.mjs`). Allowed files:
- src/ts/parser/rcbs/tests/realEngine.test-helpers.ts
- src/ts/parser/rcbs/tests/reentry.test.ts
- src/ts/parser/rcbs/tests/dateTap.test.ts
- src/ts/parser/rcbs/tests/probeVectors.test.ts
- src/ts/parser/rcbs/tests/budget.diag.test.ts
- src/ts/parser/rcbs/tests/displayReactive.svelte.test.ts
- src/ts/studio/longText/rcbsDisplay.engineDiff.test.ts
- src/ts/studio/longText/rcbsTable.engineDiff.test.ts
- src/ts/studio/longText/rcbsGen.engineDiff.test.ts
- src/ts/studio/longText/rcbsGrayhall.engineDiff.test.ts
- src/ts/studio/longText/cbsGen.test-helpers.ts (additive exports only; existing generators unchanged)

T1 tests: T17, T19 (moved from v1's coder set, because it needs the real-wasm helper), T24, T26b, T29, T32, T33, T34, T35 and D3.
- The helper is v1's: the dispatcher.test.ts DB and store mocks, `readFileSync` wasm bytes, `loadEngine(bytes)`, `sync(ON)`, `fork(da,arg)` and `routed(da,arg)`, a pinned clock and a pinned `Math.random`.
- **O2.** The probe vectors come from `%TEMP%/risu-b715/rcbs4/probes-snapshot/{advscratch,g1scratch,g1r2scratch,g1r3scratch,g1v5scratch,g1v6scratch}`, read-only. T1 transcribes them as literal strings into probeVectors.test.ts and cites the snapshot file each one came from in a test comment, by name and not by line.

**W2: sonnet-coder, only if T1 reports a production change.** Possible inputs:
- `DENIED_NAMES` entries found by T33 (each one is O1);
- a defect that a T1 test exposes in a W1 file.

Allowed files are the W1 production files the finding names (from the W1 list, production files only). Never a test file: a T34 mismatch outside the Tier C tags goes to the orchestrator and is never patched into a test.

## Expected files
- Changed: parser.svelte.ts, cbs.ts (G1), displayParseOptions.ts, scripts.ts, rcbs/engine.ts, advancedSettingsData.ts, advancedRapidCbsRow.test.ts (T5c), ttsModes.test.ts (shape), rcbs/tests/rcbsEagerGraph.test.ts (T9c), studio/longText/cbsGen.test-helpers.ts (additive).
- New: the seven rcbs modules in step 4-10, and the test files listed under W1 and T1.
- Not touched: package.json, vite.config.ts (L4 only on an observed failure), ci.yml, bootstrap.ts, locales, translator.ts.

## Invariants and compatibility
- I1 by construction. Only the engine chunk installs the hook, and that chunk is imported only while `isRcbsEffective` holds (T4, T9, T9b).
- F3: with the setting off, scripts.ts adds one conditional per pass and one property per literal; `dispatchParse`'s `!hook` branch is unchanged.
- DESIGN I2, I3 and I6-I11 hold unchanged. I4/I5 hold trivially, because every `setChatVar` refuses (T13).
- Cache correctness (F1, F2): only `CACHEABLE_KINDS` are stored, and no-chat is never cached (DESIGN :262). The key separates the display options from the display-script options.
- Re-entry flag (F5): a failed attempt never leaves `running` set (T19).
- MC-15702: v3, Lua, trigger and studio parses never carry the marker, and neither does an `editdisplay` pass with a promptView (T25).
- MC-15705: `alloc` is exactly 67,108,864 (D3, T14). MC-15706: module memory only, cleared on reset, silent (T15).
- MC-350 and MC-175: no stored field and no `.bin` change. Existing option keys are kept. Line endings match each edited file, and new files are LF.

## Acceptance scenarios
- A1/I1 off: identical output, no import, no hook (T4, T9, T9b).
- A2: a Grayhall-shaped display takes the engine path and equals the fork (T35, display half only, MC-15820).
- A5: cached refusals, a no-chat refusal that is not cached (F1), and options-separated keys (F2). The breaker trips on three errors, and a re-toggle resets it (T15, T16).
- A6: re-entry, including the flag lifecycle (T19). A10: eligibility, including the translator display pass (G2) and an `editdisplay` pass with a promptView (T25).
- A11, A13 and A14 in display (T26b, T29, T17). A12: a non-string with the engine ready (S1 T26a under T9b's ready engine).

## Required tests
Classes: R = regression reproducer, G = compatibility guard, D = diagnostic. "impl+Mx" means the S4 implementation with that mutant applied in a scratch copy. Every row is DESIGNED, NOT DEMONSTRATED. T1 demonstrates the origin/main pre-fix failures for T5c and T9b by adding only the test file to a scratch copy of 88eba0c0d.

| id | scenario | class | pre-fix base and expected failure | fixture |
|---|---|---|---|---|
| T5c (upd) | `setSettingValue` on `adv.exp.rapidCbs` and on `adv.useExp` writes the field and calls `sync(DBState.db)` | R | 88eba0c0d: the sync spy is never called; impl+M-S4c | real rows, real `setSettingValue`, loader spy |
| T9b | not effective: no SDK import and no hook. Ready: hook installed. Turned off, then one display dispatch: hook removed, drop called, output equals the fork. A trip removes the hook | R | 88eba0c0d stub engine: "hook installed after ready" fails; impl+M-S4a/b | real loader and engine.ts, mocked SDK |
| T9c | the rcbs modules stay out of the eager graph | G (passes before), R for M-S4h | impl+M-S4h: route.ts reached | eagerGraphKit |
| T12 | every unimplemented TEXT/BOOL/LIST key and module callback throws `unsupported`; SDK-key coverage guard | R | impl+M9 | host direct, keys from the SDK d.ts text |
| T13 | `setChatVar` refuses in display, in display-script, and in a prompt without `runVar` | R | impl+M10 | host direct |
| T14 | Tier B rows under both openers; ingress; options row (entry callStack 1 passes, 2 refuses); backstop pass and symbol cases; alloc is 64 MiB | R | impl+M11, M13, M40, M50-M52, M55, M57, M58, M62, M65, M69, M70, M-S4g | table-driven, mocked SDK, real `isRegisteredCbsName` |
| T15 | `kept-tag`/`engine`/`unsupported` are cached. `host-text`/`date-family`/`re-entry` are not. LRU evicts entry 257; reset clears the cache; no console call. Unit: `cacheKey` differs across two group strings (M15) and across the flag bits | R | impl+M14, M15, M16, M37 | mocked SDK, throwing on demand |
| T15-nc (F1) | a display parse of `{{lastmessageid}}` for owner X with a subject whose chat is gone is refused `no-chat` and `cacheSize()` is unchanged. Then the same text for owner X with a resolving chat makes `lastAttempt()` an engine attempt (`ok:true`) | R | impl+M-S4k: the second parse is a cache hit with 0 attempts; impl+M29: the first is not a `no-chat` refusal | mocked SDK whose `rcbsChatParser` calls the captured host's `getListLen` (the host is captured at `initPanpkaRcbs`); real `createHost`, subject stub |
| T15-flags (F2) | `kept-tag` remembered for text X under display-script options (no `rmVar`/`runVar`); the same X under display options (`rmVar:true`) attempts the engine | R | impl+M-S4i: cache hit, 0 attempts | mocked SDK |
| T15-host (F7) | a host-origin TypeError inside an attempt is kind `engine` and is cached | G (pins DESIGN's choice) | none | mocked SDK calling a host getter whose store mock throws |
| T16 | 3 errors in 10 min trip, and the 4th dispatch takes the fork with no hook. 2 errors, then 10 min + 1 ms, then 1 error: no trip. Re-toggle resets. One of the three errors comes from the host (F7) | R | impl+M17 | fake timers, mocked SDK |
| T17 | display and display-script differential (v1 cases: truncated prefixes, group speakers, persona on a non-selected chat, card fields, legacy blocks, role tags, no-chat subject); `editdisplay` script pass attempts the engine; the translator-shaped call `processScriptFull(char, text, 'editdisplay', chatID, {}, undefined, subject)` attempts and equals the fork (G2) | R for M18, M19, M20, M29, M35, M-S4d; equality guard otherwise | impl+mutant: a named case differs, or 0 attempts (M-S4d) | real wasm and fork, pinned clock, real `createRunSubject` |
| T19 (F5) | (a) `getUserName` re-enters `risuChatParser`: the outer attempt is `re-entry` and the output equals the fork. (b) After an engine-error attempt (the D3 107-char min-case) and after a HostRefusal attempt (`{{date::YYYY}}`), the next plain macro dispatch attempts and succeeds. (c) After an abandoned attempt, the next attempt is not abandoned | R | impl+M22 for (a); impl+M-S4j (`running` cleared only on success) for (b): the next dispatch is `re-entry`; impl+M-S4m (`abandoned` not reset) for (c) | real wasm (realEngine helper) |
| T24 | a chat-var change re-renders a display `$derived` under both paths | G (passes before and after) | none | runes harness, real wasm |
| T25 | v3, Lua, trigger and studio previewSandbox parses make 0 attempts with the engine ready. An `editdisplay` pass with a promptView makes 0 attempts. Source guard: `engineGroup` is assigned only in displayParseOptions.ts and scripts.ts | R for M-S4e and M-S4l; source guard G | impl+M-S4e: attempts > 0; impl+M-S4l: the promptView case attempts | real `risuChatParser`, mocked SDK in ready state, option objects copied from the call sites |
| T26b | per DESIGN: `host-text` at `ingress`, 0 `utcOffset` calls | R | impl+M35, M57, M65 | real wasm |
| T29 | DESIGN T29 vectors (N1-N3, g1v5 p2/p3, gate1-v6 q6), each with its catching stage; `consumed-escape` pinned as Tier C | R | impl+M56, M57, M58, M59, M65, M66, M67 | real wasm; vectors from probes-snapshot (O2) |
| T31 | DESIGN T31 data guards (179 `registerFunction(`, `CBS_BLOCK_NAMES`, `SYMBOL_NAMES`, a single name source). Also: `CACHEABLE_KINDS` equals the four cacheable kinds and excludes `no-chat` | G (fails on drift) | none | route data, parser exports, cbs.ts text, refusal.ts |
| T32 | DESIGN T32 including the D-5 boundary | G | none; impl+M56: the refusal disappears | real wasm, counting host |
| T33 | whole-table differential in **display and display-script** options through the router; the prompt column is S5 (MC-15820) | G; R for M61 | impl+M61 | real wasm and fork; registry enumerated at test time |
| T34 (F6) | seeded generative differential with a **fixed case count N per option set**, N calibrated so each test runs under 10 s locally and recorded in the PR. The test prints the seed and N. Its explicit per-test `timeout` of 60 s is only a safety stop (vitest config default 20,000 ms) | G; R for M56, M59, M66 | as named | real wasm and fork, cbsGen.test-helpers.ts additive grammar |
| T35 | Grayhall-shaped display (v1 census) takes the engine path with no refusal and equals the fork; `{{date::YYYY MMMM}}` in an April clock is refused. Display half only; the `runVar` half is S5 (MC-15820) | R for M63, M64, M-S4g | impl+M63/M-S4g: fork path; impl+M64: `2026 PMpril` | synthetic fixture, built as a stored card's first message |
| D3 | an explicit 64 MiB `alloc` trips the 107-char min-case exactly as the default does | D | n/a | `%TEMP%/risu-b715/rcbs4/scratch/min-case.json` inlined |

## Mutants to kill
- DESIGN mutants: M9-M11, M13-M20, M22, M29 (moved from S5 with the no-chat throw), M35, M37, M40, M50-M52, M55-M59, M61-M67, M69 and M70, each by the test named above.
- Still S5: M21, M23, M26-M28, M30-M32, M39, M49, M60, M68, M33 and M34.

New in S4:

| Mutant | Breaks | Killed by |
|---|---|---|
| M-S4a | hook installed at engine import, before `ready` | T9b |
| M-S4b | the hook does not call `sync` | T9b |
| M-S4c | a row's `setValue` drops `syncRcbs` | T5c |
| M-S4d | the `editdisplay` marker is missing in scripts.ts | T17 |
| M-S4e | eligibility ignores the marker | T25 |
| M-S4g | the options row tests the incremented `callStack > 0` | T14, T35 |
| M-S4h | a main-graph file statically imports an rcbs module | T9c |
| M-S4i (F2) | `cacheKey` ignores the `rmVar`/`runVar` bits | T15-flags |
| M-S4j (F5) | `running` is cleared only on the success path, not in `finally` | T19 (b) |
| M-S4k (F1) | no-chat refusal typed `unsupported` (so it is cached) | T15-nc |
| M-S4l (F3) | the scripts.ts marker ignores `promptView` | T25 |
| M-S4m (F5) | `abandoned` not reset at attempt start | T19 (c) |

Mutants run only in scratch copies (`%TEMP%/risu-b715/rcbs4/mut-*`, `node vitest.mjs`, never pnpm through a junction).

## Owed rows
- **L2.** Step 12 plus engineHook step 2, tested by T5c and T9b. A turn-on outside both rows waits for a toggle or reload. That costs speed only.
- **L3.** As v1. The CI MC-15810 step `node util/checkRcbsDist.mjs` prints `(e) ok`, `(f) ok`, `(g) ok` and `6 of 6 checks run`, and Gate 2 reads that log line. T9c keeps the new modules engine-chunk-only.
- **L4.** As v1: a PC live check after W1 (synthetic profile, `pnpm dev` on its own port). Observe one `rcbs-*.wasm` 200 and `rcbsLoaderState()==='ready'`. Add `optimizeDeps.exclude` only on an observed error.
- **PR body.** Name the MC-15820 move (T33 prompt column, T35 `runVar` half, now in #2815) and the no-chat move from S5 into S4.

## Risks and trade-offs
- CI shard time is near its cap (ci.yml: 24.2 of 30 min). T34 has a fixed N, so its cost is deterministic (F6). T33 is split per option set. The uncapped runs are D1 behind `RCBS_LONG=1`. Record each new file's time in the PR.
- The `?url` import under vitest: the helper `vi.mock`s it if needed, and bytes are always passed explicitly.
- The host key map is a prototype lead with gaps (Findings-032 :37). T33 decides each name, and a refusal costs speed only.
- No-chat refusals are uncached and pay the engine time plus the fork render each time (DESIGN :594, a soft bar, MC-7895).
- Counting host-origin TypeErrors as engine errors (F7) can trip the breaker on a host bug. That conforms to DESIGN and fails safe to the fork.
- The flag bits split one template into at most 4 keys, so LRU pressure rises slightly (speed only).
- Streamed prefixes churn the LRU ([UP] in DESIGN, not adopted).

## Finding dispositions
See "Gate 1 responses (r1)" at the end.

## Premises
- REOPENED for v2:
  - cbs.ts:210-218 (`resolveTargetContext` reads only `subject`; 3 parameters, not exported), :260, :263-264 (`personaChatArg` reads only `subject`), :55-81 (`matcherArg` required fields);
  - parser.svelte.ts:1343-1379 (the `getDatabase` and `get(selectedCharID)` bindings), :939;
  - scripts.ts:194-200, :412-505, :563, :665, :742 (five option literals, `promptView` parameter);
  - translator.ts:525-533 (`editdisplay`, no promptView);
  - DESIGN :150-161, :262, :454, :531, :594;
  - zzDadapter.ts:5, :23, :139, :170 (no-chat behaviour);
  - vitest config `testTimeout: 20000`;
  - `*.svelte.test.ts` files exist (App.*.svelte.test.ts);
  - `cbsGen.test-helpers.ts` is at src/ts/studio/longText/;
  - `src/ts/parser/rcbs/` holds engine.ts, loader.ts, pin.json and tests/{loader,pin,rcbsEagerGraph}.test.ts;
  - Agents/mc/rcbs4.md (MC-15820, Kind: scope cut);
  - the probes-snapshot folder lists the six named directories.
- REOPENED in v1 and not changed since (88eba0c0d): `dispatchParse`, loader.ts, the engine stub, SDK d.ts 0.3.2, checkRcbsDist.mjs, setting utils, the ttsModes shape, and the 179 `registerFunction(` lines.
- INHERITED FROM SIZING/DESIGN: every [E] engine column (D-1..D-5, the tap boundary, Grayhall silence q2, the keep cases q1). That no-chat changes the engine's `lastmessageid` output relative to the fork's `''` is inherited from the prototype comment (zzDadapter.ts:5). T17's no-chat case settles it by execution.

## Open items
- **O1 (orchestrator).** As v1. A name T33 adds to `DENIED_NAMES` goes to the fork (MC-15708 rule 1) and is a MC-15780 reopen trigger. Tell the maintainer in the PR, and ask with AskUserQuestion only if a product choice is involved.
- **O2 (resolved).** The vectors are read from `%TEMP%/risu-b715/rcbs4/probes-snapshot/` (T1 step).
- No Gate 1 items remain open. G1, G2, G4 and G5 were ruled ACCEPT in gate1-r1, and G3 is settled by MC-15820.
- Artifacts (scratch only, no repository writes): this file. No experiment was run.

## Gate 1 responses (r1)
- **F1 (SUBSTANTIVE): ACCEPTED.**
  - Added `RefusalKind` `'no-chat'`, which is outside `CACHEABLE_KINDS` (step 4), and host 7(g) now throws `('no-chat','evaluation')`.
  - Added T15-nc (a no-chat refusal, then the same template for the same owner with a chat attempts the engine) and mutant M-S4k "no-chat typed unsupported", killed by it.
  - T31 also pins `CACHEABLE_KINDS`.
  - Scope note: DESIGN :158 places the no-chat throw in S5. Requirements explain why S4 takes it (silent display difference otherwise, MC-091), and M29 moves to S4.
- **F2 (EDITORIAL): ACCEPTED.**
  - `cacheKey` carries the `rmVar`/`runVar` bits (step 8), tested by T15-flags and mutant M-S4i.
  - M15 is killed at the unit level with a second group string (T15 row).
- **F3 (EDITORIAL): ACCEPTED.**
  - The marker is computed once per pass as a plain property, with no spread (step 3).
  - The optional `promptView === undefined` gate is adopted, with a T25 case and mutant M-S4l.
- **F4 (EDITORIAL): ACCEPTED, with a source correction.**
  - The wrapper `ctxOf` and its bindings (parser.svelte.ts:1361, :1377-1379) are stated in 7(a), and the owner id uses it.
  - `resolveTargetContext` is exported with its first parameter narrowed to `Pick<matcherArg,'subject'>`, so the host can pass its arg. That is a type-only change, and the body reads only `subject`.
  - Correction for the next round to check: `personaChatArg` does not close over `getDatabase`/`getSelectedCharID`. It reads only `matcherArg.subject` (cbs.ts:263-264), so `personaChatOf(arg)` needs no binding.
- **F5 (EDITORIAL): ACCEPTED.** `running` is set at attempt start and cleared in `finally`, and `abandoned` is reset at attempt start (step 11). T19 cases (b) and (c) are added, with mutants M-S4j and M-S4m. T19 moves to test-warrior, because it needs real wasm.
- **F6 (EDITORIAL): ACCEPTED.** T34 is capped by a fixed case count N, calibrated under 10 s locally and recorded in the PR, and prints the seed and N. The explicit 60 s per-test timeout is only a safety stop.
- **F7 (EDITORIAL): ACCEPTED.** T15-host pins a host-origin TypeError as `engine`, cached. In T16 one of the three tripping errors comes from the host. Behaviour conforms to DESIGN, and the risk is listed.
- **Rulings applied.**
  - G1: ACCEPT, step 2.
  - G2: ACCEPT, step 3. The translator-shaped call is in T17, and the promptView case is in T25.
  - G4: ACCEPT, step 12 and T5c, both rows.
  - G5: ACCEPT, the note after step 12.
  - G3: settled by the maintainer as MC-15820 (Kind: scope cut). Requirements, T33 and T35 cite it, and the PR body names the move. #2815 carries the rows per MC-15820.
