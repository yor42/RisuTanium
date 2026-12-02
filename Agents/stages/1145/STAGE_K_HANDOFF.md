# #1145 stage K handoff: Kotlin multi-URI capture and `importPickTakeAll`

Date: 2026-12-02. Branch `claude/1145-k`, base origin/main `1f184a026`. PR: `Refs #1145` only (stages G0, A, B and C remain; the issue stays open). Plan: `PLAN.md` "Stage K" with amendments A1-A5, Gate-1-accepted; nothing was redesigned. No manifest, Rust, picker opt-in or `AssetInput` change.

## Completed

- `ImportPickCapture.kt`: the bound launch's OK result now keeps the data link and the clip links (a copy, in the order the result lists them). `take(token)` answers exactly as before: the data link, else a single clip link, else null. New `takeAll(token)` answers the clip links if any, else `[data link]`, else `[]`. Both share one one-shot capture: either call clears it; a wrong token answers nothing and keeps it; arm and `newPage()` clear it. Caps `IMPORT_PICK_MAX_URIS = 64` and `IMPORT_PICK_MAX_URI_CHARS = 4096` UTF-16 characters (Rust `check_target` uses the same number in UTF-8 bytes, so a long non-ASCII link can pass here and be refused there: a silent page-route fallback, no security effect): a pick over either cap answers `[]` for the whole pick (the capture is still consumed). Token shape, the 10 s and 2 s windows and the GET_CONTENT-only rule are unchanged.
- `BridgeScope.kt`: `importPick.takeAll` needs an integer id (else dropped) and exactly one string argument (else `ImportPickMalformedTakeAll`, answered with no links). `encodeImportPickUris` (JSON array, each link through `jsonString`) and `encodeImportPickAllReply` (`{"id":N,"method":"importPick.takeAll","uris":[...]}`).
- `HostMessageListener.kt`: dispatches both new commands (main frame of the app origin only, as every channel command).
- `ImportPickBridge.kt` (legacy object): `takeAll(token)` returns the same array as JSON text, `[]` when nothing is captured. The capture is a constructor parameter defaulting to the process-wide one, so a JVM test drives it (Gate 2 F2).
- `src/ts/android/hostBridge.ts`: `importPickTakeAll(token): Promise<string[]>` with the 2 s bound of `importPickTake`; accepts only an array of 1..64 non-empty strings of at most 4096 characters, else `[]`; channel first, then the legacy object's `takeAll` (absent on an older host: `[]`); never throws. Exported caps `IMPORT_PICK_MAX_URIS`, `IMPORT_PICK_MAX_URI_CHARS`. No caller yet: stage B calls it.
- `MainActivity.kt` needed no change: it already passes the checked clip list to `onResult`. Every captured link has passed `checkedActivityResult` (foreign `content:` only; one bad item cancels the whole result).

## Security notes for the PR

- No new read capability: links only, never bytes; Rust re-checks each link with `check_target` before any open (stage A, and `native_import_open_uri` today).
- The legacy object's limitation is inherited unchanged: on a WebView without message-listener support, any frame can arm and read the captured link strings; whether a frame can also load their bytes (the WebView has content access) is not verified (Gate 2 F7). `takeAll` widens that from one link to the pick's links. The channel path answers the main frame only.
- No persistence: the links live in process memory until taken, a new arm or a new page. No persistable grant is taken. No link is logged.

## Tests

Classes per PLAN.md: KC1-KC3, BS1 and HB1 are guards (the commands do not exist on the base, so a base run fails at setup and proves nothing); KC4 (`takeAnswersNullForSeveralClipItemsOrACancel`, named `severalClipItemsOrACancelCaptureNothing` on the base and in PLAN.md; body unchanged) is a compatibility guard that passes before and after.

