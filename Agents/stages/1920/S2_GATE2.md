[EDITORIAL]

# #1920 S2 Gate 2 round 1 (opus-reviewer, fresh context, [workflow-dispatch:saf2-g2-1])

## Summary
- Scope: `git diff 8262c0059 68c628d27 -- src src-tauri` (S2a 2c8e30aef, S2b 68c628d27), 30 files, +2163/-105. I checked it against S2_PLAN r3 and its binding "Orchestrator dispositions" (R3-E1..E4, one PR, RR red evidence), plus MC-14730, MC-14733, MC-14734 and MC-14735.
- Snapshot: worktree `saf-sizing`. HEAD was 68c628d27 when the review started. During the review the translator committed 1b766c3ef, which touches only the 7 non-English `src/lang` files (`git diff --stat 68c628d27 1b766c3ef`). That commit is outside this review. Every other file I read or ran is byte-identical to 68c628d27. The worktree has no tracked changes from me (`git status --short -- src src-tauri docs Agents` was empty at the end).
- Verdict: no SUBSTANTIVE finding.
  - The diff implements the plan with no unlisted behaviour.
  - The two critical contracts hold on every path I traced:
    - persisted read/write/GC of the binding record;
    - the read security boundary.
  - Desktop behaviour and desktop copy are unchanged.
  - The four EDITORIAL items are style, test naming and a seam name.
- New evidence the implementer did not have: the Android-only `cfg(target_os = "android")` code compiles. `cargo check --lib --target aarch64-linux-android --locked` passed, with and without `--features measure`, on a scratch copy. No warning points into the changed files.

## Findings

### E1 (EDITORIAL): unrelated whitespace edit in `folderShare.ts`
- `src/ts/process/mcp/folder/folderShare.ts` (the `VERBATIM_UNC` line): `const VERBATIM_UNC = /^...` became `const VERBATIM_UNC =/^...`. The diff shows it as `-`/`+` on that line.
- The regex is unchanged, so behaviour is unchanged. It is a stray formatting change in a file whose only intended edit is `AndroidPickWords`/`androidPickRefusal`.
- Fix: restore the space.

### E2 (EDITORIAL): `tests_plugin.rs` ending
- `src-tauri/src/saf_tree/tests_plugin.rs` now ends without a final newline. The diff shows `\ No newline at end of file`; the base ended with CRLF and the file's last byte is now `}`.
- The last test `forget_all_over_an_unusable_store_lets_the_next_pick_open_the_picker` follows the measure test's closing `}` with no blank line.
- Fix: add the blank line and the final CRLF.

### E3 (EDITORIAL): R4 test name and comment misstate the amended leg
- `src/ts/process/mcp/folder/tests/folderConsent.test.ts`, test `R4 no_retain_off_store2_or_off_desktop`.
  - The name and the comment above its second leg ("A desktop wire never reconciles a page that is not store2 and never sends a call for an unset one.") describe "no retain".
  - The amended leg (T-S2a5, R3-E3) is the Android store2 case. It now asserts the opposite: `[['retain', [SAF_A]], ['folder_check_root']]`.
- The assertions are right; only the name and comment mislead a reader.
- Fix: rename, for example "R4 no retain off store2; android store2 retains and checks", and reword or drop the comment. The unset leg already lives in R4b.

### E4 (EDITORIAL): boot seam keeps the name `deps.desktop` (IMPL_S2b deviation 1)
- `folderJournalAtBoot(deps?: { desktop?: () => boolean })` now defaults to `folderPlatform()` (desktop or Android). The injected name therefore no longer says what it gates.
- Plan item 15 named it `deps.folderPlatform`.
- Behaviour matches the plan:
  - T-S2a4 proves the Android default runs the pass;
  - M-S2-17 is reported killed.
- So this is wording only. Acceptable as a recorded deviation, or rename later together with its three test importers.

