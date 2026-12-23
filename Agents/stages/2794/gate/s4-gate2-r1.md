[REJECT]

# Gate 2 r1: RapidCBS S4 (#2814), opus-reviewer

## Summary
- One SUBSTANTIVE finding, a **new-risk hold**, plan-level. A render-time-assembled `{{getglobalvar}}` with no argument renders `null` on the engine path, while the fork keeps the tag text. Neither the Tier B rows nor the backstop route it. I executed this on the real wasm.
  - This is the "engine difference outside the recorded list" reopen trigger of MC-15780.
  - It is also kill rule 1 of MC-15708: a difference the routing list cannot cover.
  - The host cannot close it: the engine produces `null` without calling `getGlobalVar`, which I executed.
  - A maintainer ruling is needed before merge. It is display-only, opt-in and needs a contrived template.
- Everything else holds against source and execution:
  - display-only routing, a byte-identical hookless path, the cache, the breaker and the backstop (including the W2 overlapping scan);
  - 22 files / 621 tests pass on the checkout;
  - `pnpm check` gives 0 errors;
  - 10 reviewer mutants are all killed;
  - L3 `(g) ok`, with the host code only in the engine chunk.
- Two EDITORIAL findings. There is one non-blocking improvement, about the cold-import time of four new test files under the 20 s testTimeout.
- INCIDENT (mine, repaired): one of my own failed PowerShell commands created a 0-byte untracked file `src/ts/parser/rcbs/tests/g2probe.test.ts` in the checkout at 08:38:19. I removed it at once. It was 0 bytes and I created it, and `git status` is back to the brief's 35 entries. Details are under Evidence E9.

## Findings

### F1. SUBSTANTIVE. Assembled no-argument `getglobalvar` differs on the engine path, and no route covers it
- Classification: **new-risk**. Follow-up class: blocks-merge until the maintainer rules. Plan-level: **yes**: plan v2 "Open items" O1 and Required tests T33; DESIGN S4 Tier B "denied-name" and Tier C.
- Governing contract:
  - MC-15708 kill rule 1: an engine-attributed output difference the routing list cannot cover means the experiment is removed, or the case is routed to JS.
  - MC-15780: the accepted exposure covers assembled comments only. MC-15782 and MC-15783 extend it to values written from them and to assembled D-5 dates. Its reopen trigger is "an engine difference outside the recorded list".
  - The trigger has fired. DESIGN :278 already treats a denied name as a reopen trigger, and plan O1 says "tell the maintainer".
- Input or reachable state: the display parse (setting on and ready) of a card or regex text that builds the tag at render time.
  - With braces from char codes: `{{#each ["{{unicodedecode::123}}{{unicodedecode::123}}getglobalvar{{unicodedecode::125}}{{unicodedecode::125}}"] as x}}{{slot::x}}{{/each}}`.
  - The same with the name also built: `{{unicodedecode::103}}etglobalvar`, or `{{tempvar::n}}globalvar` with `n=get`.
- Expected: the output equals the fork, `{{getglobalvar}}`, or the parse is refused.
- Observed, executed on real wasm in both the display and display-script option sets: fork `{{getglobalvar}}`, routed `null`, attempt `{ok:true,out:"null"}`, so EQUAL=false.
  - `[...]` around it gives fork `[{{getglobalvar}}]` and routed `[null]`.
  - The literal forms (`{{getglobalvar}}`, `{#getglobalvar}}`, `{{get_global_var}}`) are routed correctly (host-text at template, equal).
  - The split-name glued forms are caught by the backstop or by opener-chain. Evidence E5.
- Why a code fix in S4 does not close it:
  - Tier B rows are literal by DESIGN, and these templates hold no `getglobalvar` after an opener.
  - The backstop sees no tag, because the engine consumed it.
  - In scratch, I made the host refuse an empty key in `getGlobalVar`. The probe stayed `null`/EQUAL=false. The engine never calls the host for the no-argument form.
  - A substring row would miss the char-code and temp-var-built names (executed).
  - The fork keeps the tag only because its callback throws a TypeError: `getGlobalChatVar(undefined)` reaches `key.startsWith` in the fallback of chatVar.svelte.ts `getGlobalChatVar`, and `matcher` turns the throw into `null`.
