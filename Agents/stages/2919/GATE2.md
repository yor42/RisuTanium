[EDITORIAL]

# Gate 2, #2919: Tauri 2.12.7 to 2.13.1 (round 1)

Reviewed: the uncommitted diff in `.claude/worktrees/upstream242` on base `64ce31a05`. It is byte-identical to `S/gate2.diff` (sha256 `7d9a838d...`), before and after my runs. S = `C:/Users/yoonc/AppData/Local/Temp/risu-b715/up242`.

## Summary

- I found no defect in product code, and no way for the new fs plugin to reach a file it did not reach before.
- The diff does what the plan and MC-16350 to MC-16352 say. Both locks move only the intended packages.
- The frozen-page test change is fair and hides no product regression. I showed this by running the old plugin under an equal model (section "The frozen-page test").
- Both Gate 1 test findings were corrected. One new test comment gives a false reason (finding 1).
- Two editorial findings, neither blocking. No maintainer question and no new-risk hold.
- **Merge conditions:** the queued Windows Rust run, CI, the two manual builds and the device and Windows rows. The Windows run must also show that the test binary still links (condition 1).

## Findings

### 1. EDITORIAL (known-limitation): a comment in the new t8 test is false, and one string has no control

`src-tauri/src/fs_boundary_tests.rs`, `t8_a_colon_name_under_the_data_directory_is_outside_the_android_fs_scope`.

- **The comment says** a `..` component never matches a wildcard on unix, so `content:../x` is left out of the control.
- **In fact** `content:../x` has no `..` component. It splits into `content:..` and `x`, and the wildcard matches it. I ran glob 0.3.4, the crate the scope uses, with the unix options:

```
/r/data/content:../x       components=[Normal("content:.."), Normal("x")]   match=true
/r/data/content:../x/x     components=[Normal("content:.."), ...]           match=true
/r/data/../x               components=[ParentDir, Normal("x")]              match=false
```

- **Effect:** the refusal checked for that string is real, but nothing in the test shows the cell could be reached. The other five strings have the control, so the guard as a whole still works.
- **Correction:** drop the `!text.contains("..")` exclusion and its sentence, or reword the sentence. No new gate is needed. If only the comment changes, the queued Rust run stays valid. If the condition changes, the test must run again.

### 2. EDITORIAL (known-limitation): two exports can now silently replace each other on macOS and Linux

`src/ts/downloadFile.ts`, desktop branch.

- Presets named `a:b` and `a?b` both save as `a_b_preset.risup`. The write replaces an existing file without asking. On macOS and Linux these were two files before.
- This follows from MC-16351, and the plan accepts it under Risks. But MC-16351 mentions only that the saved name can differ, and the plan asks the PR to name only that.
- The presets themselves are untouched.
- **Correction:** add one line to the PR body. No code change.

## The frozen-page test (question 3)

**Decision: a fair test change.**

- **The claim about the cause is right.** With the new plugin packages and the old request body, the test times out at 20 s. With the amended call it passes.
- **It is the model that was uneven, not the old plugin that was better.** Version 2.8.0 also reads the request body before its first command, with `req.arrayBuffer()`. The page model stalls body reads on `Response` only, so it never saw that read. I extended the model to stall `Request` body reads too and ran the **old** 2.8.0 plugin with the body restored. It hangs in the same place (`HUNG request-mixin arrayBuffer`, then the same timeout).
- **What the test claims is still tested.** It says the plugin's read of a 12 KB reply never settles, and it still asserts the hang on `plugin:http|fetch_read_body`.
- **Not shown:** how a real frozen WebView treats either call. No device evidence separates them.

**Who still uses the plugin route on Android.** `fetchWithTauri` is the only user of the plugin's `fetch`. On Android it takes the native event route only when `deliverWhileFrozen` is set and `rawResponse` is not. Untrusted requests always take the native route.

