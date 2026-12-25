[EDITORIAL]

# Gate 1, #2919: Tauri 2.12.7 to 2.13.1 (round 1)

Reviewed: `Agents/stages/2919/PLAN.md` (281 lines, untracked) on `66924a127`, with MC-16350 to MC-16352, SIZING.md and GRILL.md. Nothing is implemented yet.

## Summary

- I could not falsify any claim the plan makes about product behaviour. The lock, the fs scope (TP3), the Android path change (TP4), IPC, HTTP, shell, Back, relaunch and the wry client all hold in the source.
- Two planned guards would not notice if their claim were false: the link case of G1, and G3. The plan leans on both as the proof still owed for TP3 and TP4. Both have small corrections.
- These are labelled EDITORIAL, not SUBSTANTIVE, because safety is established without them: by the source, and by the existing `t8` tests, which run the real `android.json` scope. What is wrong is the plan's claim about what G1 and G3 prove.
- Nothing blocks implementation. Findings 1 to 4 should go into the implementation checklist. If 1 or 2 is skipped, Gate 2 should not accept test names or PR text saying these guards prove TP3 or TP4.

## Findings

### 1. EDITORIAL: G3 cannot fail, and misses the only form that newly passes the gate

**Plan text.** "G2 and G3 close the gap" (TP4), and "execution owed by G2 and G3" (Premises).

**Evidence.**
- G3 sends `content:x`, `notes:2024.txt` and so on as bare strings. Under fs 2.8.0 these are relative paths. The plugin's `resolve_path` compares them with absolute patterns only, so they are refused whatever is planted and whatever the scope is.
- The planned sensitivity check lists an absolute path. The existing `t4b` already does that. It shows the harness can list, not that one of these strings could.
- `android_verdict` does not look at `options.baseDir` for `read_dir`. The existing `t4_read_dir_takes_a_path...` test asserts that `{"path":"assets","options":{"baseDir":14}}` passes.
- So `{"path":"content:x","options":{"baseDir":14}}` is refused at the gate on 2.12.7, and on 2.13.1 reaches the plugin as `$APPDATA/content:x`. That is the actual change, and no planned test sends it.
- No mutant is assigned to G3.

**Consequence.** No exposure today: `$APPDATA/content:x` matches nothing in `android.json`, and `./content:x` already took this route. But if the scope were later widened, G3 would stay green.

**Smallest correction.**
- Add a scope-level check beside `t8`. With `effective_android_fs_scope()`, assert that `data/<string>` and `data/<string>/x` are not `reachable` for each G3 string, and that a store directory such as `data/assets` is. It should fail when `$APPDATA/**` is added to the allow list.
- Do not send the `baseDir` form through `harness(...)` and expect a refusal. The harness allows the whole temp root, so on Linux a planted `data/content:x` would be listed there.
- Keep G3 if wanted, but describe it as "bare strings are refused", not as the proof of TP4.

### 2. EDITORIAL: G1's link case cannot fail for its stated reason

**Plan text.** "On unix, repeat with the data root behind a symlink", supporting "this covers a linked app-data root, a redirected profile and Android's `/data/user/0`".