- Affected scope: display text only, in the Experimental opt-in. There is no write, and no effect on stored format or commit order. A realistic card is very unlikely to build a no-argument `getglobalvar`.
- Closure condition, either of:
  - (a) A recorded maintainer ruling (Kind: product ruling, asked with AskUserQuestion) that accepts the assembled no-argument `getglobalvar` as a recorded Tier C limitation, under MC-15780's terms, and names the literal `DENIED_NAMES` route. The PR body then names it.
  - (b) A mechanism the maintainer prefers (for example an upstream SDK change), with a test reproducing the three E5 forms as equal.
- Either way, the PR body owes the O1 notice that `getglobalvar` was added to `DENIED_NAMES`.

### F2. EDITORIAL. `probeVectors.test.ts` has no final newline
- The new file's last byte is `)` (0x29), not LF (E7). The brief requires new files to be LF with a final newline.
- Fix: add the trailing LF.

### F3. EDITORIAL. The `lastAttempt` comment in engine.ts misstates one case
- The comment says it is "`undefined` when the last hooked parse made none (ineligible, refused by the options row or answered by the negative cache)".
- An ineligible hooked parse (not `ready`, or no marker) returns before `last = undefined`, so it keeps the previous record. T1 reported this, and the test helper works around it by comparing record identity.
- Fix: drop "ineligible" from the comment, or move `last = undefined` above the eligibility return. Production uses `lastAttempt` nowhere, so either fix is cosmetic.

## Contract checks (failure scenario tested, and result)

1. **Display-path routing.**
   - Marker writers: only `displayParseOptions.ts` and the five `risuChatParser` calls in `scripts.ts`. They are gated by `mode === 'editdisplay' && promptView === undefined`, and I read all five call sites.
   - `editdisplay` callers are only parser.svelte.ts `ParseMarkdown` and translator.ts. The v3 `parse` API (v3.svelte.ts, around :1675) builds its own option literal with no marker and uses `editprocess`. Lua `runLuaEditTrigger` never marks.
   - streamingSafe spreads the display options, so the streaming display is marked, as DESIGN intends.
   - Hookless path: `dispatchParse` is unchanged. Only `loadEngine` installs the hook, after `initPanpkaRcbs` resolves. `dropEngine` removes it unconditionally, even when `dropPanpkaRcbs` returns false. Nothing in the hookless path calls `sync`.
   - I traced the off-during-init interleave: the hook is reinstalled after the drop, then `settle` drops it. A microtask-scheduled parse in that window syncs, drops and renders with the fork. It self-heals and the output is correct.
   - `setValue` -> `syncRcbs(db)` on both rows. All check rows go through `setSettingValue` (SettingCheck.svelte). No other writer of either field exists outside tests.
   - Mutant G-drop-keeps-hook (dropEngine keeps the hook): killed, 2 install tests.
2. **Negative cache.**
   - The key is group, rmVar/runVar flags, FNV-1a-53 (I checked the lane arithmetic against the 64-bit prime 2^40+0x1b3), length and owner.
   - Only `CACHEABLE_KINDS` are stored. LRU 256. Cleared through `onRcbsReset` on toggle. Module memory only.
   - A cache error can only send a text to the fork, so any cache defect costs speed, never output.
   - Mutants G-nochat-cached (no-chat added to CACHEABLE_KINDS) and G-reentry-cached (re-entry remembered as engine): both killed.
3. **Breaker.**
   - Any non-HostRefusal throw counts. Three within 600,000 ms (inclusive) call `tripRcbs`, then `requestDrop`, then `dropEngine`. That runs after the SDK's `finally` cleared `g_busy`, so the drop succeeds.
   - Host-origin errors count as engine errors, per plan F7.
   - The SDK rethrows a host exception as the same object (index.js `rcbsChatParser` catch rethrows `e`), so `instanceof HostRefusal` survives the wasm frames.
