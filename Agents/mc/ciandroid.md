### MC-11520 — #1989: the Android JVM unit tests run in CI as a path-gated job inside the CI gate, 2026-12-13

- Tag: ticket-session ruling implementing the maintainer decision of 2026-12-13 to add gradle steps to CI (#1989), not a new maintainer decision. Related: #1966 / PR #1987 (a red `RendererLossTest` that no CI job could see), `docs/workflow/ci-gate.md`.

**Ruling.** `.github/workflows/ci.yml` gains the job `Android JVM unit tests` (`android-jvm`). `ci-relevance.sh` emits a third output, `android`, true when a changed path is under `src-tauri/gen/android/`, is `src-tauri/Cargo.toml`, `Cargo.lock`, `tauri.conf.json`, `.github/scripts/android-prepare.mjs` or the workflow itself, and in every doubt case that makes relevant=true. The job runs only when relevant and android are both true. The `CI gate` requires it to succeed in that case and to be skipped in every other case, so a red JVM test fails the required check and a path-gated skip does not. No new required check exists; the gate's name and its `if: always()` shape are unchanged, and `ci-gate.test.sh` covers the new cells.

### MC-11521 — #1989: the gitignored wry/tauri Kotlin and gradle projects are regenerated from the pinned crates, not by a Rust build, 2026-12-13

- Tag: ticket-session ruling, mechanism choice. Related: MC-11520, `.github/scripts/android-prepare.mjs`.

**Ruling.** The app's Kotlin extends `WryActivity`/`TauriActivity`, which wry's and tauri's build scripts template into `app/src/main/java/<package>/generated/` only for an Android target, and tauri-build writes `tauri.settings.gradle`, `app/tauri.build.gradle.kts` and `app/proguard-tauri.pro`. Compiling Rust for Android in the unit-test job would need the NDK and many minutes for files that are plain text templates. `android-prepare.mjs` fills the same `{{package}}`/`{{library}}` templates from the crates `cargo fetch --locked --target aarch64-linux-android` unpacks (the resolved set comes from `cargo metadata --filter-platform aarch64-linux-android`, which keeps desktop-only plugins such as deep-link out, as in a real build). Its output was compared with a real local build's generated files: the Kotlin and proguard files are byte-identical, the plugin project set is identical. Nothing signing-related is read or needed.

### MC-11522 — #1989: JDK 17 and the explicit app task name, 2026-12-13

- Tag: ticket-session ruling, found in the first CI proof. Related: MC-11520.

**Ruling.** The job uses Temurin 17 with setup-java's Gradle cache. The app module has an `abi` flavor dimension (arm, universal), so the plain name `testDebugUnitTest` is ambiguous in `:app`: a bare `./gradlew testDebugUnitTest` succeeded in 35 s while running only the Tauri library projects' tests and none of the app's. The job therefore runs `:app:testUniversalDebugUnitTest` by its full name and then checks that the expected number of test-result files exists, so a green job always means the app tests ran.