**Evidence.**
- `harness_in` requires the directories root to lie under the temp root, then calls `allow_directory(&root.path, true)`.
- The link and its target are therefore both inside the grant. The resolved path `root/real/...` matches `root/**` as written, so the canonicalised copy of the pattern, which TP3 depends on, is never needed.
- The planned sensitivity check (grant a sibling directory) shows the harness can refuse. It does not show this.
- On Linux, where CI runs, the non-link case normally has the same given and resolved path, so it does not exercise the copy either. Only the Windows run does, through the `\\?\` prefix, and Open item 2 lets that run be skipped.

**Consequence.** Limited. The existing `t8_the_data_directory_configured_as_a_symlink...` test already checks missing files in both spellings against the production patterns, and W1 and N1 start the app on real platforms. The new case adds no proof of its own.

**Smallest correction.** Either:
- in the link case, grant only the link spelling and keep the real directory outside every pattern as written, so that only the canonicalised copy can match; or
- drop the link case and cite the existing `t8` test for it.

In both cases, record the Windows run of G1 as the evidence for the prefix claim. If it is skipped, say that W1 is the only Windows evidence, as Open item 2 already requires.

### 3. EDITORIAL: I5 claims an update install reads existing data, but no row checks it

**Evidence.**
- I5 cites MC-350, "an update install reads existing data in place". W1 and N1 import into a new install, and the plan says the debug APK cannot prove an update.
- By source, I found nothing in this change that would break it. Identifier, page origin, data directories and storage commands stay the same, and no new default moves them.
- The Windows installer's upgrade logic does change in the new CLI. Per its changelog, the install location now comes from the registered uninstaller path.

**Consequence.** The PR could read as if update installs had been tested.

**Smallest correction.** State in the PR that I5 rests on source reading, and name the update install over 0.1.4 in the stage handoff as a row for the next release. A Windows row (install 0.1.4, add synthetic data, install the test build over it, confirm the data loads) would be stronger, if the test build shares the released app's identifier and install location. I did not check that.

### 4. EDITORIAL: two statements are incomplete

- **Permissions.** "Permission files for fs, http, shell and dialog differ only in..." is true, but omits Tauri's own set. `core:default`, which `migrated.json` grants on Android too, now includes `core:path:resolve_external_bin`. It returns a computed path string and opens nothing, so it is harmless. It is still one new command the Android page can call, so name it under I3 for Gate 2.
- **File list.** The comment in `src/ts/android/fileAssociations.test.ts` says its table mirrors "tauri-build 2.7.1 `mobile.rs`". Scope item 3 covers such text. That file is identical in 2.7.6 and 2.8.1; I did not compare 2.7.1. Compare the table with 2.8.1 and update the version, or list the comment as left alone.

## Maintainer questions

None. No new-risk hold is open.

## Non-blocking improvements

- **Open item 1 is settled.** `run_mobile_plugin` passes no origin, so `SafTreePlugin` folder picking keeps the old activity launcher. The item can be closed.
- **R1 and R2 base failures.** This worktree has no `node_modules`. Decide before S1 where the two failures on the base will be run and recorded.
- **Two changes to mention for Gate 2.** `is_local_url` is stricter, and the fork's own origins remain local. `tauri-build` 2.8.1 now links the Windows manifest into test binaries too; the fork's `build.rs` adds none, so I expect no clash.
- **R2 control characters.** A pattern narrowed to only U+0000 and U+001F would survive R2. Adding one character from the middle, such as a tab, closes that.

## Simpler path

None found for the change itself: the plugins, npm packages and `wry` have to move together. For the tests, scope-level checks beside `t8` are simpler and stronger than the plugin-level G3 and G1 link case.

## Verified

**Run by me**
- `lockdiff.py` on the tracked and trial locks: 108 differing names, as planned. One `wry` (0.58.2) and one glib (0.22.11). reqwest, tokio, `windows-*`, ring, zeroize, jni and miniz_oxide do not move. The script compares names and versions only, not checksums or sources.
- The export-name pattern in Node: all four planned kinds of name give the expected result.

**Read or diffed**

| Area | Result |
|---|---|
| TP3 | Allow patterns also get a canonicalised copy. A missing path resolves to its nearest existing ancestor plus the rest, so a missing file in scope still reaches the OS error |
| TP4 | The planned strings do change from URL to path. `open` still refuses them, and nothing new is reachable under `android.json` |
| TP2 | Channel code, thresholds and scripts are identical; only the empty-path parse differs |
| TP5, TP6 | As described. JS and Rust HTTP must move together |
| TP7 to TP9 | Back order and exit are as described. The wry client has the same 6 overrides, all forwarded |
| R1, R2 | Both would fail on the base for the stated reason (locked 2.8.1 against the literal 2.8.0; names handed over unchanged) |
| M1 to M8 | Each is killed by its named test |
| Lock procedure | The steps, the comparison and the stop rule cannot let an unrelated version move unnoticed |
| fs permissions | `write-all` and `write-files` became sets; no capability names them. `allow-write-file` grants the same three commands |
| Rust version | fs, http and dialog need 1.94, below the local 1.98.1 and CI's stable |
| Maintainer rulings | The plan matches MC-16350 to MC-16352 and MC-3294 |

## Not verified

- Nothing was built and no test was run. R1, R2, G1 to G7 and the mutants are judged by reading, and compiling on Windows, macOS, Linux and Android is unproven.
- The Windows crash was not reproduced. I confirmed only that tao's assertion became a warning.
- I did not open the GStreamer plugin's source, the CLI's signing code or the NSIS template. That signed updates are still accepted rests on finding no format change in the changelogs.
- No update install was tried on any platform.

## Artifacts

- This file.
- `/tmp/rw.diff` (Git Bash temp), a scratch diff of tauri-runtime-wry.
- No repository file, index or lock was changed.