| Route on Android | Callers of `globalFetch` |
|---|---|
| Native events | The 11 call sites that set the flag: `request.ts` (6), `openAI/requests.ts` (3), `openAI/responses.ts` (1), `anthropic.ts` (1) |
| HTTP plugin | Calls without the flag, or with `rawResponse`. Files with such calls include `connectionTest.ts`, `stableDiff.ts`, `tts.ts`, `translator.ts`, `tokenizer.ts`, `ollama.ts`, `wavespeedModels.ts` and the memory and embedding files |

- A plugin-route request made while the page is frozen could not finish under 2.8.0 either, because its reply was read the same way.
- The possible difference is only when it stalls: at the latest before the request is sent, instead of at the reply. It continues when the page is shown again. This is worth one sentence in the PR, not a fix.

## Does the diff match the plan (question 1)

| Check | Result |
|---|---|
| Cargo.lock | 619 to 561 entries. 108 names differ, and the file equals the trial lock. No kept package changed its source or checksum. One `wry` (0.58.2), one glib (0.22.11). All packages come from crates.io |
| pnpm-lock.yaml | Every changed entry is an `@tauri-apps` package |
| Parity | All pairs share major.minor through tilde ranges; the parity test passes |
| Gate and capabilities | `fs_guard.rs` and `src-tauri/capabilities` are unchanged |
| glib alert (MC-11003) | Its "revisit when Tauri leaves gtk-rs 0.18" condition is met |
| Bundle targets | Listed explicitly, so the new CLI's `pacman` target is not pulled in |
| Extra edits | One added sentence in the `wry` comment and one version in a test comment (Gate 1 finding 4). Both correct; the MIME table is the same in tauri-build 2.7.6 and 2.8.1 |
| Leftover old versions | None found in source, config or workflow files |

## Can the tests fail (question 2)