- Kotlin (outside PR CI; this run is the only evidence). The worktree lacks the gitignored generated Android files, so Gradle ran in a scratch copy `%TEMP%\risu-b715\k1145-gradle` (main checkout's `src-tauri/gen/android` without build output, jniLibs, assets or signing files) with `app/src` copied from this worktree, JAVA_HOME temurin-17.0.20: `gradlew.bat :app:testUniversalDebugUnitTest --tests *ImportPickCaptureTest* --tests *BridgeScopeTest* --tests *PickerResultPolicyTest* --rerun-tasks`. BUILD SUCCESSFUL; ImportPickCaptureTest 21/0 failures (15 before, 6 new), BridgeScopeTest 62/0 (2 new), PickerResultPolicyTest 24/0. After the Gate 2 round 1 fixes, the same command plus `--tests *ImportPickBridgeTest*`: BUILD SUCCESSFUL, ImportPickCaptureTest 21/0, BridgeScopeTest 62/0, PickerResultPolicyTest 24/0, ImportPickBridgeTest 2/0; four more mutants killed (over-cap pick not consumed, `take` null for data plus several clips, legacy `takeAll` text not JSON, legacy `take` not `""`).
- Kotlin mutants (same scratch copy, one substitution each, restored after): 11/11 killed: count cap removed, length cap removed, token ignored, `takeAll` not one-shot (first survived; KC3 strengthened with a second `takeAll` straight after the first, then killed), `take` answers the first of N (also KC4), data preferred over clip, clip list not copied, a cancel captures, `takeAll` without an id accepted, links unescaped, reply names `importPick.take`.
- `ImportPickBridgeTest` (2 tests, Gate 2 F2) drives the legacy object through its capture parameter and checks its text against the channel reply's array. `HostMessageListener`'s dispatch needs Android classes and is not unit-tested (one-line calls into the tested `takeAll` and encoders); the device rows exercise it in LISTENER mode.
- Gate 2 round 1 ([REJECT]: F1 device rows unreachable on a release APK, F2 legacy object untested; the code itself found correct). Remediation: rows rewritten around the channel helper, `ImportPickBridgeTest` added, KC4 renamed `takeAnswersNullForSeveralClipItemsOrACancel` (body unchanged), `take` with a data link plus several clip links pinned to the data link (the base behaviour), an over-cap pick pinned as consumed, comments corrected (cap unit, legacy exposure). Accepted as is: `newPage` clearing is API-equivalent to only dropping the token; the TS timeout's `cancel()` is not observable (a late reply settles nothing either way).
- TS: `src/ts/android/hostBridge.test.ts` 104 passed (16 new HB1 cases). TS mutants in a scratch copy `%TEMP%\risu-b715\k1145mut`: 9/10 killed (count cap, off-by-one cap, length cap, empty string, non-string, skip instead of whole-pick refusal, no 2 s bound, wrong method, legacy text unchecked); the survivor "empty array accepted" is equivalent (an empty array yields no links either way).
- Source-scan set (every test file calling `readFileSync`, areaParts, StudioPresetAdvancedForm provider, localeParity, the four fieldRegistry files) plus hostBridge: 168 files, 5985 passed, 3 skipped.
- svelte-check with an 8 GB heap: 0 errors, 5 warnings in 3 files, none in a changed file.

## Not covered without a device

- Whether a real provider returns the clip list in pick order, and whether `input.files` matches it (K-2), is UNKNOWN until the rows run. A wrong order gives `mismatch` and the page route in stage B, never a wrong key (PB14).
- Whether clip links still open and sample after 30 s and about 5 min (K-1) decides stage A's shape (PLAN.md decision rule).
- The real `onActivityResult` path from wry's multi chooser to `takeAll` is exercised only on the device; the JVM tests drive `ImportPickCapture` directly.

## Device rows owed (run on K's branch APK before K merges)

Note 9 only (the Fold 7 is never touched), one device-runner subagent per run, synthetic files only, adb picker taps (MC-5572). Every value is the return value of one CDP `Runtime.evaluate` per step with `userGesture: true`, `awaitPromise: true`, `returnByValue: true`; the console is never read. **Precondition for every row: no import may be running** (each `native_import_open_uri` replaces the import job). Providers: Documents, Downloads and a media provider, where the picker offers them.

Fixtures: synthetic files pushed to the phone with unique headers (file i's first 4096 bytes carry its index and a seed; sizes vary so no two are equal), 3 files of 1-4 MiB and 64 files of 64-256 KiB.

**Which bridge the rows reach (Gate 2 F1).** `window.__risuTaniumImportPickHost` exists only in legacy bridge mode: `MainActivity` registers it in `addSeparateHostObjects`, which runs only when `chooseBridgeMode` answers LEGACY (no `WEB_MESSAGE_LISTENER`, or a debug build started with the `FORCE_LEGACY_BRIDGES` extra) or when `addWebMessageListener` throws. A release APK on a current WebView runs LISTENER mode, where only `window.__risuTaniumHost` exists. PLAN.md G0 step 2 ("injected unconditionally") is wrong for the same reason; G0 uses the helper below too. Every row first returns `mode`: `listener` if `window.__risuTaniumHost?.postMessage` is a function, else `legacy` if `window.__risuTaniumImportPickHost?.takeAll` is a function, else `none` (stop and report).

Helper, pasted at the top of each evaluate (`t` is the row's token, 32 lowercase hex; `importPickArm`/`importPickTakeAll` are module exports and not reachable from an evaluate). Wrap every evaluate's whole expression, helper included, in an async IIFE, `(async () => { <helper>; <row steps>; return <result> })()`, with `awaitPromise: true`: a plain `Runtime.evaluate` rejects a second top-level `const host` and a top-level `await` as SyntaxErrors (Gate 2 round 2 N1). Values that must survive to the next evaluate (the token, the input's files) go on a page global such as `window.__k1145`.

```js
const host = window.__risuTaniumHost, legacy = window.__risuTaniumImportPickHost
const mode = typeof host?.postMessage === 'function' ? 'listener' : typeof legacy?.takeAll === 'function' ? 'legacy' : 'none'
const pickArm = (t) => mode === 'listener' ? (host.postMessage(JSON.stringify({ bridge: 'importPick', method: 'arm', args: [t] })), true) : legacy.arm(t)
// Ids above 2e9 never collide with the page's own (it starts at most 2^30 and counts up); hostBridge.ts ignores a reply id it does not hold.
const pickCall = (t, method) => mode === 'legacy'
  ? Promise.resolve(method === 'takeAll' ? JSON.parse(legacy.takeAll(t)) : (legacy.take(t) || null))
  : new Promise((resolve) => {
      const id = 2000000000 + Math.floor(Math.random() * 100000000)
      const timer = setTimeout(() => { host.removeEventListener('message', on); resolve('timeout') }, 2000)
      function on(event) {
        let reply; try { reply = JSON.parse(event.data) } catch { return }
        if (reply?.id !== id || reply.method !== `importPick.${method}`) return
        clearTimeout(timer); host.removeEventListener('message', on)
        resolve(method === 'takeAll' ? reply.uris : reply.uri)
      }
      host.addEventListener('message', on)
      host.postMessage(JSON.stringify({ bridge: 'importPick', method, args: [t], id }))
    })
```

Picker taps follow the current device rules (`docs/workflow/live-checks.md`, `routing.md` device-row subagents): if adb input to the system picker is not allowed for the runner, the maintainer taps by hand and the runner only evaluates.

- **K-1 (open and sample).** Evaluate 1: create `<input type=file multiple>`, `pickArm(t)` and `click()` in the same evaluate, and attach a `change` listener that stores `input.files` on a page global for the next evaluate. Pick 3 files. Evaluate 2: `uris = await pickCall(t, 'takeAll')`; return `mode` and `uris.length`, then `await pickCall(t, 'takeAll')` again must be `[]` (one-shot). Evaluate 3, at once, after 30 s and after about 5 min: for each link `window.__TAURI_INTERNALS__.invoke('native_import_open_uri', {uri})` then `invoke('native_import_sample', {job, offsets:[0]})`, each timed with `performance.now()`; return `{i, ok|error, ms}` and the first 64 bytes of the decoded sample. Then the same with the 64-file pick, also at once, after 30 s and after about 5 min. Pass: `takeAll` returns 3 (and 64) links; every link opens and samples at once and after 30 s. The 5-min outcome is recorded (a 5-min failure is accepted: late files fall back silently, MC-6601).
- **K-2 (DB-7: count and order).** Same picks: return `input.files.length`, the link count, and for each i the first 4096 bytes of `input.files[i]` (`slice(0,4096).arrayBuffer()`) compared with link i's `native_import_sample(0)` window (base64-decoded). Pass: count equal and every pair equal. A provider that fails routes stage B per the decision rule (two-way size-and-window mapping); it does not fail K.
- **K-3 (one file through the multi chooser).** A 1-file pick through `<input multiple>`: `pickCall(t, 'takeAll')` returns exactly 1 link that opens and samples. Then a fresh token, `pickArm`, a 1-file pick and `pickCall(t, 'take')` returns that one link (the #1033 Load Backup route is unchanged).
- The release APK reaches one bridge path only (LISTENER on a current WebView). The legacy object is covered by `ImportPickBridgeTest` on the JVM; a device run of it would need a debug build started with `--ez io.github.yor42.risutanium.FORCE_LEGACY_BRIDGES true` and is not owed.

## APK build recipe for K's branch

1. Scratch worktree, never the shared tree or this ticket's worktree, and no source copied in: `git worktree add --detach %TEMP%\risu-b715\k1145-apk <K head SHA>`; `node_modules` as a junction to the main checkout's (remove it with `cmd /c rmdir` before any worktree removal). Copy only the gitignored generated Android files (`src-tauri/gen/android/app/src/main/java/io/github/yor42/risutanium/generated/` and `src-tauri/gen/android/app/proguard-tauri.pro`) from a checkout where an Android build has run. Record `git status --short` and `git diff --ignore-cr-at-eol --stat` of the scratch tree: both must show only the copied generated files.
2. Take the `android-build` lease and a heavy-job slot (free RAM at least 14 GB) per `docs/workflow/live-checks.md` and `gates.md`.
3. `pwsh -NoProfile -File Agents\Tools\device\build-apk.ps1 -Kind release -RepoRoot %TEMP%\risu-b715\k1145-apk -OutDir %TEMP%\risu-b715\k1145-apk-out`. No `-Measure` is needed (K rows read CDP return values only). Record the APK sha256 and the source SHA from `result.json`; release the slot and the lease.
4. Install with `sign-install.ps1` (persistent test key) on a Note 9 through the device guard. If the installed app's signer differs, stop and report; do not clear data unasked.

## Acceptance for the merge

Lane A merges only after K-1 and K-2 pass on that APK for at least the Documents provider, with K-3 recorded, and the Gate 2 verdict stands. Downloads and a media provider still run before stage A's shape is decided: the decision rule's "stateless fill" branch needs all three providers.

## Gate 2

Fresh opus-reviewer each round (contract: security boundary of the native bridge).
- Round 1: [REJECT]. F1 and F2 were substantive (the device rows could not reach a LISTENER-mode release APK; the legacy object had no test). F3-F8 were editorial. The reviewer found the code itself correct.
- Round 2: [EDITORIAL]. F1-F8 closed. N1 (wrap each evaluate in an async IIFE) and N2 (stale KC4 name) are applied in this file.
- Reports are outside the tree: `%TEMP%\risu-b715\k1145-g2\gate2-report-1.md` and `gate2-report-2.md`.

## Next stage

A (Rust stateless fill) after G0/K rows decide its shape; it rebases on main and checks #1154's state first.
