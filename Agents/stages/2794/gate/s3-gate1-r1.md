[REJECT]

# Gate 1 review, round 1: RapidCBS S3 (#2813), plan v2

Reviewer: opus-reviewer (dispatch rcbs3-g1r1), fresh, independent of the designer and the advisor.
Inputs: plan-v2.md (whole), advisor-1.md (whole), Agents/stages/2794/DESIGN.md:118-146 and :351-370, :411, :441-460, :510-540, Agents/mc/rcbs3.md (MC-15810..15812), Agents/mc/rcbssize.md (MC-15706, MC-15707). Source: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs3`, HEAD 286b3e12a25ff836ee276ecbd2e704b25b1c7a8b, `git status --short` = one untracked file (Agents/mc/rcbs3.md), no node_modules. Extracted 0.3.2 tarball at `%TEMP%/risu-b715/rcbs3/pkgx` (read and hashed, never executed or compiled). Pinned pnpm copy `%LOCALAPPDATA%/node/corepack/v1/pnpm/11.28.10` (read as text). No network, no pnpm/npm, no build.

## Summary

- The mechanism is sound. I traced the loader state machine against the SDK's `initPanpkaRcbs`/`dropPanpkaRcbs` (pkgx dist/index.js:281-329) across toggle-off during import, during init, init rejection, on/off/on with a shared `g_init`, trip from ready with a busy drop, and re-toggle after `failed`/`tripped`. I found no path that leaves an instance resident against the rules or imports the engine while off. The six dist checks, the fail-closed summary rule, the CLI-only shape, the JSON pin, the notices plugin and the Docker re-includes hold against source. I found no false-red path in the three build shapes or on a CRLF tree.
- One SUBSTANTIVE finding, which is small and fixable in this PR. The T11c workspace leg examines only the exclude entries that contain the string `@panpka/rapidcbs`. A broadening entry such as `'@panpka/*'` or `'*'` (both valid in the pinned pnpm) therefore passes. The plan claims "no pattern", and the brief lists "the release-age exclusion is broader than 0.3.2" as a failure scenario the plan must close. Closure: one assertion and one mutant (F1).
- Five EDITORIAL findings: a wrong stale-citation claim, a wrong rAF premise in the bootstrap risk, an unexecutable M7b kill claim, a wrong expected observation for MS3-2, and a shell-syntax note.
- No Maintainer questions. Rebuttals: none (first round).

## Findings

### F1. SUBSTANTIVE: the T11c workspace leg does not detect a pattern exclusion that covers the package
- Classification: verification-gap. Follow-up class: fix-in-this-PR. Plan-level: yes (Required tests T11c; Mutants table; Invariants "Supply chain").
- Governing contract: MC-15811 as narrowed by the plan. The exclusion is the single version-qualified entry, so 0.3.3 and later wait the 3-day age again (plan :36-41, :204, :219). The brief names "the release-age exclusion is broader than 0.3.2" as a failure scenario to close.
- Input / reachable state: a later edit to pnpm-workspace.yaml adds `'@panpka/*'` (or `'*'`) to `minimumReleaseAgeExclude`, with or without the pinned entry kept.
- Expected: T11c fails.
- Predicted outcome: T11c passes. Its filter is "every `minimumReleaseAgeExclude` entry that contains `@panpka/rapidcbs`" (plan :266). `'@panpka/*'` does not contain that string, so the "no pattern" leg never examines it.
- Evidence (source, read): pinned pnpm `dist/pnpm.mjs:153010-153029`, `parseVersionPolicyRule`. A pattern without `@version` returns `{ packageName: pattern, exactVersions: [] }`, so a name pattern is accepted. Line 153022 rejects `*` only when a version union is present. A bare pattern therefore exempts every version of every matching name, the same way a bare name does (advisor F2, CHANGELOG.md:1832).
- Affected scope: the ongoing supply-chain guard only. S3's own diff is still covered by the stage-1c diff check and by Gate 2.
- Closure condition (any fix that meets it closes the finding): T11c fails whenever pnpm-workspace.yaml holds any exclude entry other than the exact version-qualified pin that could match `@panpka/rapidcbs`. The simplest form is `expect(workspace.minimumReleaseAgeExclude).toEqual([`@panpka/rapidcbs@${pin.version}`])`, with a comment that a future exclusion for another package updates this assertion. Add a mutant MS3-36 (`'@panpka/*'` appended) that T11c kills.

### F2. EDITORIAL: the "stale citation" claim is itself wrong
- Plan :236 and :425 say plan v1's `src/lang/index.lazy.test.ts` "does not exist here". It does: `ls` on the worktree shows `src/lang/index.lazy.test.ts` (6584 B). `src/ts/process/utility/tests/utilityConversationNodeLoad.test.ts` (2119 B) also exists. Either one can serve as the T9/T27 pattern lead. Correct the Premises and Required tests text.

### F3. EDITORIAL: the bootstrap-tests risk rests on a wrong premise, but its conclusion holds
- The claim at plan :321 is "Under node `requestAnimationFrame` is absent, so the callback is not scheduled". The vitest default environment is happy-dom (vitest.config.ts:39), and happy-dom provides `requestAnimationFrame`. Two files run under jsdom (bootstrap.packSafeOrder, bootstrap.rendererRejection). So a test that reaches `loadedStore.set(true)` can run the first-frame callback and with it `syncRcbs(DBState.db)`.
- The conclusion still holds. All 33 `src/ts/bootstrap*.test.ts` files, firstRunRestore.test.ts and chatOrigin.bootRepairResidual.svelte.test.ts mock `stores.svelte` with a `DBState` (`{ db: {} }` or a getter that may return undefined). `isRcbsEffective` is null-safe (plan :69), and the loader has no runtime static imports. The call is therefore inert. Reword the risk. The S3-A7 run stays the guard.

### F4. EDITORIAL: the M7b kill by "R1 (f)" is not executed and not guaranteed
- Plan :242 and :282 credit R1 check (f) with killing M7b. R1 builds the real implementation only, and no step builds the M7b mutant (R4 is the only mutant build). Rolldown may also drop a side-effect-free `import {} from './engine'`. In that case the build is unchanged and (f) cannot fire, although nothing defective ships either.
- Reword: "if vitest keeps the side-effect import, T9 kills M7b; if the transform strips it, the build strips it too and the mutant is harmless." Or adopt non-blocking improvement 1, which kills M7b deterministically.

### F5. EDITORIAL: the expected observation for MS3-2 is wrong; the kill still holds
- For T27c the plan says MS3-2 means "state is not ready" (plan :245). Trace with a shared deferred D. Chain 1 adopts D before chain 3, so settle 1 runs first. Under the mutant, settle 1 drops. Settle 3 then still has `token === gen && state === 'loading'` and sets `ready`. The state is `ready` with the instance dropped. The kill comes from the leg's "no drop after resolution" assertion. State that this assertion is the killing one.

### F6. EDITORIAL: R1c command syntax
- `TAURI_ENV_DEBUG=true pnpm tauribuild` is bash syntax, and the R1 runs are on Windows. In PowerShell it is `$env:TAURI_ENV_DEBUG='true'; pnpm tauribuild`, followed by clearing the variable, so the next shape does not inherit it.

## Checks performed against the failure scenarios in the brief

| Scenario | Plan closure | Verdict and evidence |
|---|---|---|
| Dist check passes on a tampered wasm | (c) sha256 against pin.json, never node_modules; T10b decoy holds the same flipped bytes, so M8 is killed | holds. The sibling pattern compares to node_modules (util/checkScriptWorkerDist.mjs:19, :94); the plan deliberately does not |
| Missing or duplicated wasm | (a) exactly one `^rcbs-[A-Za-z0-9_-]+\.wasm$`; T10d/T10e; MS3-11 | holds. Same alphabet as the sibling's `GLUE_NAME` (checkScriptWorkerDist.mjs:16), which passes in CI today |
| The check silently checks nothing | CLI-only, no main guard, summary line, "6 of 6 run" required; T10a asserts each ok line; MS3-30 | holds |
| Notices missing from a release build | plugin `readFileSync` without try/catch (N2, MS3-31); (n) in dist; .dockerignore `!THIRD_PARTY_NOTICES.md` after `*.md` (.dockerignore:49); Docker uses `COPY . .` (Dockerfile:28) | holds |
| Loader imports engine code or fetches wasm while off | no static `./engine` edge; T9 with six off views; boot sync inert | holds (see F4 for M7b) |
| Toggle-off during init / trip while busy leaves the instance resident | tail retry in any state; settle re-check; trip only from ready | holds. Traced against index.js:281-329: a rejected init resets `g_init` before our settle, so the drop then returns true; an in-flight init returns false and is retried at settle |
| Release-age exclusion broader than 0.3.2 | version-qualified entry; T11c | the S3 diff is covered by 1c/Gate 2; the forward guard has a gap (F1) |
| ci.yml or another protected path beyond the approved step | one step after ci.yml:149-151; W2 counts exactly one; dependabot (MC-15812) and pnpm-workspace (MC-15811) authorized | holds; Gate 2 diff review confirms nothing else changes |
| S3 edits S1/S2 files | the S1/S2 list (DESIGN.md:363-364) is disjoint from the plan's file list; bootstrap.ts, .dockerignore and dependabot.yml are in no other stage's list | holds |

## Evidence (observations, this run)

- Hashes, recomputed from the extracted tarball (`sha256sum`, `stat`): `rcbs.wasm` sha256 9085eef73e716196292a642efaaff3ec51a886348cda390a6f5c0584e0e28cc0, 483454 B; `index.js` 2ec527920ff80577b6e468dde30da78c4460970b7a1d3fed60cd97a44b886271. Both equal plan :51-55.
- SDK surface: index.d.ts:66-133 has 13 required `RCBSHost` callbacks (getText … getModuleAssetLen) plus 5 optional ones, which matches the plan's 13 throwing stubs. The `env` object in index.js:70ff defines all 18 import names listed in plan v1 :35 (one definition each by grep). `createObjectURL` occurs 0 times in index.js. package.json: `exports` `.` (types/default) and `./rcbs.wasm` (plain string, so `createRequire().resolve` works), `sideEffects: false`, and no install scripts (`build`, `check`, `fmt`, `prepack` only).
- checkReleaseDist interplay: all 133 MEASURE/FAULT/OVERRIDE markers (util/checkReleaseDist.mjs:14-20) were tested against the glue text with `%TEMP%/risu-b715/rcbs3/g1r1/markers.cjs`: 0 hits. The engine chunk will not red `pnpm check:dist`.
- Build wiring: package.json:13-14 (`build` = `vite build --sourcemap`, `tauribuild` = `vite build`); tauri.conf.json:4 `beforeBuildCommand: pnpm tauribuild`; the only `pnpm build` call sites are ci.yml:143 and :177 and Dockerfile:37; vite.config.ts:55-57 is the debug shape; `worker.plugins` (:80) excludes top-level plugins.
- Bootstrap: bootstrap.ts:28 imports `DBState`; :66 imports `scheduleAfterFirstFrame`; the callback is at :579-582; afterFirstFrame.ts:14-25 does not schedule when hidden or when rAF is absent.
- Docker: .dockerignore:45-49 (`util`, two re-includes, `*.md`); viteConfigDockerContext.test.ts:12-31 picks up any `./util/...` import of vite.config.ts and will guard the plugin re-include; runnerDockerFiles.test.ts:209-212 is unaffected.
- No test pins `tauribuild`, dependabot.yml or pnpm-workspace.yaml (`git grep` and `grep -rn`: 0 matches). buildPipelineWorkflows.test.ts asserts only checkVersionAgreement placement in the `check` job (:37-47), so one added step does not break it.
- The eager-graph tests (rendererEagerGraph, polyfill, send, lua) do not forbid `ts/parser/rcbs/loader.ts` from the eager graph.
- pnpm policy: `parseVersionPolicyRule` (pnpm.mjs:153010-153040), cited in F1.

Execution versus reasoning: hashing, grep and the marker scan were executed. Everything about Vite/Rolldown output shape, oxc's handling of inline type imports and pnpm's install behaviour is reasoning from source, and R0-R4 are the plan's own settlement.

## Maintainer questions

None.

## Non-blocking improvements

1. Add an eager-graph reproducer `src/ts/parser/rcbs/tests/rcbsEagerGraph.test.ts`, following the repository convention in src/ts/process/luaEagerGraph.test.ts with `eagerGraphKit`. It would assert that `ts/parser/rcbs/loader.ts` is reached (positive control), that `ts/parser/rcbs/engine.ts` is not reached, and that no package spec starting with `@panpka/rapidcbs` is reached. eagerGraphKit's `STATIC_EDGE` treats `import { type X } from` as an edge (`(?!type\b)` follows only `import`), so the test kills M7 and M7b deterministically whatever the transform does. It also guards S4/S5 edits to parser.svelte.ts and host.ts, where a static engine import would break I1. Cost: one test of about 15 lines.
2. `.github/workflows/docker-check.yml` triggers on package.json, pnpm-lock.yaml, pnpm-workspace.yaml, vite.config.ts and .dockerignore (lines 7-22). It will therefore build the image on this PR with `pnpm build`: frozen install under the exclusion, plugin re-include and notices re-include. Cite its result at Gate 2 as execution evidence for W3 and the M3 compensation. Its paths omit `util/**` and `THIRD_PARTY_NOTICES.md`, so a later PR that touches only those does not run it. A missing file fails loudly in every build, so this is a note, not a guard to add.
3. Give the loader and engine identifiers and strings names that avoid checkReleaseDist's generic markers (for example `dbChanged`, `scanMs`, `findMs`). Minification keeps property names and strings.

## Simpler path (advisory, MC-777)

None found that removes a failure class. The complexity comes from the threat model: a pinned binary, an asset check on dist, a lazy gate and a three-shape build. The plan already applied the advisor's cuts. The only remaining structural cost is the notices plugin, with its two .dockerignore lines and N1/N2/W3. `public/THIRD_PARTY_NOTICES.md` would remove all of it, but O5 settled the root source, so this is not reopened.

## Rebuttals from the previous round

None (round 1).

## Artifacts (scratch, outside every repository)

- `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs3/g1r1/markers.cjs`: the checkReleaseDist marker scan against the glue text (reads two files, no writes).
- This report: `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs3/gate1-r1.md`.
