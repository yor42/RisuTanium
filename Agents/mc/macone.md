# MC entries for the macone session (#2237, both macOS targets in one job; block 13080-13089)

### MC-13080 — macone: both macOS targets build in one job, not a universal binary, 2026-12-18

- Tag: maintainer ruling (AskUserQuestion, 2026-12-18), recorded by the session. Related: #2237, run 50047153364.

The release and test-build workflows build aarch64-apple-darwin and x86_64-apple-darwin one after the other in ONE build-desktop job on one macos-latest runner, so a run waits on the macOS runner queue once instead of twice. A universal binary was rejected: it changes asset names, updater entries and download size. Each target keeps its own installers, updater entries (darwin-aarch64, darwin-x86_64 and their -app keys) and Cargo.lock artifact.

### MC-13081 — macone: shape of the change and Gate 1 arbitration, 2026-12-18

- Tag: session disposition. Related: MC-13080, #2237.

The macOS matrix row carries `target2: x86_64-apple-darwin`; the tauri-action step and the lock copy and upload are repeated for `target2` under `if: matrix.settings.target2`, each lock uploaded right after its own build. The job name, Rust targets and cache key use `target2 && format(..) || target`, which evaluates to the old values on the other rows. Gate 1 (opus-reviewer) rejected round 1 because nothing pinned the whole shape of the new steps: a `continue-on-error` on the Intel build would turn a failed build into a green, publishable run with no Intel installer and no darwin-x86_64 updater entry. The orchestrator ruled a test-only fix: the new steps deep-equal the existing ones with the target swapped, and no build step carries `continue-on-error`.

### MC-13082 — macone: what is verified by reading only, 2026-12-18

- Tag: session disposition. Related: MC-13080, MC-13081.

That the second tauri-action step, which uploads to the release with the signing env, finds the existing draft, replaces only its own assets and merges its darwin-x86_64 keys into the draft's latest.json without dropping darwin-aarch64 is verified by reading tauri-action v1 (commit 2bdb93444bec41549fade7826d20ae1631b599eb: create-release.ts, upload-release-assets.ts, upload-version-json.ts, index.ts). It first executes on the next release dispatch, which needs the maintainer's approval. The desktop-test-build trial exercises the build, the expressions and the cache, but no upload, signing or merge.

### MC-13083 — macone: Gate 2 disposition, 2026-12-18

- Tag: session disposition. Related: MC-13081, MC-13082.

A fresh opus-reviewer approved round 1 with no substantive or editorial findings. It reproduced the red run on the base workflows (13 failed, 80 passed), the green run (androidReleaseWorkflow and androidPublish tests, 168 passed; buildPipelineWorkflows, 6 passed) and killed 15 mutants of its own in a scratch copy. Leftovers: the desktop-test-build trial on the branch and the first release dispatch after merge (MC-13082).
