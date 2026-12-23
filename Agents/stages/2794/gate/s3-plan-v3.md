STATUS: PLAN READY

# Plan v3: RapidCBS S3 (#2813): pinned wasm dependency, dist integrity check, notices file, lazy loader

Base: worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs3` at 286b3e12a (origin/main), no node_modules. Paths are relative to it. Design: `Agents/stages/2794/DESIGN.md` v8 (S3 at :125-145). Decisions: MC-15700 (R4), MC-15706, MC-15707, MC-15201, MC-15810, MC-15811, MC-15812 (all `Kind: product ruling`, Agents/mc/rcbs3.md). Inputs: plan-v1.md, advisor-1.md (PROCEED WITH CHANGES), the orchestrator's dispositions, and gate1-r1.md ([REJECT]: F1 substantive, F2-F6 editorial). v3 changes only what the "Gate 1 r1 responses" table names. Nothing was run in the repository. Every test is DESIGNED, NOT DEMONSTRATED. Tier 2 (build pipeline, supply chain). Gate 2 goes to opus-reviewer.

## Summary
- Add `@panpka/rapidcbs` at exactly `0.3.2`. First commit a version-qualified `minimumReleaseAgeExclude: ['@panpka/rapidcbs@0.3.2']` to pnpm-workspace.yaml (MC-15811), then install non-interactively, then check the diffs.
- `src/ts/parser/rcbs/pin.json` is the single pin, read by the script with a JSON parse and imported by the tests [DC-S3, F4]. engine.ts is a stub inside the lazy chunk. loader.ts holds the state machine and `sync(view)`.
- `util/checkRcbsDist.mjs` is CLI-only, like its sibling (F3). It runs six checks: (a) one wasm asset, (c) its sha256, (e) exactly one script names it (that file is the engine chunk, F1), (f) no html names that chunk, (g) no Blob URL in the chunk, (n) the notices file. It ends with a summary line and fails unless all six ran and passed. `tauribuild` chains it, and ci.yml gains one step (MC-15810).
- Notices: the root `THIRD_PARTY_NOTICES.md` is the source (O5). A top-level Vite plugin emits it to the dist root and fails loudly when the file is missing. .dockerignore gets two re-includes.
- Reachability: one boot `sync(DBState.db)` goes last in bootstrap's `scheduleAfterFirstFrame` callback, after the settle call (O1 option A, F5e).
- dependabot ignores the package (MC-15812). S4 adds the `setValue` -> `sync` call (O2; an owed row in STAGE_HANDOFF).
- Real-build evidence runs on three output shapes, at least one on Windows, with decision branches (R1-R4).
- No open product questions. The advisor's M1-M3 are leftovers, not S3 scope.

## Requirements and scope
- R-S3.1: exact dependency with a lockfile. The wasm is bundled offline through `?url`, as glue.wasm is (scriptings.ts:5) [DESIGN S3]. The release-age exemption is version-qualified [MC-15811, F2].
- R-S3.2: pin.json holds the version, the wasm sha256 and length, the 18 `env.*` import names and the 6 export names (DESIGN :127-131), plus the [DC-S3] fields `glueSha256` and `tarballIntegrity`.
- R-S3.3 (A9): every Tauri build, and PR CI, fails when the shipped wasm differs from the pin, when the wasm is missing or duplicated, when anything besides the one lazy chunk references it, when that chunk is named in html, when it builds a Blob URL, or when the notices are missing or lack the required strings.
- R-S3.4: notices per MC-15707 and F7. Legal.svelte is untouched.
- R-S3.5: the loader has the states `off | loading | ready | failed | tripped` plus `lastEffective`. The engine module is never imported while the setting is not effective (I1, R1). No render awaits a load. Unticking drops the instance, at once or when the in-flight init resolves (F7, A7). Every change of the effective value runs the reset hooks (MC-15706). `sync` never throws.
- R-S3.6: dependabot ignores `@panpka/rapidcbs` (MC-15812).
- Out of scope:
  - parser.svelte.ts, database.svelte.ts, advancedSettingsData.ts and locales (S1/S2);
  - host.ts, the route, the cache, the breaker logic and the attempt (S4);
  - the GPL text in binaries (M1), a source mirror (M2), a Docker-side check (M3);
  - any runtime hash check before compile;
  - protected paths (.claude/settings.json, docs/branding, Legal.svelte, ToS, Privacy).
  - ci.yml gains exactly one step and nothing else (MC-15810).

## Approach and stages
One PR, in this order.

1. **Release-age exclusion, then install (F2, MC-15811).**
   - a. Hand-edit pnpm-workspace.yaml directly under `minimumReleaseAge: 4320`. Add a one-line comment naming MC-15811, the publish time 2026-12-23T08:17Z, and that the entry is version-qualified so any later version waits again. Then add:
     ```
     minimumReleaseAgeExclude:
       - '@panpka/rapidcbs@0.3.2'
     ```
     Keep LF/CRLF as the file has it. Never a bare name or a pattern (DO NOT 1).
   - b. From the agent's non-interactive shell only (never a TTY, DO NOT 2), run `pnpm add --save-exact @panpka/rapidcbs@0.3.2` with the pinned pnpm (package.json:5). The decision branches are R0 in "Real-build evidence".
   - c. Diff checks:
     - package.json: one dependency line, between `@noble/hashes` (:37) and `@risuai/ccardlib` (:38), with EOL preserved.
     - pnpm-lock.yaml: only the importer entry and the `@panpka/rapidcbs@0.3.2` package and snapshot entries. `resolution.integrity` equals `sha512-FW9zpLwDGh6Xb2iPUH+aCC/p7B45NNvB+SSNRNe4bUTycR3Jb8Gw+OKOUpwS13PKfqwhjGlqJbPxDUC37IyB3Q==`.
     - pnpm-workspace.yaml: exactly the hand-written key and entry, with no other added entries, keys or reordering.
   - d. `pnpm install --frozen-lockfile` passes. Confirm that the lockfile has no `requiresBuild` for the package and that `pnpm ignored-builds` does not list it.
   - e. Commit pnpm-workspace.yaml with the dependency. CI, the Dockerfile (:13 COPY, :23/:30 frozen installs) and every release workflow depend on it until 2026-12-26T08:17Z.
2. **pin.json** (`src/ts/parser/rcbs/pin.json`) [DC-S3 refinement of DESIGN :127 "pin.ts", F4]. It is the only copy of the pinned values; no runtime code imports it. Keys:
   - `version` `"0.3.2"`;
   - `wasmSha256` `"9085eef73e716196292a642efaaff3ec51a886348cda390a6f5c0584e0e28cc0"`;
   - `wasmLength` `483454`;
   - `wasmImports`: the 18 `env.*` names from plan v1 :35, as `"env.<name>"`;
   - `wasmExports` `["memory","ctx_buf","out_len","out_ptr","render","src_buf"]`;
   - `glueSha256` `"2ec527920ff80577b6e468dde30da78c4460970b7a1d3fed60cd97a44b886271"`;
   - `tarballIntegrity` (the sha512 above).

   R4: a version bump changes every field together. The script uses only `version`, `wasmSha256` and `wasmLength`; the rest are for tests. Keep `glueSha256` and `tarballIntegrity`: they catch different changes (F4).
3. **engine.ts stub** (`src/ts/parser/rcbs/engine.ts`). It is the only module that imports the SDK. It imports `initPanpkaRcbs`, `dropPanpkaRcbs` and the types, plus `rcbsWasmUrl from '@panpka/rapidcbs/rcbs.wasm?url'`. It exports:
   - `type RcbsHostSurface = RCBSHost<RCBSArgs>`;
   - `loadEngine(): Promise<void>`, which returns `initPanpkaRcbs(rcbsWasmUrl, stubHost)`;
   - `dropEngine(): boolean`, which returns `dropPanpkaRcbs()`.

   `stubHost` is module-private; its 13 required callbacks each throw `Error('RapidCBS host is not wired')`. The module holds no Memory or instance (I7). S4 replaces the stub with host.ts and adds the attempt (DESIGN :254-257). With `sideEffects: false`, the unused `rcbsChatParser` is tree-shaken in S3 (F1).
4. **loader.ts** (`src/ts/parser/rcbs/loader.ts`).
   - **Imports.** No static runtime import of `./engine`. Type imports use the whole-statement `import type` form, because `verbatimModuleSyntax` (tsconfig.json:12) keeps an inline `import { type X }` as a side-effect import.
   - **Exports:**
     - `RcbsSettingView = { useExperimental?: boolean; rapidCbsEngine?: boolean }`;
     - `isRcbsEffective(view?: RcbsSettingView | null)`, which is `view?.useExperimental === true && view?.rapidCbsEngine === true` and never throws (F5e);
     - `sync`, `tripRcbs`, `readyEngine`, `rcbsLoaderState` and `onRcbsReset(hook): () => void`.
   - **Module state:**
     - `state` (initially `'off'`);
     - `lastEffective` (initially `false`);
     - `gen`;
     - `engine` (the module namespace, or undefined);
     - `dropPending` (initially `false`).
   - **`sync(view): RcbsLoaderState`.** It is synchronous, never returns a promise and never throws.
     1. Compute `eff = isRcbsEffective(view)`.
     2. If `eff !== lastEffective`, set `lastEffective = eff`, `gen++` and `state = 'off'`, then `dropPending = !eff`. A change to off only marks the drop (F5c). A change to on clears `failed` and `tripped`, so a re-toggle retries (A5/A7). The flag `changed` is set.
     3. Tail (F5a, one rule):
        - if `dropPending`, call `requestDrop()`;
        - else if `lastEffective && state === 'off'`, call `startLoad()`.
     4. If `changed`, run each reset hook in try/catch, now that the state fields are final (F5d). The catch logs with `console.error`; the build's strip plugin (vite.config.ts:34-36) removes that, so errors are logged in dev and tests only (F5f, MC-15706 silent).
     5. Return `state`.
   - **`startLoad()`** (internal, fire-and-forget) [DC-S3: sync starts the load]:
     - Set `state = 'loading'` and `token = gen`, then call `import('./engine')`.
     - When the import resolves: set `engine = m`. If `!lastEffective`, stop; `loadEngine` is never called. Otherwise call `m.loadEngine()`.
     - Settle, on resolve or reject:
       - if `!lastEffective`, set `dropPending = true`;
       - if `dropPending`, call `requestDrop()`;
       - else on resolve, if `token === gen && state === 'loading'`, set `state = 'ready'`;
       - else on reject, if `token === gen && state === 'loading'`, set `state = 'failed'`.
     - Every rejection is caught. A stale token whose setting is still on does nothing, because the SDK shares one `g_init` (index.js:281-307).
   - **`requestDrop()`.** With no `engine`, set `dropPending = false`. Otherwise `dropPending = !engine.dropEngine()`. `dropPanpkaRcbs` returns false while init is in flight or a render is busy, and it cannot throw (index.js:319-329).
   - **`tripRcbs()`.** Acts only from `ready` (F5b): set `state = 'tripped'` and `dropPending = true`, then call `requestDrop()`. Any other state is a no-op. A failed drop is retried by the next `sync` tail, in any state (F5a).
   - **`readyEngine()`** returns the module only when `ready`.
   - **Comment.** The comment above the module states that hooks must not call `sync`.
   - **Names.** Identifiers and strings in loader.ts and engine.ts avoid checkReleaseDist's generic markers (util/checkReleaseDist.mjs:14-20, for example `dbChanged`, `scanMs`, `findMs`), because minification keeps property names and strings.
5. **Reachable caller (O1 option A, F5e).** In `src/ts/bootstrap.ts`:
   - Add `import { sync as syncRcbs } from './parser/rcbs/loader'`.
   - As the last statement of the existing `scheduleAfterFirstFrame` callback, after `getActiveStore2Save()?.deferredPrevious?.settle('frame')` (bootstrap.ts:579-582), add `syncRcbs(DBState.db)`. `DBState` is already imported (bootstrap.ts:28).
   - Until S2 adds the field, this is an inert no-op (F5g).
   - The callback does not run on a hidden page (afterFirstFrame.ts:18). That is acceptable: S4's dispatcher syncs on every dispatch, and a `.rtb` restore reloads the page (DESIGN :136).
6. **util/checkRcbsDist.mjs** (F3, F8). It is CLI-only with no exports and no main-module guard, and it runs top-level unconditionally, as util/checkScriptWorkerDist.mjs does.
   - Usage: `node util/checkRcbsDist.mjs [--pin <file>] [directory]`.
   - Defaults:
     - directory `dist`, relative to the cwd, like the sibling and like Vite's outDir. tauribuild and CI both run at the repository root.
     - pin `fileURLToPath(new URL('../src/ts/parser/rcbs/pin.json', import.meta.url))`, so the default pin never depends on the cwd.
   - Pin validation:
     - the pin is read with `JSON.parse`, which is EOL-neutral (F4, MISSED INSIGHT 2);
     - `version` must match `^\d+\.\d+\.\d+$`;
     - `wasmSha256` must match `^[0-9a-f]{64}$`;
     - `wasmLength` must be a positive integer.
   - Exit codes:
     - 0: all six checks ran and passed;
     - 1: any check failed or did not run;
     - 2: missing directory, missing or malformed pin, or unknown option.
   - Output: one line per check, `checkRcbsDist (<id>) ok|FAILED: <text>`, then `checkRcbsDist: <n> of 6 checks run, <m> failed`. It never prints file contents.
   - The file list is recursive. Script files are `.js` and `.mjs`; html files are `.html`. `.map`, `.css`, `.json`, `.webmanifest` and `.txt` are never scanned (F8).
   - The checks:
     - (a) Exactly one file whose basename matches `^rcbs-[A-Za-z0-9_-]+\.wasm$`. If this fails, (c) to (g) do not run.
     - (c) Its sha256 equals `wasmSha256`. The message prints the observed and pinned byte lengths; the separate length check (b) is cut.
     - (e) Exactly one script file contains the wasm basename (that file is the engine chunk, F1), and no html file contains the basename. Zero script files, or two or more, fail. If this fails, (f) and (g) do not run.
     - (f) No html file contains the engine chunk's basename, so it is neither the entry nor modulepreloaded.
     - (g) The engine chunk does not contain `createObjectURL`.
     - (n) `<dir>/THIRD_PARTY_NOTICES.md` exists and contains `@panpka/rapidcbs`, the pin `version`, `GPL-3.0-or-later` and `https://github.com/panpka/rapidcbs`. These are script constants, except the version. Byte equality and the `--notices` option are cut (F8).
   - The script never reads node_modules (M8).
