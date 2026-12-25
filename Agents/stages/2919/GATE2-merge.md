[EDITORIAL]

# Gate 2 (Tier 0): upstream 2026.12.242 `-s ours` merge, #2919

Reviewed head: `5ab6b60f8b233ef77b39e25dbabcce8040cc9587` (branch `claude/upstream242-merge`; `4ea855a88` merge, `35d76205e` record, `5ab6b60f8` wiki correction) on `origin/main` `a80cf9e82`.

## Summary
No substantive finding. One wording gap in the merge record (F1), which does not block the merge.

## Findings

### F1. EDITORIAL, known-limitation (a one-line fix is cheap): the `95be68429` row does not say the deep-link npm package stayed behind
- `Agents/Upstream-Merges.md`, new section: the row reads "PORTED in part". It lists "Tauri 2.13.1 with the CLI and the fs, dialog, http and shell plugins" and names exact pins as the only thing not taken.
- `git show 95be68429 -- package.json`: upstream moves `@tauri-apps/plugin-deep-link` to 2.6.3.
- `package.json` on HEAD still has 2.6.1, unchanged from `64ce31a05`. `pnpm-lock.yaml` resolves 2.6.1.
- The Rust crate is already locked at 2.6.3, and `tauri-plugin-single-instance` at 2.5.5. Upstream's other moves (api, os, process, updater, tauri-build) are already at or above upstream's versions on the fork.
- `SIZING.md` and `PLAN.md` scope deep-link as unchanged, so this was a choice. The record should still say it, because a `-s ours` skip cannot be re-merged (gates.md, step 2 and 3).
- Suggested text: "The npm `@tauri-apps/plugin-deep-link` stays at 2.6.1 (upstream 2.6.3); its crate already locks 2.6.3."
- Not checked: what npm deep-link 2.6.2 or 2.6.3 changes.

## Evidence

1. Merge shape
   - `git log --format='%h %p | %T'`: `4ea855a88` has parents `a80cf9e82` and `d7eba8929`. Its tree `6d8d4d8b5` equals `a80cf9e82^{tree}`.
   - `git rev-list --count HEAD..upstream/main` is 0, before and after `git fetch upstream main`.
   - `git log c5c6aa550..d7eba8929`: exactly 2 commits (`95be68429`, `d7eba8929`).
   - `git ls-remote upstream refs/heads/main` gives `d7eba8929`, so nothing is newer. `origin` main is `a80cf9e82`.
   - `git merge-tree --write-tree origin/main HEAD` is clean and gives HEAD's tree `aacced635`.
   - The branch is not on origin.
2. Dispositions
   - Cargo.lock has tauri 2.13.1, tauri-build 2.8.1, fs 2.8.0, dialog 2.9.0, http 2.10.0, shell 2.6.0.
   - Cargo.toml uses tilde ranges for the npm-paired crates, and `tauriVersionParity.test.ts` asserts them (read, not run).
   - MC-16350 matches the row.
   - `d7eba8929` changes `tauri.conf.json` `version`, `appVer` and `version.json`. The fork keeps 0.1.4 and takes the suffix only.
   - The filtered upstream lock diff showed only Tauri package moves.
   - The persistence sentence agrees with the file list of #2929 (`git diff --stat a80cf9e82^1 a80cf9e82`).
3. Version
   - `node util/checkVersionAgreement.mjs`: "0.1.4, versionCode 1004, upstream base up2026.12.242", exit 0.
   - `appSubVer` is read only by `getVersionString`, whose only other reference is the home version line in `CommunityList.svelte`. `version.json` `version` is read only by `AlertComp.svelte` (error report text) and by the dev-only `window.testUpdateReminder` sample in `update.ts` (under `import.meta.env.DEV`). No update check or backup gate decides on the suffix.
   - `git grep` for 241 and 242 outside the lockfile and Evidences: no test or CI file names 241 as current. `checkVersionAgreement.test.ts` reads the suffix from source.
   - Wiki line 7 now names `d7eba8929` and 242. Its "0.1.4 shows up2026.12.241" and the line 44 example are right: `5c72b686f` has `appSubVer` `up2026.12.241`.
   - `Agents/Live-State.md` still says upstream is 2 commits ahead. That is lane A's file, to update after the merge.
4. Handoff and #2945
   - The stage 2 text matches the commits. `a80cf9e82` and `23c1a34ee` are confirmed.
   - The W4 wording agrees with `presetMeta.ts`, which assigns `slot = i + 1` to the first presets when none has one. The decoded backup files themselves were not re-read.
   - #2945 cause holds. `DefaultChatScreen.svelte` has `openMenu` and no `registerBackHandler` or `backCloseHandler`. `dispatchBack` runs handlers newest first, so the press falls to `chatLeaveBack.ts`, which sets `selectedCharID` to -1. #2929 touched neither file. The device observation itself was not re-run.
5. Bytes and scope
   - `git diff --numstat a80cf9e82 HEAD`: exactly five files (Upstream-Merges.md, STAGE_HANDOFF.md, Changes-from-upstream.md, database.svelte.ts with one line, version.json with one line).
   - The committed blobs have no CR before or after. The final-newline state is unchanged, including `version.json` with none.
   - `git diff --check` is clean, and `git status --short` is empty.

## Open items
None blocking. No Maintainer question and no new-risk hold.

## Limitations
- No build, vitest or pnpm was run, as the brief required. CI is the full run.
- I ran `git fetch upstream main`, which the brief's check 1 calls for. It updates only FETCH_HEAD and the upstream tracking ref.
- The merge must be a merge commit, never a squash or rebase.
