# Agents/Tools/device - device-check scripts

PowerShell 7 scripts (plus one Node helper) that run one bounded check against a test phone and write a JSON result. They are
campaign tooling, not application code. Purpose (MC-330 item 7): per-check scripts that write JSON results, plus a whole-app-data
snapshot/restore for the test profile, so a device check has a time cap, a data ceiling and a pass/fail exit (MC-330 item 4).

Sources for this page: the scripts and `tests/Test-Runner.ps1` as of 2026-10-22, and the stage verdicts and hand-backs kept in
scratch (`%TEMP%\risu-b715\devscripts\`, not in the repository). Where a statement has no source it says TODO(evidence).

## Scripts

| Script | One line |
|---|---|
| `lib.ps1` | Shared helpers, dot-sourced by every script: tracked child processes, bounded adb, device lock, result JSON, CDP forwards, crash watch, fixture push, import-ring logic. Do not run it. |
| `Run-Check.ps1` | Runs one child command under a hard cap and writes `result.json`. |
| `build-apk.ps1` | Android APK build through Run-Check (debug or release). |
| `sign-install.ps1` | Verifies (and for release re-signs with the persistent test key) and installs an APK on the test phone. |
| `sign-release.ps1` | Maintainer only: builds the release APK signed with the real key from a SecretManagement vault and verifies the certificate. Refuses agent shells; setup in [SIGNING.md](SIGNING.md). Its `-Install` step runs through the device guard on a spare Note 9 only and has no `-AdbExe`. |
| `device-prep.ps1` | Keeps the phone awake and exempts the app from battery optimisation; `-Revert` restores the originals. |
| `cold-start.ps1` | N cold starts: `am start -W` time, ready signal over CDP, settled PSS. |
| `cdp.mjs` | `node` helper: evaluates one expression in the first page target of a forwarded WebView devtools port. |
| `cdp-session.mjs` | `node` helper: persistent CDP client (eval, CPU profile, probe injection with console capture). Probe in `probes/`. |
| `pss-sampler.ps1` | Samples the PSS of the app process and of its own WebView sandbox process over adb into a tab-separated log; mandatory `-Serial` and `-GuardLog` (every call runs through the guard). |
| `meminfo-snapshot.ps1` | One settled memory snapshot as one JSON line: phone (app and its owned WebView sandbox, App Summary and mtrack rows; needs `-GuardLog`) or PC (renderer and GPU private bytes of one Chrome). Numbers only. |
| `heap-read.mjs` | `node` helper: one read of the page's JS heap and DOM counters over a devtools port, optionally after a forced collection. |
| `snapshot.ps1` | Whole-app-data snapshot of the test profile (debug builds only). |
| `restore-snapshot.ps1` | Restores a snapshot into the app data and verifies it against the manifest (debug builds only). |
| `import-bin.ps1` | Drives the app's own "load local backup" UI for one `.bin` fixture and collects the import phase marks. |
| `fixture-push.ps1` | Pushes (or removes) one fixture file in `/sdcard/Download` on the phone, with a SHA-256 skip. Every adb call goes through `device-guard/adbg.mjs`. |
| `mock-openai.mjs` | `node` mock of an OpenAI-style chat endpoint on 127.0.0.1 (default port 6250), for synthetic-device checks. |
| `mock-reverse.ps1` | Adds, verifies or removes the one `adb reverse` rule that lets the phone reach the mock; `-Probe` tests the path from the phone shell. |
| `tests/Test-Runner.ps1` | Self-tests with a fake adb; needs no device. |
| `tests/mock-openai.selftest.mjs` | Plain-node self-test of the mock endpoint; needs no device. |
| `tests/meminfo-snapshot.accept.ps1`, `tests/heap-read.accept.mjs` | Acceptance tests of the two memory tools (fake adb with a real sanitised capture; fake CDP server); need no device. |

Every script takes `-OutDir` (created if missing) and writes `<OutDir>\result.json`; most print one line
`verdict=<v> reason=<text> result=<path>` and exit 0 only for `pass`, else 1.

## Result JSON (all scripts except `cdp.mjs`)

`schema` is `1`. Common fields (from `New-Result`/`Complete-Result` in `lib.ps1`):

```
{ "schema": 1, "checkId": "...", "commit": {...},
  "build":   { "kind": "debug|release|none", "apkSha256": null, "versionName": null },
  "device":  { "serial", "model", "android", "webview", "battery": {level, tempC, charging}, "dataFreeKB" },
  "data":    { "fixture": null, "bytes": null, "ceilingBytes": null },
  "startedAt", "endedAt", "durationSec", "capSec",
  "phases":  [ { "name", "startedAt", "endedAt", "durationSec", "note" } ],
  "verdict": "pass|fail|timeout|crash", "reason": "...",
  "evidence": { "log", "logcat", "screenshots": [], "phasesJson", "consoleTxt" },
  "snapshot": null }
```

While running, `verdict` is `running`. A finished result must have `endedAt`, `durationSec` and `reason`; a result that breaks
the schema is rewritten as `fail` with a `schema: ...` reason. Scripts add their own blocks (`prep`, `cold`, `transfer`, `push`,
`import`, `install`, `warnings`, `steps`).

| Verdict | Meaning |
|---|---|
| `pass` | The check's own success condition held. |
| `fail` | Any other failure; `reason` says which (gate refusals, nonzero child exit, `device-offline`, schema). |
| `timeout` | The `-MaxSeconds` cap was reached. |
| `crash` | The app process was lost, or a fatal log line / renderer loss was seen (not an intended force-stop). |

## Usage

Run from the repository root with `pwsh -NoProfile -File Agents\Tools\device\<script>.ps1 ...`. Defaults below are the script
defaults; there is no default device: every script that talks to a device requires `-Serial` and refuses a missing, blank
or malformed value before any result file or adb call. An omitted `-AllowedSerials` equals `-Serial` (see Shared defaults).
Consequence: with that default the allowed-list gate checks nothing unless `-AllowedSerials` is given, and the explicitly
named serial is the confirmation. `Run-Check.ps1` (with `-Serial`), `device-prep.ps1`, `cold-start.ps1`, `mock-reverse.ps1`,
`sign-install.ps1`, the installer of `sign-release.ps1`, `fixture-push.ps1`, `snapshot.ps1`, `restore-snapshot.ps1`,
`import-bin.ps1`, `pss-sampler.ps1`, `meminfo-snapshot.ps1` (device mode) and `chatshell-cdp/device/run-obsfree.ps1` run every adb
call through `device-guard/adbg.mjs` with `--kit`, so they work only on the two spare Note 9s (`29f3cde9193f7ece`,
`2ac80128013f7ece`): `emulator-5580` stops at the first call with exit 97 and any other serial with exit 95, and nothing reaches
adb. No script in this folder starts adb itself; `lib.ps1` has no unguarded adb path (there is no `Initialize-Adb`). This holds
within one unmodified checkout; the residuals (node or adb on PATH and the runtimes' own settings, `ADBG_FAKE_ADB_SCRIPT`,
caller-named child scripts and repositories, a modified tree) are listed in `device-guard/README.md`.

### Run-Check.ps1

Required: `-CheckId`, `-OutDir`, `-MaxSeconds` (1-1800), `-FilePath`, `-BuildKind` (`debug|release|none`). Optional:
`-ArgumentList`, `-WorkingDirectory`, `-Environment` (hashtable, restored afterwards), `-ArtifactPath`, `-Serial`, `-Package`,
`-RequireApp`, `-PollSeconds 2`, `-RepoRoot`, `-KillLingering`. With `-Serial` its adb calls run through the guard (log
`<OutDir>\adb\adb-commands.log`); there is no `-AdbExe`.

First condition wins: child exit (`pass` on 0, `fail` otherwise), cap (`timeout`), and only with `-RequireApp`: app process gone
for 2 consecutive polls (`crash`) or device offline (`fail`, `device-offline`). With `-ArtifactPath` a pass also needs the
artifact to exist (else `fail`); its SHA-256, mtime, `artifactFresh` and `returnLagSec` go to `build.*`. A stale artifact keeps
`pass` with the reason `child exited 0; artifact not rewritten`. On `pass` recorded survivors (for example a Gradle daemon) keep
running and are listed in `lingering`; on any other verdict, or with `-KillLingering`, every recorded descendant is stopped by
PID (`stoppedPids`). Extra result fields: `rootPid`, `realPid`, `exitCode`, `descendantPids`.

```
pwsh -NoProfile -File Agents\Tools\device\Run-Check.ps1 -CheckId demo -OutDir $env:TEMP\risu-b715\demo -MaxSeconds 60 `
  -FilePath pwsh -ArgumentList @('-NoProfile','-Command','exit 0') -BuildKind none
```

### build-apk.ps1

`-OutDir` (required), `-Kind debug|release` (default `debug`), `-MaxSeconds 1500`, `-CleanBuild`, `-Config`, `-Target aarch64`,
`-BuildEnv` (hashtable merged over `JAVA_HOME`, `ANDROID_NDK_HOME`, `CARGO_TARGET_DIR`), `-RepoRoot`, `-ScratchRoot`.
Runs `pnpm tauri android build [--debug] --apk --target <Target> [--config <Config>]`. Needs a JDK 21 (see Toolchain paths; `-JdkHome` picks one) and the
`NDK_HOME` environment variable; a missing prerequisite is a recorded `fail`. A held build lock for that kind refuses the run
instead of waiting. A release build reports whether `keystore.properties` exists (existence only; the content is never read). A preflight (after the
JDK and `NDK_HOME` checks, before any lock or build) fails with a recorded `fail` when `-RepoRoot` lacks the gitignored generated
Android files that Gradle needs: a `TauriActivity.kt` inside a `generated` directory under `src-tauri/gen/android/app/src/main` and
`src-tauri/gen/android/app/proguard-tauri.pro` (patterns `/src/main/**/generated` and `/proguard-tauri.pro` in
`src-tauri/gen/android/app/.gitignore`). A `git archive` tree lacks them, and the build would otherwise fail late with
`Unresolved reference: TauriActivity`. The reason names the missing files and how to provide them; the script copies nothing from
another checkout.

```
pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir $env:TEMP\risu-b715\build-debug -Kind debug
```

`-Kind release` has two extra rules. It refuses, before any prerequisite is looked at, `VITE_RISU_MODULE_FAULT` set to a
non-empty value in `-BuildEnv` or in the inherited process environment, and refuses `-Config` (a config could point the web
build at another `frontendDist`, so `<RepoRoot>\dist` would no longer be the folder checked). A refusal is a recorded `fail`
whose reason names the cause. After a build that exits 0 it runs `node util/checkReleaseDist.mjs <RepoRoot>\dist` in default
mode; on a hit (or a missing `dist`, or any non-zero checker exit) it rewrites `result.json` to `verdict=fail`, prints
`verdict=fail reason=...`, exits 1, and the reason names the APK path, which must not be used.

### Measurement build (`-Measure`)

A MEASURE build compiles the measurement code in when `import.meta.env.DEV || import.meta.env.VITE_RISU_MEASURE === '1'`
(`src/ts/process/memory/measureFlag.ts`), so a release-kind build needs `VITE_RISU_MEASURE=1` (exactly `1`). The default
release dist check rejects those markers, so a measurement build uses the explicit opt-in:

```
pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir $env:TEMP\risu-b715\build-measure -Kind release -Measure
```

- `-Measure` sets `VITE_RISU_MEASURE=1` in the build environment itself (no `-BuildEnv` entry needed) and is accepted only
  with `-Kind release`; with `-Kind debug` it is a recorded refusal.
- The post-build check runs `node util/checkReleaseDist.mjs --fault-only <RepoRoot>\dist`: measurement markers pass, but the
  fault markers still fail the run, and `VITE_RISU_MODULE_FAULT` is still refused before any prerequisite. A missing `dist`
  still fails.
- On a pass the output prints `label=MEASUREMENT build (VITE_RISU_MEASURE=1): not for the release key; ...` and
  `result.json` gains `measure_build=true` and the same `label`. Install it with `sign-install.ps1` (the test key).
- Keeping the release key off it: Gradle signs a release build with the release key when
  `src-tauri/gen/android/keystore.properties` exists or `RISU_ANDROID_*` values are in the environment. With `-Measure`,
  `build-apk.ps1` therefore refuses before building when that file exists (existence only, never read) or when any
  `RISU_ANDROID_*` name is set in `-BuildEnv` or the process environment; the reason names the cause and the variable
  names, never a value. After the build it accepts only an unsigned APK this run wrote: a stale one
  (`artifactFresh` false) or a signed-name APK written by the run fails, and the result names the file not to use.
- `-MeasureFeature` (accepted only with `-Measure`; alone it is a recorded refusal before building) appends `--features measure`
  to the `tauri android build` arguments, so the APK also carries the Rust measurement code (`src-tauri` feature `measure`).
  The signing refusal, the fresh-unsigned check and the `--fault-only` dist check run unchanged. On a pass `result.json` also
  gains `measure_feature=true` and the `label=` line carries ` feature=measure`:
  `pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir <scratch> -Kind release -Measure -MeasureFeature`.
- `-MeasurePackage` (accepted only with `-Measure` and `-MeasureFeature`; otherwise a recorded refusal before building) sets
  `ORG_GRADLE_PROJECT_risuMeasurePackage=1`, so Gradle builds the side-by-side variant `io.github.yor42.risutanium.measure`
  (label "RisuTanium Measure", no launcher shortcuts, own app data). Gradle itself refuses the property with a release signing
  source or without `VITE_RISU_MEASURE=1`. An `ORG_GRADLE_PROJECT_risuMeasurePackage` in `-BuildEnv` or the process environment
  without `-MeasurePackage` is refused before building. `result.json` gains `measure_package=true`. Sign it without a device:
  `pwsh -NoProfile -File Agents\Tools\device\sign-install.ps1 -OutDir <scratch> -Kind release -SignOnly` (no `-Serial`, no adb, no
  package allowlist check, no install; it writes `<OutDir>\signed.apk` with the test key, whose location refusal still applies).
  The device allowlist names only the release package, so installing the variant through these tools needs a separate change.
- Without `-Measure` nothing changes: the full default check runs, and a build made with `VITE_RISU_MEASURE=1` in `-BuildEnv`
  fails it. `sign-release.ps1` (the real release key) always runs the full default check and has no such switch, so a
  measurement APK cannot pass it.
- A measurement build is a release build, and `import-bin.ps1`, `snapshot.ps1` and `restore-snapshot.ps1` refuse a release build
  (they need `run-as`, which a release install does not have). A fixture import into a measurement install therefore runs through
  the app's own load-backup UI with a scratch driver (CDP clicks plus the exact file name), after `fixture-push.ps1` has put the
  file in shared storage. The restore ends in a page reload, so the driver re-attaches to the devtools port afterwards. There is
  no snapshot of the install to return to; the import replaces the profile that is there.
- The measured JS is the same in the build's `dist`: a copy of `dist` served from a scratch static server runs the same minified
  code on a PC Chrome (`tauribuild` is a plain `vite build`).

### Module fault switch build

A debug-only build option that makes one chosen module fail to load, to check the load-failure path on a device. It is compiled
in only when the build env flag `VITE_RISU_MODULE_FAULT=1` is set (exactly `1`; any other value leaves it out). Pass it
through `-BuildEnv`, never through an `.env*` file:

```
pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -OutDir $env:TEMP\risu-b715\build-fault -Kind debug `
  -BuildEnv @{ VITE_RISU_MODULE_FAULT = '1' }
```

- **Confirm the build** on `<RepoRoot>\dist` right after it (Tauri embeds that folder in the APK, compressed in the native
  library, so there is no APK assets directory to scan): `Get-ChildItem dist -Recurse -Filter 'moduleFaultFlag-*'` lists
  `moduleFaultFlag-*.js` (and its `.map` when sourcemaps are on) in a flag build and nothing in a plain build. Or run
  `node util/checkReleaseDist.mjs --fault-only dist`: exit 1 on a flag build, 0 on a plain build.
- **Do not judge a debug build by the default checker mode.** An unminified debug build (`TAURI_ENV_DEBUG=true`) keeps five
  known measurement-text hits (JSDoc in `backuplocal`, `database.svelte` and `storeImport`), so default mode exits 1 on it even
  without the flag. `--fault-only` scans the fault markers alone. `.map` files and `//#region src/` comments in `dist/assets`
  show that `TAURI_ENV_DEBUG` reached the Vite build.
- **Set the switch** on the test phone over CDP (forward a port as the other scripts do, then use `cdp.mjs`): the localStorage
  key `risu-fault-module-load`, value = the module id. The key is read at every module load and never written by the app, so it
  persists until cleared and survives a reload.

  ```
  node Agents\Tools\device\cdp.mjs <port> -e "localStorage.setItem('risu-fault-module-load', '<module id>')"
  node Agents\Tools\device\cdp.mjs <port> -e "localStorage.removeItem('risu-fault-module-load')"
  ```

  The value must equal the module id exactly (no prefix, no name match). Only that module fails; a missing or throwing
  `localStorage` reads as off. In a build made without the flag the key does nothing.
- **What the user sees:** the faulted load is reported as an unreadable read, so it goes through the existing module-load-failed
  alert. The fault text `module fault switch` is part of the error text, so a failure caused by the switch is recognisable.
  Nothing is written: the module's stored bytes and index entry are unchanged.
- **After clearing the key** the background trigger does not retry a module it already saw fail until the slot object is
  replaced or the page reloads; sending a message retries (`moduleEnsure.ts`). Opening, editing or Realm-uploading the faulted
  module, and plugin-V3 or MCP access to it, also fail, since each goes through `acquireModule` to the same faulted read.
- **Release and hosted builds carry no trace.** In a build without the flag the loader's branch folds out and the flag module is
  never bundled: no chunk, no sourcemap entry for it, no key and no fault text. The only remnant is the guard line and the
  env name in `moduleLoader.ts`'s sourcemap `sourcesContent`. `util/checkReleaseDist.mjs` enforces this: default mode scans the
  measurement markers (executable files only) and the fault markers (`risu-fault-module-load`, `module fault switch`,
  `moduleFaultFlag.ts`, in executable files and in `.map` files); `--fault-only` scans the fault markers alone; an unknown
  `--` option exits 2. Exit codes: 0 clean, 1 marker found, 2 missing directory, nothing to scan or unknown option. CI runs
  `pnpm build` then `pnpm check:dist` in default mode, which must exit 0.
- **Release refusals.** `build-apk.ps1 -Kind release` and `sign-release.ps1` refuse the flag (see build-apk.ps1 above and
  [SIGNING.md](SIGNING.md)); a debug kind is not refused. If the flag build is made some other way, the post-build dist check
  still fails the release.
- **Preconditions.** A spare Note 9 with a synthetic profile only, test-only profile as in Shared defaults; never the Fold 7 or
  the MVP install (MC-350). Results from this build are a different build kind from release cells. The CHORE-556 (a) device
  check that uses this switch is a separate run and is not described here.

### sign-install.ps1

`-OutDir`, `-Kind debug|release` (both required), `-Apk`, `-Serial`, `-AllowedSerials`, `-Package`, `-ResignThrowaway`,
`-TestKeystore`, `-AllowClear`, `-SignOnly`, `-MaxSeconds 600`, `-RepoRoot`. `-SignOnly` (release only, no `-Serial`) stops after
signing and verifying: no adb, no package check, no install, and `<OutDir>\signed.apk` is the result. There is no `-AdbExe`: its adb calls run through the guard
(`<OutDir>\adb\adb-commands.log`) and each install is bounded at 590 s. A debug APK is verified and installed as built
(same stable debug key, so reinstalls stay signature-compatible). A release APK, or any APK with `-ResignThrowaway`, is
zipaligned and signed with the persistent TEST keystore, by default `%LOCALAPPDATA%\risu-test-signing\test-release.p12`
(override with `-TestKeystore`), so later test builds update in place. It is created once with `keytool` when missing
(alias `risu-test`, `CN=risu-test`, a fixed non-secret test password) and is never deleted. It is a test key for the spare
phones and never the release key; release signing stays in `sign-release.ps1`. The certificate SHA-256 is printed on every
signing run (`test-key-sha256=...`) and recorded in `result.json` (`install.testKeySha256`), so reports can name it. The
phone must be reinstalled once (`-AllowClear`) if it still holds an app signed with an older throwaway key. A corrupt test
keystore is never auto-repaired: to mint a new key, delete the file, then reinstall once with `-AllowClear`, which wipes the
app data on that phone. The keystore is written to a temporary file and moved into place without overwriting, so two first
runs at once keep the first valid keystore. A `-TestKeystore` path under `%USERPROFILE%\.risu-signing` (the release key
location) is refused. Installs with `adb install -r`, then
checks `pm path` and `run-as ... id`; a debug install that is not debuggable fails. A signature mismatch fails with
`signature-mismatch` and changes nothing; only `-AllowClear` uninstalls (which wipes the app data) and reinstalls. Needs
`ANDROID_HOME` (build-tools) and a JDK 21 (`-JdkHome`, see Toolchain paths).

```
pwsh -NoProfile -File Agents\Tools\device\sign-install.ps1 -OutDir $env:TEMP\risu-b715\install -Kind debug -Serial <serial>
```

### device-prep.ps1

`-OutDir` (required), `-Revert`, `-ScreenOff`, `-Serial`, `-AllowedSerials`, `-Package`, `-StatePath`
(default `<ScratchRoot>\device-prep\<serial>.json`), `-MaxSeconds 120` (1-600), `-RepoRoot`. Its adb calls run through the
guard (`<OutDir>\adb\adb-commands.log`); there is no `-AdbExe`. Changes exactly two
things: the global `stay_on_while_plugged_in` setting (set to `7`) and the app's entry in the device-idle whitelist; both are
read back. The originals are recorded in the state file before the first change and a repeated prep keeps the first recording,
so `-Revert` restores the true originals (`fail` if nothing is recorded or it is already reverted). `-ScreenOff` leaves
stay-awake and the wake key alone, for checks about screen-off behaviour.

```
pwsh -NoProfile -File Agents\Tools\device\device-prep.ps1 -OutDir $env:TEMP\risu-b715\prep -Serial <serial>
pwsh -NoProfile -File Agents\Tools\device\device-prep.ps1 -OutDir $env:TEMP\risu-b715\prep-revert -Revert -Serial <serial>
```

### cold-start.ps1

`-OutDir` (required), `-CheckId cold-start`, `-MaxSeconds 900`, `-Runs 3` (1-20), `-SettleSec 25`, `-PauseSec 4`, `-ReadySec 90`,
`-CdpTimeoutMs 5000`, `-CdpStallCalls 3`, `-RelaunchGapSec 30`, `-ReadyText`, `-ReadyExpression`, `-Activity .MainActivity`,
`-Serial`, `-AllowedSerials`, `-Package`, `-BuildKind auto|debug|release` (default `auto`, read from the install),
`-PortMin 6330`, `-PortMax 6399`, `-PollSeconds 2`, `-CdpScript`, `-RepoRoot`. There is no `-AdbExe`: its adb calls run
through the guard, with the ports `-PortMin` to `-PortMax` as the only forwards it may make (`-PortMin` and `-PortMax` must lie
in 10-65535, at most 128 ports).
Per run: force-stop, pause, `am start -W` (TotalTime, WaitTime), ready signal over CDP (page text contains `-ReadyText`, or
`-ReadyExpression` evaluates `true`, or the body has rendered text), a page probe, settle, then settled PSS. The intended
force-stop is declared as a relaunch window, so only an unexpected loss, pid change, fatal log line or renderer loss is a
`crash`. A target whose CDP calls time out `-CdpStallCalls` times in a row fails as `cdp-unresponsive`. `settledPssScope` is
`package-attributed` (the app's own pids plus renderers tagged with its uid) or, when attribution is unavailable,
`inclusive-webview` (every process of the package and of the WebView package); the summary holds medians.

```
pwsh -NoProfile -File Agents\Tools\device\cold-start.ps1 -OutDir $env:TEMP\risu-b715\cold -Serial <serial> -Runs 3 -PortMin 6270 -PortMax 6289
```

### cdp.mjs

`node Agents\Tools\device\cdp.mjs <port> [--timeout <ms>] (-e "<expression>" | -f <file.js>)`. Prints the JSON value of the
expression (promises are awaited). Always ends within `--timeout` (default 10000 ms). Exit codes: 0 value printed, 2 no page
target, 3 timed out, 4 connection, protocol or evaluation error. The scripts call it themselves; `-CdpScript` overrides the path.

### cdp-session.mjs and probes/probe-longtask-rebuild.js

`node Agents\Tools\device\cdp-session.mjs <port> <command> [options]` is a persistent CDP client for one forwarded devtools port
(the caller's own `adb forward`; the tool connects to `127.0.0.1` only and forwards nothing). Commands:

- `eval -e <expression> | -f <file>`: as `cdp.mjs`.
- `profile --seconds <n> --out <file.cpuprofile> [--interval-us 1000]`: CPU sampling profile. Also writes `<out>.top.json` (top 20
  functions by self time: name, url, line, self ms, self %) and `<out>.groups.json` (self time grouped by script URL).
- `probe --probe <probe.js> --seconds <n> --out <file.json> [--console-filter <regex>] [--label <text>] [--probe-opts <json>]`: loads the
  probe file, calls `window.__devb32Probe.start(label, opts)`, collects the console events that match the filter from every
  execution context (iframes included) with their epoch `timestamp` and a `pageMs` placed on the page's `performance.now()`
  clock, calls `stop()` after n seconds and writes the probe JSON together with the events. Console messages the page buffered
  before the run (replayed when the tool enables the console) are dropped, so every kept event has `pageMs >= 0`. Without
  `--console-filter` the output file holds all console text of the page, which may include chat content; the "numbers, counts and
  labels only" statement below covers the probe JSON, not the events. Use a filter (such as `^c17-`) and keep the file in scratch.
  `probe --no-runtime` (a flag without value) sends no `Runtime.enable` and collects no console events (`events` is `[]`); the probe is
  still injected and stopped through `Runtime.evaluate`, the same route as `eval`. Use it for a measurement arm in which the page's
  console must stay unobserved, so that an attached arm and a detached arm share the injection route.
- `--timeout <ms>` (global; default per command is its duration plus 15 s). The process always ends by then.

Exit codes: 0 done, 2 not exactly one `page` target (the targets are listed), 3 timed out, 4 connection, protocol, evaluation or usage
error. Only `Runtime.enable/disable/evaluate` and `Profiler.enable/disable/setSamplingInterval/start/stop` are ever sent; no page is
opened or navigated, no input is injected and no storage or network method is used. It prints paths and counts, never what the probe
or the page returned. Write the outputs outside the repository.

`probes/probe-longtask-rebuild.js` is the probe for `probe`: long tasks, rAF gap histogram with the 20 largest gaps, remounts of
message bodies (selector `.chattext` unless `bodySelector` is given in `--probe-opts`; callbacks under 100 ms apart are one burst) and
the added records of the MEASURE rings (`__risuChatPhases`, `__risuSavePassMeter`, `__risuCommitMeter`, `__risuYieldGapMeter`).
It returns numbers, counts and labels only. `ringsPresent: false` plus a warning means the page is not a MEASURE build. It removes
`window.__devb32Probe` on `stop()`. Ring deltas locate the last start record in the stop list (the rings hold 1000 records and drop
the oldest), `wrapped: true` means start records were evicted and `lastStartFound: false` means the added count is a lower bound.

`probes/read-meters.js` is a one-shot reader for `eval -f`, not for `probe`. Its file body is one function expression and it installs
nothing on `window`; the caller builds `(<file text>` + newline + `)({"afterSeq": N})` as one expression and passes it to `eval -f`, which evaluates the file verbatim. It returns numbers,
booleans and the pass `kind` label (`rewriteAll`, `whole`, `tick`, `edit`) only: `netSignals` (`partGlobal`, `partFirst`), `savePass`
(records with `seq` greater than `afterSeq`, each with `kind`, `modules`, its numeric fields and the numbers of `split` and
`split.finish`; the per-character list and every other string are dropped), `commit` (count, last units and ms) and `heap`. A
section whose ring is absent reads `{ "present": false }`. A pass is an edit pass when `kind === 'edit'`; `modules` is a secondary
label because a due tick encodes the modules, so an edit pass may also carry `modules: true`. Test:
`node Agents\Tools\device\tests\read-meters.accept.mjs` (`READ_METERS_PATH` points at a mutant copy).

Case notes. C17: the first plugin call can wait on the one-time `db` permission prompt, so tap through a warm-up run before the
first timed one, or that timing is a person's reaction time. C04: remounts are counted only for elements matching the body
selector being added or removed; a rebuild that rewrites the inside of a `.chattext` span and keeps the span reads as zero
bursts. When the result looks too quiet, rerun with another selector, for example `--probe-opts '{"bodySelector":".chat-width"}'`
(the probe falls back to `.chattext` when no `bodySelector` is given).

```
node Agents\Tools\device\cdp-session.mjs 6270 profile --seconds 30 --out $env:TEMP\risu-b715\devbatch32\p1\idle.cpuprofile
node Agents\Tools\device\cdp-session.mjs 6270 probe --probe Agents\Tools\device\probes\probe-longtask-rebuild.js --seconds 20 `
  --out $env:TEMP\risu-b715\devbatch32\p1\open.json --console-filter '^c17-'
```

Acceptance tests (PC only, a fake CDP server and a headless Chrome the test starts and stops by its own PID):
`node Agents\Tools\device\tests\cdp-session.accept.mjs` and `node Agents\Tools\device\tests\probe-longtask-rebuild.accept.mjs`
(`CDP_ACCEPT_SCRATCH` names the scratch folder; `CDP_SESSION_PATH` and `PROBE_PATH` point at a mutant copy). They are not part of
`Test-Runner.ps1`.

C17 plugin. `node Agents\Tools\save-gen\make-c17-plugin.mjs --out <file.js outside the repo> [--trigger button|setting] [--variants base|all]`
writes the synthetic V3 plugin. `base` (default, output unchanged) has FULL, ONE, NOCHARS and LITE; `all` adds NOCHARS-LITE
(`setDatabaseLite` of `lineHeight`, which skips the normaliser), GET (`getDatabase` only, no setter; `c17-skipped get-only`) and
CLONE (times `structuredClone` of the returned characters inside the iframe; `c17-clone-done <ms>`). Markers hold numbers and fixed
reasons only. Test: `pnpm vitest run Agents/Tools/save-gen/make-c17-plugin.test.mjs` (name the file; never the whole `save-gen`
folder, which rewrites goldens).

### pss-sampler.ps1

`pwsh -NoProfile -File Agents\Tools\device\pss-sampler.ps1 -Serial <adb serial> -LogPath <file outside the repo>
-GuardLog <guard log file> [-Package <id>] [-MaxSeconds 7200] [-AllowedSerials a,b] [-SleepMs 300] [-StopFile <path>]` writes one
line per cycle: `<unix ms><TAB><app KiB><TAB><sandbox KiB>`, from `dumpsys meminfo -s <pid>` (about 0.8 s per cycle on the Note 9
before the guard; each call now also starts the guard).

- `-Serial` is mandatory: empty, blank, malformed or outside `-AllowedSerials` exits 2 before the first adb call. There is no default
  serial. `-GuardLog` is mandatory too (exit 2): every adb call runs through the guard with `--kit` (`Initialize-AdbGuard`, then
  `Invoke-Adb` with a 20 s bound), which logs each call to `-GuardLog`; the start-server output files go to `adb-<pid>\` beside
  it. There is no `-AdbExe` and no guard override; `lib.ps1` and the guard are found beside the script.
- A refusal never reads as "app not running": a failed guard start (any serial other than the two spare Note 9s), a call the guard
  refuses (for example `-Package call`, which names a danger zone) or an adb call that times out ends the run with exit 4 and one
  line on stderr (`pss-sampler: <init reason>`, `pss-sampler: guard refused <args> (exit N; see <GuardLog>)` or
  `pss-sampler: adb call timed out`), and no DROP line is written. The package id is shown as `<package>` in that line.
- Sandbox ownership: the sandbox process is named after the WebView provider, not the app, so the owner is read from the app's own
  `dumpsys meminfo --package <Package>` listing (the plain `dumpsys meminfo <Package>` form prints no sandbox lines); the owned set
  is the pids of its `** MEMINFO in pid N [...] **` headers whose name contains `sandboxed_process<digits>`. The sampled pid is the
  single `pgrep -f sandboxed_process` pid that is also in that set; the listing is read again on every resolve (first cycle, every
  10th cycle, the cycle after any 0 reading), never cached, and never printed. With none or several owned pids the cycle is logged as `<ms><TAB>0<TAB>0<TAB>DROP-owner` (no pick,
  no size guess); three consecutive drops stop it with exit 3. The log holds pids' KiB only, never a package or process name.
- Stop: create `<LogPath>.stop`, or stop the PID in `<LogPath>.pid` by exact PID; never by image name. Exit codes: 0 done, 2 refused
  arguments, 3 three consecutive drops, 4 the guard refused a call or did not start, or a call timed out.
- Test (no device; a node stand-in adb behind the real guard): `pwsh -NoProfile -File Agents\Tools\device\tests\pss-sampler.accept.ps1`
  (`-SamplerPath` points at a mutant copy that sits in the same tree layout, with `lib.ps1` beside it and `..\device-guard\adbg.mjs`).
  Not part of `Test-Runner.ps1`.

### meminfo-snapshot.ps1 and heap-read.mjs

The shared memory readers of CHORE-664 (CHORE-668 reuses them). Each prints one JSON line with a label and numbers; neither prints
a package, process or path name. Read before and after a run, never during a frame run.

```
pwsh -NoProfile -File Agents\Tools\device\meminfo-snapshot.ps1 -Serial <adb serial> -Label <text> -GuardLog <guard log file> [-Package <id>] [-AllowedSerials a,b]
pwsh -NoProfile -File Agents\Tools\device\meminfo-snapshot.ps1 -ChromePid <browser pid> -Label <text>
node Agents\Tools\device\heap-read.mjs <port> --label <text> [--gc]
```

Phone mode needs `-GuardLog` (exit 2 without it) and runs every adb call through the guard with `--kit`, on the two spare Note 9s
only; there is no `-AdbExe`. A failed guard start, a call the guard refuses or an adb call that times out exits 4 with one named
line on stderr and no DROP line, so a refusal never reads as `app`. `-ChromePid` mode needs no `-GuardLog` and starts no adb.

- **Phone line.** `{"label","mode":"device","complete","app":{...},"sandbox":{...},"missing":[...]}`. Each process object holds
  `javaHeapKb`, `nativeHeapKb`, `graphicsKb`, `privateOtherKb`, `systemKb`, `totalPssKb` (the App Summary rows) and
  `glMtrackPssKb`, `glMtrackPrivateDirtyKb`, `eglMtrackPssKb`, `eglMtrackPrivateDirtyKb` (the table rows `GL mtrack` and
  `EGL mtrack`, columns `Pss Total` and `Private Dirty`). A row or column that is absent is `null` and named in `missing`, never 0.
  `complete` is true when the six App Summary fields exist for both processes. The mtrack rows exist only for a process with GL
  memory: on phone 2 (Android 10, WebView 156) the app section has `GL mtrack` and no `EGL mtrack`, and the sandbox section has
  neither, so those fields are normally `null`.
- **Ownership.** The sandbox is the isolated pid whose uid tag in `dumpsys activity processes` belongs to the app's own uid tag
  (`Get-OwnedSandboxPids` in `lib.ps1`), and its section must be present in `dumpsys meminfo --package <Package>` under a
  `sandboxed_process<digits>` header. Zero or several owned pids, no app pid, or a missing section give a DROP line
  (`{"label","drop":"owner|app|app-section|sandbox-section"}`) and exit 3, with no numbers. Table columns are located by their
  header names, never by offsets.
- **`-ChromePid`.** Private bytes of the one `--type=renderer` child (an `--extension-process` renderer does not count) and the one
  `--type=gpu-process` child of that browser pid; another count gives DROP (`renderer`, `gpu`). The renderer-minus-JS-heap figure is
  the caller's to compute from `heap-read.mjs`.
- **`heap-read.mjs`.** Sends `Runtime.getHeapUsage` and `Memory.getDOMCounters`; with `--gc` it then sends
  `HeapProfiler.collectGarbage` and reads both again (`before` and `after`). Fields `usedSize`, `totalSize`, `nodes`, `documents`,
  `jsEventListeners`. Exactly one page target or exit 2; connects to 127.0.0.1 only; only those three CDP methods are ever sent.
  The method allow-set and the 127.0.0.1-only `/json` fetch are source invariants (the websocket rewrite and the method sequence are
  tested); review them by reading `heap-read.mjs` when the tool changes.
- **Tests (no device).** `pwsh -NoProfile -File Agents\Tools\device\tests\meminfo-snapshot.accept.ps1` (`-SnapshotPath` points at a
  mutant copy; the test stages it with `lib.ps1` and the guard in the sibling layout) and `node Agents\Tools\device\tests\heap-read.accept.mjs` (`HEAP_READ_PATH` points at a mutant copy). The first embeds
  a real sanitised phone 2 capture; a different phone or Android release may print other labels, which the parser reports as
  `null` instead of guessing.

### Heap source for MEASURE probes and device rows (#1760)

`performance.memory.usedJSHeapSize` is **not** a heap source on the Note 9s: it reads 21,700,000 at idle and after every
allocation or release (proved again on phone 2, WebView 156.0.8078.47). Use these instead, in this order:

1. **JS heap: `heap-read.mjs` over the CDP forward** (`Runtime.getHeapUsage`). It follows V8 allocation (300,000 small
   objects moved `usedSize` from 13.8 MB to 26.5 MB, +12.7 MB) and reads the renderer's own heap. Read-to-read noise is about 0.1 MB (13.26 to
   13.34 MB over five reads after a collection; 13.79 and 13.82 MB for two reads before one); `--gc` first (`HeapProfiler.collectGarbage`) removes garbage and gives the retained
   size, which is the comparable figure between runs. It does not see ArrayBuffer or other off-heap memory.
2. **Whole-renderer memory: `meminfo-snapshot.ps1`, the `sandbox` block** (`dumpsys meminfo`, owned WebView sandbox pid,
   `totalPssKb`). JS, ArrayBuffer and renderer native memory land in its `privateOtherKb` and `totalPssKb`, not in its `javaHeapKb` row, which stayed near 1 MB (50 MiB of ArrayBuffers moved sandbox PSS by
   about 43 MB; the `app` block did not move). Noise is large: three settled reads 5 s apart gave 152.3, 138.2 and 138.3 MB, so take
   the median of at least three and compare differences above about 15 MB only. Use `pss-sampler.ps1` for a peak during a run.
3. Row recipe: forward once (`forward --no-rebind tcp:<own port> localabstract:webview_devtools_remote_<app pid>`, guard form
   already allowed on the two Note 9s), then `node Agents\Tools\device\heap-read.mjs <port> --label <text> [--gc]` before, after
   and, for a retained-size claim, after `--gc`; `meminfo-snapshot.ps1 -Serial <serial> -Label <text> -GuardLog <run>\adb-commands.log`
   beside it. A row that owes a "peak heap" reports the heap-read peak of its own samples plus the sandbox PSS peak, and names
   both. Do not read during a frame run; `heap-read.mjs` is a few ms but the PSS dump is not.
4. Not usable here: `/proc/<pid>/smaps_rollup` (the guard allows `oom_score_adj`, `cgroup` and `stat` under `/proc` only; a guard
   change is not part of this item), `performance.measureUserAgentSpecificMemory` (needs cross-origin isolation; the app's headers
   are not changed for a probe), `performance.memory` (constant, above). Evidence: `Agents/Findings-2026-12-11-1760-heap-source.md`.

### snapshot.ps1 and restore-snapshot.ps1

`snapshot.ps1`: `-OutDir`, `-Id` (both required), `-Profile test`, `-SnapshotRoot` (default `<ScratchRoot>\device-snapshots`),
`-Pin`, `-ProducedBy manual`, `-WarnBytes 2147483648` (2 GiB), `-RefuseBytes 4294967296` (4 GiB), `-Keep 3` (1-50), `-Serial`,
`-AllowedSerials`, `-Package`, `-MaxSeconds 1500`, `-RepoRoot`.
`restore-snapshot.ps1`: `-OutDir`, `-Id` (required), `-Profile test`, `-SnapshotRoot`, `-Serial`, `-AllowedSerials`, `-Package`,
`-MaxSeconds 1500`, `-RepoRoot`. Neither has `-AdbExe`: every adb call, the archive stream included, runs through the guard with
`--kit` (log `<OutDir>\adb\adb-commands.log`), so both work only on the two spare Note 9s; a failed init puts the guard's reason in
the result.

A snapshot lives in `<SnapshotRoot>\<Profile>\<Id>\` as `snapshot.tar` plus `snapshot.json` (the manifest, written last). The
app is force-stopped first; the app data dir is archived from inside the app uid (`run-as ... tar`) over `adb exec-out` into a
file, never a pipe. The stream is started from `Get-AdbInvocation` (the guard process, which sends the `exec-out` with inherited
stdout), so the bytes still go straight into the redirected file; on a cap or a size abort the script stops the guard process,
the adb it started and their descendants. One guarded call is bounded at 590 s by the script (`Get-GuardCallCap`): the stream,
the restore extraction and the device-side `sha256sum` use it, so an archive or extraction that needs longer ends as a timeout
(a call the guard itself killed at 600 s shows as exit 1 with an empty reason). `adb push` keeps its own 2 h guard limit.
`cache`, `code_cache` and `lib` are not part of it. Ids are never overwritten; the newest `-Keep` unpinned
snapshots of a profile are kept, pinned ones never pruned. Above `-WarnBytes` a warning is recorded and printed; above
`-RefuseBytes` the run is refused, before and during the copy. A release build is refused (`run-as` does not work for it).

Restore checks everything that cannot touch the device first (manifest, tar size and SHA-256, installed build is debuggable
with the same versionCode, signing digest and package, free space), then force-stops the app, pushes the tar with `adb push`
(adb stdin is not binary-safe on Windows), checks the hash on the device, force-stops again, removes the covered top-level
entries as a whole and extracts inside the app uid with `tar --no-same-owner -xf`, so the files take the current app uid (a restore
after an uninstall and reinstall has a new uid, and a tar that keeps the archived owner fails on chown). It then requires the entry list, file count and exact per-entry byte sums
to equal the manifest (`du` block counts are recorded but not compared). `result.deviceTouched` says whether the device data
was changed. A failure after the removal leaves the data in an undefined state; the reason says "restore again".

```
pwsh -NoProfile -File Agents\Tools\device\snapshot.ps1 -OutDir $env:TEMP\risu-b715\snap -Id baseline -Pin -Serial <serial>
pwsh -NoProfile -File Agents\Tools\device\restore-snapshot.ps1 -OutDir $env:TEMP\risu-b715\restore -Id baseline -Serial <serial>
```

### fixture-push.ps1 and fixtures

Fixtures are synthetic `.bin` files on the PC (MC-324 tiered data; the scripts do not generate them). `fixture-push.ps1`:
`-OutDir`, `-FixturePath` (required), `-CheckId fixture-push`, `-RemoteName` (default: the file name), `-RemoteDir /sdcard/Download`,
`-CeilingBytes 629145600` (600 MiB), `-AllowLarge`, `-AllowLargeReason`, `-Remove`, `-MaxSeconds 1200`, `-Serial`,
`-AllowedSerials`, `-Package`, `-RepoRoot`. There is no `-AdbExe`: the script never starts adb itself.

- Every adb call (`start-server`, `get-state`, `getprop`, `sha256sum`, `push`, `rm -f`) runs through `device-guard/adbg.mjs`, which
  allows or refuses it and writes an intent line and an exit line per call to `<OutDir>\adb\adb-commands.log` (also named in
  `evidence.log` of the result). The script passes `--kit`, so a serial other than the two spare Note 9s ends at `adb start-server
  failed` with the guard's refusal in that log (exit 97 for `emulator-5580`, 95 for a restricted serial) and no adb call. The result leaves `device.battery` and `device.dataFreeKB` blank, because the guard refuses
  the split `dumpsys battery` form this function sends and `df`, so guarded mode leaves both blank.
- The transfer is skipped when the device already holds a file of that name with the same SHA-256 (`push.skipped`). A pushed
  copy is hashed on the device again and removed if it differs.
- The remote name must start with a letter or digit and use only `A-Za-z0-9._-` (128 characters at most); the remote directory
  must be exactly `/sdcard/Download` (the guard's only push target), and any other `-RemoteDir` is refused before any adb call.
- `-Remove` deletes the named fixture instead of pushing.
- Ceiling gate: a fixture above `-CeilingBytes` is refused before any adb call unless `-AllowLarge` and a non-blank
  `-AllowLargeReason` are both given; then the run proceeds and records a warning with the reason. The ceiling is a caller
  parameter, so a huge `-CeilingBytes` bypasses the reason requirement.

```
pwsh -NoProfile -File Agents\Tools\device\fixture-push.ps1 -OutDir $env:TEMP\risu-b715\fx -Serial <serial> -FixturePath $env:TEMP\risu-b715\fixtures\c-300m.bin
```

### import-bin.ps1

`-OutDir` (required), `-CheckId import-bin`, `-MaxSeconds 1500`, `-FixturePath`, `-RemoteName`, `-RemoteDir /sdcard/Download`,
`-CeilingBytes 629145600`, `-AllowLarge`, `-AllowLargeReason`, `-SnapshotId`, `-Profile test`, `-SnapshotRoot`, `-NoRestore`,
`-MenuTaps`, `-ConfirmTap`, `-WarnPattern`, `-WizardPattern Airisu`, `-ReadySec 90`, `-LaunchSettleSec 12`, `-SettleSec 8`,
`-BootWaitSec 0`, `-LoadingPattern '^\s*Loading\.\.\.'`, `-PickWaitSec 9`, `-TapPauseSec 2`, `-ConfirmPauseSec 3`,
`-CdpTimeoutMs 4000`, `-RelaunchGapSec 30`, `-RetryGraceSec 120`, `-Activity .MainActivity`, `-Serial`, `-AllowedSerials`,
`-Package`, `-PortMin 6330`, `-PortMax 6399`, `-PollSeconds 2`, `-CdpScript`, `-RepoRoot`. There is no `-AdbExe`: every adb
call runs through the guard with `--kit` (log `<OutDir>\adb\adb-commands.log`), so the run works only on the two spare Note 9s.
`-PortMin`..`-PortMax` (at most 128 ports, each 10-65535) are passed to the guard as the run's own ports, so the CDP forward may
use only those ports. Its one child, `restore-snapshot.ps1`, gets no adb path and keeps its own guard log in `<OutDir>\restore\adb`.

Needs a debuggable MEASURE build (the import phase ring `__risuImportPhases` is on when the page's localStorage key
`risu-measure-import` is on; the script sets that key after the app booted). Give exactly one of `-SnapshotId` (the import
starts from a restored snapshot) or `-NoRestore`. Order, every step bounded by the cap: gates with no adb call, per-device
lock, fixture push (SHA-256 skip), restore of the snapshot, cold launch, read-only census, UI drive, import watch, settle,
census again. Without `-RemoteName` and with `-FixturePath`, the device name is `<stem>-<8 hex run id><ext>` and is removed at
the end; an explicit `-RemoteName` or a device-side fixture is never removed. Without `-FixturePath` the fixture must already
be on the device. `result.json` adds `steps`, `fixture`, `start`, `atDone`, `end`, `startState`, `runId` and `import`
(`pickedAt`, `doneAt`, `seconds`, `outcome`, `restartBased`, `warnConfirmed`, `bootState`, `noticesDismissed`, ...); each ring mark is one
`phases[]` row and the raw longest snapshot is `<OutDir>\phases.json`. The file row in the system picker is found and pressed
through the guard's `pick` and `tap` verbs, whose state is `<OutDir>\adbg-state.json`; a rerun needs a fresh `-OutDir`.

```
pwsh -NoProfile -File Agents\Tools\device\import-bin.ps1 -OutDir $env:TEMP\risu-b715\imp -Serial <serial> -FixturePath $env:TEMP\risu-b715\fixtures\c-300m.bin `
  -SnapshotId baseline -BootWaitSec 60 -PortMin 6270 -PortMax 6289
```

### mock-openai.mjs and mock-reverse.ps1

A canned chat endpoint on the PC, so a synthetic-device check can send messages without a real model or key. Plan:
`%TEMP%\risu-b715\synth-device\plan.md` (scratch, not in the repository). Node built-ins only; the mock binds `127.0.0.1` only.

```
node Agents\Tools\device\mock-openai.mjs --port 6250 --log $env:TEMP\risu-b715\mock.jsonl --pid-file $env:TEMP\risu-b715\mock.pid
pwsh -NoProfile -File Agents\Tools\device\mock-reverse.ps1 -OutDir $env:TEMP\risu-b715\mockrev -Serial 2ac80128013f7ece -AllowedSerials 2ac80128013f7ece -Probe
pwsh -NoProfile -File Agents\Tools\device\mock-reverse.ps1 -OutDir $env:TEMP\risu-b715\mockrev -Serial 2ac80128013f7ece -AllowedSerials 2ac80128013f7ece -Remove
```

- **Port.** Default 6250, `--port` overrides (`0` picks a free port and prints it). 6250 lies in lane A's 6000-6399 range and clears
  the phone ranges (6270-6309, 6310-6329) and the 6330-6399 script defaults. The mock exits 1 with `EADDRINUSE` when the port is
  taken, so check the port is free before the run. The startup line `mock-openai listening 127.0.0.1:<port> pid <pid>` goes to stdout.
- **Guard.** `mock-reverse.ps1` runs its adb calls through `device-guard/adbg.mjs` with `--kit`, on the two spare Note 9s only, and
  names `-Port` as its one own port, so the guard accepts `reverse --no-rebind tcp:<Port> tcp:<Port>` and refuses a port that an adb
  server listens on (DZ-10). There is no `-AdbExe`; `-Port` must be 10 or more.
- **Endpoints.** `POST /v1/chat/completions` answers JSON, or SSE (status 200, `text/event-stream`, a role-only first chunk, content
  chunks, one data line split across two writes, a stop chunk, `data: [DONE]`) when the body has `stream: true`. `GET /v1/models`
  lists `mock-model`. `GET /__ping` answers `{"ok":true,"mock":"openai"}`. `OPTIONS` on any path is a CORS preflight answered 204 and echoes
  `Access-Control-Request-Headers`, falling back to `authorization, content-type`; every parsed request's response carries
  `Access-Control-Allow-Origin: *`, but the 400 sent for bytes that never became a request carries none. Any other method and path
  pair answers 404.
- **Replies.** Canned ASCII; every reply contains the marker `[mock-reply]`, which a DOM check can look for instead of reading text.
  `--seed` rotates which canned text comes first.
- **Sized replies.** `--reply-bytes N` (N at least 12) answers every request with one deterministic ASCII prose text of exactly N
  bytes that starts with `[mock-reply]`, with a blank line about every 600 bytes (`--seed` picks the first word); JSON mode and the
  stream carry the same text. `--chunk-bytes N` cuts the streamed content into N-byte pieces instead of words (the last piece holds the
  remainder), with or without `--reply-bytes`. With neither flag every response body is byte-identical to the earlier mock's.
  `make-chat-scene-fixture.mjs` (in `save-gen/`) builds the matching `.bin` whose scripts match words of this reply.
- **Options.** `--delay-ms` (before each reply), `--chunk-delay-ms` (between SSE chunks), `--fail-every N` (every Nth chat request
  answers 500), `--reply-bytes N`, `--chunk-bytes N`, `--log <path>` (JSON lines), `--pid-file <path>` (removed on SIGINT or SIGTERM).
  Also `--usage-tokens N` (every reply reports prompt N, completion 1, total N + 1; a stream adds one empty-choices usage chunk before
  `[DONE]`), `--non-ascii-header` (header `X-Mock-Latin1` holding the single non-UTF-8 byte 0xE9 on every non-preflight response),
  `--drop-after-bytes N` and `--fail-delay-ms N` (see the header comment of `mock-openai.mjs`).
- **Log format.** One JSON object per line, never body text, header values or query strings:
  - `{"t","event":"connect"}` for every accepted TCP socket, before any byte is read;
  - `{"t","event":"request","method","path","stream","auth","bodyBytes","messages","status"}` for every parsed request (`auth` is
    only whether an `Authorization` header was present; `messages` is the length of the body's `messages` array, or null);
  - `{"t","event":"client-error","code","bytes"}` for bytes that never became a request (a TLS handshake, the probe's `x`, a client
    that hung up mid-line). The mock answers such a socket with 400, closes it and keeps serving.
- **mock-reverse.ps1.** `-Serial` is required and gated by `-AllowedSerials` (default: the named serial); `-Port` defaults to 6250.
  Adding a rule first requires a listener on 127.0.0.1:Port on the PC and refuses without one, before any adb call. It then runs
  `adb -s <serial> reverse --no-rebind tcp:P tcp:P` and reads the rule back from `reverse --list`. An identical rule is kept;
  a rule for the same device port that points elsewhere is refused and left alone. `-Remove` removes only `tcp:P` (never
  `--remove-all`), and only our identical rule. The listener check sends `GET /__ping HTTP/1.0`, so it leaves a `request` line,
  never a `client-error` line. Re-run `reverse --list` before each send: a rule does not survive an adb server
  restart or a replug.
- **The probe (stage B check).** `-Probe` runs `adb -s <serial> shell 'echo x | toybox nc -w 3 127.0.0.1 P'` and reports nc's
  exit code and output in `mockReverse.probe`. The pass criterion is a `client-error` line in the mock's log at or after
  `mockReverse.probe.startedUtc` (ISO 8601 UTC, the log's `t` format), not nc's exit code: `x` is not HTTP, so the probe logs `connect`
  then `client-error`, never `request`. A `connect` line alone is not enough. The probe runs as the adb shell user, not as the app, so it
  proves only the reverse rule and the PC listener; it does not show that the app's WebView, `fetchWithTauri` or `streamed_fetch`
  can reach the port. If `toybox nc` is missing, record that and read the mock's log for a `request` line at the first app send instead.
- **Self-tests.** `node Agents\Tools\device\tests\mock-openai.selftest.mjs` (starts the mock on ephemeral ports; `--server <path>`
  tests another copy) and the `mock-reverse:` cases in `tests/Test-Runner.ps1`. The SSE parser in the node test is a copy of the
  data-line rule in `getTranStream` (`src/ts/process/request/openAI/requests.ts`); the real app remains the authority against drift.
  On Windows the SIGINT case is skipped, because Node cannot deliver SIGINT to a child process there.

### Script-tool row with `--tool-call` (#1762)

`--tool-call NAME [--tool-args '<json object>']` makes the mock answer every request that offers a function called NAME and does not
end in a tool result with one tool call (JSON or SSE, `finish_reason` `tool_calls`), and every request whose last message is a tool result, or that does not offer
NAME, with the usual prose. A model-driven chat therefore runs the real script tool end to end: tool listing, approval dialog, the
Worker run and its start and end marks in the exit record. The log adds `toolOffered` (the request offered NAME) and `toolCall`
(this reply was the tool call); it never holds the arguments. Test: `tests/mock-openai.selftest.mjs`.

Row recipe for a device-tester on a leased Note 9 (synthetic data, Wi-Fi off, never the Fold 7):

1. `node Agents\Tools\device\mock-openai.mjs --port 6250 --tool-call <script name> --log <scratch>\mock.jsonl`, then `mock-reverse.ps1` as above.
2. In the app, set a custom OpenAI-compatible endpoint `http://127.0.0.1:6250/v1`, open a chat that has a workspace with an approved script named
   as `--tool-call` (one `return` script; build it through the workspace UI, never by editing app files), send one message and approve the call
   when the dialog shows (a CDP tap is allowed on a Note 9).
3. Start each mode row from a cold process (`am start -S ...`; the bridge mode is latched per process) and read the marks of the newest process
   (highest `p`). Read the exit record through the guard (`run-as ... cat no_backup/exit-record/marks.cur`) or the "Crash record" launcher shortcut: a start and
   an end mark for call 1, each carrying `bm=` (`L` listener, `G` legacy). For the legacy row launch with
   `--ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true` (debug build) and expect `G`; without it expect `L` on a WebView that supports the listener.
4. Pass: the mock log shows a `toolCall:true` request followed by a request with the tool result; the marks of call 1 are present with the expected `bm`.
   A call with no marks, or marks without `bm`, is a FAIL of this row, not of the mock.

## Shared defaults and hazards

- **RISK - port defaults.** `cold-start.ps1` and `import-bin.ps1` default to `-PortMin 6330 -PortMax 6399`. `Agents/Lanes/README.md`
  reserves 6000 to 6399 for lane A ("device ports as in its scripts") and the orchestrator's rules give phone 1 as 6270-6309 and
  phone 2 as 6310-6329, so the default sits inside lane A's reservation and collides with neither phone range. It is still a
  shared default: two runs that both rely on it can pick the same port (the scan skips a port that already has a forward and
  uses `--no-rebind`, but two agents starting together are not coordinated). Pass `-PortMin` and `-PortMax` from the agent's own
  range when more than one device agent works at once. The range comes from the device lease grant (`ports.min` to `ports.max`;
  [live-checks](../../../docs/workflow/live-checks.md#device-leases)); the phone ranges below are the policy values behind it. (Before CHORE-204 the default was 9500-9599, outside every
  reservation.)
- **Devices (orchestrator-restated memory rules, not in the scripts).** Phone 1 is serial `29f3cde9193f7ece`, ports 6270-6309;
  phone 2 is `2ac80128013f7ece`, ports 6310-6329. No script defaults to a device: pass `-Serial <serial>` every time
  (`-AllowedSerials` defaults to that serial; give it explicitly to gate against a list); a serial outside an explicit allowed
  list is refused before any adb call. Only package `io.github.yor42.risutanium` is allowed.
- **`-s` on every adb call.** `Invoke-Adb` in `lib.ps1` throws on an empty or malformed serial (`^[A-Za-z0-9._:-]+$`) before
  anything starts; every kit call goes through `device-guard/adbg.mjs` with `--serial <serial>` and `--kit`, and the guard
  sends the `-s` itself; an agent calling adb by hand goes through the guard the same way. `pss-sampler.ps1`, `meminfo-snapshot.ps1` and `run-obsfree.ps1` are routed the same way.
- **One tree, one guard (kit routing).** `lib.ps1`, `chatshell-cdp/lib.mjs` and `device-guard/adbg.mjs` are siblings in one
  tree. Every entry script (`run-obsfree.ps1` included, which loads `..\..\device\lib.ps1` from its own tree and never from
  `CHATSHELL_REPO_ROOT`) loads `lib.ps1` from beside itself, and `lib.ps1` loads the guard from beside itself; no variable or
  parameter selects either, so a copy of the kit must keep that layout. `CHATSHELL_REPO_ROOT` and `CHATSHELL_CDP_DIR` only widen
  the outside-checkout check and choose `node_modules`. `Get-GuardArgList` is the only place that builds guard
  arguments and always puts `--kit` first; the guard refuses a `--kit` call on any serial but the two spare Note 9s before it
  sends anything. `Initialize-AdbGuard` takes `-OwnPorts` (10-65535, at most 128) for the host ports a script may forward or
  reverse, and leaves its reason in `Get-AdbInitReason`. A call longer than 590 s is cut by the script before the guard's own
  600 s kill (`Get-GuardCallCap`): the installs, the app-data `find`/`stat`, the snapshot stream and the restore extraction and
  `sha256sum` are bounded that way, and a call the guard did kill shows as exit 1 with an empty reason. A snapshot stream is
  started from `Get-AdbInvocation` (executable plus guard arguments, `--kit` included) because its output goes to a file. The
  guard's `pick` and `tap` verbs take no `--kit`; `Invoke-GuardVerb` builds them and names only the serial the `--kit` init accepted.
- **One agent per device.** A Note 9 is driven only by the session holding its device lease (the `note9` pool; MC-3773, MC-3774;
  [live-checks](../../../docs/workflow/live-checks.md#device-leases)), with a data ceiling, a time limit and a pass/fail exit
  in the brief ([BRIEF-TEMPLATE.md](BRIEF-TEMPLATE.md)). Until the lease is live (transition note in live-checks), lane B
  keeps the queue and the older rule holds (`Agents/Lanes/README.md`; requests carry a data ceiling, a time limit and a
  pass/fail exit, MC-330). The lease does not replace the file locks below. A per-device lock
  (`<SnapshotRoot>\device-<serial>.lock`) is held by snapshot, restore and import-bin; a stale lock of a dead process is replaced.
  The lock is not continuous in import-bin (see the lock gap below).
- **Process kills.** Scripts stop only PIDs they recorded (the child and its descendants) and remove only the adb forwards they
  made, from their `-PortMin`..`-PortMax`. Never kill by image name; kill only PIDs you started. import-bin stops nothing
  itself: a harness does.
- **Test profile only.** Never hand-edit app state; use snapshot/restore. Fixtures are synthetic only.
- **Build target dir.** `build-apk.ps1` sets its own `CARGO_TARGET_DIR` per kind: `<ScratchRoot>\cargo-target-android-<kind>`
  (warm by default; `-CleanBuild` empties it first, refusing any path not of that form). One build per kind at a time.
- **Scratch root.** `%TEMP%\risu-b715` (`ScratchRoot` in `lib.ps1`): snapshots in `device-snapshots`, prep state in
  `device-prep`, build target dirs.
- **Debug vs release.** Snapshot, restore and import-bin need a debuggable (debug) build because they use `run-as`, which a
  release build refuses; they fail with `release-build`. cold-start works with either and records the kind. Any number from a
  check should name its build kind and device (the plan recommended this; TODO(evidence): the plan's Q3 answer is not in the
  sources). import-bin additionally needs the MEASURE build: the flag is built in by `VITE_RISU_MEASURE=1`
  (`src/ts/process/memory/measureFlag.ts`). For a debug build pass it as `-BuildEnv @{ VITE_RISU_MEASURE = '1' }`; for a
  release-kind timing build use `-Kind release -Measure` (see Measurement build above).
- **Where APKs and keys live.** `build-apk.ps1` output:
  `src-tauri\gen\android\app\build\outputs\apk\universal\debug\app-universal-debug.apk` and
  `...\universal\release\app-universal-release-unsigned.apk`; `sign-install.ps1` writes a re-signed copy to
  `<OutDir>\signed.apk`. A release build signs through `src-tauri\gen\android\keystore.properties` when that file exists;
  `sign-install.ps1` uses the persistent test keystore described above (never the release key). Signing material (`src-tauri\key.txt`,
  keystores, `keystore.properties`) is never read or quoted by the scripts or by this page.
- **Toolchain paths.** `build-apk.ps1`, `sign-install.ps1`, `sign-release.ps1` and `tests\Test-Runner.ps1` take
  `-JdkHome <folder>` and find a JDK 21 through `Resolve-Jdk21` in `lib.ps1`: `-JdkHome` (no fallback when it is not a
  JDK 21), else `JAVA_HOME` when it is one, else a search of `%USERPROFILE%\.gradle\jdks`, `%USERPROFILE%\.jdks`, the
  Zulu, Java, Eclipse Adoptium, Microsoft, Amazon Corretto and BellSoft folders under `%ProgramFiles%`, and Android Studio's
  `jbr`. `NDK_HOME` and `ANDROID_HOME` must be set.
- **Phone awake.** Run `device-prep.ps1` before a check (except screen-off checks). A cold-start attempt once timed out in
  `am start -W` because the screen was Dozing; waking it with `KEYCODE_WAKEUP` fixed it (Stage 2 hand-back).

## Note 9 tap coordinates and UI notes

Taps are Note 9 coordinates and are parameters (`-MenuTaps`, `-ConfirmTap`); other devices need other values.

- `-MenuTaps` default: `'62 157'`, `'105 125'`, `'105 283'`, `'233 900'`, `'538 610'`, each `x y` (the script refuses a tap not
  matching `^\d+ \d+$`), with `-TapPauseSec` (2 s) after each. What each tap hits in the app UI is TODO(evidence); the scripts
  state only the coordinates.
- `-ConfirmTap` default `'264 1210'`, tapped twice, after `-ConfirmPauseSec` (3 s) before each tap. The menu taps and both confirm
  taps go through the guard like any coordinate `input`; a guard refusal (exit 93, a picker is visible, or 90, the picker probe is
  unreadable) ends the run as `ui-tap-refused`. Then `-PickWaitSec` (9 s), the guard's `pick --name <remote file name>` (it also
  checks that the system picker is in front, within `-PickWaitSec` clamped to 1-60 s) and the guard's `tap` on that locate, at
  the centre of the one picker row whose text equals the remote name. The name must be 3-80 characters of letters, digits, dot,
  underscore and hyphen (else `fixture-name-not-pickable`). No such row fails with `file-not-in-picker`, no picker in front with
  `picker-not-front`, a guard that locked an earlier miss with `pick-error: adbg exit 98`, and a failed tap with `pick-tap-failed`.
- Notices: the script dismisses informational notices of the app and never a confirm dialog. It clicks the button of an
  `[data-alert-box]` only when that box has exactly one button, the label is `OK` (any case) or the Korean OK label
  (`\uD655\uC778`), the box holds no input control and its text does not match `-WarnPattern`. A Yes/No dialog always has two
  buttons, so the incomplete-items question (whose Yes leaves data out) and the size warning are never clicked by this path.
  It runs (1) after launch, up to 3 notices, before the measurement flag is set; (2) on every ring poll of the import watch while
  the size warning is not showing (the notices of what an import left out show before the reload); (3) at the top of every
  iteration of the boot wait (the archive-characters notice, "To keep memory use low ...", shows after the reload and the boot
  waits for its acknowledgement). `import.noticesDismissed` lists the first 60 characters of each dismissed notice (at most 20).
  The earlier dismissal ran once, at launch only, and matched `OK` case-sensitively, so it missed any notice after the import
  and every notice in the Korean UI (label `\uD655\uC778`).
- Size warning: `-WarnPattern` default matches the start of the store2 time warning ("This backup holds ...", Korean "\uC774 \uBC31\uC5C5\uC5D0\uB294 \uD30C\uC77C\uC774 ...")
  and of the store2 size warning ("The saved data in this backup ...", Korean "\uC774 \uBC31\uC5C5\uC5D0 \uB4E4\uC5B4 \uC788\uB294 \uB370\uC774\uD130\uB294 ..."), plus the older Korean
  database-size opening; Korean text is written as `\uXXXX` escapes. A locale change to those strings needs this default
  updated, or the run waits for a manual tap. While the warning text shows, the script clicks the confirm button inside the
  `[data-alert-box]` element whose text matches it: the button text must be `Yes`, `OK` or the Korean "yes" or "ok" labels
  (`\uC608`, `\uD655\uC778`), matched case-insensitively, so the English UI's `YES` and `OK` and the Korean UI both work. A
  different dialog that replaced the warning is never confirmed. The first click can be swallowed, so the click repeats up to
  6 times, 6 s apart; `import.warnClicks` records the count.
- The wizard probe uses `-WizardPattern` (default `Airisu`) and the loading probe `-LoadingPattern`; `-BootWaitSec` (default 0)
  is how long to wait for the loading screen to go. `import.bootState` is `booted`, `wizard`, `still-loading` or `unknown`.
  The wizard shows after import of a synthetic backup that lacks `didFirstSetup` (Stage 4 source reading); it was not observed
  natively in Stage 4 (Stage 3 observed it natively after importing a synthetic bin).

## import-bin semantics

- **Pass.** The import counts as done at a terminal ring mark `import committed, attempt N`, or when the page restarted after
  the mark `import commit start, attempt N` (the app reloads its page after the commit, which ends the ring; on the Note 9 the
  last mark seen was `import commit start, attempt 1`). A restart-based done, or a boot that is still loading at the end,
  passes only if the start and end `store2Entries` are both readable and the end is higher. A mark-based `import committed`
  with a boot that finished (`booted`, `wizard` or `unknown`) passes without that growth check; with a still-loading boot it
  needs the same growth. Failure statuses (`declined`, `read-failed`, `repair-refused`, `unsavable`, `base-unreadable`,
  `conflict`, `unknown`, `failed`, `abandoned`, `refused`) are terminal.
- **R1 - pass is store growth, not proof the commit finished.** For a restart-based or still-loading run, `pass` means the
  store grew after `import commit start`; it does not prove the commit flip landed. A failed commit that wrote shard units and
  then reloaded the page would pass. No observed case does this (g4s4r2).
- **Retries and R2.** The app retries a `conflict` or `refused` first attempt once (two attempts in all). That attempt-1 mark is
  not the end while the app retries. If no further mark follows within `-RetryGraceSec` (120 s, measured on the page clock
  between marks), the run fails with "no further attempt started within N s", which is also the outcome for a refusal the app
  does not retry. **The grace does not scale with fixture size**: for a much larger bin whose second decode exceeds 120 s on a
  slow phone, a live retry would be called a failure; raise `-RetryGraceSec` for big fixtures (g4s4r2 R2). A re-decode took
  about 4 s on the 353 MB fixture.
- **Ceiling gate.** `-CeilingBytes` (default 600 MiB) is declared by the check. With `-FixturePath` the gate runs before any adb
  call. A fixture already on the device is gated after nine read-only calls (start-server, get-state, model, Android version,
  battery, `df /data`, `dumpsys webviewupdate`, `dumpsys package`, `stat -c %s <fixture>`) and before any write, restore or
  launch. A fixture above the ceiling fails with a `data-ceiling:` reason unless `-AllowLarge` and `-AllowLargeReason` are
  both given (a reason alone does not allow it). `-CeilingBytes` is a caller parameter.
- **`chaIdTokens` is not a character count.** The census counts distinct text runs that start at `chaId` and end at the next
  comma in the store2 shard units, so the same id followed by different text counts more than once, and chat messages carrying
  a `chaId` are counted too. It is not a pass criterion. `store2Entries` (the entry count of `store2`) is the stable marker.
  On the Note 9 the figure read 32, 32 and 64 right after a 485-character import and 96 after a later one, while a PC count of
  the Stage 3 snapshot showed 485 distinct ids. The cause of the low reading was not established (the hand-back guessed that it
  grows as the app boots; the Gate 2 r1 reviewer called that unverified). Use `store2Entries`, not `chaIdTokens`.
- **Same starting state** rests on the snapshot hash and the restore verification recorded in `snapshot` and `startState`.
- **F7 - lock gap.** import-bin holds the device lock from after the no-adb gates to the end, but must release it while the
  restore child runs (the child takes the same lock) and takes it back at once. Mutual exclusion is therefore not continuous
  between the restore child's exit and the take-back. If another process takes the lock in that gap the run fails before
  launch ("took ... while the restore ended"). The damage window is a competing snapshot or restore force-stopping the app after
  the restore verified. Do not start a second device agent in that window (g4s4r2: accepted as documented, low).
- **Verdicts.** `crash` also covers loss of the app or a fatal log line during settle and boot wait; `timeout` is the cap;
  everything else is `fail` with its reason.

## Accepted limits

From the Gate 2 verdicts (scratch records; each was accepted or left as a limit by the reviewer, not necessarily by the
maintainer; TODO(evidence): whether the orchestrator recorded them anywhere else).

- **Stage 1.** An empty lock file left by a crash between creation and PID write counts as held forever. A killed `build-apk`
  leaves its Run-Check tree uncapped. A PID recycled within the 3 s creation-time tolerance of the process tracker could still be
  adopted (judged vanishingly unlikely). The build-apk test covers only the `NDK_HOME` branch of the missing-prerequisite check.
- **Stage 2 N3.** The static guard against `logcat -c` / `--clear` needs the flag on the same line as the word `logcat`; a
  multi-line array, a flag held in a variable or `-cb` passes it. Static guards cannot be complete.
- **Stage 2 N4.** If the test runner is killed between launch and cleanup, the `ping -n (100000+PID)` helper of the
  `tickthrow` test lives about 28 h instead of 5 min.
- **Stage 2 N5.** The PSS attribution reports `package-attributed` whenever the app's own process record exists. If a dump lists
  renderers in another tag form, owned renderers are missing and the figure undercounts under that label. The form was
  verified on the Note 9 (Android 10) only.
- **Snapshot/restore.** A failed extraction after the removal leaves the data wiped or partial, with no rollback (the reason
  says so; the snapshot remains). The temp tar in `/data/local/tmp` leaks if the PC process is killed. The app could be
  relaunched in the milliseconds between the second `pidof` check and `rm -rf`; this is not closed. Release-build refusal was
  tested against a fake adb only. No 0.1 GB or 1 GB state was measured (smallest sized state 0.23 GB; throughput about
  12 MB/s device-to-PC and 32 MB/s PC-to-device on one Note 9 over USB, debug build).
- **import-bin.** R1 and R2 above; the lock gap F7; the native runs used the Korean UI. No failing-restart or retry case was
  run natively (fake adb only), and no over-ceiling run. The Gate 2 r2 test gaps N1 to N4 are closed in s4a (Gate 2 r3
  `[APPROVE]`, 296 PASS): N1 by the `warnfirst` scene (a confirm button outside the warning box), N2 by a test that a restart after only
  pre-commit marks does not pass, N3 by the `lsdrop` test (a final-census app loss returns crash, not pass), N4 by the
  case-insensitive confirm-button match.
- **Stale-lock replace race** (final Gate 2, found by reading, no repro; fixed in CHORE-204). A waiter now takes a stale lock by
  moving it to a tombstone named after the stale holder (`<lock>.stale-<pid>-<start ticks>`); a move onto an existing name
  fails, so a second waiter that judged the same holder stale cannot remove the fresh lock the first created. The lock's
  timestamp is set to now before the move, so the tombstone is fresh from the moment it exists and another waiter's tombstone
  cleanup cannot remove it in between. Limits that remain: a tombstone stays in the lock's folder until the next replacement
  removes tombstones untouched for 10 minutes; a stale holder identity cannot be claimed twice within those 10 minutes (a dead
  process does not come back, so this only matters to a test); a waiter stalled for more than 10 minutes between judging and
  moving is not covered; and a failed timestamp update (read-only or locked file) makes the waiter give up that attempt and
  look again rather than move the lock.
- **Parallel runs.** The older `forward --no-rebind tcp:9770` assert can flake with 3 or more simultaneous test runs.

## Running the tests

`tests/Test-Runner.ps1` tests `lib.ps1`, `Run-Check.ps1` and the device scripts with scripted children and a fake adb (a
stateful node script plus a `.cmd`). It needs no device and no real adb. Plain asserts print `PASS ...` / `FAIL ...`; exit
code 0 only if every assert holds, and the last line is `ALL PASSED` or `FAILED: <n>`.

```
pwsh -NoProfile -File Agents\Tools\device\tests\Test-Runner.ps1
pwsh -NoProfile -File Agents\Tools\device\tests\Test-Runner.ps1 -Fast -ScratchBase $env:TEMP\risu-b715\mine\scratch -RunnerDir C:\path\to\copy
```

- `-RunnerDir`: another copy of the runner directory to test (default: the parent of `tests`). Used to prove that a broken
  variant fails the tests.
- `-ScratchBase`: where per-run scratch is created (default
  `%TEMP%\risu-b715\devscripts\s2r\runner-tests`; each run uses a new GUID subfolder and removes it at the end).
- `-Fast`: skips the sections the stage 4 and lock tests do not depend on; for scratch mutant runs only, not as a pass.
- Isolation: no Test-Runner run can start a real adb. At startup it removes every PATH entry that holds an adb (any
  `adb.exe`, `adb.com`, `adb.cmd`, `adb.bat` or extensionless `adb`) and puts a recording sentinel `adb.cmd` first, so a bare
  `adb` start reaches the sentinel, which logs the call and fails. It refuses to run (exit 2, `REFUSED real adb is
  resolvable`) while an `adb.exe`/`adb.com` can still be found in the working directory, the pwsh or node directory or the
  Windows directories; the cwd is searched unless `NoDefaultCurrentDirectoryInExePath` is set, and the check holds either way.
  The rule covers bare-name `adb` resolution only. `-CheckIsolationOnly` applies the filter and the check, prints
  `isolation: adb=<sentinel path>` and exits 0 without running tests. Run it from a directory that holds no adb.
- Guarded tests (the Run-Check app watch, device-prep, cold-start, mock-reverse, sign-install keystore, fixture-push and the
  lib-guard children) run the real `device-guard/adbg.mjs` on the Note 9 serial `2ac80128013f7ece`, with `ADBG_FAKE_ADB_SCRIPT`
  set once to the runner's fake adb; the fixture-push tests refuse to start unless that variable is the fake. A `-RunnerDir`
  copy must therefore keep `device-guard` beside `device`. A decoy tree (a lib that writes a marker when loaded) stands in
  `CHATSHELL_REPO_ROOT` and `CHATSHELL_CDP_DIR` for the kit-refusal rows: a routed script that loaded its lib from there would
  leave the marker.
- Host ports: the forward and port-scan tests probe host ports 9770 to 9799 (outside every lane reservation). A listener on
  one of them makes those tests fail spuriously; a live device run on lane A's ports no longer does.
- Current count: 387 PASS, 0 FAIL, 1 SKIP (sign-install keystore tests, build inputs missing on that machine), ALL PASSED (one full run on 2026-10-24, including 22 `mock-reverse` assertions;
  the probe remediation then added 3 `mock-reverse` assertions, 25 in all, checked in the mock-reverse section alone, not in a full run; the earlier recorded counts were 330 after the CHORE-204 remediation, 327 before it, 296 in s4a). The full
  serial suite took about 20 to 25 minutes. The build-apk generated-files test through `build-apk.ps1` needs a JDK 21
  and prints `SKIP` without it (the unit checks of `Get-AndroidGeneratedMissing` still run).

## Development discipline

The scripts are live (other agents run them), so never edit them in place.

1. Copy the directory to a scratch folder outside the repository (under `%TEMP%`), edit and test there with `-RunnerDir` and a
   private `-ScratchBase`.
2. When finished, write the repository files in one `Copy-Item` pass, then byte-compare each against the scratch copy
   (for example `Get-FileHash` on both) and check the line endings.
3. **LF and ASCII.** Every file here is LF only, no BOM, ASCII only (the stage hand-backs checked CR=0, BOM=False, non-ASCII=0,
   final LF). Non-ASCII text such as the Korean `-WarnPattern` is written as `\uXXXX` escape text.
4. **Escape trap.** The Edit tool turned `\uXXXX` escapes typed in new text into real characters; a byte scan caught it and the
   text was rewritten as ASCII escapes (Stage 4 hand-back). After any edit near an escape, scan for bytes above 127. Prefer
   `Copy-Item` from a checked scratch file over Edit/Write for the repository write.
5. Write PowerShell with single-quoted strings; avoid double-quoted strings and here-strings for code edits (a backtick
   sequence once became a lone CR in another file).
6. Re-run the full suite after changes; show a new guard failing on a mutant copy (red) before relying on it.