7. **Notices (F7, O5).**
   - **Root `THIRD_PARTY_NOTICES.md`:**
     - component `@panpka/rapidcbs` 0.3.2, used only when the experimental RapidCBS setting is on;
     - licence GPL-3.0-or-later;
     - a copyright line as upstream states it. The package carries no author or copyright field (tarball package.json read), so this is `TODO(evidence)` unless the coder evidences it;
     - a sentence that `rcbs.wasm` and the JS glue ship unmodified from the npm package;
     - where the licence text is: the GPL-3.0 text URL, and the fact that the app's own LICENSE is GPL-3.0;
     - source `https://github.com/panpka/rapidcbs` (package directory `pkgs/risu-sdk`), plus the exact 0.3.2 tag or commit if evidenced, else `TODO(evidence)`;
     - no hashes.
   - **`util/thirdPartyNoticesPlugin.mjs`.** It exports `thirdPartyNoticesPlugin(sourcePath?)`, a plugin with `name` and `apply: 'build'`.
     - `configResolved(config)` records `config.root`.
     - `generateBundle` reads `sourcePath ?? join(root, 'THIRD_PARTY_NOTICES.md')` with `readFileSync` and no try/catch, so a missing file fails the build loudly. It then calls `this.emitFile({ type: 'asset', fileName: 'THIRD_PARTY_NOTICES.md', source })`.
     - Resolving from `config.root` rather than `import.meta.url` avoids depending on how Vite bundles config imports.
   - **vite.config.ts.** One import and `thirdPartyNoticesPlugin()` in the top-level `plugins` only, never in `worker.plugins` (F7).
   - **.dockerignore.**
     - Add `!util/thirdPartyNoticesPlugin.mjs` beside the two existing plugin re-includes (:47-48).
     - Add `!THIRD_PARTY_NOTICES.md` on the line after `*.md` (:49).
   - Tauri packages `frontendDist ../dist` (tauri.conf.json:5), so the file reaches the APK and desktop bundles.
