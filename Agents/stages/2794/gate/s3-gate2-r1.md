[EDITORIAL]

# Gate 2 review, round 1: RapidCBS S3 (#2813)

Reviewer: opus-reviewer, dispatch rcbs3-g2r1. This is a fresh instance, independent of the designer, the coder, the advisor and both Gate 1 reviewers. The brief's "[ACCEPT]" maps to this role's [APPROVE]. The token here is [EDITORIAL] because four EDITORIAL findings are open and none are SUBSTANTIVE.

## Summary

- **No SUBSTANTIVE finding.** I tried to break every changed-contract scenario in the brief, (a) to (j) plus scope. Each attempt was executed where that was feasible, and none broke a contract.
- **The dist check fails closed in the real build.** On my own release-shape and sourcemap-shape builds it gives "6 of 6 checks run, 0 failed". I then broke it on purpose in scratch: a tampered wasm, a duplicate wasm, a missing wasm, missing notices, the wrong cwd, a removed boot call and an eager static import of `./engine`. Every one exits non-zero, at the check the brief predicts.
- **The mutants die.** The key tests pass: 8 files, 58 tests. Of the 18 scratch mutants I ran, 16 were killed by the test the plan names, including T9, T10, T11c and T27. The other 2 survived because they are equivalent: they cannot change behaviour (see Evidence).
- **pnpm check:** 0 errors and 9 warnings. The warnings are pre-existing and none is in a changed file.
- **The worktree is byte-identical** before and after this review.
- **L9 is not an eager reference to the wasm URL.** My explanation of the observation is in E5.
- **Open items:** no new-risk holds and no Maintainer questions.

## Findings

### F1 EDITORIAL: the hand-back has no MC-329 amendment checklist table
impl-1.md answers the dispatch's acceptance list (plan files, red-before-green, mutants, R1, pnpm check) in prose. It has no numbered met / not met / amendment-requested table of the binding Gate 1 amendments, which gates.md "Implementation briefs and hand-back" asks for.

I checked the amendments against the diff myself, and all of them are met:
- Gate 1 r1 F1: T11c whole-list equality.
- F5a-g: the loader's tail retry, trip only from ready, a single drop in the change branch, hooks after the state is final, null-safe `isRcbsEffective`, and the boot sync placed after `settle`.
- F7/F8/F9: the plugin, the cuts and the reworded invariant.
- EG1.
- MC-15810/15811/15812.

Closure: a later round, if any, carries the table. Otherwise no action.

### F2 EDITORIAL: STAGE_HANDOFF-S3 L9 records the symptom but not its cause
The observation is real; I reproduced it in E5. Removing only the `syncRcbs(DBState.db)` call leaves the import, so `loader.ts` stays in the module graph. Its `sync` is then dead code and is tree-shaken together with the dynamic `import('./engine')`, so no engine chunk is emitted.

Vite's `?url` handling has already emitted the asset when it loaded `engine.ts`, which it reached through that dead import. The result is a wasm asset that no script names: (a) passes and (e) fails. In the scratch build no script contains `rapidCbsEngine` at all.

So this is a dangling asset, not an eager reference. The handoff should say so in one clause, so that S4 does not read L9 as a reachability defect. Closure: L9 names the cause, or the orchestrator accepts it as is.

### F3 EDITORIAL: STAGE_HANDOFF-S3 L7 is stale against merged S2
L7 still reads "the notices link should fetch and show the file in-app or open the repository URL externally. Navigating the SPA to the `.md` strands the user." S2 has since merged on main (46319df1e). Its locale strings already link `https://github.com/yor42/RisuTanium/blob/main/THIRD_PARTY_NOTICES.md`, for example `src/lang/en.ts` on origin/main.

That is the external repository URL, and the root file this PR adds is what makes the link resolve after merge. L7 should say that S2 chose the repository URL and that it resolves once S3 merges, or be closed. Closure: reword or close L7.

### F4 EDITORIAL: T27k is only partly implemented
The plan asks for `expect(() => sync(...)).not.toThrow()` wrappers across transitions a to j. The tests carry them only in T9 (six views) and in the first sync of T27d. T27k is a compatibility guard with no mutant. `sync` cannot throw by construction:
- the view access is null-safe;
- the hook errors are caught;
- `requestDrop` calls `dropPanpkaRcbs`, which cannot throw (dist/index.js:319-329);
- `import()` never throws synchronously.

