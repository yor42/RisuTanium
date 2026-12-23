Saved by the S3 orchestrator from the senior-advisor's inline hand-back (dispatch rcbs3-adv1). The advisor's own Write to this path failed twice with "PreToolUse:Write hook error: [command hook 1]: timed out; blocking because onFailure is block". The text below is the advisor's report, verbatim.

PROCEED WITH CHANGES: the S3 mechanism is sound, but plan v1 reds its own CI step (glue marker is tree-shaken out in S3), its install step is wrong for pnpm 11.28.10, and the check script has one fail-open path; fix F1-F5 in plan v2, apply the cuts, then implement.

# Senior-advisor challenge 1: RapidCBS S3 plan v1 (#2813)

Trigger: standing use (expensive-to-reverse build-pipeline and dependency plan before implementation; DESIGN.md:47 designates S3). Scope read: plan-v1.md whole; DESIGN.md:1-260; Agents/mc/rcbssize.md whole; worktree `C:/Projects/RisuAI/.claude/worktrees/rcbs3` at 286b3e12a (only untracked file: Agents/mc/rcbs3.md); extracted 0.3.2 tarball read as text, never executed; pinned pnpm 11.28.10 copy under corepack read as text. Nothing was built, installed or run from the repository; no network. Not legal advice in the licence part.

## Summary

- Blocking for plan v2 (each is a deterministic failure or a fail-open path, not a preference): F1 marker, F2 pnpm mechanics, F3 CLI main guard, F5a pending-drop retry.
- Strongly advised: F4 (pin as JSON), F6 (run the real-build evidence on all three output shapes).
- Cuts (F8) remove about a third of the check, test and mutant surface with no loss against the stated threat model.
- Maintainer flags (product or legal trade-offs, not for the session to settle): M1 shipping the GPL text in the binaries (whole-app gap, pre-existing), M2 a source mirror before the first public release, M3 the published Docker image is built without the dist check.
- The decisions listed in the brief are not reopened. O5 (root notices source) is respected; its cost is named once in F7.

## ROOT CAUSE

The plan's dist-check design rests on build-output premises the designer listed as NOT VERIFIED (plan :226-230) and then built checks on anyway. The most load-bearing one (the marker string reaches dist) is false for S3 by source reading. The install step was written against an assumed pnpm behaviour ("refuses, then wait") rather than the pinned pnpm's actual policy code.

## MISSED INSIGHT

