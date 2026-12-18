# #2237 stage handoff: both macOS targets in one build-desktop job

## Completed

Branch `claude/macone` (one stage, one PR; PR number and head sha are in the PR and lane A's message). Maintainer ruling 2026-12-18 (MC-13080): aarch64-apple-darwin and x86_64-apple-darwin build one after the other in one job on one macos-latest runner, not as a universal binary, so a run waits on the macOS runner queue once.

## Architectural decisions

- The macOS matrix row keeps `target: aarch64-apple-darwin` and gains `target2: x86_64-apple-darwin`; the Intel row is gone (5 rows, still six builds).
- The tauri-action step and the lock copy and upload are repeated for `target2` under `if: matrix.settings.target2`. Each lock is uploaded right after its own build.
- The job name, Rust targets and rust-cache key use `matrix.settings.target2 && format(..) || matrix.settings.target`, which evaluates to the old values on the four other rows. The macOS cache key is new: `macos-latest-aarch64-apple-darwin-x86_64-apple-darwin`.
- EXPECTED_LOCKS, the artifact names, the attach jobs, release-check and util/androidPublish.mjs are unchanged. timeout-minutes stays 90.
- Gate 1 [REJECT] round 1 (F1): nothing pinned the whole shape of the new steps, so a `continue-on-error` could turn a failed Intel build into a green, publishable run. Orchestrator arbitration (MC-13081): the new steps deep-equal the existing ones with the target swapped, and no build step carries `continue-on-error`.

## Changed files

- .github/workflows/release-desktop.yml
- .github/workflows/desktop-test-build.yml
- util/androidReleaseWorkflow.test.ts
- Agents/mc/macone.md (MC-13080..13082)
- Agents/stages/2237/STAGE_HANDOFF.md

## Test results

- Red run on the unedited workflows: 13 new tests failed, the guards passed. Green run: util/androidReleaseWorkflow.test.ts and util/androidPublish.test.ts pass; `pnpm check` exited 0. Mutants K1-K21 (plan, scratch-restored) each failed at least one test.
- actionlint is not installed on this host; the YAML is parsed by the tests and the expressions were read by hand.
- The shared node_modules predates main's vite 8.3.5 to 8.3.7 lockfile bump; PR CI is the authoritative run.

## Verified by reading only

That the second tauri-action step, which uploads to the release with the signing env, finds the existing draft, replaces only its own assets and merges darwin-x86_64 and darwin-x86_64-app into the draft's latest.json without dropping darwin-aarch64 is read from tauri-action v1 (2bdb93444bec41549fade7826d20ae1631b599eb: create-release.ts, upload-release-assets.ts, upload-version-json.ts, index.ts). Steps in one job run in sequence, so they cannot race on latest.json. A release dispatch needs the maintainer's approval and has not been run.

## Failure semantics

If the x86_64 build fails, the draft keeps the aarch64 assets and a latest.json with darwin-aarch64 and darwin-aarch64-app, plus any partial x86_64 asset uploaded before the failure. The aarch64 lock artifact is uploaded; the x86_64 one is not. The macOS job is red, so publish, attach-locks and attach-locks-android do not run (plain needs), and no Cargo.lock reaches the draft. "Re-run failed jobs" rebuilds both targets; tauri-action replaces same-named assets and re-merges latest.json. If the aarch64 build fails, the x86_64 build is skipped.

## Next stage instructions

1. Trial: desktop-test-build on `claude/macone` (no secrets, no release; see the PR for the result). Check 5 jobs, the macOS job named "Build aarch64-apple-darwin and x86_64-apple-darwin", both rustup targets, the new cache key and "Cache saved", artifacts risutanium-aarch64-apple-darwin and risutanium-x86_64-apple-darwin, the other four job names and keys unchanged, the macOS job within 60 minutes, and no disk-space failure in build 2 or the rust-cache post step. Over 60 minutes cold: raise the macOS row's timeout (`${{ matrix.settings.target2 && 120 || 90 }}`).
2. The first release dispatch after merge (maintainer-approved, from main): check that the latest.json `platforms` key set equals v0.1.2's, that the asset names equal v0.1.2's with the version changed, that the draft holds exactly six Cargo.lock-<target> files (plus android-all with Android), and that the darwin entries point to `_aarch64.app.tar.gz` and `_x64.app.tar.gz`. Its macOS cache is cold.
