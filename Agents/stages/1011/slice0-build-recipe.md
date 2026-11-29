# #1011 Slice 0: diagnostic APK build recipe (for the build-slot holder)

Refs #1011, MC-5410, MC-5430. The diag code lives on `claude/1011-slice0` only; the APK is built from a pushed SHA of that branch and is never a release artifact.

Preconditions (live-checks.md "Builds"): `android-build` lease held (take it before any phone lease), a heavy-job slot, and at least 14 GB free RAM. No `keystore.properties` and no `RISU_ANDROID_*` value in the build tree or environment.

1. Isolated build tree: `git worktree add --detach <tree> <diag-SHA>` (a fresh detached worktree, not the ticket worktree), `node_modules` as a junction to the main checkout's (never removed recursively), and the gitignored generated Android project files present (the preflight in `build-apk.ps1` names any that are missing). Record `git -C <tree> rev-parse HEAD` and `git -C <tree> status --short` (must be empty: dirty=false).
2. Build: `pwsh Agents/Tools/device/build-apk.ps1 -Kind release -OutDir %TEMP%\risu-1011\apk -RepoRoot <tree>`; it writes `result.json` with the unsigned APK path and sha256. Afterwards `git -C <tree> status --short -- src-tauri/gen/schemas` must be empty (the build regenerated the capability mirror identically); if not, record the diff and stop.
3. Record the resolved crate versions from the build tree's `src-tauri/Cargo.lock`: tauri, tauri-runtime-wry, tauri-plugin-fs, tauri-plugin-dialog, sha2 (the lock is untracked, so a fresh resolve may differ from the main checkout's copy: tauri 2.12.1, fs 2.6.0, dialog 2.8.1, sha2 0.10.9).
4. Sign and install on the leased Note 9 by the device session: `pwsh Agents/Tools/device/sign-install.ps1 -OutDir %TEMP%\risu-1011\install -Kind release -Serial <note9-serial> -Apk <unsigned.apk>` (re-signs with the persistent TEST key; on `INSTALL_FAILED_UPDATE_INCOMPATIBLE` the MC-3874 rule applies). Pin the signed APK's sha256 and verify with `adbg apk-readback --expect-sha256`.
5. Record in the run result: HEAD SHA, dirty flag, unsigned and signed APK sha256, crate versions, and fill the runbook placeholders (`slice0-runbook.md`).
6. Release the `android-build` lease once the APK hash and revision are recorded.

Deferred checks owned by the build-slot holder: the Kotlin unit test `Diag1011ArmPolicyTest` (K1, Gradle) and the first Kotlin compile of `Diag1011Bridge.kt`; neither ran on the PC session. A compile failure there goes back to the ticket session.

Closing check before any PR to main (after the revert commit of the diag code, MC-5430): `git diff --name-only origin/main...HEAD` lists only `Agents/**` paths and `git diff origin/main...HEAD -- src-tauri src` is empty.