## Deviation dispositions (IMPL_S2a/IMPL_S2b)
| deviation | ruling | reason |
|---|---|---|
| S2a: T-S2n legs as six `saf_checked_read_*` tests; leg (d) on `read_many` only | ACCEPTED | A walk stops on the first Revoked, so only `read_many` reaches the retake. The test asserts that the body went on without `a.txt` and that the answer is still `root-revoked` (`tests_read.rs`, `saf_checked_read_retaking_the_grant_does_not_clear_a_loss_the_body_saw`). |
| S2a: Denied/Io at root open maps to `root-missing` via walk.rs; only Revoked/Missing set the flag | ACCEPTED | These are desktop semantics (S2-I2). A real revoke also fails the recheck (`Authority::check`, persisted R+W). |
| S2b-1: seam name kept | EDITORIAL | See E4. |
| S2b-2: plan names a nonexistent `folderUndo.test.ts`; rows are in `folderUndoHooks.test.ts` | ACCEPTED | |
| S2b-3: T-S2c seal leg starts the load with a pick | ACCEPTED | The leg still kills M-S2-38: without the re-test, `store.writes` would be `[KEY, KEY]`. In production the clear's chain step awaits `loadState()`, and that includes the reconcile, so no write is reordered. |
| S2b-4: `pickSeq` is page-wide, and a stale answer sets no message | ACCEPTED | Matches S2-I8. |
| S2b-5: Android `kept:false` shows no "until the app closes" text | ACCEPTED | `android_pick_reply` always answers `kept: true` (`commands.rs`, `android_pick_reply`), so the branch is defensive only. |
| S2b-6: reconcile sets `state.bindings = next` even if sealed during the write | ACCEPTED | The clear step runs only after the memoized load, which includes the reconcile, resolves. It then empties `state.bindings` and the file. |
| S2b amendment: three superseded Android rows rewritten (utilityFolderRun F19, restore F14v, workspaceDeleteFolder) | ACCEPTED | Each rewrite is the same supersession as F19 in the section test (plan scope item 9). The desktop and web rows keep their assertions. |

## Contract checks (traced in source)
**(a) Binding lifecycle (persisted read/write/GC).**
- Load reconcile, `reconcileSafBindings` in `folderConsent.ts`:
  - It runs inside the memoized `loadState`, after `reconcileAllowSet`. It is gated on `loaded`, unsealed, Android and `folderAvailable()`.
  - It unbinds only on `not-consented` whose canon still matches. It re-tests `sealed`/mode after `Promise.all`.
  - It makes one write and assigns `state.bindings` only after the write succeeds. It runs `dropFolderTierRow` per removed id.
  - It sends no retain or forget, never touches the journal, and is wrapped in a try/catch.
- Every writer (`bindFolder`, `dropBinding`, `forgetAllFolders`, the restore clear step) awaits `loadState()` before reading. So the reconcile's out-of-chain write is ordered before every chain write.
- Native `not-consented` arises only for a missing row or a malformed key (`authority.rs` `check`). An Unparsable/Newer native store answers `not-saved` and a read failure answers `io`, so neither unbinds.
- `recordInStep`:
  - `kind` is computed after `await honouredInStep`.
  - The pick step retains only on `kind === 'loaded' && !sealed`.
  - `replacing` comes from `record.bindings[workspaceId]` under `Object.hasOwn` and `/^saf:[0-9a-f]{32}$/`.
  - `discardPickedFolder` narrows only for a loaded, unsealed record.
- `forgetAllFolders`:
  - Off Android it answers `unsupported`; when sealed it answers `sealed`, re-tested inside the step.
  - The native `forgetAll` runs first. Any failure, `folder-unsupported` included, returns `native` with no write.
  - Then `recordInStep`. A `loaded` record writes the empty record (with `persisted:false` on a failed write). A `memory` record keeps the bytes and clears in-memory binds.
  - Tier rows are dropped and the journal is untouched.
- Android restore clear (MC-14730): sends only `forgetAll`, treats `folder-unsupported` as cleared, never calls `revokeAllFolderGrants`, and follows the transport, not the mode.

**(b) Read security boundary.**
- `checked_read` (`saf_tree/folder_fs.rs`):
  1. `check()?` runs before `make`/body, so no tree call happens on a failed check.
  2. After the body, the `gone` flag wins.
  3. Then the recheck `check()?`.
  4. Only then the body's result.
- `plugin::read` gets the transport before `checked_read`, and `make` is infallible.
- Android `folder_list/walk/read_many/hash` refuse a handle via `android_root_of` (`folder-unsupported`). They pass `Policy::host().fold` (false on Android) and `Fence::Open`, and carry the #410/MC-14011 invariant comment.
- The floor folds names regardless of `fold` (`floor.rs` `read_floor` uses `tables(true)`), so `.ENV` stays refused on Android.
- `advertisedFor` gives `saf:` canons `FOLDER_READ_TOOLS` only.
  - The rule is keyed on the folder's canon, with no provider list, so plugin-added providers are unaffected.
  - Dispatch refuses unadvertised tools (`toolAuthorize.ts` `decideToolCall`, the `advertised.has` check).