1. The check runs on three different output shapes, and PR CI exercises only one. `pnpm build` is `vite build --sourcemap` (package.json:13, CI). `pnpm tauribuild` is `vite build` with no maps (package.json:14, every release). Debug Tauri builds set `TAURI_ENV_DEBUG=true`, which turns minify off and maps on (vite.config.ts:55-57; android-build.yml:104, codeql.yml:116), and they also go through `beforeBuildCommand`. A false red in the second or third shape surfaces at release or in the CodeQL workflow, not on the PR.
2. Release builds also run on Windows runners (release-desktop.yml:124-127) where the working tree is CRLF (this checkout: `git ls-files --eol` shows `i/lf w/crlf` for package.json, bootstrap.ts, util/*.mjs; `core.autocrlf=true`). Any text parsing in the check must be EOL-neutral.
3. pnpm 11 re-validates the lockfile against `minimumReleaseAge` on every install, frozen ones included. So the exclusion is not a one-off local install aid: every CI job, the Docker build and every release workflow needs the committed entry until the version is 3 days old.
4. The engine chunk needs no marker at all: the wasm asset's own hashed basename already identifies the one chunk that can fetch it, and that is the property the design asks for ("only the lazy engine chunk references it", DESIGN.md:141).

## RECOMMENDED STRATEGY (findings ranked, with the change for each)

### F1 (blocking). `RCBS_GLUE_MARKER` is not in S3's build; check (d) reds S3's own PR
- Observation: the marker `RCBS: re-entrant render call` occurs once, inside `rcbsChatParser` (pkgx/package/dist/index.js:358). S3's engine.ts stub imports only `initPanpkaRcbs` and `dropPanpkaRcbs` (plan :43). The package declares `"sideEffects": false` (pkgx/package/package.json). An unused ESM export is tree-shaken, so the string never reaches dist until S4 imports the renderer.
- Status: INFERRED from source (high confidence), not executed. It is the same class of failure as the plan's own O1 finding.
- It is also fragile in principle: an SDK-internal error text changes at any bump, and the pin would then carry a value no hash protects.
- Change: delete `RCBS_GLUE_MARKER`, check (d), T10i and MS3-15. Define the engine chunk as the single `.js`/`.mjs` file under dist that contains the wasm asset's basename; zero or two such files fail. Checks (f) and (g) then apply to that file. If a static import ever pulled the URL module into the entry, the "engine chunk" becomes the entry chunk and (f) fails, which is the wanted result.
- The themePack `engine-*` name collision the marker was meant to solve disappears with it.

### F2 (blocking). Install step: pnpm 11.28.10 behaves differently from the plan, and the exclusion must be committed
Verified in the pinned pnpm copy (`%LOCALAPPDATA%/node/corepack/v1/pnpm/11.28.10`, read as text):
- `parseVersionPolicyRule` (dist/pnpm.mjs, near line 153010) accepts a scoped, version-qualified entry: for a name starting with `@` it splits at the second `@`, and the versions part must be exact versions joined by `||`. A bare name returns no versions, and `evaluateVersionPolicy` then exempts every version. CHANGELOG.md:1832 states the same ("A bare rule now consistently evaluates as matching every version").
- CHANGELOG.md:2976: strict mode is on automatically because `minimumReleaseAge` is set explicitly (pnpm-workspace.yaml:3). CHANGELOG.md:2972-2974: in a non-TTY shell strict mode aborts with `ERR_PNPM_NO_MATURE_MATCHING_VERSION`; in a TTY it prompts and writes exclusions itself.
- CHANGELOG.md:2968: `pnpm install` re-validates pnpm-lock.yaml entries against the active release age before fetching and aborts with `ERR_PNPM_MINIMUM_RELEASE_AGE_VIOLATION`; `minimumReleaseAgeExclude` is honoured.

Changes to plan stage 1:
- Before `pnpm add`, the coder adds to pnpm-workspace.yaml a `minimumReleaseAgeExclude` list with the single entry `'@panpka/rapidcbs@0.3.2'`, with a one-line comment naming the maintainer decision and the publish time. This is the narrowest form the pinned pnpm supports.
- The entry is committed. ci.yml:96 and :134, Dockerfile (`COPY pnpm-workspace.yaml`, then two frozen installs) and every release workflow depend on it until 2026-12-26T08:17Z. After that it is a no-op, and because it is version-qualified a later 0.3.3 is gated again.
- Run the install from the agent's non-interactive shell only, so pnpm can abort but never prompt-and-write. Add pnpm-workspace.yaml to the diff checks: exactly the one added key and entry, EOL and existing keys unchanged, no other auto-added entries.
- Replace the plan's O3 text and Risk item 2 ("the 3-day release age is kept"); they contradict the maintainer decision.
- Compensating checks (all cheap, all already half in the plan): T11c pins the lockfile `resolution.integrity`; I recomputed it independently from the sizing tarball (see Evidence) and it equals the plan's value. Extend T11c with one assertion: in pnpm-workspace.yaml, `minimumReleaseAge` is still 4320 and every exclude entry naming `@panpka/rapidcbs` is version-qualified with exactly the pinned version (no bare name, no `||` list).
- STAGE_HANDOFF leftover: the R4 bump ticket removes or replaces the entry.
- .github/dependabot.yml: one ignore entry beside the svelte one, with a comment (decided; plan Q1 becomes a plain step).

### F3 (blocking). "CLI runs only when it is the main module" is a fail-open path
- If the main-module test is ever false on a platform (Windows drive-letter case, a junction or symlinked checkout, a path with different realpath), the script does nothing and exits 0. `tauribuild` and CI would then pass with no check, silently. The repository uses junctions and worktrees, and releases build on Windows.
- Both siblings are CLI-only, run top-level unconditionally, and are tested by `spawnSync` (util/checkScriptWorkerDist.mjs:1-101; util/checkScriptWorkerDist.test.ts:34-37).
- Change: follow the siblings. checkRcbsDist.mjs is CLI-only with no exports and no main guard; every T10 leg spawns it, as T10a/T10b already must for their cwd legs. Drop the exported `readPin`/`checkRcbsDist` API. Have the script end with one summary line that names the number of checks run, and have T10a assert each `(x) ok` line, as the sibling test does, so a run that checked nothing cannot pass.

### F4 (advised). Single source of the pin: make it data, not regex-parsed TypeScript
- The plan's own statement "No runtime code imports pin.ts" (plan :41) means the pin has two readers: the Node script and tests. A regex reader of TypeScript adds a parser, its exit-2 cases, T11b and MS3-18, and the example regex (`^...'$` with the m flag, plan :88) does not match a CRLF line, so it would exit 2 on this checkout and on the Windows release runners while passing on ubuntu CI.
- Change: `src/ts/parser/rcbs/pin.json`. The script reads it with a JSON parse and validates shape (64-hex hash, integer length, non-empty version; malformed is exit 2). Tests import it (`resolveJsonModule` is on, tsconfig.json). This is a [DC-S3] refinement of DESIGN.md:127 ("pin.ts"); record it as such. It keeps one source, removes T11b, T10 "two hash lines" and MS3-18, and stays under `src/` so CI relevance treats a pin edit as code.
- If the orchestrator keeps pin.ts: require EOL-neutral matching and add a CRLF copy of the pin as a T10 leg. That is the weaker option.
- The script needs only version, wasm sha256 and (for the message) length. The import and export name lists and the glue and tarball hashes are test-only fields.
- Keep both `glueSha256` and `tarballIntegrity`: they are not redundant. The tarball integrity catches a re-resolve; the installed-glue hash also catches a future `patchedDependencies` patch on the SDK, which changes installed bytes without changing lockfile integrity.

### F5 (loader; a is blocking, the rest advised)
State machine as planned is correct for the races I traced against the SDK (index.js:281-331): on/off/on before import settles; on/off/on while init is in flight (shared `g_init`, so the stale-token no-op rule is right); off during init with drop at resolution; init rejection with a stale token; rejection while off. The gaps:
- a. A pending drop is retried only while not effective (plan :61). `tripRcbs()` from `loading`, or from inside a render where the SDK is busy, gets `false` from drop, sets `dropPending`, and nothing retries while the setting stays on; the init resolution also skips it because state is `tripped`. The instance then stays resident until a re-toggle, which defeats the breaker's drop. Change: one rule in both places. In `sync`'s tail and at init resolution: if a drop is pending or the state is neither `loading` nor `ready`, request the drop; only otherwise consider the `ready` transition. Add a T27 leg: trip while drop returns false, then an unchanged effective sync drops.
- b. Either restrict `tripRcbs()` to `ready` (the breaker can only fire after renders, so `loading` is unreachable in S4) or keep both and cover them with rule a. Restricting is the smaller option.
- c. On a change to off, the plan calls `requestDrop()` in the change branch and again in the tail when the first returned false. Make the change branch only mark the drop pending and let the tail perform it once; T27a/T27h call counts then mean what they say.
- d. Run the reset hooks after the state fields are updated, so a hook that reads `rcbsLoaderState()` sees the new state.
- e. `sync` must never throw. `isRcbsEffective` should tolerate an undefined view. In bootstrap.ts the call goes last in the `scheduleAfterFirstFrame` callback, after `deferredPrevious?.settle('frame')` (bootstrap.ts:577-580), so new code can never sit in front of the save loop's settle. Note in the plan that this callback may not run on a hidden page; that is fine because S4's dispatcher syncs on every dispatch.
- f. The build's strip plugin removes `console.*` (vite.config.ts:34-36), so hook errors are logged in dev and tests only. State that in the loader comment rather than implying production logging. It matches MC-15706 (silent).
- g. Boot sync while off: confirmed inert by the planned logic (no change of effective value, no pending drop, state `off`, no import). T9's four off views cover it.
- Test seams for T9 and T27 are adequate (`vi.mock('../engine')` with hoisted counters, `vi.resetModules()`, the lazy-import settle pattern). One trap for T11a: `@panpka/rapidcbs/package.json` is not in the package's `exports`, so resolving that subpath throws; derive the path from the resolved `rcbs.wasm` location instead.

### F6 (advised). Real-build evidence R1 on every shape the check will meet
- R1 runs the check after each of: `vite build --sourcemap`, `vite build`, and `vite build` with `TAURI_ENV_DEBUG=true`. Record asset name, engine chunk name and the check output for each. This is where F1's inference and the plan's NOT VERIFIED list are settled.
- On Windows (the coder's machine) at least one of them, so the CRLF tree is exercised.

### F7. Notices and GPL-3.0-or-later: what is enough, what is not, what is proportionate
Facts: the fork's own LICENSE is GPLv3 (LICENSE:1-2). The package is GPL-3.0-or-later, ships a LICENSE.txt (35,149 B) and carries no source: the tarball holds only dist, README and licence (pkgx file list, 7 files). No GPL text is shipped in the app today: a search of `src` and `public` for the GPL header finds only `src/ts/rpack/LICENSE_AGPL` (a source file), and tauri.conf.json sets no licence file.
- Compatibility: bundling an unmodified GPL-3.0-or-later component into a GPL-3.0 app raises no licence conflict.
- Timing: the fork has not conveyed binaries publicly, so the distribution duties are prospective. They attach at the first public APK or desktop release and at the first ghcr image (docker-publish.yml pushes on a tag or manual dispatch).
- Is name plus link enough? For S3 and MC-15707, yes. For a public release, not by itself:
  - Licence copy. GPLv3 section 4 asks that recipients get a copy of the licence with the program. That duty is the whole app's, it is pre-existing, and one GPLv3 text covers the app and RapidCBS together. Do not embed 35 KB of licence text in the notices for one component. See M1.
  - Corresponding Source. Section 6(d) allows the source to sit on a third party's server, with clear directions next to the object code, but the conveyor stays responsible for it remaining available. So the link must identify the exact source of the 0.3.2 binary (tag or commit), not just the repository. Plan O4 ("repository URL plus npm 0.3.2" if no tag) is too weak for a release. In S3: record the exact ref if the coder can evidence it, otherwise keep TODO(evidence) and carry it as a STAGE_HANDOFF leftover that blocks the first public release, not S3.
  - Mirror. Not in S3. See M2.
- Add to the notices file: the copyright holder line as upstream states it (TODO(evidence) if not confirmed; package.json has no author field), a sentence that `rcbs.wasm` and the JS glue are shipped unmodified from the npm package, and where the licence text is found. Keep hashes out of the notices so a bump has one place to change.
- Vite plugin route: proportionate given O5. It is the smallest route that covers web, Docker and Tauri builds from a root source. Its whole cost is the plugin file, one vite.config.ts line, two .dockerignore lines and tests N1 and W3; the `public/` variant would have removed all of those, which is the price of the O5 decision and is not reopened here.
- Implementation risks to name in the plan: a missing source file must fail the build loudly (no try/catch in the plugin), so a Docker context without the re-include reds instead of shipping without notices; the plugin belongs in the top-level `plugins` only, not `worker.plugins`.
- For S2 (note only): a WebView navigated to a `.md` file may show raw text or start a download, and navigating the single-page app away strands the user. S2 should fetch the file and show it in-app, or open the repository URL externally.
- CI gap to record, not fix: the root file is Markdown, so a notices-only PR is "light" (.github/scripts/ci-relevance.sh `is_light`) and skips CI. The tauribuild check still gates every release.

### F8. Cuts (smaller diff, same protection)
| Cut | Why it is safe | Removes |
|---|---|---|
| Marker and check (d) | F1 | pin field, T10i, MS3-15 |
| Check (b) length | a different length is a different sha256; print the length inside (c)'s message | T10c, MS3-10 |
| Source-map handling in (e) | a `.map` cannot cause a fetch; scan only `.js`, `.mjs` and `.html` | the own-map exemption, T10g, MS3-13 |
| Scanning `.css .json .webmanifest .txt` | none of them can load the wasm; each is a future false-red surface (for example a build manifest listing assets) | scope of (e) |
| Regex `readPin`, exported API, main guard | F3, F4 | T11b, T10 duplicate-line leg, MS3-18 |
| `--notices` option and byte equality in (n) | the plugin copies the file at build, so equality holds by construction; keep "exists in dist root and contains the package name, the pinned version, `GPL-3.0-or-later` and the source URL" | half of T10k, one CLI option |
| `tripRcbs()` from `loading` | F5b | one branch |

Resulting dist checks: (a) exactly one `rcbs-*.wasm`; (c) its sha256 equals the pin; (e) exactly one script file names it; (f) no `.html` names that script file; (g) that file has no `createObjectURL`; (n) notices present with the four strings. Keep T10b (node_modules decoy, M8), W1, W2, W3, N1 and MS3-23.

### F9. Smaller points
- Check (g) is scoped to the engine chunk, and in S4 that chunk gains host code; if Rolldown places an app module that builds Blob URLs there, (g) reds. That is S4's to see in its own CI; put one line in STAGE_HANDOFF.
- Plan Invariants line "Every release path checks what it packages" is true for Tauri paths only. I confirmed that no platform or test-build config overrides `beforeBuildCommand` (zero matches in tauri.android/linux/windows/test-build conf files) and that android-build.yml:109, android-release-apk.yml:167, codeql.yml:116, bundle-smoke.yml:68, desktop-test-build.yml:100/122 and release-desktop.yml:184/236 all go through the Tauri CLI. The Dockerfile runs `pnpm build` (Dockerfile:37) with no check. Reword the invariant; see M3.
- The dependency sits in `dependencies`, so the Docker runtime image's prod install carries the package in node_modules unused. Harmless, repository convention; no change.

## Maintainer flags (trade-offs the session must not settle)
- M1. No build of the app ships the GPL text today. Options when the first public release is planned: emit the root LICENSE beside the notices through the same plugin (one more emitted file, one more check line), or turn on Vite's built-in `build.license` (present in the installed vite 8.3.7, node_modules/vite/dist/node/index.d.ts:2862-2866), which writes a licence file for every bundled dependency. The second widens MC-15707 from one component to all of them. Not needed for S3.
- M2. Before the first public release, keep a copy of the RapidCBS source at the pinned commit under the maintainer's control (a GitHub fork or a source archive attached to the release) and link both. This also serves MC-15708's "abandoned or relicensed" kill rule. Outward action, the maintainer's.
- M3. The ghcr image is built without the dist check. Compensation in place: same lockfile, frozen install with pnpm's integrity check, and the PR CI check on the same commit. I advise accepting this; adding the check to the Docker build would need the script re-included in the Docker context.

## NEXT INVESTIGATION (decidable)
1. R1, shape `vite build`: is there exactly one `assets/rcbs-<hash>.wasm`, and exactly one script file naming it, not named in index.html?
   - Yes: F1's replacement identification holds; proceed.
   - Two script files name it, or the entry does: the URL module was hoisted; stop and report the chunk graph before changing any check.
   - No wasm at all: the boot `sync` import was dropped or the dynamic import inlined; re-check O1 wiring.
2. Same build, search dist scripts for `re-entrant render call`.
   - Absent (expected): F1 confirmed.
   - Present: F1's inference was wrong; the marker cut still stands on fragility grounds.
3. `pnpm add --save-exact @panpka/rapidcbs@0.3.2` with the version-qualified entry in place.
   - Succeeds, lockfile integrity equals the pin, workspace diff is the one entry: proceed.
   - Aborts on release age: stop, hand back BLOCKED with the pnpm error text. Do not switch to the bare name.
   - Lockfile integrity differs from the pin: INCIDENT, stop (as the plan says).
   - pnpm-workspace.yaml gained anything else: revert that file to the hand-written state, report it.
4. Debug shape (`TAURI_ENV_DEBUG=true`): does the check pass unchanged?
   - No: fix the check before the PR opens; this shape is not covered by PR CI.

## DO NOT
- Do not use the bare `@panpka/rapidcbs` exclusion or a name pattern: it exempts every future version (pnpm.mjs `evaluateVersionPolicy`; CHANGELOG.md:1832).
- Do not run the install in an interactive terminal: strict mode would prompt and write exclusions itself, including transitive ones.
- Do not keep any identification that depends on SDK-internal strings or on chunk file names.
- Do not add a runtime hash check before compile, an allowlist of all `.wasm` files in dist, or a Docker-side check in this stage: each is beyond the stated threat model (plan residual c is rightly rejected).
- Do not put the licence text, a source mirror or the all-dependencies licence file into S3 on the session's own authority: M1 and M2 are the maintainer's.
- Do not make the script importable and runnable at once (F3).
- Do not place the boot `sync` ahead of the save loop's settle call (F5e).

## UNCERTAINTY
- F1 is inferred from the glue source and the package's `sideEffects` flag; no build was run. Investigation 1 and 2 settle it at no extra cost.
- Asset naming (`rcbs-<hash>.wasm`), the hash alphabet, and chunk placement under Rolldown 1.2.19 / Vite 8.3.7 are unexecuted here, as in the plan.
- pnpm behaviour is read from the pinned bundle and its changelog, not executed. Whether a rewritten pnpm-workspace.yaml keeps comments is unknown; the diff check covers it.
- The upstream tag or commit for 0.3.2 and the copyright holder line are not evidenced (no network).
- The GPL reading is a careful lay reading of sections 4 to 6, not legal advice.

## Evidence (commands and sources, this run)
- Worktree state: `git rev-parse HEAD` = 286b3e12a25ff836ee276ecbd2e704b25b1c7a8b; `git status --short` = one untracked file, Agents/mc/rcbs3.md.
- Hashes recomputed on `%TEMP%/risu-b715/rcbs032/tgz/panpka-rapidcbs-0.3.2.tgz` (202,274 B): sha1 3a7df7d2528d9321d4e9f007f64236da4adbac07; sha256 e1745cf072b81de664c908a8d841f0fb6f4e0ed932e78c6dcc2d5aee466f812b; integrity sha512-FW9zpLwDGh6Xb2iPUH+aCC/p7B45NNvB+SSNRNe4bUTycR3Jb8Gw+OKOUpwS13PKfqwhjGlqJbPxDUC37IyB3Q==. All three equal the plan and Findings-2026-12-23-rapidcbs-032-remeasure.md:18.
- Extracted files: `dist/rcbs.wasm` 483,454 B sha256 9085eef73e716196292a642efaaff3ec51a886348cda390a6f5c0584e0e28cc0; `dist/index.js` 13,087 B sha256 2ec527920ff80577b6e468dde30da78c4460970b7a1d3fed60cd97a44b886271. Both equal the plan's pin values.
- Glue read: index.js:150-175, :270-331, :332-402. grep for `console.`, `createObjectURL`, `eval(`, `Function(`, `import(` in index.js: 0 matches. `RCBS:` strings at :160, :172, :290, :358, :385, :387.
- pnpm: package.json:5 `pnpm@11.28.10`; pnpm-workspace.yaml:3 `minimumReleaseAge: 4320`; pinned copy CHANGELOG.md:1832, :2590, :2602, :2968-2976; dist/pnpm.mjs `parseVersionPolicyRule`, `evaluateVersionPolicy`.
- Build paths: package.json:13-14; src-tauri/tauri.conf.json:4-5; vite.config.ts:52-59; .github/workflows/*.yml, src-tauri/*.json, Dockerfile; ci.yml:60-151; .github/scripts/ci-relevance.sh:1-60; .dockerignore; Dockerfile:1-50.
- Siblings: util/checkScriptWorkerDist.mjs; util/checkScriptWorkerDist.test.ts:1-60; util/viteConfigDockerContext.test.ts.
- Loader call site: src/ts/bootstrap.ts:545-585. tsconfig.json. .gitattributes:1-30; `git ls-files --eol`; `git config core.autocrlf` = true.
- Vite: main checkout node_modules/vite 8.3.7; index.d.ts:2705-2708, :2862-2866 (`build.license`).