4. **Kept-tag backstop.**
   - Names come from `isRegisteredCbsName` (`matcherMap.has`, the same lookup as `matcher`'s normalised get). It also checks `//`, `? `, `CBS_BLOCK_NAMES` and the `SYMBOL_NAMES` exact bodies followed by `}}` or `:`.
   - The W2 overlapping scan visits every `{{`/`{#` start.
   - Mutant G-overlap (revert to the skipping scan): killed, 4 route.test cases plus T34 seed 20261224.
   - Mutant G-symcolon (no `:` after a symbol): killed, 5 symbol cases.
   - In S4 it runs on the output only. Pending values and `setChatVar` values do not exist yet, because every write refuses (T13). That matches plan I4/I5.
- **Tier A and Tier B.**
   - utcOffset date-family: mutant G-utc-unsupported killed.
   - Date row removed: G-no-date-row killed, 11 tests, including D-5 ingress.
   - Host ingress off: G-hostingress-off killed.
   - Options row depth `> 2`: G-options-depth killed.
   - `DENIED_NAMES=['getglobalvar']`: I confirmed the literal difference myself (E5).
- **The others.** D-5 boundary (dateTap, 85 tests), the 64 MiB budget (install test asserts `{alloc: 67108864}`; D3 diag) and the Grayhall-shaped fixture on the engine path (rcbsGrayhall, 5 tests, asserts `{ok:true}` and equality) all pass in my run.

## Specific checks
- **Mutant residue.** No residue. Every W1 in-place mutant target is in its correct form: the setValue rows, `sync` in the hook, install after init, the flag bits in the key, `no-chat` kind, `> 1`, the `setChatVar` throw, the `default: unsupported`, the CACHEABLE check, breaker `>= 3`, the marker check, the promptView gate, and only `loader` imported by advancedSettingsData. Every T1 mutant `find` string still matches exactly once in a fresh copy, which my own G-* edits also confirm. The diff holds no stray edits.
- **Acceptance tests.**
  - Every id named in the brief maps to a file: T5c (advancedRapidCbsRow), T9b (install), T9c (rcbsEagerGraph), T12/T13 (host), T14 (route, host ingress), T15 (cache), T16 (breaker), T17 (rcbsDisplay), T19 (reentry), T24 (displayReactive), T25 (eligibility), T26b/T32 (dateTap), T29 (probeVectors), T31 (dataGuards), T33 (rcbsTable), T34 (rcbsGen), T35 (rcbsGrayhall) and D3 (budget.diag). All pass.
  - Pre-fix failures for T5c and T9b on 88eba0c0d are T1's claim. I did not rerun them; my mutants cover the post-fix side.
- **The T25 "source guard" timing.**
  - The source guard itself takes 561 ms alone. It reads 7,653 files, 106.8 MB.
  - The slow test is the **first test of the file**, which cold-imports the parser graph after `vi.resetModules()`: 4.7 s alone, 11.5 s at `--maxWorkers=4`. `cache.test.ts` (11.3 s), `install.test.ts` and `breaker.test.ts` share the same pattern.
  - vitest.config.ts states that 20 s was chosen for exactly this pattern ("Many files reset modules and import the boot graph cold in their first test"), so this is the repository's accepted class, not a finding. It is listed under non-blocking improvements.
- **Non-test code.**
  - No `any`/`unknown` in the production rcbs modules, cbs.ts, scripts.ts or advancedSettingsData.ts changes.
  - `DBState.db` is used, never `$DBState`.
  - No protected path is touched: styles.css, settings.json, ci.yml, branding and Legal.svelte are absent from status.
  - No en.ts or locale change.
  - Line endings, by exact byte counts: modified files are CRLF. scripts.ts had no final newline at base and still has none. New files are LF, except for F2.
  - No repository line numbers in the comments (grep: 0 matches).
  - Platform: advancedSettingsData's `platform` import is pre-existing. The engine-chunk modules import only main-graph modules.
- **L3.** `distcheck.log` (08:31:34; dist built 08:31:30, after W2's 08:07 edits) reports (a), (c), (e), (f), (g) and (n) ok, and "6 of 6 checks run, 0 failed".
  - I grepped dist: `rcbs refusal:`, `opener-chain`, `write-not-allowed` and the wasm reference appear only in `dist/assets/engine-DHPpIBUc.js` (11,728 B). So (g) stays ok with the host code in the engine chunk, and no rcbs code leaked into the main chunks.
- **L4 deferred to S6.** I agree, with one condition: S6's issue must list L4 explicitly.
  - Production packaging is proven by L3.
  - A dev-server `?url`/optimizeDeps failure would affect `pnpm dev` only.
  - Every S4 engine execution is node-only (mocked stores). S6's PC row is the first real-browser run of the engine path.

## Maintainer questions
- F1's ruling. Options:
  - (a) Accept the render-time-assembled no-argument `getglobalvar` as a recorded Tier C limitation. It is display text only: `null` instead of the kept tag. Literal forms stay routed by `DENIED_NAMES`.
  - (b) Hold the engine path for it until an SDK change.
  - (c) Apply kill rule 1 literally.
- Recommendation: (a). It mirrors MC-15780's assembled-comment ruling, and the blast radius is a nonsense macro in an opt-in feature.

## Non-blocking improvements
- In eligibility, cache, install and breaker, move the first cold import into a `beforeAll(..., COLD_TRANSFORM_HOOK_MS)` warm-up. The import is `import('../../parser.svelte')`, plus `../../../process/scripts` for eligibility. The repository helper is `src/ts/tests/coldTransform.test-helpers.ts`; vite keeps the transform across `vi.resetModules()`, so the per-test imports become cheap.
  - Benefit: removes about 11 s of cold transform from a 20 s test budget on a loaded CI shard.
  - Cost: about 3 lines per file.
- Each host refusal mid-render makes the SDK build a fresh `WebAssembly.Instance` synchronously (index.js `rcbsChatParser` catch). This is speed-only. S6's device rows could time a date-family or no-chat refusal on the Note 9.

## Open items
- `w2-result.md` does not exist in `%TEMP%/risu-b715/rcbs4/`; only the `d-w2.json` dispatch record is there. I could not check W2's hand-back checklist, so I verified W2's three files directly:
  - `DENIED_NAMES`;
  - the overlapping scan;
  - the route.test cases, which are red under G-overlap;
  - `pnpm check` after W2: mine, 0 errors.
- The O1 notice (getglobalvar added to `DENIED_NAMES`, an MC-15780 reopen trigger) is owed in the PR body, whatever F1's outcome.
- Rebuttals from the previous round: none (round 1).

## Evidence
Snapshot: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs4`, HEAD 88eba0c0d. The uncommitted diff is 10 modified and 25 untracked files, as in the brief. `@panpka/rapidcbs` 0.3.2 is in the checkout's node_modules. Node and vitest 4.1.12 on Windows 11.

- **E1.** `node node_modules/vitest/vitest.mjs run src/ts/parser/rcbs <4 longText engineDiff files> advancedRapidCbsRow ttsModes dispatcher --maxWorkers=4`: 22 files, 621 tests passed, exit 0 (g2r/run1.log). A verbose rerun of 20 files and 592 tests passed with per-test times (g2r/run2.log).
- **E2.** `pnpm check` (NODE_OPTIONS 8 GB): "COMPLETED 13029 FILES 0 ERRORS 9 WARNINGS". All 9 warnings are pre-existing svelte and tsconfig ones (g2r/check.log). The run overlapped by about 1 min with the 0-byte stray file of E9, which cannot add errors.
- **E3.** Eligibility alone, verbose: the first test 4,742 ms, the source guard 561 ms, the file 9.7 s (g2r/elig.log).
- **E4.** Reviewer mutants run in the scratch copy g2r/base by g2r/mut.ps1, each restored afterwards (hash-equal to the checkout afterwards). Results are in g2r/mut-results.txt and the logs in g2r/mut-G-*.log:

| mutant | change | result |
|---|---|---|
| G-overlap | backstop uses the skipping `someOpener` | killed: 8 fail (4 route.test glued-brace cases, T34 seeds) |
| G-symcolon | symbol needs `}}` only | killed: 6 fail |
| G-reentry-cached | re-entry remembered as `engine` | killed: 3 fail (cache, reentry a/c) |
| G-utc-unsupported | utcOffset throws `unsupported` | killed: 2 fail plus the dateTap T26b describe |
| G-drop-keeps-hook | dropEngine keeps the hook | killed: 2 fail (install) |
| G-options-depth | options row `> 2` | killed: 1 fail (route) |
| G-no-date-row | date Tier B row never hits | killed: 11 fail (route, dateTap D-5 ingress, probeVectors) |
| G-nochat-cached | `no-chat` in CACHEABLE_KINDS | killed: 3 fail (dataGuards, cache unit, T15-nc) |
| G-hostingress-off | host ingress never refuses | killed: 4 fail (host T14, cache) |

- **E5.** Probes on real wasm in the scratch copy (g2r/base/src/ts/parser/rcbs/tests/g2probe*.test.ts; outputs in g2r/probe-out.txt and g2r/probe2-out.txt):
  - Literal `{{getglobalvar}}`: fork `{{getglobalvar}}`, raw engine `null`, routed equal (host-text at template).
  - Assembled (3 forms) as in F1: EQUAL=false in both option sets.
  - `{{getvar}}`: both `null`.
  - The T1 glue case `{{user}}{{upper::<user>}}{{u::7b}}{{#each ["{#// c}}"] ...`: raw `AliceALICE{{{// c}}`, routed equal to the fork `AliceALICE{`.
- **E6.** Host empty-key refusal tried in scratch (g2r/fix-getglobal.log). rcbsTable, rcbsGen, host and probeVectors still pass (306 tests), but the assembled probe still gives `null`/EQUAL=false, so the engine never calls the host. Afterwards host.ts was restored and is hash-equal.
- **E7.** Byte counts (PowerShell ReadAllBytes): backstop.ts 0 CR / 54 LF; host.ts 0 / 223; probeVectors.test.ts 0 / 369, last byte 41; scripts.ts 837 CR / 837 LF, last byte `g` (same as `git cat-file` HEAD); `git ls-files --eol` gives i/lf w/crlf for the modified files.
- **E8.** dist grep: as under L3.
- **E9. INCIDENT.**
  - What happened: a PowerShell command used a relative path with `[IO.File]`, whose working directory was the checkout. `ReadAllText` failed, and `WriteAllText($p, $null)` then created `src/ts/parser/rcbs/tests/g2probe.test.ts` (0 bytes, 08:38:19) in the checkout.
  - When I found it: `git status` showed 36 entries.
  - Repair: I confirmed it was 0 bytes and that I had created it, then removed it with `Remove-Item -LiteralPath`. `git status --porcelain` then showed 35 entries, identical to the brief.
  - Impact: no tracked file was touched, and no other file changed. The eligibility source guard was not run while it existed.

## Artifacts (all scratch, outside the repository)
- Under `%TEMP%/risu-b715/rcbs4/g2r/`:
  - `run1.log`, `run2.log`, `elig.log`, `check.log`
  - `mk.ps1`, `mut.ps1`, `mut-results.txt`, `mut-G-*.log`
  - `probe1.log`, `probe-out.txt`, `probe2.log`, `probe2-out.txt`, `probe3.log`, `fix-getglobal.log`
  - `base/`, a scratch copy of src and config. **`base/node_modules` is a junction to the checkout's node_modules; remove only the junction, never recursively.**
- This report: `%TEMP%/risu-b715/rcbs4/gate2-r1.md`.
