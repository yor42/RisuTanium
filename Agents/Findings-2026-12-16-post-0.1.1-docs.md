# Findings 2026-12-16: post-0.1.1 docs (P4 wiki, P6 Live-State, MC fold)

Branch `claude/post011docs` from `origin/main` `6056f3af9`. Docs only; refs #1825 (closed), no closing keyword. MC block 12230 to 12239: not used (no decision needed).

## What changed

| File | Change | Source for the claim |
|---|---|---|
| `docs/wiki/Changes-from-upstream.md` | Intro: "current to 2026-11-02" replaced by "release and updater statements current to 2026-12-16; feature sections last checked 2026-11-02"; upstream line now names merge commit `b50f29ab6` and the `up2026.10.295` suffix. | `Agents/Upstream-Merges.md` (section "2026-12-12 merge of upstream/main b50f29ab6"); `version.json` and `appSubVer` in `src/ts/storage/database.svelte.ts`. |
| same | "has not had a public release" replaced by: 0.1.1 first public release, published 2026-12-16, Android APK signed with the fork's key, desktop installers, Windows and macOS unsigned (SmartScreen, Gatekeeper warn), macOS, arm64 and Linux packages never run on hardware, pre-0.1.1 build not updatable in place. | `gh release view v0.1.1` (publishedAt, 32 assets, not draft); `RELEASE_RUNBOOK_0.1.1.md` known limits; MC-12191 (reinstall plus `.rtb` restore). |
| same | "In-app updater is off until the first release" and the "Desktop auto-updater" table row replaced by the real behaviour. | Desktop: `src/ts/update.ts` `checkRisuUpdate` (dev never checks, once at boot, offer when version is higher), `src-tauri/tauri.conf.json` `plugins.updater` (endpoint `releases/latest/download/latest.json`, pubkey, `requireSignedVersion`). Android: `checkAndroidUpdate` and `installAndroidUpdate` in `update.ts`, `appUpdateRelease.ts` (`latest-android.json`, versionCode compare). Not run against a real release (#2065 open). |
| same (Android section) | "Only the own phone of the maintainer has a signed build. There is no public Android release." replaced. | `gh release view` asset `RisuTanium_0.1.1_android-universal.apk`; MC-12191. |
| `docs/wiki/Migrating-from-upstream.md` | Unchanged. Its "not tested with a real RisuAccount backup" note is still true: no record of such a test (no MC or finding says otherwise; #1825 and the findings do not mention one). | grep of Agents and the page. |
| `Agents/Live-State.md` | Refreshed to 2026-12-16; replaced paragraphs archived verbatim in `Agents/Archive/Live-State-history-2026-12-16.md`. | `git log origin/main`, `gh issue list --state open` (7 open), `gh pr list` (none), `gh release view`, `gh issue view` for closure times, `gh run list --workflow docker-publish.yml`. |
| `Agents/Maintainer-Context.md`, `Agents/Decision-Index.md`, `Agents/mc/*.md` | Folded 6 files (18 entries: MC-12110, 12120, 12121, 12130-12139, 12160, 12190, 12191, 12220, 12221), in merge order (storesave6, storesave7, modmgrimport, relprep, storesave9, restoreslow, by `git log --diff-filter=A`); the six files removed, README kept. Index 5422 to 5440 entries, `update-decision-index.ps1 -Check` reports 0 pending, no duplicate ID. | `docs/workflow/records.md` Fold bullet. Entries appended with CRLF converted to the log's LF (the log has LF endings, the record files had CRLF). |

CI skips `docs/**` (except `docs/design/**`) and `Agents/**`. No CI-covered file imports `docs/wiki/*`, `Agents/Live-State.md` or the records files that this PR changes (checked below).

## Wiki gap list (no new page written here)

`docs/wiki` has no dedicated page for: encrypted `.rtb` backups (the string `.rtb` appears only in `Changes-from-upstream.md`), Hybrid folder tools (`Hybrid` appears nowhere) and Iris (no match). Utility mode has only a bullet in `Changes-from-upstream.md` (line 200) and no page of its own, and Studio has only the `Studio (preview)` toggle row in `Theme-Packs.md` and no page of its own (the CBS-page matches for Studio were not checked and may be unrelated). Also the module and plugin management and module-manager import work (#1682) has no wiki text. `wiki-sync` mirrors `docs/wiki` after merge.

## Could not trace

- The Android in-app update check and the desktop update against a real published release: not run (#2065, #2064 open). The wiki text says "code-traced and rehearsed", not verified.
- That the Docker image published for the tag: the `docker-publish.yml` run was `in_progress` when read. Live-State says not confirmed.
- That Windows and macOS installers are unsigned and what the APK key is: from the runbook and MC-12191, not re-inspected (release assets were not downloaded; no signing material read).
- The other sections of `Changes-from-upstream.md` were not re-audited against the code; the page says so.
- A local tag `v0.1.1` in this clone points at `e57e7bfb1` (a 2023 commit); `git ls-remote --tags origin` says `refs/tags/v0.1.1` is `c6bcbea85a05e711b8dfa6da964e68b6eec2be62`. The local tag looks stale and was left alone; do not use it.
- Whether any session is in flight (the lane A handoff is untracked and was not read).