8. **Wiring.**
   - package.json `tauribuild`: `vite build && node util/checkRcbsDist.mjs`. tauri.conf.json:4 runs it as `beforeBuildCommand` for every Tauri CLI build. The advisor found no config that overrides it (F9).
   - ci.yml (MC-15810): one step at the end of the `check` job, after "Check the script worker and its glue" (:149-151). It carries a one-line comment, `name: Check the RapidCBS wasm and notices in the build` and `run: node util/checkRcbsDist.mjs`, with no `if` and no `continue-on-error`.
   - .github/dependabot.yml (MC-15812): under the npm `ignore` list, after the svelte entry (:29-30), add the comment `# update by hand: each bump is its own ticket that updates the pin (MC-15812)` and `- dependency-name: '@panpka/rapidcbs'`.
9. **Agents/stages/2813/STAGE_HANDOFF.md** with the leftovers below.

### Real-build evidence (F6; advisor NEXT INVESTIGATION 1-4)
This is diagnostic execution evidence. The coder runs it in the worktree on Windows (the CRLF tree, MISSED INSIGHT 2) and records commands, asset and chunk names and the check output. PR CI repeats R1a on ubuntu.
- **R0 (NI-3), the install in stage 1b:**
  - Succeeds, integrity equals the pin, and the workspace diff is the one entry: proceed.
  - Aborts with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION` or `ERR_PNPM_NO_MATURE_MATCHING_VERSION`: stop and hand back BLOCKED with the pnpm error text. Do not switch to a bare name.
  - Integrity differs: INCIDENT, stop.
  - pnpm-workspace.yaml gained anything else: restore the hand-written state of that file and report it.
- **R1a `pnpm build`** (`vite build --sourcemap`), then `node util/checkRcbsDist.mjs`.
- **R1b `pnpm tauribuild`** (`vite build`, with the chained check).
- **R1c, debug shape**: in PowerShell, `$env:TAURI_ENV_DEBUG='true'; pnpm tauribuild; Remove-Item Env:TAURI_ENV_DEBUG`. This gives no minification and maps on (vite.config.ts:55-57). Clearing the variable keeps the next shape from inheriting it.
- **For each shape (NI-1):**
  - Exactly one `assets/rcbs-<hash>.wasm`, and exactly one script naming it, not named in index.html: proceed.
  - Two scripts name it, or the entry does: the URL module was hoisted. Stop and report the chunk graph before changing any check.
  - No wasm: the boot sync import was dropped or the dynamic import was inlined. Re-check stage 5.
  - R1c fails (NI-4): fix the check before the PR opens. CI does not cover this shape.
- **R2 (NI-2, diagnostic):** search the R1b dist scripts for `re-entrant render call`.
  - Absent, as expected: F1 confirmed.
  - Present: record it. The marker cut stands on fragility grounds.
- **R3:** copy the R1b dist to %TEMP%, flip one wasm byte, run the check with that directory: exit 1 with `(c) FAILED`.
- **R4 (MS3-23):** in a scratch copy under %TEMP%, never the worktree, remove the bootstrap `syncRcbs` call. Build with `node node_modules/vite/bin/vite.js build`, not pnpm through a junction. The check exits 1 at (a). Afterwards check the shared node_modules `monaco-editor` patch state.
- **Gate 2 evidence (CI, no extra work).** `.github/workflows/docker-check.yml` triggers on package.json, pnpm-lock.yaml, pnpm-workspace.yaml, vite.config.ts and .dockerignore, so it builds the image on this PR. That build covers the frozen install under the exclusion, the plugin re-include and the notices re-include. Cite its result at Gate 2 as execution evidence for W3 and the M3 compensation. Its paths omit `util/**` and `THIRD_PARTY_NOTICES.md`; a missing file still fails every build loudly (N2), so no guard is added.

## Expected files
- **Modified:**
  - package.json: the dependency and `tauribuild`;
  - pnpm-lock.yaml (generated);
  - pnpm-workspace.yaml: comment plus `minimumReleaseAgeExclude` (MC-15811);
  - vite.config.ts: 1 import, 1 plugin entry [DC-S3];
  - .dockerignore: 2 lines [DC-S3];
  - .github/workflows/ci.yml: 1 step (MC-15810);
  - .github/dependabot.yml: 1 comment, 1 entry (MC-15812);
  - src/ts/bootstrap.ts: 1 import, 1 call (O1).
- **New:**
  - src/ts/parser/rcbs/pin.json, engine.ts and loader.ts;
  - src/ts/parser/rcbs/tests/loader.test.ts (T9, T27a-k);
  - src/ts/parser/rcbs/tests/pin.test.ts (T11a, T11c);
  - src/ts/parser/rcbs/tests/rcbsEagerGraph.test.ts (EG1);
  - util/checkRcbsDist.mjs and util/checkRcbsDist.test.ts (T10*, T11d);
  - util/thirdPartyNoticesPlugin.mjs;
  - util/rcbsBuildWiring.test.ts (W1-W4, N1, N2);
  - THIRD_PARTY_NOTICES.md;
  - Agents/stages/2813/STAGE_HANDOFF.md.
- **Not touched:**
  - tauri.conf.json, labeler.yml and everything S1/S2/S4 own;
  - Legal.svelte and the other protected paths;
  - the Dockerfile.

## Invariants and compatibility
- **I1/R1.** While the setting is not effective, `./engine` is never imported, so neither the glue nor the wasm is fetched. A new user, or an upstream `.bin`, has the field absent, so the engine is off. No migration (MC-350).
- **No render awaits a load.** `sync` is synchronous and never throws. The glue and the wasm exist only in the lazy chunk: checks (e) and (f) hold that in the build, and T9 holds it at module level.
- **I7.** No module of ours holds a Memory or an instance.
- **I8.** The only request is the same-origin asset fetch in `initPanpkaRcbs` (index.js:288), and only when the setting is effective. No CDN; the CSP stays null.
- **Data compatibility.** Upstream data and formats are unchanged, and S3 adds no persisted field (MC-175/223/774).
- **Release invariant, reworded (F9).** Every build through the Tauri CLI checks what it packages, because `beforeBuildCommand` runs `pnpm tauribuild`; this covers desktop, Android, debug and CodeQL. PR CI checks the `pnpm build` output. The Docker image (`pnpm build`, Dockerfile:37) is not checked at build time (M3, accepted limitation). Its compensation is the same lockfile, a frozen install and the PR CI check on the same commit.
- **Supply chain.**
  - The version-qualified exclusion keeps 0.3.3 and later under the 3-day age. T11c pins the whole `minimumReleaseAgeExclude` list to exactly `['@panpka/rapidcbs@0.3.2']`, so a broadening entry such as `'@panpka/*'` or `'*'` fails it.
  - The exact pin is guarded by T11c, and the lockfile integrity by T11c and pnpm's frozen install.
  - The installed glue hash catches a future `patchedDependencies` patch.
  - No install scripts and no `requiresBuild`.

## Acceptance scenarios
- **S3-A1:** while off, including the boot sync and an undefined view, no engine module is imported (T9).
- **S3-A2:**
  - Ticking starts a background load and returns at once.
  - Unticking mid-load drops at resolution.
  - A failure means `failed` until a re-toggle retries.
  - A trip while busy drops at the next sync (T27).
- **S3-A3:** every change of the effective value runs the reset hooks after the state fields are final (T27d).
- **S3-A4:** R1a-c: each shape's check exits 0 and prints six ok lines plus `6 of 6 checks run, 0 failed`. `dist/assets/rcbs-*.wasm` and `dist/THIRD_PARTY_NOTICES.md` exist.
- **S3-A5 (A9):** each of the following makes the check exit 1: a flipped wasm byte, no wasm, two wasm files, the name in a second script or in html, the engine chunk named in html, a Blob URL in the chunk, missing notices or a missing notices string. tauribuild and CI run the check (W1, W2, R3).
- **S3-A6:** the installed bytes equal the pin. The spec is exactly `0.3.2`. The lockfile integrity equals the pin. The workspace exclusion is the single version-qualified entry, and `minimumReleaseAge` is still 4320 (T11).
- **S3-A7:** these pass:
  - `pnpm check`;
  - targeted vitest on the new tests;
  - `util/viteConfigDockerContext.test.ts`, `util/checkScriptWorkerDist.test.ts` and `util/buildPipelineWorkflows.test.ts`;
  - all `src/ts/bootstrap*.test.ts` plus `src/ts/drive/tests/firstRunRestore.test.ts` and `src/ts/process/tests/chatOrigin.bootRepairResidual.svelte.test.ts`.

## Required tests
All are DESIGNED, NOT DEMONSTRATED.

"Mutant base" means the S3 implementation with the named mutant applied, in scratch only. A new-file test cannot reproduce against 286b3e12a, where its imports are missing and the failure would be setup only, so each one's reproducer base is its mutant.

T9 and T27 use `vi.mock('../engine', factory)` with `vi.hoisted` counters:
- `imported`, incremented in the factory;
- `loadEngine`, which returns a controllable deferred;
- `dropEngine`, which returns a settable boolean and defaults to `false` while the deferred is pending.

They use `vi.resetModules()` and a fresh loader import per test, and settle with `vi.dynamicImportSettled()` plus a microtask flush. Pattern leads: `src/lang/index.lazy.test.ts` (plan v1's citation, which exists) and `src/ts/process/utility/tests/utilityConversationNodeLoad.test.ts`.

T10 spawns the script with `spawnSync(process.execPath, [SCRIPT, '--pin', <scratch pin>, <dir>], { cwd: <temp dir> })`, as the sibling test does (checkScriptWorkerDist.test.ts:33-36). The fixtures follow Vite's output shape: `assets/rcbs-AbC_1.wasm` holding synthetic bytes, `assets/engine-x.js` with the line `const u = "/assets/rcbs-AbC_1.wasm";`, an `index.html` that links `assets/index-y.js` only, `assets/index-y.js`, and `THIRD_PARTY_NOTICES.md` holding the four strings. The scratch pin.json carries the synthetic hash and length.

| id | scenario | class | pre-fix base, expected failure | fixture |
|---|---|---|---|---|
| T9 | Loader imported; `sync` with `undefined`, `null`, `{}`, `{useExperimental:true}`, `{rapidCbsEngine:true}`, `{useExperimental:true,rapidCbsEngine:false}`. Each returns `'off'` without throwing. After settling, `imported === 0`. Positive control: an effective sync then gives `imported === 1` | reproducer | M7 (static `import {loadEngine} from './engine'`) and M7b (inline `import { type ... }`): `imported` is 1 at loader import. MS3-28 (`view.useExperimental` without `?.`): throws on `undefined`. M7b is killed here only if the vitest transform keeps the side-effect import. If the transform strips it, the build strips it too and the mutant is harmless; EG1 kills M7b deterministically either way | vi.mock spy |
| EG1 | `eagerGraph()` from `src/lib/Utility/eagerGraphKit`, as src/ts/process/luaEagerGraph.test.ts does: `ts/parser/rcbs/loader.ts` is reached (positive control, through bootstrap.ts); `ts/parser/rcbs/engine.ts` is not reached; no package spec starting with `@panpka/rapidcbs` is reached. It also guards later S4/S5 edits | reproducer | M7 and M7b: eagerGraphKit's `STATIC_EDGE` counts `import { type X } from` as an edge, so `engine.ts` and the `@panpka/rapidcbs` specs are reached whatever the transform does | real source graph |
| T27a | On, import settles, init pending; off: exactly one `dropEngine` call during that sync (returns false). Resolve: exactly one more drop; state `off`; `readyEngine()` undefined | reproducer | M38: no drop after resolution, count stays 1. MS3-25 (the change branch also drops): 2 calls during the off sync | deferred init |
| T27b | On, then off before the import settles: `loadEngine` is never called | reproducer | MS3-5: the import callback skips the effective check, so `loadEngine` is called once | deferred import |
| T27c | On, off, on before resolution, then resolve: state `ready`, no drop after resolution | reproducer | MS3-2: the stale-token resolution drops anyway. Chain 1 settles first and drops; chain 3 still sets `ready`, so the state stays `ready` with the instance dropped. The "no drop after resolution" assertion is the one that kills it | shared deferred |
| T27d | A hook runs once per change in both directions and never on an unchanged sync. A throwing hook neither stops the others nor makes sync throw. A hook reading `rcbsLoaderState()` on ready->off sees `'off'` and on off->on sees `'loading'` | reproducer | MS3-1 (hooks only on off). MS3-6 (rethrow). MS3-24 (hooks before the state update): it sees `'ready'` | spies |
| T27e | Init rejects: `failed` and no unhandled rejection (the vitest default fails on one). An unchanged sync does not retry. Off then on retries (`loadEngine` count 2) | reproducer | MS3-3: re-toggle keeps `failed`, count 1 | rejecting deferred |
| T27f | `tripRcbs()` from ready, drop returns true: `tripped`, drop called. An unchanged sync keeps `tripped` and starts no load. Re-toggle loads again | reproducer | MS3-7: trip without drop | stub |
| T27g | sync returns `'loading'` synchronously while the import is unsettled | compatibility guard: passes before and after; pins the no-await contract | none | deferred |
| T27h | Ready, then off while drop returns false: the next unchanged off sync calls drop again | reproducer | MS3-8: no retry, drop count stays 1 | stub |
| T27i | (F5a) Ready, `tripRcbs()` while drop returns false (busy render): `tripped`. Set drop to true; an unchanged effective sync calls drop again and starts no load | reproducer | MS3-26 (v1 rule: pending drop retried only while off): drop count stays 1 | stub |
| T27j | (F5b) `tripRcbs()` while `loading`: no-op (state `loading`, no drop); resolve gives `ready` | reproducer | MS3-27: trip accepted from loading, state `tripped` | deferred |
| T27k | No `sync` path rejects or throws for any of the views in T9 combined with state transitions a-j. Asserted as part of a-j through `expect(() => sync(...)).not.toThrow()` wrappers | compatibility guard | none | — |
| T10a | Synthetic pass; cwd is a temp dir with no node_modules: exit 0, the lines `(a) ok`, `(c) ok`, `(e) ok`, `(f) ok`, `(g) ok` and `(n) ok`, and `6 of 6 checks run, 0 failed` | reproducer | M8 (hashes the installed file): exits 2 or 1. MS3-9 (hard-coded real hash): `(c) FAILED`. MS3-30 (a main-module guard that is false under spawn): no ok lines | synthetic dist |
| T10b | One flipped wasm byte. The temp cwd holds `node_modules/@panpka/rapidcbs/dist/rcbs.wasm` with the same flipped bytes as dist: `(c) FAILED`, exit 1 | reproducer | M8: comparing with the installed copy passes. Plan v1 had the decoy holding the pinned bytes, which would not kill M8 | synthetic |
| T10d / T10e | No wasm: `(a) FAILED`, summary `2 of 6 checks run, 1 failed` (only (a) and (n) run), exit 1. A second `rcbs-Z.wasm` with the same bytes: `(a) FAILED` | reproducer | MS3-11: (a) counts "at least one" | synthetic |
| T10f | Basename also in `assets/index-y.js`: `(e) FAILED`. f2: `index.html` has `<link rel="preload" href="/assets/rcbs-AbC_1.wasm">`: `(e) FAILED`. f3: no script names it: `(e) FAILED` | reproducer | MS3-12 ((e) removed). MS3-33 ((e) ignores html): f2 passes | synthetic |
| T10g | Basename only added to `assets/index-y.js.map`: passes | compatibility guard: maps are never scanned; guards the sourcemap shape against a false red. Passes before and after | none | synthetic |
| T10h | `createObjectURL` in `engine-x.js`: `(g) FAILED`. In `index-y.js` only: passes | reproducer | MS3-14: (g) removed, or (g) scans every script, which fails the pass leg | synthetic |
| T10j | `index.html` has `<link rel="modulepreload" href="/assets/engine-x.js">`: `(f) FAILED` | reproducer | MS3-16: (f) removed | synthetic |
| T10k | Notices missing; notices without `0.3.2`; notices without `GPL-3.0-or-later`: each `(n) FAILED` | reproducer | MS3-17: (n) removed | synthetic |
| T10l | Exit 2 on each of: missing directory; unknown option; missing pin; pin that is not JSON; pin with a 63-hex `wasmSha256`; pin with `wasmLength: "483454"`. Never `ok` or `FAILED` lines | reproducer | MS3-29: shape validation dropped, so the 63-hex pin exits 1, not 2 | synthetic |
| T10m | The pin written with CRLF line endings: exit 0 | compatibility guard: JSON is EOL-neutral; passes before and after (F4) | none | synthetic |
| T10n | No output line contains a distinctive string planted in the wasm, the chunk or the notices | compatibility guard | none | synthetic |
| T11a | Installed package, resolved through `createRequire(import.meta.url).resolve('@panpka/rapidcbs/rcbs.wasm')`. `package.json` and `index.js` are derived from that path (F5 trap: `package.json` is not in `exports`). sha256 and length equal the pin. `WebAssembly.Module.imports/exports` names (compile only, never instantiated) equal the pin as sets with counts 18 and 6. `index.js` sha256 equals `glueSha256`. Package version equals `version`, with no `preinstall/install/postinstall` | compatibility guard: fails only on a dependency change | none | node_modules bytes |
| T11c | package.json `dependencies['@panpka/rapidcbs'] === pin.version`. pnpm-lock.yaml (`yaml` parse): importer specifier and version `0.3.2`; package `resolution.integrity === pin.tarballIntegrity`; no `requiresBuild`. pnpm-workspace.yaml: `minimumReleaseAge === 4320`, and `expect(workspace.minimumReleaseAgeExclude).toEqual([`@panpka/rapidcbs@${pin.version}`])`, the whole list. A comment states that a future exclusion for another package updates this assertion | compatibility guard for the first three; the workspace leg is a reproducer on a mutant base | MS3-32 (entry changed to the bare name), MS3-35 (`minimumReleaseAge` lowered) and MS3-36 (`'@panpka/*'` or `'*'` appended): each fails | real files |
| T11d | The real script with the default pin (no `--pin`), cwd a temp dir, on a synthetic dist holding a copy of the installed wasm, a chunk naming it and notices with `0.3.2`: exit 0 | compatibility guard (the default pin path and shape of the real pin.json) | MS3-34 (default pin cwd-relative): exits 2 | installed wasm copy |
| W1 | package.json `scripts.tauribuild === 'vite build && node util/checkRcbsDist.mjs'` | reproducer | 286b3e12a: the value is `'vite build'`. MS3-19 | real file |
| W2 | ci.yml `check` job (YAML parse, as buildPipelineWorkflows.test.ts does): exactly one step runs `node util/checkRcbsDist.mjs`, after the `pnpm build` step, with no `if`, no `continue-on-error` and no `\|\|` | reproducer | 286b3e12a: no such step. MS3-20 | real file |
| W3 | .dockerignore: a glob-aware ordered evaluation (`*.md` matches root names only) leaves `THIRD_PARTY_NOTICES.md` included, and `util/thirdPartyNoticesPlugin.mjs` included | reproducer | 286b3e12a: the notices file is ignored by `*.md`. MS3-21 | real file |
| W4 | dependabot.yml npm `ignore` contains `dependency-name: '@panpka/rapidcbs'` | reproducer | 286b3e12a: absent | real file |
| N1 | `thirdPartyNoticesPlugin()`: call `configResolved({root: <repo root>})`, then `generateBundle` with a spy `emitFile` bound as `this`. Called once with `type:'asset'` and `fileName:'THIRD_PARTY_NOTICES.md'`, with source bytes equal to the root file. `apply === 'build'`. The root file contains the four strings with `pin.version` | reproducer | MS3-22: no emit, or a wrong fileName | real root file |
| N2 | `thirdPartyNoticesPlugin(<missing scratch path>)`: `generateBundle` throws | reproducer | MS3-31: try/catch that skips the emit | none |
| (existing) | `util/viteConfigDockerContext.test.ts` covers the new vite.config.ts import against .dockerignore | compatibility guard: passes before; would fail if the `!util/...` line were missing | — | real files |
| R0-R4 | Real install and builds (see "Real-build evidence") | diagnostic (execution evidence for S3-A4/A5; not vitest) | n/a | real build |

## Mutants to kill
All are scratch-only: apply each to a scratch copy, never the worktree, and record the command and the failing test. The numbering keeps v1's IDs; cut ones are marked.

| mutant | change | killed by |
|---|---|---|
| M7, M7b | static / inline-type import of `./engine` in loader | EG1 (both); T9 (M7, and M7b only if the transform keeps the import) |
| M8 | check hashes `node_modules` instead of the pin | T10a, T10b |
| M38 | no drop at init resolution after off | T27a |
| MS3-1 | hooks only on change to off | T27d |
| MS3-2 | stale-token resolution drops regardless of setting | T27c |
| MS3-3 | re-toggle keeps `failed` | T27e |
| MS3-5 | import callback skips the effective check | T27b |
| MS3-6 | hook errors rethrown | T27d |
| MS3-7 | trip without drop | T27f |
| MS3-8 | pending drop not retried while off | T27h |
| MS3-9 | hard-coded wasm hash | T10a |
| MS3-10 | CUT (length check removed, F8) | — |
| MS3-11 | (a) accepts at least one | T10d/T10e |
| MS3-12 | (e) removed | T10f |
| MS3-13 | CUT (maps not scanned at all now) | — |
| MS3-14 | (g) removed or scans all scripts | T10h |
| MS3-15 | CUT (marker, F1) | — |
| MS3-16 | (f) removed | T10j |
| MS3-17 | (n) removed | T10k |
| MS3-18 | CUT (regex readPin, F4) | — |
| MS3-19 | tauribuild chain removed | W1 |
| MS3-20 | CI step removed or `continue-on-error` | W2 |
| MS3-21 | `!THIRD_PARTY_NOTICES.md` dropped | W3 |
| MS3-22 | plugin does not emit / wrong fileName | N1 |
| MS3-23 | bootstrap `syncRcbs` removed | R4 (check (a) exits 1); not vitest |
| MS3-24 | reset hooks run before state update | T27d |
| MS3-25 | change-to-off branch calls `requestDrop` as well as the tail | T27a |
| MS3-26 | pending drop retried only when not effective | T27i |
| MS3-27 | `tripRcbs` accepted from `loading` | T27j |
| MS3-28 | `isRcbsEffective` without null tolerance | T9 |
| MS3-29 | pin shape validation dropped | T10l |
| MS3-30 | script body behind a main-module guard that is false under spawn | T10a |
| MS3-31 | plugin swallows a missing source | N2 |
| MS3-32 | workspace exclude entry made bare `@panpka/rapidcbs` | T11c |
| MS3-33 | (e) ignores html | T10f2 |
| MS3-34 | default pin resolved from the cwd | T11d |
| MS3-35 | `minimumReleaseAge` lowered | T11c |
| MS3-36 | `'@panpka/*'` (variant: `'*'`) appended to `minimumReleaseAgeExclude`, the pinned entry kept | T11c (whole-list equality) |

## Risks and trade-offs
- **Bootstrap tests.** Many bootstrap tests mock `stores.svelte` with factories. The vitest default environment is happy-dom (vitest.config.ts:39), which provides `requestAnimationFrame`, and two files run under jsdom. So a test that reaches `loadedStore.set(true)` can run the first-frame callback and with it `syncRcbs(DBState.db)`. The call is inert: every bootstrap test, plus firstRunRestore and chatOrigin.bootRepairResidual, mocks `stores.svelte` with a `DBState` (Gate 1 r1 F3). `isRcbsEffective` is null-safe, and the loader has no runtime static imports. The S3-A7 run of every bootstrap test is the guard. If one fails, the coder reports it; the call site is not to be changed silently.
- **Engine loaded with a stub host.** With S2 merged but not S4, ticking loads about 1 MiB of instance that nothing uses. This is accepted: the setting is experimental and off by default.
- **Drop timing.** A `useExperimental` untick has no `setValue` path. The drop happens at the next sync: S4's dispatcher, or the next boot. DESIGN Q10 "at once" needs the S2 `setValue` call that S4 adds (O2 leftover).
- **Release-age exemption.** Trust on first use of the 0.3.2 tarball, mitigated by:
  - the sizing's read of the glue and the wasm;
  - the pinned integrity, wasm hash, glue hash and import/export names;
  - the exemption being version-qualified, a no-op after 2026-12-26T08:17Z.
- **Check scope (g) in S4.** S4 adds host code to the engine chunk. If Rolldown places a module that builds Blob URLs there, (g) reds in S4's own CI (STAGE_HANDOFF line, F9).
- **Asset naming and chunking are unexecuted.** That the asset is named `rcbs-<hash>.wasm` with this alphabet, and that the `?url` string lands in the engine chunk, are settled by R1 with stop branches.
- **Notices-only PR.** It is "light" in ci-relevance.sh and skips CI. The tauribuild check still gates releases (leftover note).
- **Rejected [DC-S3]:**
  - glue-marker identification (F1);
  - chunk-name identification (themePack/engine.ts collision);
  - a regex-parsed pin.ts (F4);
  - an importable script with a main guard (F3);
  - notices in `public/` (O5 keeps the root source);
  - a runtime hash before compile, a dist-wide `.wasm` allowlist, a Docker-side check (DO NOT 4).

## Design statements changed or refined [DC-S3]
1. `sync()` starts the background load when the setting is effective and state is `off` (design: "the next eligible render starts it"). `ensureLoaded` is internal.
2. `sync(view)` takes the setting object, a structural view that tolerates null.
3. engine.ts owns a stub host; S4 swaps it.
4. `pin.json`, not `pin.ts` (DESIGN :127), adds `glueSha256` and `tarballIntegrity`. No marker.
5. The dist check identifies the engine chunk by the wasm basename. Its checks are (a), (c), (e), (f), (g) and (n). Length is reported inside (c); maps, css, json, webmanifest and txt are not scanned. A summary line is required, and a pass requires all six checks to run.
6. The notices ship through a top-level Vite plugin with .dockerignore re-includes, so vite.config.ts changes beyond `optimizeDeps`.
7. bootstrap.ts gets one boot sync, last in the first-frame callback.
8. DESIGN :126 "the 3-day minimumReleaseAge is respected" is superseded by MC-15811 (`Kind: product ruling`) in its version-qualified form.
9. `tripRcbs` acts only from `ready`. A pending drop is retried at every sync tail and at every load settle, in any state. Hooks run after the state is final.
10. DESIGN :358 "If S2 lands before S3, S3 adds the `setValue` call" moves to S4 (O2).

## STAGE_HANDOFF leftovers (written by the coder)
- L1: the R4 bump ticket removes or replaces `'@panpka/rapidcbs@0.3.2'` in `minimumReleaseAgeExclude`. It is inert after 2026-12-26T08:17Z.
- L2 (S4, owed row): add `sync(db)` to S2's `setValue` (O2), and sync on every dispatch.
- L3 (S4): check (g) is scoped to the engine chunk. S4's host code joins that chunk, so watch (g) in S4's CI (F9).
- L4 (S4): verify that `pnpm dev` loads the engine chunk once the setting can be ticked. Add an `optimizeDeps.exclude` entry only on an observed failure, recording the error.
- L5 (blocks the first public release, not S3): the exact 0.3.2 source tag or commit, and the copyright holder line, are `TODO(evidence)` unless the coder evidenced them.
- L6 (maintainer flags, not S3): M1 ships the GPL text in binaries (the root LICENSE via the same plugin, or Vite `build.license`). M2 mirrors the RapidCBS source at the pinned commit before the first public release. M3 is the unchecked Docker image, advised accepted.
- L7 (S2): the notices link should fetch and show the file in-app or open the repository URL externally. Navigating the SPA to `.md` strands the user (F7).
- L8: a notices-only PR skips CI ("light"); releases are still gated by tauribuild.

## Finding dispositions (advisor-1)
| item | disposition | where in v2 |
|---|---|---|
| F1 marker not in S3 build | ADDRESSED | stage 6 (e); marker, (d), T10i, MS3-15 removed; R2 |
| F2 pnpm mechanics, committed exclusion | ADDRESSED | stage 1a-e; R0; T11c workspace leg; MS3-32/35; L1; O3 and v1 Risk 2 removed |
| F3 CLI main guard fail-open | ADDRESSED | stage 6 (CLI-only, summary, all-six rule); T10 spawn; MS3-30 |
| F4 pin as data | ADDRESSED | stage 2 pin.json; [DC-S3] 4; T10m, T11d; T11b and MS3-18 removed |
| F5a pending-drop retry | ADDRESSED | stage 4 tail and settle rule; T27i; MS3-26 |
| F5b trip only from ready | ADDRESSED | stage 4 `tripRcbs`; T27j; MS3-27 |
| F5c single drop call | ADDRESSED | stage 4 change branch marks only; T27a counts; MS3-25 |
| F5d hooks after state | ADDRESSED | stage 4 step 4; T27d; MS3-24 |
| F5e never throws, placement | ADDRESSED | `isRcbsEffective` null-safe; stage 5 placement; hidden-page note; T9; MS3-28 |
| F5f console stripped | ADDRESSED | stage 4 step 4 comment |
| F5g boot sync inert | ADDRESSED | T9 off views; stage 5 |
| F5 trap (package.json not exported) | ADDRESSED | T11a path derivation |
| F6 three shapes, Windows | ADDRESSED | R1a-c on Windows; CI ubuntu R1a |
| F7 notices content and plugin | ADDRESSED | stage 7; N2; MS3-31; L5, L7 |
| F8 cuts | ADDRESSED, all | (b), maps, css/json/webmanifest/txt, readPin/API/guard, `--notices` and byte equality, trip-from-loading |
| F9 (g) in S4, invariant, Docker | ADDRESSED | L3; Invariants "Release invariant, reworded"; M3 in L6 |
| M1, M2, M3 | leftover (maintainer) | L6; not in S3 scope |
| MISSED INSIGHT 1-4 | ADDRESSED | R1a-c; JSON pin and EOL-neutral parse; committed exclusion; basename identification |
| NEXT INVESTIGATION 1-4 | ADDRESSED | R1 branches (NI-1), R2 (NI-2), R0 (NI-3), R1c branch (NI-4) |
| DO NOT 1 bare exclusion | honoured | stage 1a; T11c; MS3-32 |
| DO NOT 2 interactive install | honoured | stage 1b |
| DO NOT 3 SDK strings or chunk names | honoured | stage 6 (e) |
| DO NOT 4 runtime hash, wasm allowlist, Docker check | honoured | Out of scope; Rejected |
| DO NOT 5 licence text, mirror, all-deps licence | honoured | L6 |
| DO NOT 6 importable and runnable | honoured | stage 6 |
| DO NOT 7 boot sync before settle | honoured | stage 5 |
| v1 O1 / O2 / O3 / O4 / O5 / Q1 | closed by orchestrator | O1 option A (stage 5); O2 S4 (L2); O3 replaced by MC-15811 (stage 1); O4 by F7 (L5); O5 root source kept; Q1 by MC-15812 (stage 8) |

## Gate 1 r1 responses
| finding | class | response | where in v3 |
|---|---|---|---|
| F1 T11c misses pattern exclusions | SUBSTANTIVE | ADDRESSED as proposed: whole-list equality plus a comment; MS3-36 (`'@panpka/*'` or `'*'` appended) killed by T11c | T11c row; Mutants MS3-36; Invariants "Supply chain" |
| F2 wrong stale-citation claim | EDITORIAL | ADDRESSED: index.lazy.test.ts exists; both leads named | Required tests preamble; Premises correction |
| F3 rAF premise | EDITORIAL | ADDRESSED: risk reworded on happy-dom/jsdom rAF; conclusion (inert call, S3-A7 guard) kept | Risks "Bootstrap tests" |
| F4 M7b kill by R1 (f) | EDITORIAL | ADDRESSED: R1 (f) claim removed; T9 claim made conditional; EG1 added (non-blocking 1) for a deterministic kill | T9 and EG1 rows; Mutants M7/M7b; Expected files |
| F5 MS3-2 observation | EDITORIAL | ADDRESSED: trace restated; the no-drop-after-resolution assertion kills it | T27c row |
| F6 R1c syntax | EDITORIAL | ADDRESSED: PowerShell form with the variable cleared | R1c |
| Non-blocking 1 eager-graph test | improvement | ADOPTED (clarifies F4; about 15 lines) | EG1 |
| Non-blocking 2 docker-check.yml | improvement | ADOPTED as a Gate 2 evidence note; no new guard | Real-build evidence |
| Non-blocking 3 marker-safe names | improvement | ADOPTED as one stage-4 line | Stage 4 "Names" |
| Simpler path | advisory | none offered; nothing to add (O5 not reopened) | — |

## Premises
- **REOPENED (this revision, read in the worktree):**
  - Agents/mc/rcbs3.md (MC-15810..15812);
  - DESIGN.md:122-146;
  - bootstrap.ts:28, :66, :538, :540-590;
  - afterFirstFrame.ts whole;
  - pnpm-workspace.yaml whole;
  - .github/dependabot.yml whole;
  - util/checkScriptWorkerDist.mjs whole and its test :1-70;
  - ci.yml:120-151;
  - vite.config.ts whole;
  - .dockerignore whole;
  - util/viteConfigDockerContext.test.ts whole;
  - tsconfig.json flags (:12 `verbatimModuleSyntax`, :16 `resolveJsonModule`, :32 include);
  - package.json:5, :11-18, :37-38;
  - Dockerfile COPY/RUN lines (:11-47);
  - tauri.conf.json:4-5;
  - buildPipelineWorkflows.test.ts imports (`yaml`);
  - the bootstrap test list and the androidBoot stores mock :76-85;
  - extracted 0.3.2 tarball: package.json whole (no author or copyright field, `sideEffects: false`, exports `.` and `./rcbs.wasm`) and index.js:276-335.
- **REOPENED by scratch execution (v1):** the tarball hashes and the wasm length, imports and exports via `%TEMP%/risu-b715/rcbs3/probe/wasminfo.mjs` (Node 24.19.0, compile only). The advisor recomputed the tarball and file hashes independently (advisor-1 Evidence).
- **INHERITED FROM ADVISOR-1 (dispositions accepted by the orchestrator):**
  - pnpm 11.28.10 policy behaviour (`parseVersionPolicyRule`, strict non-TTY abort, frozen-install re-validation);
  - the tree-shaking of the marker;
  - workflow and Tauri CLI paths and no `beforeBuildCommand` override;
  - `core.autocrlf=true` and the CRLF working tree;
  - vite 8.3.7 `build.license`.
- **INHERITED FROM SIZING:** the 0.3.2 behaviour evidence; that the glue works in the WebView; the publish time 2026-12-23T08:17Z (MC-15811).
- **NOT VERIFIED, settled by R0-R4:**
  - pnpm's actual result;
  - asset naming and chunk placement in three shapes;
  - whether pnpm rewrites pnpm-workspace.yaml comments;
  - whether M7b survives the vitest transform.
- **Correction (Gate 1 r1 F2):** plan v2 wrongly called plan v1's `src/lang/index.lazy.test.ts` stale. The file exists (6584 B, `ls` this revision); a Glob query had missed it.
- **REOPENED this revision:** `src/ts/process/luaEagerGraph.test.ts` whole (the eagerGraphKit pattern for EG1).

## Open items
- None blocking.
- Size note: this plan is about 48 KB, over the brief's 15-25 KB target. The growth comes from the full test, mutant and disposition tables the brief requires to be kept. The orchestrator may ask for a trimmed revision.
- Orchestrator note: pnpm-workspace.yaml, .github/dependabot.yml and ci.yml may be guard- or grant-protected paths for the coder. Their authority is MC-15811, MC-15812 and MC-15810; any grant is the orchestrator's to register.

Artifacts (scratch, outside every repository): `%TEMP%/risu-b715/rcbs3/pkgx/` (extracted tarball from v1, read only), `%TEMP%/risu-b715/rcbs3/probe/wasminfo.mjs` (v1), this file.
