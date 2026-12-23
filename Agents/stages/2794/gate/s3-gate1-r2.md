[APPROVE]

# Gate 1 review, round 2: RapidCBS S3 (#2813), plan v3

Reviewer: opus-reviewer (dispatch rcbs3-g1r2). This is a fresh instance, independent of the designer, the advisor and the round 1 reviewer. The brief's "[ACCEPT]" maps to this role's token, [APPROVE].
Inputs:
- plan-v3.md (whole), plan-v2.md (by `diff`), gate1-r1.md (whole), Agents/mc/rcbs3.md (MC-15810..15812).
- Source: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs3`, HEAD 286b3e12a25ff836ee276ecbd2e704b25b1c7a8b. `git status --short` shows one untracked file (Agents/mc/rcbs3.md) and no node_modules.
- Extracted 0.3.2 tarball at `%TEMP%/risu-b715/rcbs3/pkgx`, read only.

No network, no pnpm/npm, no build, no vitest run.

## Summary

- Round 1 F1 is closed. Plan v3 replaces the substring filter with whole-list equality (`toEqual([`@panpka/rapidcbs@${pin.version}`])`, plan-v3:270) and adds mutant MS3-36 (`'@panpka/*'` or `'*'` appended, :323). The invariant now states the guard (:207). Today the workspace has no `minimumReleaseAgeExclude` key at all (pnpm-workspace.yaml read), so after stage 1a the list is exactly the one entry and the assertion passes on the real implementation.
- F2-F6 are applied correctly (table below).
- The v2-to-v3 diff touches only what the "Gate 1 r1 responses" table names (:397-409). The new statements hold against source. EG1 in particular is sound: the eagerGraphKit regex excludes whole-statement `import type` and `import(...)`, but counts `import { type X } from`.
- I found no new substantive defect in the critical contracts. One non-blocking improvement is below: T11c's coupling to `pin.version` at bump time.
- No Maintainer questions. No open new-risk holds.

## Findings

None (0 SUBSTANTIVE, 0 EDITORIAL).

## Round 1 findings: closure check

| r1 finding | plan-v3 location | check | result |
|---|---|---|---|
| F1 SUBSTANTIVE (T11c misses patterns) | :270 T11c, :323 MS3-36, :207 Invariants | Whole-list `toEqual`, with a comment for a future other-package entry. MS3-36 appends `'@panpka/*'` or `'*'` with the pinned entry kept, so equality fails. Base: pnpm-workspace.yaml at 286b3e12a has no exclude key (lines 1-26 read), so equality holds post-1a | CLOSED. The closure condition is met as r1 stated it |
| F2 stale-citation claim | :239, :444 | `ls src/lang/index.lazy.test.ts` exists in the worktree | ACCEPTED as applied |
| F3 rAF premise | :326 | Restates happy-dom as the default (vitest.config.ts:39 `environment: 'happy-dom'`) and the inert-call conclusion. The S3-A7 guard is kept | ACCEPTED as applied |
| F4 M7b kill by R1 (f) | :245, :246, :286 | The R1 (f) claim is gone. T9 is conditional. EG1 is added (verified below) | ACCEPTED as applied |
| F5 MS3-2 observation | :249 | The trace matches r1's: chain 1 drops first, chain 3 sets `ready`, and the "no drop after resolution" assertion kills it | ACCEPTED as applied |
| F6 R1c syntax | :161 | `$env:TAURI_ENV_DEBUG='true'; pnpm tauribuild; Remove-Item Env:TAURI_ENV_DEBUG`. vite.config.ts:55-57 compares `=== 'true'`. The `;` clears the variable even when the build fails | ACCEPTED as applied |

Rebuttals from round 1: none were offered. Plan v3 accepted every r1 finding.

## Diff v2 to v3: every changed statement checked

`diff plan-v2.md plan-v3.md` gives 16 hunks. All are listed here (COMPLETE).

1. :3 title, :5 inputs line, and the claim that "v3 changes only what the responses table names". I checked this claim against the diff: every hunk maps to a table row. Holds.
2. :98 "Names" line (r1 non-blocking 3). util/checkReleaseDist.mjs:14 holds `scanMs`, `findMs` and `dbChanged` in MEASURE_MARKERS (139 comma-separated tokens across :14-20). The examples are real. This is advisory guidance with no test, which is proportional.
3. :161 R1c. See F6 above.
4. :172 docker-check note (r1 non-blocking 2).
   - `.github/workflows/docker-check.yml:6-22` triggers on package.json, pnpm-lock.yaml, pnpm-workspace.yaml, vite.config.ts and .dockerignore, and also on `src/**`. It does not trigger on `util/**` or a root `*.md`. The plan's statement is accurate.
   - The Dockerfile copies pnpm-workspace.yaml at :13, before both frozen installs (:23 `--prod`, :30). The dependency lands in `dependencies` (package.json:24, :37-38), so the `--prod` install also exercises the exclusion. The "covers the frozen install under the exclusion" claim holds.
5. :188 adds EG1 to Expected files. Consistent with :246.
6. :207 supply-chain invariant. Consistent with :270.
7. :239 pattern leads. See F2.
8. :245-246, T9 and EG1. Verified against `src/lib/Utility/eagerGraphKit.ts` (whole, 41 lines):
   - `STATIC_EDGE = /(?:^|[;\n}])\s*(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"]([^'"]+)['"]/g`.
   - **Whole-statement `import type ... from './engine'`.** The lookahead rejects it, so it is not an edge. Stage 4 mandates exactly this form, so the real loader passes EG1.
   - **`import(...)`.** `\s+` after `import` rejects `import(`, so neither the dynamic import nor a `typeof import('./engine')` type is an edge.
   - **M7b `import { type X } from './engine'`.** `{` passes the lookahead, so it is an edge, and engine.ts's value imports of `@panpka/rapidcbs` and `@panpka/rapidcbs/rcbs.wasm?url` land in `packages` (non-relative specs).
   - **Positive control.** `src/main.ts:7` statically imports `./ts/bootstrap`, and `resolveSpec` resolves `./parser/rcbs/loader` to `loader.ts` (EXTS `.ts`).
   - **Existing tests.** None of the 9 eager-graph tests forbids the loader: rendererEagerGraph, utilityEagerGraph, stackMapperEagerGraph and polyfill.eagerGraph were read, and the other five only check named files.
   - EG1 holds as a deterministic M7/M7b reproducer on a mutant base.
9. :249 T27c. See F5.
10. :270 T11c. See F1.
11. :286 mutants row M7/M7b. Consistent with item 8.
12. :323 MS3-36. See F1.
13. :326 bootstrap risk. See F3.
14. :397-409 responses table. Its "where in v3" pointers match the hunks.
15. :444-445 premises correction and the REOPENED luaEagerGraph.test.ts entry. luaEagerGraph.test.ts is 16 lines and uses `eagerGraph()` with a 60 s timeout. EG1 "as luaEagerGraph does" inherits that.
16. :449 size note.

No changed statement introduces a defect.

## Fresh pass over the critical contracts (beyond r1)

Observations, read this run:

- **Wasm swap or change ships unnoticed.**
  - Check (c) compares the dist wasm sha256 to pin.json and never to node_modules (:126-127). T10b's decoy holds the same flipped bytes, so M8 is killed.
  - The glue cannot change without a lockfile integrity change (T11c) or a `patchedDependencies` patch (T11a `glueSha256`).
  - The top-level `strip()` plugin (vite.config.ts:34-36, include `**/*.(mjs|js|svelte|ts)`) also transforms node_modules JS. `grep console.|assert|debugger` on the 0.3.2 `dist/index.js` gives 0 matches, so stripping does not change glue behaviour.
- **Offline bundled asset, one fetch, only when effective.**
  - SDK `initPanpkaRcbs` (index.js:281-307) fetches `src` once per `g_init`. A second call while loading, or after success, returns the same promise. A rejection resets `g_init`. `dropPanpkaRcbs` (:319-329) returns false only while `g_busy` or while init is in flight.
  - `g_busy` is reset in a `finally` (:398-400), so a busy-drop failure is transient and the loader's tail retry covers it.
  - The `?url` precedent (`wasmoon/dist/glue.wasm?url` with the same top-level `wasm()` plugin, vite.config.ts:29) is checked in CI today by checkScriptWorkerDist.
- **Loader never imports the engine while off.** Covered by T9 and EG1 as above. The boot sync is `DBState.db`. `rapidCbsEngine` is absent until S2, and an upstream `.bin` cannot set it, so the call is inert.
- **Protected paths and stage ownership.**
  - ci.yml gets exactly one step after :151, as MC-15810 authorizes ("after the existing web build step"; ci.yml:143 is `pnpm build`).
  - MC-15811 lists the package. The plan narrows that to one version-qualified entry, which is stricter than the ruling and consistent with it ("the exact version pin, the lockfile integrity and the pinned wasm hash checks remain").
  - MC-15812 is the dependabot ignore.
  - No S1/S2/S4 file is in the Expected files list (:174-197).

Execution versus reasoning:
- **Executed:** `diff`, `grep`/`sed` reads and `git rev-parse`/`status`.
- **Reasoned from source:** everything about Vite/Rolldown chunk placement and the vitest transform. R0-R4 remain the plan's settlement of those, with stop branches.

## Maintainer questions

None.

## Non-blocking improvements

1. **T11c's `${pin.version}` coupling at bump time.** The plan says 0.3.3 and later wait the age again (:36, :207, L1 :357). The workspace leg asserts `[`@panpka/rapidcbs@${pin.version}`]`, so after a bump that only updates pin.json, T11c fails. The easiest edit that turns it green is exempting the new version in pnpm-workspace.yaml, which works against that intent.
   - Alternative: assert the literal `['@panpka/rapidcbs@0.3.2']`, the decided MC-15811 exemption. Have L1 say the bump ticket deletes the entry and changes this leg to "key absent or empty".
   - Benefit: the test no longer suggests a fresh exemption per bump. Cost: none.
   - It is bounded either way, because each bump is its own gated ticket (MC-15700 R4) whose reviewers see the workspace diff. Round 1 proposed the template form, so this is advisory only.

## Simpler path (advisory, MC-777)

None found. The remaining complexity follows from the threat model: a pinned third-party binary, a dist check over three build shapes, and a lazy gate. Plan v3 adds only one ~15-line reproducer (EG1) that reuses an existing kit, which replaces a non-deterministic kill claim with a deterministic one.

## Evidence (commands and reads, this run)

- `git -C <worktree> rev-parse HEAD`: 286b3e12a25ff836ee276ecbd2e704b25b1c7a8b. `git status --short`: `?? Agents/mc/rcbs3.md` only.
- `diff plan-v2.md plan-v3.md`: 16 hunks, all enumerated above (COMPLETE).
- Reads:
  - eagerGraphKit.ts (whole);
  - luaEagerGraph.test.ts (whole);
  - `grep "eagerGraph("` over src: 10 hits (9 tests and the kit), 4 tests' assertions read;
  - main.ts:7;
  - pnpm-workspace.yaml (whole, CRLF, no exclude key);
  - vite.config.ts (whole);
  - vitest.config.ts:1-50;
  - docker-check.yml:1-30;
  - Dockerfile COPY/RUN lines;
  - .dockerignore:40-52;
  - package.json `dependencies`, `devDependencies`, `build` and `tauribuild` lines;
  - ci.yml build/check lines (:143, :147, :151, :177);
  - checkReleaseDist.mjs:1-40 and the marker tokens;
  - Agents/mc/rcbs3.md;
  - pkgx `dist/index.js:270-335` and its `g_busy`/`finally` lines;
  - pkgx `dist/index.js` grep for console/assert/debugger: 0 matches.

## Artifacts

- This report: `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs3/gate1-r2.md`. No other files were written. The repository and the worktree were not modified.