- `plugin::pick` validates `replacing` with `key_of_canon` before `precheck_store` and before the picker (R3-E1).
- Pick replies carry only `{canon, label, kept}`, and read replies carry only relative names and codes. No URI reaches the page.
- Measure hook:
  - The module and the authority/plugin entries are `cfg(feature = "measure")`.
  - The handler is `cfg(all(feature = "measure", target_os = "android"))`.
  - There is no app manifest allow-list to update; `saf_selftest` follows the same pattern.

**Desktop unchanged.**
- `folder_pick` gains `replacing: Option<String>`, which the desktop ignores.
- With no key, Tauri 2.12.7 (`Cargo.lock`) `CommandItem::deserialize_option` answers `visit_none` (`tauri-2.12.7/src/ipc/command.rs`, `deserialize_option`). The desktop wire `pick()` still sends no args.
- Desktop `chooseFolder` keeps `folderBusy` and the same refusal table: `androidPickRefusal` is consulted only when `isAndroidTransport()`.
- `root-revoked` is produced only by `saf_tree` (grep of `RootRevoked`). So adding it to `RESOLVE_ABORT_CODES` and remapping it in `folderApproval` cannot change desktop outcomes.
- `en.ts` only adds keys.

**Svelte/TS rules.**
- No `$DBState`. `onPhone`/`folderOn` are `$state`, set in the existing `$effect`. `pickSeq` is a plain module `let`, which is correct because it is non-reactive.
- No lazy `any`. `unknown` appears only at test fake boundaries.
- No repository line numbers in the new comments (grep of the added lines).
- All 30 files are CRLF-only, as before.

## UI copy (ui-copy review questions, 12 new keys)
Structural checks:
- Keys and interpolations: none, no markup or CBS, and sentence case.
- `folderStoreUnreadable` contains the exact button label `folderForgetAll`; `folderShare.test.ts` asserts this.
- Locale parity is the translator's commit (1b766c3ef). I did not review or run it.

In context:
- `folderStoreUnreadable`, `folderStoreReadRetry`, `folderPickLinkNotSaved`, `folderProviderUnsupported`: these are maintainer wording (MC-13158(2)/(5)/(6), MC-14010) and are unchanged.
- `folderPhoneNote` and `folderHybridPhoneLine`: these are the mandated disclosures (MC-13157, MC-13158(4), MC-13156).
- `folderOverlapWorkspace`: widened to "or a folder inside it or containing it". This is accurate, because the native overlap test is symmetric, and it matches the existing `folderInUseElsewhere`.
- `folderForgetAllConfirm` names the loss: "Every workspace stops using its folder until you choose it again". It keeps the unchanged-data distinction ("The folders and their files are not changed") and has no undo sentence (E5). This fits the destructive-action rule.
- `folderForgetAllFailed` and `folderRefusedPhoneRoot` are plain outcome and remedy, with no new caveat.
- No finding. One advisory below, about the `io` key's shared causes.