There is no behaviour gap, but the hand-back does not mention the deviation. Closure: add the wrappers or note the reduction in the PR body.

## Scenario-by-scenario result (brief items)

| item | attempt | result |
|---|---|---|
| (a) tampered, missing or two wasm assets pass | Real-build scratch dist: flipped byte 1000; copied a second `rcbs-Dup1.wasm`; deleted the wasm. Synthetic legs T10b, T10d and T10e | All exit 1: `(c) FAILED` 6/6 run; `(a) FAILED` 2/6 run; `(a) FAILED` 2/6 run. NOT BROKEN. A copy under a basename other than `rcbs-*` is out of scope by the plan's rejected dist-wide `.wasm` allowlist (DO NOT 4) |
| (b) silently checks nothing | Ran with cwd `%TEMP%` (no `dist`). Mutant that drops `ran === TOTAL` | Exit 2 with "not a directory". The mutant is equivalent: every skip follows a counted failure. NOT BROKEN |
| (c) reads node_modules (M8) | Mutant M8 (hashes `node_modules/@panpka/rapidcbs/dist/rcbs.wasm`); `grep` of the script | KILLED by T10a and T10f-h. The script has no node_modules path. NOT BROKEN |
| (d) third-party code outside the lazy chunk | Source grep; EG1; scratch build with a static `./engine` import in loader.ts | Only engine.ts imports the SDK. The loader has only `typeof import()` and a dynamic import. In the real build, the engine chunk `engine-D8fUyYOZ.js` has no import statements, and the only script naming it is the entry `index-*.js` through `Q(()=>import('./engine-D8fUyYOZ.js'),[])`. The static-import build gives `(f) FAILED: 1 html file(s) name the engine chunk` (the modulepreload link). M7 is KILLED by T9; EG1 passes on the real tree. NOT BROKEN |
| (e) exclusion broader, or age changed | Diff; mutants MS3-36 (`'@panpka/*'` appended), MS3-32 (bare name), age 4320 to 1440 | Diff: exactly `'@panpka/rapidcbs@0.3.2'`, with `minimumReleaseAge: 4320` unchanged. All three are KILLED by T11c. NOT BROKEN |
| (f) pin, lock, spec and bytes disagree | Get-FileHash on the installed `rcbs.wasm` and `index.js`; T11a and T11c; mutant `^0.3.2` spec | The hashes equal pin.json (`9085eef7...e28cc0`, `2ec52792...886271`). The lock integrity equals `tarballIntegrity` (T11c passes). The range spec is KILLED by T11c. NOT BROKEN |
| (g) notices missing from release or Docker | `vite build` (no sourcemap, as tauribuild runs it) in the worktree. Dockerfile `COPY . .`; .dockerignore order (`*.md` then `!THIRD_PARTY_NOTICES.md`; `!util/thirdPartyNoticesPlugin.mjs`); W3; existing viteConfigDockerContext test | `dist/THIRD_PARTY_NOTICES.md` is present and `(n) ok`. Removing it gives `(n) FAILED`. The re-includes are correct: Docker's root-relative `*.md` plus a later negation. NOT BROKEN |
| (h) engine imported or wasm fetched while off, including at boot | T9 views (`undefined`, `null`, `{}`, partial, OFF) return `'off'` with `imported === 0`. Boot call `syncRcbs(DBState.db)` after `settle('frame')` (bootstrap.ts). `rapidCbsEngine` has no default (S2 DESIGN :117) | NOT BROKEN |
| (i) instance left resident after a toggle-off during init, or a trip while drop is false | Traced against the SDK (`dropPanpkaRcbs` returns false while `g_init` is set without `g_inst`, or while busy; true when uninitialised; init failure resets `g_init`, index.js:281-329). Mutants: ignore the drop result, do not mark the drop on off, retry only while off, no drop at settle | The first three are KILLED (T27a, h, i). The settle-line removal survived and is equivalent (E4). Every off during an in-flight init leaves `dropPending` true, because the drop fails while init is in flight, so the settle retries. A busy-render trip is retried at the next `sync`, which S4's dispatcher supplies (plan risk). NOT BROKEN |
| (j) sync throws, or a render awaits | `sync` is synchronous and returns state. T27g passes. No render path exists in S3 | NOT BROKEN |
| scope | `git status`; diff file list against the impl1 `allowedWrites`; `git diff --stat` with and without `--ignore-cr-at-eol`; CR/LF counts; grep for line refs, history wording and `any` | 8 modified + 8 new (plus the orchestrator's Agents/mc/rcbs3.md). This equals `allowedWrites`. No protected path or S1/S2 file is touched. ci.yml is +4 lines: one step and one comment (MC-15810). Both stats are identical (26+/1-). Existing files keep CRLF and new files are LF (autocrlf=true). No `any`, line references or history comments |

## Evidence

All of the following is executed evidence unless marked as reasoning.

- **Snapshot.** Worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs3`, HEAD 286b3e12a, uncommitted tree as listed in Scope. SHA-256 of all 21 modified and untracked files is in `g2r1/before.sha`. Node from PATH. The worktree has its own node_modules with `@panpka/rapidcbs` 0.3.2 installed. Windows 11. No network.
- **E1 targeted tests.** `node node_modules/vitest/vitest.mjs run src/ts/parser/rcbs util/checkRcbsDist.test.ts util/rcbsBuildWiring.test.ts util/viteConfigDockerContext.test.ts util/buildPipelineWorkflows.test.ts util/checkScriptWorkerDist.test.ts`: 8 files and 58 tests passed, exit 0 (`g2r1/vitest-base.log`).
- **E2 release-shape build.** `node node_modules/vite/bin/vite.js build` (exit 0, 32 s), then `node util/checkRcbsDist.mjs`: six ok lines and "6 of 6 checks run, 0 failed", exit 0.
  - Assets: `assets/rcbs-BdRLPDJh.wasm` (483454 B) and engine chunk `engine-D8fUyYOZ.js` (4311 B).
  - `checkReleaseDist.mjs`: OK, 1166 files. `checkScriptWorkerDist.mjs`: exit 0.
- **E3 sourcemap shape.** `vite build --sourcemap --outDir <scratch>`: check 6/6 ok, and no `.map` names the wasm. On that scratch dist:
  - flipped byte: `(c) FAILED`, exit 1;
  - duplicate wasm: `(a) FAILED` 2/6, exit 1;
  - missing wasm: `(a) FAILED` 2/6, exit 1;
  - notices renamed away: `(n) FAILED`, exit 1.
  - Wrong cwd (`%TEMP%`): exit 2.
- **E4 mutants** (`g2r1/mutants.ps1`, results in `g2r1/mutants-result.txt` and `g2r1/mut-*.log`). Each mutant was applied in place, the named test file was run, and the file was restored from a scratch backup at once, with the restored SHA-256 verified (all `restored=True`).
  - KILLED: M7 static import (T9); MS3-28 (T9); OWN ignore drop result (T27h, T27i); OWN off not marking the drop (T27a, T27h); MS3-24 (T27d); MS3-26 (T27i); MS3-2 (T27c); MS3-27 (T27j); M8 (T10a, f, f2, f3, g, h); MS3-11 (T10e); MS3-33 (T10f2); OWN (f) always ok (T10j); MS3-36 (T11c); MS3-32 (T11c); OWN age lowered (T11c); OWN `^0.3.2` spec (T11c).
  - SURVIVED, both equivalent (reasoning):
    - **My M38 variant.** It only removes `if (!lastEffective) dropPending = true` in `settle`. The coder's M38 removes the drop at settle and is killed by T27a. A load can settle while the setting is off only if the toggle-off sync ran while init was in flight, and then `dropPanpkaRcbs` returned false, so `dropPending` is already true. An off before `loadEngine` means this chain starts no init. The line is defence in depth.
    - **Removing `ran === TOTAL`.** Every skip of (c)-(g) follows a counted failure.
  - Build-level mutants: E5 (boot call removed) and the static-import build in row (d).
- **E5 L9 reproduction.** I temporarily removed only the `syncRcbs(DBState.db)` line from bootstrap.ts, built to a scratch outDir, and restored the file at once (hash `9F8B2D88...7BCB`, equal to before).
  - Check: `(a) ok`, `(c) ok`, `(e) FAILED: 0 script file(s)`; 4 of 6 run, exit 1.
  - No script contains `rapidCbsEngine` and no `engine-*.js` exists, but `rcbs-BdRLPDJh.wasm` is emitted. This is the dangling-asset cause in F2.
  - Static-import build: loader.ts got a temporary `import { ... } from './engine'`, built to scratch and restored (hash `A60137A8...DF03`). The check exits 1 with `(f) FAILED`, so an eager reference is caught at (f) in the real build shape.
- **E6 pnpm check.** `node node_modules/svelte-check/bin/svelte-check --tsconfig ./tsconfig.json` with `NODE_OPTIONS=--max-old-space-size=8192`: "COMPLETED 12998 FILES 0 ERRORS 9 WARNINGS 6 FILES_WITH_PROBLEMS", exit 0. All warnings are in unchanged files (`g2r1/check.log`).
- **E7 wiring.** Tauri `beforeBuildCommand` is `pnpm tauribuild` (tauri.conf.json:4). `tauri.test-build.conf.json` overrides only `bundle.createUpdaterArtifacts`. The bundle-smoke, desktop-test-build and codeql Android builds therefore all run the check. In the ci.yml check job, the new step comes after `pnpm build`, at the repository root, with no `if` and no `continue-on-error`.
- **E8 SDK source.** I read `node_modules/@panpka/rapidcbs/dist/index.js:269-329` (init `??=` with a reset on failure; drop semantics) and package.json (`sideEffects: false`, exports `.` and `./rcbs.wasm`, no install scripts).
- **E9 main moved.** origin/main is now 99b9c90ff, with S1 #2811 and S2 #2812 merged since the base. `git diff --stat 286b3e12a origin/main` touches none of S3's files. S2 adds `rapidCbsEngine` (no default), so after merge the boot sync is live for a user with both settings on: it loads the engine with the stub host. The plan accepted that ("Engine loaded with a stub host"). PR CI runs on the merge commit.
- **Final state.** `g2r1/after.sha` is byte-identical to `before.sha` ("IDENTICAL"). `git status --short` is unchanged. The worktree `dist/` (gitignored) was rewritten by my build in E2, as the brief allows.

## Rebuttals from the previous round
None (this is Gate 2 round 1).

## Accepted limitations checked, not findings
- **M3, the unchecked Docker image (plan L6).** The Dockerfile still runs `pnpm build` with no check after it. Its invariants hold: the same lockfile, a frozen install, and the PR CI check on the same commit.
- **TODO(evidence) in THIRD_PARTY_NOTICES.md (L5).** The copyright holder and the 0.3.2 tag/commit are still TODO. This blocks the first public release, not S3. The package carries no author field (package.json read).
- **No setValue sync in S3 (L2/O2).** S4 adds it.

## Non-blocking improvements
1. **The `@ts-expect-error` in util/rcbsBuildWiring.test.ts.** Its reason, "plain JavaScript without declarations", is inaccurate under `allowJs: true`, where the `.mjs` would get inferred types and the directive would be flagged as unused. It is harmless today, because `util/` is outside tsconfig `include` (svelte-check never sees it). A plain cast comment would be more accurate. Cost: one line.
2. **The equivalent defence lines** (`settle`'s off-mark, `ran === TOTAL`). They are worth keeping. A one-word "defensive" note would stop a later mutant pass from reading them as untested. Optional.

## Maintainer questions
None.

## Artifacts (scratch, outside every repository)
`C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs3/g2r1/`:
- `before.sha`, `after.sha`;
- `mutants.ps1`, `mutants-result.txt`, `mut-*.log` (18);
- `bak-*` and `*.orig` (restore sources);
- `vitest-base.log`, `check.log`;
- `build-tauri.log`, `build-r4.log`, `build-m7.log`, `build-sm.log`.

I deleted the scratch dists `dist-r4`, `dist-m7` and `dist-sm`. This report is at `C:/Users/yor42/AppData/Local/Temp/risu-b715/rcbs3/gate2-r1.md`.
