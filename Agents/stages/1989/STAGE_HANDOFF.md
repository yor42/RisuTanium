# Stage handoff #1989

- Branch claude/ciandroid, PR #1990, `Closes #1989`. MC-11520 to MC-11522 in `Agents/mc/ciandroid.md`.
- Added: job `android-jvm` (JDK 17, setup-java Gradle cache, `cargo fetch --locked --target aarch64-linux-android`, `.github/scripts/android-prepare.mjs`, `:app:testUniversalDebugUnitTest`, result-file count check); `android` output in `ci-relevance.sh`; gate requires success when relevant and android, skipped otherwise; tests in `ci-relevance.test.sh` and `ci-gate.test.sh`; `docs/workflow/ci-gate.md`.
- Trap found: bare `testDebugUnitTest` is ambiguous in `:app` (abi flavors) and silently ran only library tests (a false green in 35 s).
- Proof: red on a deliberately broken `BridgeScopeTest` line (CI run 49047028907, Android job: 648 tests, 1 failed; scratch commits removed from the branch); green on the final head (see the PR).
- Not changed: no test weakened, no signing input, required check name unchanged.