## Non-blocking improvements (advisory; no effect on the token)
1. **The `io` pick text covers more than the store read.**
   - On Android, a pick answers `io` for:
     - a store read failure (MC-14010's case);
     - a Kotlin picker failure (`transport.pick()` Err maps to `to_tree_err` and then `io`);
     - a malformed picker reply;
     - a `spawn_blocking` join failure.
   - All of these show "Couldn't read saved folders. Try again.", which names the wrong object for the picker causes. The remedy, "Try again", is right for all of them.
   - Benefit: an exact message. Cost: one key, or a separate native code.
   - The wording is a maintainer ruling, so leave it unless the maintainer wants it split.
2. **A persistently unreadable page record leaves orphan native rows.**
   - Mechanism:
     1. With `unwritable` from load, `reconcileAllowSet`, the pre-pick retain and `discardPickedFolder` all send nothing. That is A11/L4, by design.
     2. So a folder bound in memory keeps its native row, with its grant, into the next launch.
     3. A re-pick of that folder then answers `overlap`, with `folderOverlapWorkspace`, until the user taps "Forget all folders".
   - The plan's risk line says such an orphan "goes at the next load retain". That holds only once the record is readable again.
   - There is no data loss or security exposure, and the escape control is always visible on Android.
   - Suggest one known-limitation line in the PR body. Optionally, the memory-mode overlap text could point to Forget all folders.
3. The scan test comment in `safMeasureRelease.scan.test.ts` still says "CI compiles no Android Rust". That is true (rust-check.yml is Linux only). The Android-target check I ran here (below) could be named as a pre-merge recipe in the stage handoff.

## Maintainer questions
None.

## Rebuttals from the previous round
None: this is round 1 of Gate 2.

## Evidence (executed)
| what | command / input | result |
|---|---|---|
| Rust host tests (worktree, 68c628d27 sources) | `cargo test --lib saf_tree` (CARGO_TARGET_DIR=...\saf2\target-g2) | 140 passed, 0 failed, exit 0 |
| | `cargo test --lib folder_fs` | 341 passed, 0 failed, exit 0 |
| | `cargo test --lib saf_tree --features measure` | 152 passed, 0 failed, exit 0 |
| Android compile (NEW; the implementer reported it unverified) | scratch copy of `src-tauri` plus a stub `dist/index.html`; NDK 30 clang as CC; `cargo check --lib --target aarch64-linux-android --locked` | exit 0; 12 warnings, all in untouched files (`key.rs` imports, `lib.rs` `mut builder`, `chunk_stage.rs`, launch helpers) |
| | same with `--features measure` | exit 0; same 12 warnings |
| Vitest, changed files (worktree via scratch config, root = worktree, `server.fs.strict=false`) | `node C:\Projects\RisuAI\node_modules\vitest\vitest.mjs run --config ...\g2\vitest.g2.config.mjs` over: WorkspaceFolderSection, restoreClearsFolderConsent, `mcp/folder/tests/*`, advertisedFor, advertisedForMemory, utilityFolderRun, workspaceDeleteFolder, safMeasureRelease.scan | 31 files, 1101 passed, exit 0 |
| Page mutant M-S2-32 (kind computed before the read), my scratch copy `g2\pg` | folderConsent.test.ts | KILLED: L2, L3 and the discard memory leg failed (3 of 102) |
| Own mutant M-G2-a (`forgetAllFolders` writes the record for a `memory` record too) | folderConsent.test.ts | KILLED: "T-S2t3 memory leg" failed (1 of 102) |
| Own Rust mutant M-G2-b (`checked_read` returns the body's `Err` before the flag and recheck) | `g2\andcheck` scratch copy; `cargo test --lib saf_tree` | KILLED: 3 failed (`a_root_removed_while_the_walk_runs_is_root_missing_with_no_entries`, `saf_checked_read_grant_released_mid_call_answers_root_revoked`, `saf_checked_read_root_removed_mid_call_answers_root_missing`); source restored (hash equal to `.orig`) |
| RR spot check | implementer's `red_s2b_base.txt` | T-S2h2 (1) at base fails `expected {} to deeply equal { replacing: "saf:a1a1..." }`, the intended defect |

Baselines:
- The scratch page copy, unmutated, ran folderConsent.test.ts green: 102 of 102.
- The unmutated Rust scratch copy was not run separately. Its sources equal the worktree's, which passed 140 of 140.

Not run, by brief:
- the full suite;
- `pnpm check` (the implementer reports svelte-check: 0 errors, 9 pre-existing warnings; not re-run here);
- localeParity (the translator's commit).

Not verified:
- device rows D-9..D-12, and the native `replacing` pass-through on a real device (D-10 step 5);
- the real Kotlin transport;
- `AndroidTreeIo::read_at` on a unix fd.

## Artifacts (all outside the repository)
- `C:\Users\yor42\AppData\Local\Temp\risu-b715\saf2\S2_GATE2_r1.md` (this file)
- `...\saf2\g2\`: `saf_tree.log`, `folder_fs.log`, `saf_tree_measure.log`, `andcheck.log`, `andcheck_measure.log`, `vitest_changed.log`, `vitest.g2.config.mjs`, `consent_test.diff`, `section_test.diff`, `pg_base.log`, `mut_S2_32.log`, `mut_G2_a.log`, `mut_rust_bodyerr.log`
- `...\saf2\g2\andcheck\` is a scratch `src-tauri` copy plus a stub `dist`.
  - `andcheck\src` is a JUNCTION to `...\g2\pg\src`, which is a scratch copy, not the worktree.
  - Remove only the junction link, never recursively through it.
- `...\saf2\g2\pg\` is a scratch copy of `src`, `patches` and root configs.
  - `pg\node_modules` is a JUNCTION to `C:\Projects\RisuAI\node_modules`. Remove only the link, never recursively.
- Target dirs: `...\saf2\target-g2`, `...\saf2\target-g2-android`.