- **Gate 1 finding 1 (G3): corrected.** `t20` now claims only that bare strings are refused. The new t8 test checks the real `android.json` scope and carries its own widened scope as a control. Adding `$APPDATA/**` to the capability would make it fail. Finding 1 above is a leftover.
- **Gate 1 finding 2 (link case of G1): corrected.** The link case is gone, and the existing symlink t8 test covers it. On Windows, `t18` does need the canonical copy of the pattern, because the resolved path starts with `\\?\` and the grant does not. So the Windows run is the evidence for that claim, not the Linux one.
- **TypeScript mutants, run by me:**

| Mutant | Result |
|---|---|
| M1, User-Agent back to 2.8.0 | Killed, 1 failure |
| M2, fs range without the tilde | Killed, 1 failure |
| M3, npm http left at 2.8.0 | Killed, 2 failures |
| M6, replacement removed | Killed, all 9 T17 cases |
| M7b, control range cut to its two ends | Killed, 3 failures |
| M8, replacement moved above the platform branches | Killed by T18 |

- M4 and the two sensitivity checks are in the queued run. Its copy of the seven files I compared (manifest, lock, `lib.rs`, the gate, the tests, two capability files) matches this diff.

## Security boundary (by reading)

| Scenario | Result |
|---|---|
| Page string reaches a file outside the scope, Android | Not found. `open` still needs a URL. `read_dir` now passes strings such as `content:x`, but they become plain names that match no store directory |
| Same, desktop | Not found. Deny patterns are now tested on both the given and the real path, and the allow list on the real path. Both are stricter |
| A refusal becomes an acceptance | Only at the Android gate for `read_dir` with a colon string; the scope then refuses it. On desktop, a colon name inside the data folder or Downloads is now a path instead of an error, still inside the scope |
| An acceptance becomes a refusal | Only a missing path behind a link that leaves the scope, or in a link loop |
| Missing file no longer reads as "not there" | Not found. The plugin and the scope resolve a missing path the same way, through the nearest existing parent. This also holds when the data folder itself does not exist yet, which `t18` does not cover |
| Files the user opens or picks | Still allowed: the grant also stores a canonical copy, with special characters escaped |
| Export under a wrong name or path | Characters are replaced one for one, so no name becomes empty. For collisions see finding 2 |

## Behaviour changes the plan did not name (question 4)

None needs a code change.

| Change | Effect here |
|---|---|
| `tauri-build` 2.8.1 links the Windows manifest into test binaries | `lib.rs` already adds one through `TEST_MANIFEST`. Gate 1 looked only at `build.rs` and missed it. See condition 1 |
| The dialog script's `window.confirm` now calls `message` with OK and Cancel | `dialog:allow-message` is granted on every platform, and I found no use of the browser `confirm` in `src` |
| Tauri's own Android Back callback is off while the page cannot go back | `MainActivity` still asks the page first. The default Back then reaches the system directly. Same result; row N2 covers it |
| The plugin `read` command allocates at most the rest of the file | Both desktop readers loop over short reads |
| Page file handles can no longer pass raw open flags | Stricter; not used |
| Reply headers with bytes outside ASCII no longer fail the request | An improvement; such text arrives as Latin-1 |
| Requests are cancelled when the page loads again | Correct for a reload |
| App exit waits for one main-thread task | No fork code calls this cleanup itself |
| Upload body is raw bytes, options travel in an encoded header | Android still receives a number array, and the plugin accepts both forms |
| wry's custom-host guard on Android | Inactive, because the fork sets no custom host |

The updater crate does not move, and `requireSignedVersion` is still true (MC-3293).

## Conditions before merge

1. **Windows Rust run** (`S/rust-full.log`, not there yet). The base run, M4, S1 and S2 must give the planned results. The base run must also show that the test binary **links**, since it now gets a manifest from two places. I expect no clash, but that is reasoning only.
2. **CI:** `rust-check`, `ci.yml` (including `pnpm check` with the new types and `RendererLossTest`) and `bundle-smoke`.
3. **Manual builds:** `android-build.yml` and `desktop-test-build.yml` on the final code.
4. **Rows:** N1 to N4 and W1 to W6.
5. **PR and handoff text:** Gate 1 findings 3 and 4 (I5 rests on reading; the new `resolve_external_bin` command), MC-16352, and finding 2 above.

## Non-blocking improvements

- Add a short comment to the amended diagnostic test saying why it sends no body. Otherwise someone may put it back.
- If the Windows run links and passes, `TEST_MANIFEST` in `lib.rs` is probably no longer needed, and its comment is out of date. This is clean-up for another ticket.

## What I ran

All in a scratch copy, with at most 4 test files and 2 workers per run.

| Run | Result |
|---|---|
| `downloadFile`, `frozenReply` and `tauriVersionParity` tests, old packages | 50 passed |
| `fileAssociations` test | 13 passed. Two earlier tries failed only because my copy lacked files it reads |
| `downloadFile` and `frozenReply` tests, new api, http, fs, dialog and shell packages | All passed |
| Frozen-page diagnostic with its old body, new packages | Timed out, as claimed |
| Same, old packages, `Request` reads stalled too | Timed out in the same place |
| Six mutants | All killed |
| Lock comparison by name, version, source and checksum | As in the table above |
| glob 0.3.4 check, single file built with `rustc` (no cargo) | As in finding 1 |

## Established only by reading

The fs, http, dialog and shell plugins (old against new, Rust and JavaScript), Tauri's scope, IPC, protocol, plugin and Android code, wry's and tao's Android code, tao's Windows event loop, and the CLI and bundler changelogs. For wry on desktop and `tauri-runtime-wry` I read most of the diff, not all of it.

## Not verified

- No Rust was compiled or run, on any platform. `t8` (new), `t18`, `t19`, `t20` and M4 are judged by reading.
- `pnpm check` with the new types was not run.
- The base failures of R1 and R2 come from the coder's log. M1 and M6 reproduce the same kind of failure on the new code.
- I did not repeat the coder's 39-file run with the new packages.
- The Windows crash was not reproduced. I confirmed only that tao's assertion became a warning.
- No update install, no Linux start, and the GStreamer plugin's source was not read.

## Artifacts

- This file, `S/gate2-tauri.diff`, `S/gate2-base.lock`, and the scratch copy `S/gate2/w`.
- The `node_modules` junction was removed on its own; the shared install is intact. I left no process running.
- No repository file or index entry was changed.
