# Upstream merges — record of what came in from kwaroran/RisuAI

Every merge from `kwaroran/RisuAI` (upstream) into this fork gets an entry here. The fork stays upstream-compatible: a `.bin` moves in both directions, and upstream characters, modules, presets and plugins keep working (MC-175). This file records what each merge took, what it skipped and why, so the next merge does not have to rediscover it.

## Finding what is new next time

Name the last upstream commit this file says was merged. Then:

- `git log --no-merges <last upstream commit merged>..upstream/main` lists the new upstream commits.
- `git cherry -v main upstream/main <last upstream commit merged>` marks each one `+` (no patch-identical commit on `main`) or `-` (a patch-identical commit is on `main`).

`git cherry` over-reports. A hand port done from upstream's first-parent diff, or by hand, has a different patch, so `git cherry` shows it as `+` although it is already in the fork. The port's commit message carries a `(cherry picked from commit ...)` or `Ported from upstream commit ...` trailer. Search `main` for the upstream hash before treating a `+` as new:

`git log --grep=<first 8 characters of the upstream hash> main`

Upstream merges whole PRs, so the hash in a trailer is usually the PR's merge commit on upstream's first parent, not one of the PR's own commits. Compare by subject as well.

Toggle grammar check (#467): run `git show upstream/main:src/ts/util.ts` and read the destructuring line of `parseToggleSyntax` (`const [key, value, type, option] = line.split('=')` when this was written). The fork stores toggle defaults in a 5th '='-field that upstream ignores. Merges here use `-s ours`, so an upstream change to that line raises no conflict: if upstream reads a 5th field or changes the split, open a reconciliation ticket before the merge counts as ported.

`#each` scan check (#2764): the fork's `risuChatParser` reads its text through `CbsScanCursor` (`src/ts/parser/cbsScanCursor.ts`), and a `#each` close splices its expansion in with `insertAfterCurrent` instead of rebuilding the string. Upstream still rebuilds `da` on every close. The output is byte-identical (MC-175). Run `git diff <last upstream commit merged>..upstream/main -- src/ts/parser/parser.svelte.ts` and read any change to the `risuChatParser` scan loop or its `#each` close. Port each one onto the cursor by hand: `-s ours` raises no conflict, so the change would silently not arrive.

## Fork point

The fork's base is upstream `669b12ce` (2026-09-19, "feat: add Gemini 3.8 Flash model (#1615)"). The fork's first own commit is `f7e95130` (2026-09-19, "docs: add investigation baseline for perf, persistence, asset corruption, platform expansion"), whose parent is `669b12ce`.

## Hand ports before the first merge (2026-09-19 to 2026-09-28)

Between the fork point and the first merge, upstream changes were brought in by hand or by `git cherry-pick`. Upstream hashes below were checked against upstream's history with `git show`. Fork commits were checked on `main`. Extent is stated as the fork commit message states it.

| Upstream (PR, commit; its own commits) | Fork commit | Extent |
|---|---|---|
| #1555 `25001174` Svelte 5.56.8 (`b4787f15`) | `425080e6` (2026-09-27) "chore: update Svelte to 5.56.8" | Same version change. The fork's message says "Matches upstream 25001174". |
| #1620 `9546973a` Traditional Chinese (`6f91e86b`, `ba3cd32e`, `9f24c2e0`) | `f190d950` (2026-09-27) "i18n(zh-Hant): take upstream's improved Traditional Chinese" | Key by key, against base `669b12ce`. A key took upstream's value only if the English matched and the fork had not edited it: 1438 keys, 909 changed. 48 keys, 89 fork-only keys and the 34 keys the fork removed were kept as the fork had them. |
| #1629 `a66f81a8` asset: src through DOMPurify (`20c46e11`, `6ee8c3e7`) | `295c0fa7` (2026-09-28) "fix: keep asset: src on media elements through DOMPurify" | Cherry-picked from upstream's first-parent diff. The new test is upstream's, with two extra mock lines for the fork's imports. |
| #1553 `b544d744` Claude 5 Opus (`c8a37b75`, `37d96e34`) | `3482ef4f` (2026-09-28) "feat: add Claude 5 Opus and fix adaptive-only thinking mode" | Cherry-picked from the first-parent diff. The fork's message says the five files match upstream/main exactly. |
| #1604 `851e8ca5` Lua axLLM mode (`baac5410`) | `5064bc4c` (2026-09-28) "feat: allow Lua axLLM to use other aux models" | Cherry-picked from the first-parent diff. The hunk lands in the fork's `scriptings.ts` at an offset. |
| #1601 `e8c063c0` Monaco worker imports and Lua completion (`4e7733a0`) | `73edeb69` (2026-09-28) "fix: load Monaco workers through Vite worker imports; add Lua completion" | Cherry-picked from the first-parent diff. The fork's message says both files match upstream/main exactly. |
| #1570 `5f9e3cbe` loadout apply options (`11c278c6`) | `5c85cac7` (2026-09-28) "feat: persist loadout apply options" | Cherry-picked from the first-parent diff. |
| #1590 `7fd4b875` reroll snapshot clone (`0e56b763`) | `9213ebc2` (2026-09-28) "perf: clone only the new messages for the reroll snapshot" | Ported by hand. Upstream changed `DefaultChatScreen.svelte`. In the fork the line lives in `sendChatMain` in `composerActions.svelte.ts`. The fork added three tests. |
| #1573 `5537816a` plugin permission scoping (`69a56088`, `016d423b`, `27ea429f`, `e774d673`) | `0f38ac8c` (2026-09-28) "fix(plugins): scope permission decisions to the script and permission" | Ported by hand. `v3.svelte.ts` has fork changes, and upstream's `PluginPermission` type omits `'inlay'`, which the fork's `readInlay` checks. `pluginPermissionCache.ts` is upstream's with `'inlay'` added. |
| #1513 duplicate module creation (`3a19c2a5`) | `895c298e` (2026-09-19) "fix: Phase 0 quick fixes for asset corruption, save reliability, module editor" | Not a port. The fork fixed the same double push in `ModuleSettings.svelte` on its own, as one of nine Phase 0 fixes. The pairing with upstream's commit is from the merge commit message. |

The PR numbers in the first column are the ones in upstream's commit subjects, except #1513, which comes from the merge triage.

## 2026-10-06 — merge `534c5a66`

Merge commit `534c5a66`, "Merge upstream/main (ea0871de) into main: Realm creator blocking". Parents: `97e44b2b` (the fork's `main`) and `ea0871de` (upstream/main, 2026-10-06, "feat: add RisuRealm creator blocking (#1544)").

**Upstream range:** `669b12ce..ea0871de`, 22 non-merge commits (`git rev-list --count --no-merges`). **Last upstream commit merged: `ea0871de`.**

**What the merge adds.** Three things are net new:

1. RisuRealm creator blocking (upstream #1544).
2. Gemini requests no longer send `role: 'function'` (upstream `d900d6bd`).
3. Four Traditional Chinese values from upstream's translation update that the fork had not already taken.

Everything else in the range was already in the fork, so the merge kept the fork's version.

### Disposition per upstream commit or group

| Upstream commit(s) | Disposition | Reason |
|---|---|---|
| `656cd3cf` "feat: add realm creator block persistence", `11166050` "feat: add realm creator blocking controls" (#1544) | TAKEN-ADAPTED | New feature. Upstream's `realmBlocking.ts` and its test, `RealmBlockedCreators.svelte`, and the `RealmMain`, `RealmPopUp` and `characterCards.ts` changes, with a new saved field `Database.blockedRealmCreators` (`{id, name}[]`, default `[]`). Same field name and shape as upstream, so a `.bin` carries it both ways. Changes for the fork are listed below. |
| `d900d6bd` "feat: remove role: function, gemini role function is removed. better to use no role." | TAKEN | New to the fork. Three sites in `google.ts`; the role type becomes optional (`role?`). |
| `6f91e86b`, `ba3cd32e`, `9f24c2e0` (#1620) and `ca1345fc` "fix: properly fix zh-Hant.ts" | ALREADY IN FORK (`f190d950`), plus four values TAKEN | `f190d950` took upstream's zh-Hant key by key. Four values still differed and were applied, with the 8 new Realm keys. `git log -S` on each value gives `6f91e86b` for all four; `ca1345fc` only removed a conflict-marker block that held an old duplicate `pluginV2Warning` line. |
| `a19bbb8f` "fix: restore inlay permission and use scoped permission getter in v3 plugin APIs" | ALREADY IN FORK (`0f38ac8c`) | The fork added `'inlay'` to `PluginPermission` and scoped the getters in `0f38ac8c`. Merge kept the fork's `v3.svelte.ts` in every conflicting hunk (6, as `git merge-tree` reproduces it). |
| `69a56088`, `016d423b`, `27ea429f`, `e774d673` (#1573) | ALREADY IN FORK (`0f38ac8c`) | Plugin permission scoping and denial. `pluginPermissionCache.ts` is blob-identical to upstream's (`07068c4b`). |
| `b4787f15` Svelte 5.56.8 (#1555) | ALREADY IN FORK (`425080e6`) | `package.json` was not in conflict. Svelte `^5.56.8` is identical on both sides. |
| `20c46e11`, `6ee8c3e7` (#1629) | ALREADY IN FORK (`295c0fa7`) | `assetSrcSanitize.test.ts`: the fork's version kept, because it has two extra mock lines that the fork's imports need. |
| `c8a37b75`, `37d96e34` (#1553) | ALREADY IN FORK (`3482ef4f`) | Claude 5 Opus and adaptive thinking. |
| `baac5410` (#1604) | ALREADY IN FORK (`5064bc4c`) | Lua axLLM modes. `scriptings.ts`: the fork's version kept (it keeps `subject:`). |
| `4e7733a0` (#1601) | ALREADY IN FORK (`73edeb69`) | Monaco worker imports. |
| `11c278c6` (#1570) | ALREADY IN FORK (`5c85cac7`) | Loadout apply options. |
| `0e56b763` (#1590) | ALREADY IN FORK (`9213ebc2`, `71e75d9d`) | The reroll snapshot already slices before cloning in `rerollHistory.ts`. `DefaultChatScreen.svelte` conflict: the fork's version kept, because `sendChatMain` moved to `composerActions`. |
| `3a19c2a5` (#1513) | ALREADY IN FORK (`895c298e`) | The fork has an equivalent fix. Upstream also relabels the button; the fork kept "Create module" (maintainer decision, below). `ModuleSettings.svelte`: the fork's version kept. |

No upstream commit was skipped whole. Parts of commits that were not taken:

- Upstream's `src/LiteMain.svelte` change (it only passes `creator:` to `downloadRisuHub`). The file stays deleted; the fork removed it as dead code in `2af8d4fe`.
- Upstream's `close` language key, in en and ko. It is used only by upstream's relabelled button.

### Conflicts and how each was resolved

- `pnpm-lock.yaml`: the fork's version. Both sides carry svelte 5.56.8 (12 entries each) and 55 `libc:` lines, so no install was needed.
- `src/LiteMain.svelte`: deleted (see above).
- `DefaultChatScreen.svelte`: the fork's version file unchanged (the upstream hunk targets `sendChatMain`, which the fork moved to `composerActions.svelte.ts`).
- `ModuleSettings.svelte`: the fork's version, which calls `closeEditor()`.
- `RealmMain.svelte`: the fork's imports plus the import of `RealmBlockedCreators.svelte`.
- `RealmPopUp.svelte`: the fork's icons plus `BanIcon`, no `TrashIcon`. The auto-merged `{#if openedData.creator && (DBState.db.account?.token...` line was edited to `{#if openedData.creator}`, because the fork's `Database` has no `account` field.
- `characterCards.ts`: four hunks. Imports: the fork's plus `filterBlockedRealmCards` and `isRealmCreatorBlocked`, without `readFile`, `onOpenUrl` and `AccountStorage`. Helpers: the fork's plus upstream's `fetchRealmInfo` and `canAccessRealmCreator`, placed before the fork's `getRealmInfo`. Result paths: the fork's, with `cards` filtered through `filterBlockedRealmCards` on both ok-returns. `downloadRealmCard`: `askUpstreamAgreement` first, then the creator check, and `creator?: string` added to its argument type.
- `assetSrcSanitize.test.ts`: the fork's version.
- `v3.svelte.ts`: the fork's version in every hunk (6, as `git merge-tree` reproduces it).
- `scriptings.ts`: the fork's version.
- `src/lang` en and ko: the fork's version, keeping its removal of `able` (`e2602d4d`; it conflicted only because upstream's `close` sits next to it) and without `close`. cn and es: the fork's version. All seven language files gain the 8 Realm keys (de and vi by auto-merge). zh-Hant: the fork's version whole, then the 8 Realm keys and 4 changed values from upstream added.
- `package.json` was not in conflict.

### Adaptations to the fork

- `downloadRealmCard` asks the upstream agreement (consent) before any request to Realm servers, including the new creator-info lookup.
- The popup's Block button shows for any card with a creator. The fork has no account token to compare against.
- The block confirmation uses `fillLang` with a `{creator}` placeholder, in all seven languages.
- `getRisuHub` keeps the fork's result type and filters blocked creators' cards from both response shapes.
- Realm shows its empty state when blocking removes the last card.
- `downloadRisuHub` without a creator (Import from URL or ID, and desktop Realm links) looks up the card's creator first. If that lookup fails, the download stops with an error, as upstream does.

### Maintainer decisions

- Take upstream's creator blocking.
- Keep the "Create module" label on the duplicate-module button; do not take upstream's `language.close` relabel. Both are the maintainer's answers in the session of 2026-10-06; they are recorded in `MC-224` of `Agents/Maintainer-Context.md`, together with the rule that every upstream merge is recorded in this file.

### Review

- Gate: `opus-reviewer`, two rounds.
- Round 1: `[REJECT]`, test only. The production behaviour was accepted. The no-creator success path (RealmMain "Import from URL or ID" and desktop deep links) had no test; a mutant that returns right after the info lookup survived all 11 `characterCards*.test.ts` files (313/313 pass). A second finding was editorial: the `risuSave.blockedRealmCreators.test.ts` tests had to be labelled as compatibility guards, because they pass before the change, and the file was untracked and had to be added.
- Round 2: `[APPROVE]`. Both findings closed. Over the `characterCards*.test.ts` files (11) plus `risuSave.blockedRealmCreators` (321 tests, all passing unmutated), the mutants fail: `stopAfterInfo` 2, `infoBeforeConsent` 4, `noListFilter` 2. Production code was unchanged since round 1, and the commit message was accurate on every claim checked.

### Checks (from the merge commit message)

Full suite (`CI=true`): 509 files, 10271 passed, 6 skipped. `pnpm check`: 0 errors, 0 warnings. `vite build`: ok. Tests added: consent before any Realm request on the download path, blocked-creator refusal, the no-creator download path (info lookup, then download; a lookup failure stops with an error), the Realm list filter, and compatibility guards that the new root field survives the save encoder. Upstream's `realmBlocking.test.ts` is unchanged.

### Follow-ups (optional items from the reviewers)

- The info lookup in the no-creator download path shows no wait text.
- The `?realm=` popup block does not refresh an open Realm list. Upstream behaves the same way.
- Round 2 noted a wrong "Guard:" label on the test "an unblocked creator resolved from the realm info proceeds to the download request" (it fails on the pre-merge `main`, so it is a feature test). The label was removed before the merge commit; `534c5a66` carries the corrected comment.

## 2026-10-09 — merge `6f9c0b98`

Merge commit `6f9c0b98`, "Merge upstream/main: keep-alive sound counts as audible in Chrome" (2026-10-09). Parents: `7921b287` (the fork's `main`) and `2a511a31` (upstream/main, "fix: make keep-alive sound count as audible in Chrome (#1640)"). This entry was written on 2026-10-11, after the fact, from the merge commit and `MC-254`.

**Upstream range:** `ea0871de..2a511a31`, 1 non-merge commit (`git rev-list --count --no-merges`). `2a511a31` is upstream's merge of the PR. **Last upstream commit merged: `2a511a31`.**

**What the merge adds.** Upstream's inaudible 20 Hz looped tone for the "Via Sound" keep-alive option, so that Chrome counts the sound as audible (new `src/ts/keepAliveAudio.ts`, plus changes in `src/App.svelte`), and the updated "Via Sound" help text in the language files.

### Disposition per upstream commit or group

| Upstream commit(s) | Disposition | Reason |
|---|---|---|
| `67e7b8cb` "fix: make keep-alive sound count as audible in Chrome" (#1640) | TAKEN | `keepAliveAudio.ts` and the `App.svelte` change came in. The merge touches those two files and the seven language files (`git show --stat 6f9c0b98`). |

Part of the commit that was not taken: upstream's `keepSessionAlivePip` and `keepSessionAliveSound` label keys. The merge message says they are unused and not carried over.

### Conflicts and how each was resolved

The conflicts were in six locale files: `cn`, `de`, `es`, `ko`, `vi` and `zh-Hant` (translator report, `merge\translator.md`). The Gate 2 review adds that they were unmerged (`UU`) until staged. No conflict in `App.svelte`, `keepAliveAudio.ts` or `en.ts` is recorded; the review found the `App.svelte` hunks identical to upstream's.

Resolution, from the translator report: in each file the fork's side was kept, and only the "Via Sound" bullet body of the `keepSessionAlive` help text was replaced with upstream's new translation, keeping the fork's bold labels (cn 通过声音, de Über Ton, es Por Sonido, ko 소리로 유지, vi Qua Âm thanh, zh-Hant 透過音訊). Upstream's top-level `keepSessionAlive`, `keepSessionAlivePip` and `keepSessionAliveSound` duplicates in cn/de/es/ko/vi were dropped. The fork already has a top-level `keepSessionAlive`, and the Pip and Sound keys are unreferenced outside `src/lang` and absent from `en.ts` (review point 1). In `zh-Hant` only the second line of the help string changed, and the fork's concatenation structure was kept. All six files stay CRLF with no BOM.

### Adaptations to the fork

- Korean: the option label `optViaSound` changed from "소리로 전달" to "소리로 유지" so that it matches the help bullet (`MC-254`).

### Maintainer decisions

- Korean label "소리로 유지", and the authorization to commit and push `6f9c0b98` after the Korean fix: `MC-254`. The commit was pushed (`origin/main` was at `6f9c0b98` when `MC-254` was written).
- Proper keep-alive work is deferred until Android boot time is fixed; only the upstream merge was done now: `MC-256` (see also `MC-255`).

### Review

Gate 2: `adversarial-reviewer`, verdict `[EDITORIAL]`, no substantive defects (`merge\review.md`, 2026-10-09). One review round is recorded. It was read-only (git diff, git grep, byte counts, part of `App.svelte`); no tests were run. It found:

- Every upstream change in `ea0871de..upstream/main` (9 files) is present, and the `App.svelte` hunks are identical to upstream's.
- The locale files have no conflict markers, are CRLF with no bare LF, and have one changed line each against `HEAD`. Bullet bodies equal upstream's translation and the labels are the fork's.
- `App.svelte`: imports fine, `send.mp3` still used elsewhere, the pause listener is added once, a `play()` rejection resets the flag, and the `'pip'` branch is empty (deferred).
- Editorial: whether the Tauri Android WebView shows a media notification is unverified, so the new help text's Android claim may overstate.
- Housekeeping: the Korean option label "소리로 전달" differed from the help text "소리로 유지"; the maintainer's decision (`MC-254`) later changed the label.

### Checks

The merge message states no results. The run logs in session scratch (`merge\test.txt`, `check.txt`, `build.txt`) come from a copy of the merge tree; the test run started at 08:30:55. Whether they cover the final Korean label change is not recorded.

- `pnpm test`: exit 1. 592 of 593 test files passed; 12139 tests passed, 1 failed, 6 skipped. The failure was a 5000 ms timeout in `src/ts/storage/tests/assetPieceSave.test.ts` ("saveAsset without crypto.subtle > reproducer: a plain-HTTP page gets the content-hash key"). MC-254 and ledger row 1551 track this timeout as CHORE-152.
- `pnpm check`: 0 errors, 0 warnings, exit 0.
- `pnpm build`: built, exit 0.

### Follow-ups

- The fork's own keep-alive rework (an Android foreground service only while a request, TTS or image job is in flight; save the partial reply on hide; remove the PiP mode) is deferred (`MC-256`).

## 2026-10-11 — merge of upstream/main `979dbc9d`

Merge commit: the commit that adds this section (`git log --grep=979dbc9d main`). Parents: the fork's `main` and `979dbc9d` (upstream/main, upstream's merge of PR #1532).

**Upstream range:** `2a511a31..979dbc9d`, 1 non-merge commit (`git rev-list --count --no-merges`): `4fa72fb5` "Fix searchMatch key mutation in regex lorebook" (PR #1532). `6e0277b3` and `979dbc9d` are upstream merge commits. **Last upstream commit merged: `979dbc9d`.**

**Why.** The maintainer typed, in the Orchestrator session of 2026-10-11: "upstream had 3 commits which seems like a bugfix. see if we can merge them." Of the three, one is a code change and two are merge commits. Asked by the Orchestrator, the maintainer chose to merge after the Grid coder finished, with a reproducer test and a fresh review.

**What the merge adds.** Regex lorebook keys activate. Before, a flagged key such as `/dragon/i` was rewritten to `/dragon` with its leading slash kept, so a regex lorebook key effectively never matched. A key with no flags (`/dragon/`) was skipped. Now each key is parsed as `/pattern/flags`, flags are limited to `dgimsuvy`, and a key that cannot be parsed or is not a valid regular expression makes that key list (primary or secondary) not match. The regex's `lastIndex` is reset; this is defensive only, because the regexes are rebuilt on each `searchMatch` call.

### Disposition per upstream commit or group

| Upstream commit(s) | Disposition | Reason |
|---|---|---|
| `4fa72fb5` "Fix searchMatch key mutation in regex lorebook" (#1532) | TAKEN | Auto-merged with no conflicts (`git merge --no-commit --no-ff upstream/main`). The staged diff is only the regex branch of `searchMatch` in `src/ts/process/lorebook.svelte.ts`. The fork's own `subject`, `promptView` and `snapshotSubject` code in that file is intact. |
| `6e0277b3`, `979dbc9d` | Upstream merge commits | No change of their own beyond the commit above. |

### Conflicts and how each was resolved

None. The merge applied cleanly.

### Persistence

Nothing persisted changes. The keys come from a `.split(',')` on a cloned entry, and `searchMatch` only reassigns its own local key list.

### Fork addition

`src/ts/process/tests/lorebookRegexKeys.svelte.test.ts`: 10 tests that drive the real `loadLoreBookV3Prompt`. Five are reproducers that fail on the pre-merge code ("expected +0 to be 1": the entry did not activate). Five are compatibility guards that pass before and after. One reproducer key was corrected from `/dragon/g` to `/dragon/gi`, because the test data only has "Dragon". That test fails on the old code through its slash handling; it does not observe the `lastIndex` reset. Source: `upstream-1532-test-report.md` (session scratch).

### Review

Gate 2: `adversarial-reviewer`, `[APPROVE]` (`gate2-upstream-1532.md`, session scratch). It confirmed that the staged diff is only the regex branch of `searchMatch`, that the merged test file passes 10/10, and that with the pre-merge source injected in memory 5 tests fail and 5 pass. It also confirmed the behaviour changes: flagless keys are valid, flags are limited to `dgimsuvy`, any key that is not of the form `/…/` or is an invalid regex makes the whole query false (the old code aborted only on the first key), and the key mutation is gone.

### Checks

Full checks, on the merged tree with the uncommitted Grid edit-mode work also present: `pnpm test` 667 of 668 files pass (13064 tests pass, 6 skipped); the 6 failures are all `src/lang/localeParity.test.ts`, from the Grid work's five new English keys not yet translated, not from this merge. `pnpm check`: 0 errors, 0 warnings. `pnpm build`: succeeds.

### Follow-ups

- Not fixed, and present in upstream too: `searchMatch` slices messages from `length - scanDepth` with no clamp. A scan depth larger than the message count gives a negative start and drops the oldest messages (for example 3 messages with depth 5 keeps only the last 2). This affects plain keys as well as regex keys.

## 2026-10-21 — merge of upstream/main `61d0eb79a`

Merge commit: `2862940fe` on `main` ("Merge feat/upstream-61d0: upstream 979dbc9d5..61d0eb79a"; pushed). Parents: `eb4c5580b` (`main`) and `2c42d9423` (the tip of the branch `feat/upstream-61d0`). The branch itself holds a no-fast-forward merge of upstream (`c68baaf15`, stage U0) and the fork's own commits for the later stages, so the upstream merge was taken in stages U0 to U5 on the branch and landed on `main` in one merge. `git merge-base 2862940fe 61d0eb79a` returns `61d0eb79a` (run 2026-10-21). `git diff --stat 2862940fe^1 2862940fe`: 85 files changed, 7150 insertions, 188 deletions.

**Upstream range:** `979dbc9d5..61d0eb79a`: 89 commits, 52 of them non-merge (`git rev-list --count` and `--no-merges`, run 2026-10-21). The triage counted 49 non-merge commits up to `e773240bf` (`upstream-e773240\triage.md`); the Gate 1 review counted three more up to `61d0eb79a` (`7ac7a204c`, `be4316961`, `536a25141`, the form-submission work). **Last upstream commit merged: `61d0eb79a`** ("feat: Prevent form submission, allow listening to it with Lua (#1083)"). The upstream clone `C:\Projects\RisuAI-upstream` was left detached at `61d0eb79a`.

**Why.** The triage ran on 2026-10-20 against `e773240bf` and the maintainer answered the open groups (`MC-324` 1 to 11): plugin storage reads both layouts, SaveKV passes through verbatim, onboarding is data fields only, the welcome redesign is skipped, and the Node write errors are taken, adapted. The triage and those answers were against `e773240bf`; the Gate 1 plan covers `979dbc9d5..61d0eb79a`. The decision to merge into `main` and push is `MC-331` 2.

**What the merge adds.** Routine upstream fixes (lorebook flags, hypa-v3 cache key, Lua `editDisplay` and `generateImage`, hotkeys, SafeElement and SafeLocalStorage plugin behaviour, form submission for Lua, Gemini model list changes). Upstream's plugin storage index (`_coldpluginIndex`) now imports and exports and is kept by the store2 old-data deletion and the manual cleanup. Upstream's SaveKV blocks are read and carried, and written back in upstream's format when present. The Node server reports write errors as JSON, with 413 and 507. Character onboarding data fields are carried and mapped on cards, with no UI.

### Disposition per upstream commit or group

Hashes are from the stage commit messages (`git log --format=%B 2862940fe^2`) and from `upstream-e773240\triage.md`; the triage's group labels (G1 to G7) are kept.

| Upstream commit(s) | Disposition | Reason / where |
|---|---|---|
| `9badb4c1d` lorebook flags per entry; `2787e06c2`, `b63119add`, `7df079660` hypa-v3 contextual cache key; `3eb42cb88` Lua `editDisplay` raw string; `71526fbc3` settings order; `8f587dfe8` `getCharacterByIndex` snapshot; `49d08fdab` guest iframe source check; `9499b8700` `risu-select` class; `f76fb63ab`, `c22c3d738`, `9d21f229e` SafeElement listeners and docs | TAKEN (clean) | U0 (`c68baaf15`). The hypa-v3 key change makes existing contextual embeddings miss once (triage; cache is in localforage, not in the save). |
| `855d9d45a` SafeLocalStorage | TAKEN in part | U0: `clear`/`key` binding and `length` only (V3 plugins could not call `clear()` or `key()`; red on `c428a0234` in the `v3SafeLocalStorage` test). Its restore and lister parts were already in the fork (Gate 1 A2). Its plugin storage layout is U3. |
| `30b41e62e`, `48ee4de32` persona note | TAKEN-ADAPTED | U0: the `personaNote` field and setting item dropped, three test fixture lines dropped, the fork key `language.settingsPage.personaNotePlaceholder` used. The upstream `personaNote` locale key is now unused in all 7 locales (closeout note A10). |
| `1dbdede59` Lua `generateImage` orientation | TAKEN-ADAPTED | U0: the fork's `withInFlight` wrapper and group-member guard kept; options pass through `generateAIImage`. |
| `4a95bf2b6` prefill flag | TAKEN-ADAPTED | U0: `cbs.ts` keeps the fork's `RunSubject` import. |
| `6a36a3f4e`, `7e58e0b11` hotkey | TAKEN-ADAPTED | U0: `isTypingTarget` taken, the fork's `if(!d){continue}` kept. |
| `0ff42a757`, `98fd43146` card export image fallback | TAKEN-ADAPTED | U0 and its remediation: the placeholder image only when the character has no image or the image is missing (O1 ruling); any other read error rejects. `openRealmUpload` kept. |
| `1f8180c14` chat parse error | TAKEN-ADAPTED | U0: passes an Error; the message still comes from `language.errors.chatParseFailed`. |
| `b32610c6d` Gemini models | TAKEN-ADAPTED | U0: duplicate `gemini-3.8-flash` dropped (triage defect); `modelStatus.registry.test.ts` adapted. It also hid `gemini-3.6-flash` from the recommended list, which broke two `ModelList` tests (U5). |
| `7ac7a204c`, `be4316961`, `536a25141` form trigger (`61d0eb79a` is its merge) | TAKEN-ADAPTED | U0: `risu-form` allowed in the message DOMPurify config; the form handler in `Chat.svelte` follows the fork's `beginWork` and origin path (no `setCurrentChat`, reload bump gated on `originStatus`), per Gate 1 A3; `onFormSubmit` added to the Lua branch only, not pyodide. |
| `d90a00fbc`, `6a7df3198`, `3cc8bfebe` Node write errors (G6) | TAKEN-ADAPTED | U1 (`aff3cfa67`, `693632e1e`): JSON write error in the shared `handleWrite` catch, 413 on `/api/write` and `/api/write-checked` (upstream: `/api/write` only), 507 on a full disk; client `NodeHttpError` and `NodeStorageWriteError`. Not taken: upstream's `path.resolve` containment check and file-path trim (the hex guard stands), its `setItem` HTML-stripping normaliser and `nodeStorage.test.ts`. |
| `450a598aa` character onboarding (G3) | TAKEN, data only | U2 (`41c18917e`): data fields and card mapping. The UI (`OnboardingModal`, `OnboardingEditor`, `onboarding.ts`) is SKIPPED until the UI revision (`MC-324`). |
| `68b5d032c` plugin storage index and `keepPluginStorageInternals` (G2) | TAKEN-ADAPTED | U3. The fork keeps its own layout; upstream's index is converted on import (S1 legacy-page import and export, S2b store2 resolve) and kept by old-data deletion (S2a) and manual cleanup (S3). `keepPluginStorageInternals` is adapted in A2 and extended to the store2 value entries and to V2 `pluginStorage.clear()` (shared cause, `MC-091`). Upstream's `pluginStorageStore.ts` is not taken. |
| `d36fccc6a` | TAKEN | U3 A2: `pluginStorage.getItem` snapshots only the requested value. |
| `dae3f6509` SaveKV (G1) | TAKEN-ADAPTED as pass-through | U4a reads type 12 `kv:<ns>` blocks into `upstreamKvBlocks`; U4b writes upstream's v0 block format when a kv namespace exists. Upstream's `saveKV.ts` API and `encodeRisuSave` are not taken. |
| `de29b0646`, `8effde3a0`, `9d95cb209` `setDatabaseLite` ignores `plugins` | SKIPPED | The fork merges `plugins` by name behind user prompts; pinned by `pluginListWrites.svelte.test.ts`. |
| `46ae531be`, `c13186606`, `2b7fc9362`, `f1655a613`, `c03162e04`, `2ae6a997f`, `c5c9a6ba1`, `19cf3fd09`, `8443e593a`, `0bed08467`, `b3ac6d1e6` welcome redesign (G4) | SKIPPED | `MC-324`: skipped; the fork edited `WelcomeRisu.svelte`. |
| `eeb8ef5f2` cancelAccountSync; `bde6c2460` runtime legal flag; `4160e3e14` PR template | SKIPPED | Account sync is removed (CHORE-33); the fork builds default the legal flag on; the template is upstream's contributor policy. |
| `fff2c7061` backup order; `f0b236a54` dynamic Google `internalID` | SKIPPED, already in the fork | Triage: `bootstrap.ts` already stops at the first loadable backup; the fork's model registry covers the Google ids. |
| `drive/drive.ts`, `drive/accounter.ts`, `storage/accountStorage.ts` hunks | Kept deleted | The fork deleted these (CHORE-33). |
| Upstream merge commits (`61d0eb79a` and the five "Merge branch 'main' into feat/form-submission" merges) | Upstream merge commits | No change of their own beyond the commits above. |

The U0 merge message listed some deferrals wrongly; `f31eaf819` corrected them (E3): `d36fccc6a` is deferred to U3; `450a598aa` is deferred to U2 apart from its UI; `d90a00fbc`, `6a7df3198` and `3cc8bfebe` are deferred to U1; and the reverted onboarding hunks also covered `CharConfig.svelte` and `stores.svelte.ts`.

### Conflicts and how each was resolved

`git merge-tree --write-tree --name-only` on `c428a0234` gave 38 conflict files: the triage's 37 (99 conflict hunks) plus `src/lib/ChatScreens/Chat.svelte` (Gate 1 re-check). The three account files were modify/delete conflicts. The recipe, from Gate 1 A1: for the persistence files (`risuSave`, `backuplocal`, `coldstorage`, `coldstorageData` and its test, `globalApi`, `bootstrap`, `autoStorage`, `nodeStorage`, `server.cjs`, `plugins.svelte.ts`) take the fork's side of the whole file, then re-apply each named routine hunk as an explicit edit, because resolving marker by marker would let upstream's unmarked SaveKV and index hunks survive. `v3.svelte.ts` and `risuai.d.ts` carry only the named routine hunks. All 7 locale files are the fork's. Upstream-only files for skipped or deferred groups were removed from the result (`saveKV.ts`, `pluginStorageStore.ts`, `onboarding.ts`, `OnboardingModal`, `OnboardingEditor`, `WelcomeBackground`, `nodeStorage.test.ts`), and the onboarding hunks that git applied without conflict (parser purify config, interfaces, card mapping, `CharConfig.svelte`, `stores.svelte.ts`) were reverted until U2.

### Persistence

- **Plugin storage index.** Fork layout kept (`_coldplugin[key]` = unit id, value at `pluginCustomStorage[unit id]` on a store2 page). Upstream's `_coldpluginIndex` is converted on import: large (`l`) entries keep their id, small (`s`) entries get minted uuid unit ids, the index wins over a `_coldplugin` value for the same key, trash and version are ignored, and the pointer is removed. A missing, unparsable or non-index unit is listed as incomplete and reaches the existing prompt. Inline-key precedence stays the fork's (`MC-324` 10). Export of a tree that still carries the pointer includes the index unit and its large units, or reports them through the incomplete-backup prompt. A store2 profile that still holds the index keeps it and its large units through old-data deletion (S2a), and manual cleanup keeps them (S3). This closes CHORE-186 (E5 inverted: before S2a the deletion removed the index and the large units).
- **SaveKV.** Block type 12 named `kv:<ns>` is JSON-parsed into the optional `upstreamKvBlocks` field (hidden from plugins, removed from the settings export, carried by store2). If the file has any `kv:` block, root's `upstreamKvBlocks` is discarded and the field holds only block-decoded namespaces (A7(d)). The `.bin` export writes upstream's `RISUSAVE\0` block format only when at least one namespace exists; otherwise the msgpack bytes are byte-identical to a tree without the field. In the block format the character blocks are named by `String(chaId)` and the root block comes last without the six list keys.
- **V2/V3 plugin writes** keep `_coldplugin`, `_coldpluginIndex` and, on a store2 page, the value entries the current map names.
- **Nothing else changes a persisted shape.** Onboarding adds optional fields with no default or migration.

### Fork additions

Pure modules `pluginStorageIndex.ts` (U3 S1) and `risuSaveV0.ts` (U4b); goldens `upstream-plugin-index.bin`, `upstream-plugin-index-missing.bin`, `upstream-kv.bin` and `upstream-kv-unreadable.bin` with a builder independent of the fork's writer; tests for each stage listed in the stage commit messages (for example `pluginStorageInternals.svelte.test.ts`, `risuSaveKv.test.ts`, `risuSaveV0.test.ts`, `manualCleanup.svelte.test.ts`, `binGoldens.test.ts`); the Node write fault fixture `nodeWriteFaults.cjs`; and the `ModelList` test fixtures moved to `gemini-flash-latest` (U5).

### Review

Gate 1: `opus-reviewer` `[APPROVE WITH AMENDMENTS]` (A1 to A9 binding, A10 detail), after a `senior-advisor` challenge of the G1/G2 plan (`upstream-e773240\g1-verdict.md`, `advisor-g1g2.md`). Gate 2 per stage, from `upstream-e773240\closeout-notes.md`; rounds are counted from those notes:

| Stage | Gate 2 | Peak streak |
|---|---|---|
| U0 (`c68baaf15`, `f31eaf819`, `76a36fac5`, `e49be4314`) | r1 `[REJECT]` (R1: the form engine test did not discriminate), r2 `[REJECT]` (F1: image read inside the try hid errors for `writeModuleCard` and `shareRealmCardData`; mechanism reset, the read moved back before the try as on `main`), r3 `[EDITORIAL]` (test label legend, applied by the orchestrator) | 2 |
| U1 (`aff3cfa67`, `693632e1e`) | r1 `[REJECT]` (F1: no-stack assertions were vacuous), r2 `[APPROVE]` | 1 |
| U2 (`41c18917e`) | `adversarial-reviewer` `[APPROVE]`, no findings (png and charx share `createBaseV3`: reasoned, not run end to end) | 0 |
| U3 S1 (`f6894f96d`, `b86b6df2d`) | `opus-reviewer` r1 `[EDITORIAL]` (README, applied) | 0 |
| U3 A2 (`a50298593`) | r1 `[REJECT]` (B1: store2 value entries at unit ids were unprotected; amended under `MC-091`), r2 `[EDITORIAL]` (two comments, applied) | 1 |
| U3 S2a (`40145cda0`) | `[APPROVE]` (E1 test labels applied) | 0 |
| U3 S2b (`cee2effb5`) | `[EDITORIAL]` (E1 comments, E2 test label; applied) | 0 |
| U3 S3 (`75a68bba0`) | `[APPROVE WITH CONDITIONS]` (C1 test gap, C2 header comment, C3 reason); conditions met, the orchestrator re-ran the three surviving mutants (`notCommitted` 2 fail, `notOlderCopies` 3 fail, `memoAnyPointer` 2 fail; 288/288 on the current code) | 0 |
| U4a (`28217226f`) | r1 `[REJECT]` (F1: the root-first merge broke "blocks win"; ruling: any `kv:` block present discards root's field), r2 fresh `[REJECT]` (tests decided only by the `__directory` flag; mechanism kept after reconsideration), r3 fresh `[APPROVE]` (`storeImportBoot` judged a flake, 3 of 3 alone) | 2 |
| U4b (`ba8fa93b3`) | r1 `[REJECT]` (F1: a numeric `chaId` with kv made every backup fail after streaming assets; ruling: write numeric ids as `String(chaId)`), r2 fresh `[APPROVE]` (targeted) | 1 |
| U5 (`2c42d9423`) | `adversarial-reviewer` `[APPROVE]` | 0 |

`[EDITORIAL]` neither counts nor breaks a streak. The streak never reached three, so no advisor escalation was needed. U4a r2 was the second consecutive `[REJECT]`; the mechanism was reconsidered and kept because the reviewer had verified source and order independence.

**Recorded mistake.** The message of `f31eaf819` says an image read error "fails the export through writeCharacterCard's alertError path; the image read now sits inside that try". That is wrong: with the read inside the try, `writeModuleCard` and `shareRealmCardData` showed success over an empty file or posted an empty buffer. `76a36fac5` corrected it by reading before the try, so the error rejects. The same masking already existed on `main` for other errors raised inside that try (CHORE-187).

### Checks

At `ba8fa93b3` (`upstream-e773240\u5\`): `pnpm check` 0 errors, 0 warnings; `pnpm build` exit 0; `pnpm test` 20097 passed, 23 skipped, 2 failed (`ModelList.source` and `ModelList.status`; deterministic, and they pass on `main`). Cause: upstream `b32610c6d` set `recommended: false` on the older Gemini models and the fixtures used `gemini-3.6-flash`. `2c42d9423` fixed the fixtures only (test-only); the four targeted files (the two `ModelList` files, `modelStatus.registry`, `modelStatus`) passed 82/82. The orchestrator did not rerun the full suite because only those two files changed. Flakes seen during the stages, each passing alone: `firstLife.test.ts` `EADDRINUSE` once under a directory run, `assetPieceSave.test.ts` a 5 s timeout under `pnpm check` load, `storeImportBoot` in U4a r3.

**PC round trip against upstream `61d0eb79a`** (`u5\rt\results.md`, synthetic small fixtures, one PC, single runs; `doc-verifier` 18 claims: 15 verified, 2 incomplete, 1 unverifiable, none wrong; corrections appended there). K1: kv blocks pass through the fork and come out in both directions. K2: the fork's block-format export imports into upstream. K3: a fork profile without kv exports as msgpack, byte-identical to the previous build's export. P1: upstream's `_coldpluginIndex` converts to the fork layout and the fork's export imports into upstream with the same plugin values. S1: stub-form export round-trips. All five passed on decoded data. Each fork import raised and accepted the known "Inline Alice, chat 3: missing" question, which the D10 fixture causes (D10 section 4). Limits: no 61d0 code writes kv (`saveKV.set` has no caller), so the K1 original was hand-built and re-emitted by upstream; kv values are JSON-equal, not byte-equal, because store2's `canonicalJson` sorts object keys at every level while entry and array order is kept (the maintainer accepted this, `MC-331` 1); no UI open check, no device, no oversize leg, no damaged-kv leg, and upstream's re-import of the fork's first export (A) was not run.

### Follow-ups

- **Open, maintainer's call (S2a I1, S3 R1):** upstream deletes a superseded plugin index unit about an hour after replacing it, so older upstream numbered backups often point at an absent index. Under A4 and A5 those profiles get no `coldstorage/` cleanup in store2 old-data deletion (fork-format keys are still deleted; no loss), and a snapshot or live tree that points at an index upstream already deleted makes every manual cleanup stop with "reload and try again", which a reload does not fix until the snapshot is pruned (indefinitely if live memory carries it). It fails closed, as A4 and A5 require. Whether a snapshot-only missing index should count as nothing to keep needs an A4 amendment. U3 S3 finding C3 also corrected the handback's reason: no path brings a pointer into live memory during a run. The maintainer answered on 2026-10-21 (`MC-333` 1): "Missing = nothing to keep (Recommended)"; implementation is pending.
- **Legacy boot paths (finding 12b):** the bootstrap, `bootBlockLoad`, internal backup and Node shared-folder paths can install a tree carrying `_coldpluginIndex` unconverted (`MC-324` 9 keeps general upstream-save boot out of scope). Then a fork plugin's newer `_coldplugin` value for a key the index also defines loses to the index on a `.bin` re-import. Residual for the maintainer.
- **Accepted limitations, U4a:** F-A an unresolvable REMOTE pointer to a KV block keeps root's value (no writer produces it; salvage lists it as a character); F-B the `m3RJ`, `m3P` and `m3Q` mutants survive on impossible inputs. Also: a corrupted type byte is undetectable without a directory; several roots keep the last root's value (not legitimate input).
- **Accepted limitations, U4b:** A the writer checks string ids only for non-empty (eight strings that `isUsableCharacterId` rejects pass, for example `__proto__`); the exporter's id repair (`exportCopyOf`, `characterTreeRepair`) guarantees usable ids before the writer runs. Info B: upstream's encoder orders integer-like ids first; the fork keeps list order. Not covered: browser `DecompressionStream`, and `LoadLocalBackup` of a block-format entry with numeric ids. The writer takes JSON-clean kv values only (U4b ruling U-2, documented there); a non-JSON value throws through the existing export failure.
- **U3 A2 residuals:** `key`/`keys`/`length` list the internals and, on a store2 page, unit ids (as upstream, and also after `clear()`); flat writes that name `_coldplugin` directly are not guarded; an array `pluginCustomStorage` becomes `{}`; `setDatabase(proxy)` always marks `pluginCustomStorage` dirty (extra save work, no loss); a pre-existing race in which a stale V2 write between the store2 value write and the mapping, across an await, drops the value (the same on the base); mutant `m4` survives. S2a O1: mutant `m14` survives (folded into S2b). Index-level incomplete items carry the slot key `_coldpluginIndex` and a minted id, so the prompt cannot name the plugin key and the page import's conflict retry asks twice.
- **Ticketed in the Roadmap:** CHORE-187 to CHORE-193 (writer-supplied export errors hidden, a warning text that is false for same-name assets, the double conflict prompt, the A2 residuals, the `chatParseFailed` trailing comma, the `addTTSPreprocessor` JSDoc, load-sensitive test flakes). CHORE-186 is fixed by U3.
- **U1 non-blocking:** the `handleWrite` catch has no `res.headersSent` guard (cannot happen today); optional test hardening O1 to O3 in `u1\g2r2-verdict.md`.
- **Base64 transport:** landed after this merge. `main` fast-forwarded to `cd49e8271` (merges `2862940fe` into `feat/b64-transport`, carries `ac5b4e105`; pushed). Final checks at `cd49e8271`: `pnpm check` 0/0, `pnpm build` ok, `pnpm test` 20108 passed, 1 failed (`assetPieceSave` "without crypto.subtle" 5 s timeout; 23/23 alone three times; CHORE-193).
- **Next merge:** none pending. The next upstream triage starts from `95b12369d`; `git rev-list --count HEAD..upstream/main` counts only commits upstream adds after it.

## 2026-10-25 — merge of upstream/main `f50b5942e`

Folded in from lane C (merge `20b115207`, "Merge lane C: upstream sync to f50b5942e (CHORE-331)"; lane C's records `Lanes/lane-C-records.md`, CHORE-331, `MC-440`, `MC-441`, rows 3351 to 3360). The disposition table and the conflicts text are lane C's text word for word; the range line and the persistence note keep lane C's facts with their labels reformatted; lane C's draft line named a section with that table, so the sub-headings, the "Last upstream commit merged" sentence and the next-merge command are lane A's assembly of it. On lane C's branch `lane-c-upstream-1023` the merge is `a2f3fb07e`, after the regression test `b724e2cc2`, with a comment fix `936f3667c`; Gate 1 `[APPROVE WITH AMENDMENTS]` for f71029477 (row 3354); Gate 2 `[APPROVE]` (row 3356). Lane A's full run on the merged snapshot is `lanec-up-full` (ledger).

**Upstream range:** `git log 61d0eb79a..upstream/main`: 9 commits, 7 non-merge (`9aae5e631` and `74d96626a`, the #1598 PR merge, are merges). The message of `a2f3fb07e` says "8 non-merge"; that is wrong and is left unrewritten. `git merge-base a2f3fb07e upstream/main` returns `f50b5942e`. The net change to the fork is one line in `src/ts/process/scriptings.ts` (plus upstream's trailing space on the line above it, kept byte-identical to upstream). **Last upstream commit merged: `f50b5942e`.**

### Disposition per upstream commit or group

| Upstream commit | Disposition | Reason / evidence |
|---|---|---|
| `63399cbd4` fix: disable proxy in lua | TAKEN as is | `luaFactory.createEngine({injectObjects: true, enableProxy: false})`. In wasmoon 1.16.0 (installed) the proxy extension hands Lua a live JS object (its `__index` and `__newindex` read and write the object itself); with it off, objects reach Lua as table copies of their enumerable keys (wasmoon copies with `for...in`). Other script-visible effects, identical to upstream: `type()` of a returned object is `table`, not `userdata`; `pairs` over an array yields 1-based indices; `tostring` of a JS error drops the `Error: ` prefix; class instances lose their methods. Gate 2 found no fork code that depends on these. Regression test `scriptings.test.ts` "a Lua script cannot write to a host prototype through an object an API returns": `simpleLLM` returns `{success, result}`; Lua writes `reply.__proto__.risuLuaPolluted`. Red on `91fdaac2d` (`Object.prototype` gained the key), green after the merge; the same test guards that `reply.success` and `reply.result` still read in Lua. The fork and upstream declare the same 54 Lua API names. `src/ts/process` and `src/ts/parser` (208 files, 4490 tests) pass with the change (session output, not preserved). |
| `72d2bacd9`, `ae54b830e` (#1598, merged upstream as `74d96626a`) setDatabase plugin round trip | ALREADY COVERED (CHORE-64, `48f00223`) | The fork's `setDatabase` never assigns `plugins`: `writeSetterKeys` skips the key and the list goes through `planPluginListWrite`, which merges by name and updates in place after a prompt. Upstream's defect line `newDb[key] = await handlePluginInstallViaPlugin(newDb.plugins)` is on `48f00223^`. Proof by test: `pluginListWrites.svelte.test.ts` "S1 ... setDatabase leaves every plugin as it was" drives the real V3 wrapper into the shared setter and passes on `91fdaac2d`; a scratch mutant that re-adds upstream's pre-fix assignment after `writeSetterKeys` fails it (53 of 137 fail, S1 among them). Upstream's same-name-in-place update matches the fork's S2/S3 tests. V2.1 plugin scripts no longer run (`MC-349`, CHORE-206), and the V2 setters are immune anyway (S2/S3 V2 callers; Gate 2 probe: an unchanged round trip or `[]` removes nothing). Gate 2's mutant forcing the wipe inside the shared `writeSetterKeys` failed 107 of 137, S1 and S5 on both `setDatabase` and `setDatabaseLite`; an undefined live `plugins` with `{plugins: []}` neither throws nor prompts. |
| `f71029477` plugin storage migration before loading plugins | NOT APPLICABLE | Built on upstream's `PluginStorageStore`, which the fork did not take (10-21 merge, G2). Upstream already migrated legacy values into `_coldpluginIndex` at `61d0eb79a`, in the background from `makeColdData`; this commit only runs it before `loadPlugins` when plugins are installed. It changes no persisted layout, so the fork's import conversion of `_coldpluginIndex` still covers upstream's `.bin`. The fork reads plugin storage per access (`pluginColdStorage.ts`) and has no lazy or background migration for a loading plugin to race; the store2 conversion of an upstream index runs in `bootDispatch.ts` while the database loads, before `loadPlugins`. Closest analogue, unchanged by this commit and not fixed by an adapted port: residual 12b in the 10-21 merge record (`MC-324` 9), where legacy boot paths can install an unconverted `_coldpluginIndex`; that is a precedence problem, not a race. Gate 1 `[APPROVE WITH AMENDMENTS]` (row 3354). |
| `63d85f9be`, `02a83695d`, `f50b5942e` version bumps (2026.10.210, .211, .220) | Fork side kept | `src-tauri/tauri.conf.json`, `database.svelte.ts` and `version.json` keep `0.1.0` and `up2026.8.250` (`MC-162` 3). No earlier sync met an upstream version change (upstream was `2026.8.250` from the fork point through `61d0eb79a`), so there is no precedent; `appSubVer` and `version.json` then moved to `up2026.10.220` at the maintainer's instruction (`MC-440`, row 3359). |
| `9aae5e631` | Upstream merge commit | No change of its own. |

### Conflicts and how each was resolved

`tauri.conf.json`, `bootstrap.ts`, `plugins.svelte.ts`, `coldstorage.svelte.ts`, `database.svelte.ts`, `version.json`: the fork's side of the whole file. `pluginStorageStore.ts` (modify/delete): stays deleted. `scriptings.ts` merged cleanly.

### Persistence

Nothing changes a persisted shape. MC-175: a `.bin` moves as before in both directions; upstream Lua scripts now see the same table-copy behaviour as upstream.

### Follow-ups

- **Next merge:** use `git log --no-merges f50b5942e..upstream/main`.

## 2026-10-30 — merge of upstream/main `ea61945f9`

Merge commit: `9755ce9f7` ("Merge upstream ea61945f9: plugin sandbox and lifecycle fixes, plugin docs, up2026.10.292"). Parents: `00678a689` (`main`, the CHORE-552 merge) and `ea61945f9`. It was built on the branch `lane-a/upstream-ea61945`, and `main` fast-forwarded `00678a689..9755ce9f7` and was pushed (lane A handoff, 2026-10-30). `git merge-base HEAD ea61945f9` returns `ea61945f9038e0189807d075f55f4e66ab7e98bf` (run 2026-10-30; `git rev-parse 9755ce9f7^2` is the same hash). `git show --stat 9755ce9f7`: 10 files changed, 881 insertions, 33 deletions.

**Upstream range:** `f50b5942e..ea61945f9` (upstream v2026.10.292): 25 commits, 21 non-merge. The four merges (`88b1c3e76`, `26f47fc88` = PR #1536, `cca8aab50` = PR #1686, `eea01c2f1` = PR #1685) carry no change of their own (`git diff-tree --cc` on each returned no lines; `upstream-ea61945\verify.md`). `git log --oneline f50b5942e..ea61945f9` was re-run for this record and lists the 25 hashes used below. **Last upstream commit merged: `ea61945f9`.**

**Why.** The maintainer asked for a triage of the 25 new commits "for merge" (`MC-901`). The triage (`upstream-ea61945\triage.md`, `investigator`) and its `doc-verifier` check (`verify.md`, PASS WITH CORRECTIONS, descriptive fixes only, applied below) classified 13 commits as TAKE (the plugin sandbox and lifecycle fixes and their docs), left the rest skipped, already in the fork or open questions, and put four questions to the maintainer. The answers and the decision to merge into `main` and push are `MC-901`.

**What the merge adds.** V3 plugin lifecycle and bridge fixes: every V3 plugin is unloaded on a plugin reload (the fork skipped every second plugin because `loadV3Plugins` iterated the live array that `unloadV3Plugin` splices); a plugin's replacers are removed when it unloads; `SafeMutationObserver` payloads cross the iframe bridge intact and now expose removed nodes (`getRemovedNodes()`); instance registry entries are released when guest proxies are collected (batched, with monotonic host ids); and a released remote reference passed back as an argument now fails with "Instance not found or released" (before, the raw reference object reached the host function). Plus the matching `plugins.md` and `migrationGuide.md` examples, and the version suffix `up2026.10.292`. Behaviour notes from Gate 1: every enabled plugin is now restarted on each `loadPlugins()` (before, about half stayed running with a stale script; this matches upstream), and the released-reference throw only affects a plugin that passes back a reference it already released (the gate found no working plugin that depends on the old behaviour; MC-175).

**Mechanism.** `git merge -s ours --no-commit upstream/main` (tree = the fork), then the files that carry the taken changes were brought in by a 3-way file merge: `factory.ts`, `v3.svelte.ts`, `plugins.md` and `migrationGuide.md` (`git merge-file` with base `f50b5942e`, the fork as current side and `ea61945f9` as the other; exit 0 for all four, no markers), plus the one `getRemovedNodes()` hunk of `risuai.d.ts` added by hand, the suffix on three lines, and the two new test files. The merge-and-resolve route was not used because Gate 1 ran `git merge-tree --write-tree` in a scratch clone (merge base `f50b5942e`; 14 conflicted paths, 19 files differing from the fork) and found that four skipped changes auto-merge cleanly with no conflict marker, so resolving only the conflict markers would have kept them:

1. `src/ts/process/modules.ts`: `a0598d546` adds `delete module.mcp` in `readModule` and `delete importData.mcp` in `importModuleJson` (the triage had predicted these would not apply by context). They would strip module MCP data on import, against Q2 below.
2. `src/ts/plugins/apiV3/risuai.d.ts`: a clean hunk from `83eb7880b` adds a `setDatabase` plugins note ("only API 3.0 plugins that are new or whose script changed are applied ...") that contradicts the fork's own note (merge by name, prompts, update flow). The `setDatabaseLite` doc change conflicted.
3. `src-tauri/capabilities/migrated.json`: `41ea80377` removes the first `shell:allow-open` cleanly, a silent change to the fork's capability list (whether `shell:default` covers it was not verified).
4. `server/node/server.cjs`, `src/ts/storage/nodeStorage.ts` and `src/lang/{en,ko,zh-Hant}.ts`: about ten clean hunks in `server.cjs` (a second route-wrapper loop beside the fork's `asyncRoute`, `/hub-proxy` header and redirect additions merged into the fork's stricter `hubProxyFunc`, `login` additions, the `set_password` token check, `logSetupLink` calls), one in `nodeStorage.ts`, and non-conflict lang hunks.

The same review also found that the planned "merge, then cherry-pick the 13 commits" would double-apply G1 and G2 (Gate 1 F3), so one mechanism was chosen (condition C2).

### Disposition per upstream commit or group

Hashes are from `git log --oneline f50b5942e..ea61945f9` (re-run for this record) and `upstream-ea61945\triage.md`; the triage's group labels (G1 to G8) are kept. Counts: 8 + 5 taken, 1 already covered, 1 skipped, 3 open commits answered by the maintainer, 3 version bumps = 21 non-merge commits.

| Upstream commit(s) | Disposition | Reason / where |
|---|---|---|
| G1: `67cc80cf4` unload every V3 plugin on reload; `42fe0ee90` remove V3 replacers on unload; `8da6d954e` restore SafeMutationObserver payloads across the bridge; `39dbc3151` expose removed nodes; `0b4eb929b` auto-release instance registry entries when guest proxies are collected; `89efce436` monotonic ids; `bb49b30ca` reject released remote refs passed as arguments; `1309ee299` batch auto-release messages | TAKEN (8 commits) | `9755ce9f7`, files `factory.ts` and `v3.svelte.ts` (`risuai.d.ts` gets only the two-line `getRemovedNodes()` hunk of `39dbc3151`). The fork had the `loadV3Plugins` defect and no replacer unload callback (triage and Gate 1, read in source). Applied by 3-way file merge, diff equal to upstream's hunks (Gate 2 compared `git diff f50b5942e ea61945f9` with `git diff 00678a689 9755ce9f7` by eye for both files). |
| G2: `71983e768`, `3eb463078`, `dd585480d`, `385f6a5db`, `fc9eb42a2` plugin docs (SafeMutationObserver examples) | TAKEN (5 commits) | `9755ce9f7`, `plugins.md` and `src/ts/plugins/migrationGuide.md`; the filtered added/removed lines are byte-identical to upstream's (Gate 2: 51 changed lines). The fork had changed these files too (`plugins.md` +97/-24, `migrationGuide.md` +3/-3 against the merge base, `verify.md`) with no overlap. |
| G3: `83eb7880b` install-via-plugin confirm names the plugin and warns on replace | ALREADY IN FORK; hunks skipped | The fork's `handlePluginInstallViaPlugin` already names `{source}` and `{plugin}` in all 7 locales; a same-name plugin goes to the fork's version-checked update flow (`confirmUpdatePluginViaPlugin` and related; corrected by `verify.md`: it is not simply refused). Upstream's `replacing` branch reads `DBState.db.plugins` in a function the fork rewrote, and the `setDatabase` doc text it adds describes behaviour the fork's update flow does not have. Files touched upstream: `en.ts`, `zh-Hant.ts`, `risuai.d.ts`, `plugins.svelte.ts`. CHORE-64 already covers the `setDatabase` plugin round trip (10-25 record). |
| G7: `4b0aa2f7e` use a nonce in the Drive authentication flow | SKIPPED | Edits `src/ts/drive/drive.ts` (deleted in the fork with Drive removal, CHORE-33) and the `driveAuthInvalid` key in en/ko only. Modify/delete conflict resolved to stay deleted; the key is not added. |
| G5: `a0598d546` trim `mcp` data from modules on import | SKIPPED (Q2: keep the fork's behaviour) | The module's `mcp` is kept on import; a stdio entry runs only after command-specific consent (MC-873, MC-877; MC-175 for upstream modules). Silent auto-merge into `modules.ts` caught and reverted, see Mechanism item 1. |
| G6: `41ea80377` temporarily block stdio MCP | SKIPPED (Q3: keep the fork's stdio) | The fork's consent-gated stdio feature and its spawn allow-list stay as CHORE-552 left them; `migrated.json` resolves to the fork side. Upstream's own message says it is reworking stdio, so a later sync will probably touch the same lines. |
| G4: `f5c563110` Node magic link (five parts) | Items 1 to 3 ALREADY IN FORK; item 4 SKIPPED (Q1); item 5 DEFERRED to CHORE-589 | Items 1 to 3 (route wrapper, `/hub-proxy` hardening, `login` type guard): the fork has `asyncRoute`, the stricter `hubTargetURL`/`hubRequestHeaders`/`hubRedirectTarget`/`hubResponseHeaders` helpers and the guards (`verify.md`). Item 4 (one-time setup token in the server log, required by `/api/set_password`): the maintainer kept first-client-wins (Q1; MC-523, MC-191). Item 5 (500 on a failed password-file write) was left out so that `server.cjs` stays byte-identical to the fork, which proves no Node-auth change came in; the gap it points at is real and ticketed as CHORE-589. The new `nodeSetupLinkRequired` key is not added (it would also need all 7 locales). |
| G8: `da89a0dcb`, `f6bf8d82e`, `ea61945f9` version bumps (2026.10.220 to .290, .291, .292) | Fork side kept; suffix moved (Q4) | `appVer` and `tauri.conf.json` stay `0.1.0` (MC-162 3). `appSubVer` in `database.svelte.ts`, `version.json` (`0.1.0-up2026.10.292`) and README line 33 move to `up2026.10.292`. Q4 settles the open point of MC-440: the suffix moves on every sync, so the next merge moves it again. `git grep up2026.10.220` outside `Agents/` returns nothing (Gate 2 on `9755ce9f7`). The `tauri.conf.json` upstream side carries `productName "RisuAI"`, `identifier "co.aiclient.risu"` and the new version; none of it landed (app ID and key are fixed). |
| Upstream merge commits `88b1c3e76`, `26f47fc88`, `cca8aab50`, `eea01c2f1` | Upstream merge commits | No change of their own beyond the commits above. |

Triage corrections applied (from `verify.md`): the lang changes are en 4 keys (`confirmInstallPluginViaPlugin`, `confirmReplacePluginViaPlugin`, `driveAuthInvalid`, `nodeSetupLinkRequired`), ko 2 and zh-Hant 2, and upstream touches no cn, de, es or vi file. The fork line numbers in the triage's G1 section were stale (the conclusions did not change). The fork's `RELEASE_INSTANCE` and `beginChokePoint('pluginBridge')` hunks are 19 lines apart in `factory.ts` and merged without a conflict.

### Conflicts and how each was resolved

Because the commit was made with `-s ours`, it contains no conflict resolution as such; the list below is the Gate 1 simulation (`g1\mergetree.txt`) with the condition C1 rule that every skipped file ends as the fork's. The fork's side of the whole file: `server/node/server.cjs`, `src/ts/storage/nodeStorage.ts`, `src/ts/process/mcp/mcp.ts`, `src/ts/process/modules.ts`, `src/ts/characterCards.ts`, `src/ts/plugins/plugins.svelte.ts`, `src-tauri/capabilities/migrated.json`, `src-tauri/tauri.conf.json`, `src/lang/en.ts`, `src/lang/ko.ts`, `src/lang/zh-Hant.ts`, `src/ts/storage/database.svelte.ts` (then only `appSubVer = 'up2026.10.292'`) and `version.json` (then `0.1.0-up2026.10.292`). `src/ts/drive/drive.ts` stays deleted. `risuai.d.ts` is the fork's with only the two-line `getRemovedNodes()` hunk. `README.md` was not in the upstream range; line 33 was edited by hand for the suffix (MC-441). Mechanical proof, run by the coder and again by Gate 2 on `9755ce9f7`: `git diff 00678a689 9755ce9f7 -- src/lang server src-tauri src/ts/process src/ts/storage/nodeStorage.ts src/ts/characterCards.ts src/ts/plugins/plugins.svelte.ts` is empty, and `git diff --stat 00678a689 9755ce9f7` lists exactly the 10 files named above.

### Persistence

Nothing changes a persisted shape. No `.bin`, risuSave, bootstrap, backup, cold-storage or plugin-storage file is in the upstream range or in the merge diff (triage; Gate 2 diff). MC-175: upstream V3 plugins keep working; the only behaviour change a plugin can see is the released-reference error described above.

### Fork additions

Two test files, in the merge commit: `src/ts/plugins/apiV3/factory.bridge.test.ts` (11 tests, drives the real `SandboxHost` with synthetic `MessageEvent`s and evaluates the real guest script read from `iframe.srcdoc` against a fake `FinalizationRegistry` and a manual microtask queue) and `src/ts/plugins/apiV3/v3.lifecycle.svelte.test.ts` (6 tests). Gate 1 asked for R1 to R8 as regression reproducers and G-a to G-d as compatibility guards: R1 plugin reload unloads both plugins, R2 replacer removed on unload, R3 distinct ids with a constant `Math.random`, R4 batched `ids[]` release, R5 released reference throws and the chokepoint stays balanced, R6 removed nodes reach the guest (host and end to end), R7 callback arguments deserialize in the guest, R8 collected proxies release in one batched message. G-d is the existing `v3DeclarationDocs.test.ts`. Red on base: with `factory.ts` and `v3.svelte.ts` replaced by their `00678a689` versions in a scratch copy, 11 of the 17 new tests fail and 6 pass (the labelled guards; the coder's and Gate 2's runs agree). Condition M1 (a `readModule` test that `mcp` survives) was dropped because `modules.ts` is byte-identical to the fork and the empty-diff check above is its substitute.

### Review

Gate 1: `adversarial-reviewer` `[ACCEPT WITH CONDITIONS]` (`upstream-ea61945\g1\gate1-r1.md`; conditions C1 to C7: whole-file rule, one mechanism, the C3 diff check, the suffix, the tests, these records, and Gate 2 by `adversarial-reviewer` because no hunk touches persistence, save format, reactive database or asset caching). Findings: F1 to F3 substantive (plan: the silent inclusions and the double application, all fixed by the mechanism), F4 editorial triage statements (corrected above), F5 the `set_password` ordering (CHORE-589), F6 the late registration after unload (CHORE-590). Gate 2: `adversarial-reviewer` `[APPROVE]` in one round (`g2\gate2-r1.md`). It reran C3, confirmed the merge base and the suffix, ran R1 to R8 red on the base, and mutated the merged files one at a time: of 12 mutants, 10 were killed (dropping the registry registration, the replacer unload callback, the monotonic ids, the `serialize(arg)` call, the "Instance not found" throw, the `ids` loop, `deserializeResult`, the removed-nodes wiring, the held value and the microtask guard) and 2 survive: `WeakMap` replaced by `Map`, and dropping the `void proxy` pin. Both are garbage-collection lifetime properties that a fake `FinalizationRegistry` cannot observe; they are an editorial limitation, not a merge defect, and are folded into CHORE-590. The coder's own mutant (`[...v3PluginInstances]` back to the live array) failed R1, its companion and R2. An editor-reported TypeScript error in `v3.lifecycle.svelte.test.ts` did not reproduce (`pnpm check` 0 errors; the editor snapshot was stale; TODO(evidence): the editor's live diagnostics were not readable).

### Checks

Targeted, at `9755ce9f7` (Gate 2): `pnpm vitest run src/ts/plugins` 36 files, 652 tests passed; the two new files 17 passed; `pnpm check` 0 errors, 0 warnings; `tsc --noEmit` showed 10 errors in unrelated files and none in the new ones. Trial on the final snapshot (`%TEMP%\risu-b715\trial-up-wt` at `9755ce9f7`, lane A handoff 2026-10-30): 1204 test files, 27,685 passed, 0 failed; `pnpm check` 0/0; `trial-up-full\full.exit.txt`: `test1 exit 0`, `check exit 0`, `build exit 0`, `dist exit 0`; `full.test1.txt`: Test Files 1204 passed | 2 skipped (1206), Tests 27685 passed | 25 skipped (27710); `full.check.txt`: svelte-check found 0 errors and 0 warnings; `install.exit.txt`: install exit 0. Limits: nothing ran against a real iframe or browser (bridge tests use mocked windows in jsdom or happy-dom); `FinalizationRegistry` timing under the Android WebView was not exercised (Gate 1 notes the project's Note 9 WebView is 155 and the registry is already used elsewhere in the app); the garbage-collection pair is covered by a fake registry only.

### Follow-ups

- **CHORE-589** (open): Node `/api/set_password` assigns the in-memory password before `writeFileSync`. A failed write leaves memory set and the file empty, a retry answers 400 "already set", and a restart loses the password. Fix: write first, assign after, answer 500; add a `nodeAuth` route test; security reviewer. Source: Gate 1 F5 (and upstream `f5c563110` item 5).
- **CHORE-590** (open, optional hardening): `addRisuReplacer` and `addRisuChatListener` await a permission prompt and register the unload callback afterwards, so an unload while the prompt is open leaves a replacer pointing at a terminated iframe. No reproducer (Gate 1 F6; upstream has the same code). Also carries the Gate 2 editorial: the `WeakMap` and `void proxy` hunks have no pinning test.
- **Decisions:** `MC-901` (Q1 to Q4 and the merge confirmation). Ledger rows 4629 to 4631 (triage and verification; Gate 1, implementation and Gate 2; trial and merge `9755ce9f7`).
- **Next merge:** use `git log --no-merges ea61945f9..upstream/main`. Move the version suffix again (Q4) in `appSubVer`, `version.json` and README line 33.

## 2026-11-04 and 2026-11-05 — merges of upstream/main `cb7f122d4` and `39f1ac147`

Merge commits: `84315bfdf` ("Merge upstream cb7f122d4: keep the fork's tree, record upstream as merged, version suffix up2026.10.294"; parents `065a9c5c2` and `cb7f122d4`; pushed 2026-11-04) and `31523ffa8` ("Merge upstream 39f1ac147: keep the fork's tree, record upstream as merged"; parents `b66f41a99` and `39f1ac147`; pushed 2026-11-05). Both are `git merge -s ours`: the tree is the fork's, and the merge only records upstream as merged. After `31523ffa8`, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `ea61945f9..cb7f122d4`: 31 commits (`MC-1076`, triage `b40\up-triage` and `b40\up-verify`), then `cb7f122d4..39f1ac147`: 3 docs-only commits (`7550a60bf`, `6982d982e`, `39f1ac147`).

**Why.** The maintainer's words, 2026-11-04: "when we commit, can we make it git merge so we can track the upstream changes easier?" (`MC-1079`), and again on 2026-11-05 for the three docs commits (`MC-1081`). The trial of a content merge (23 conflicted files) was not used; the taken changes were ported by hand and the merge records the rest.

### Disposition

| Upstream change | Disposition | Where |
|---|---|---|
| Tauri streamed fetch (600 s idle limit and related) | TAKEN by hand (adapted to the fork's transport) | `aa1c1781c`, `MC-1078` |
| Plugin `dbWrite` permission | TAKEN by hand (one reconfirm table, fork additions) | `98e162f57`, `MC-1077` |
| `isHex`, alert z-index, shell-open removal, module low-level-access prompt, Cloudflare and CI items, version bumps | SKIPPED (the fork already has the fix or the maintainer's triage default; per-item origin UNKNOWN) | `MC-1076` |
| pnpm 11 (skipped in the triage) | LATER TAKEN by hand with the fork's own settings and the dependency ranges | `a5508eac0` and `dfcc3515c`, `MC-1080` |
| Python backend removal | NOT TAKEN ("keep it for now") | `MC-1076` |
| Security items | Per-item outcome UNKNOWN | `MC-1076` |
| Docs: missing `await` in the V3 plugin API examples (3 commits) | TAKEN by hand; the diff stat equals upstream's final commit (+70/−70 on `plugins.md` and `migrationGuide.md`) | `b66f41a99`, `MC-1081` |
| Version | Suffix moved to `up2026.10.294` (from the merge commit message) | `84315bfdf` |

### Follow-ups

- **Next merge:** use `git log --no-merges 39f1ac147..upstream/main`. Skipped upstream changes cannot be re-merged by `git merge`; port them by hand and give the port commit a message that names the upstream hashes.
- Move the version suffix again in `appSubVer`, `version.json` and README, as for the earlier merges.
- The pnpm 11 and dependency decisions that came from this range are in `MC-1080`.

## 2026-11-10 — merge of upstream/main `4d87a70ff`

Merge commit: the commit that adds this entry. Parents: `8a308a651` and `4d87a70ff`. Unlike the 2026-11-04/05 merges this is a content merge (`git merge upstream/main`, merge base `8e1fee403`), resolved by hand: 10 conflicted paths, 2 auto-merged. After it, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `8e1fee403..4d87a70ff`: 5 commits, all by kwaroran, 2026-11-09. **Last upstream commit merged: `4d87a70ff`.**

**Why.** The maintainer, 2026-11-10: "there were 5 additional commits from upstream. see if we can adopt them followed by git merge to track upstream." The digest-bearer removal was the maintainer's "Adopt the removal" the same day (both in the 2026-11-10 decisions log; MC IDs assigned in records batch 65). Procedure per `MC-224`, `MC-1079`/`MC-1081` (real git merge) and `MC-440` (version suffix).

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `8a50627b1` fix: escapes (4 hunks) | ALREADY-IN | Empty-password guard: the fork's `isAuthorizedRequest` already refused a blank password (and `4a1ff45c6` removes that function). Trigger display escaping: the fork's `src/ts/triggerEffectDisplay.ts` already escapes every hole, escapes the `type` fallback and uses `safeIndent`; the component conflict resolves to the fork side. `applyMarkdownToNode` and `translateHTML` already create elements from the owner document (comment-only conflict, fork comment kept). Existing pins: `triggerEffectDisplay.test.ts`, `applyMarkdownOwnerDocument.test.ts`, `translateHtmlOwnerDocument.test.ts`. |
| `4a1ff45c6` fix: allow jwts in node | TAKEN-ADAPTED (maintainer: "Adopt the removal"; closes the `MC-884` item 8 stage-7 revisit) | The raw password digest is no longer accepted as `risu-auth` on `/proxy`, `/proxy2`, `/proxy-stream-jobs` (POST, DELETE), `/api/env-secret` or the stream WebSocket; only a valid JWT (or the per-job ticket) is. `isAuthorizedRequest`, `isAuthorizedProxyRequest` and `checkProxyAuth` are removed; every caller uses `checkAuth` / `isAuthorizedJwtHeader`, on the fork's `authBeforeBody`/`asyncRoute` routes and ticket branch. Tests: `nodeAuthFailClosed.test.ts` (digest refused per route, including GET `/proxy`, GET `/proxy2`, POST `/proxy` and POST `/proxy-stream-jobs`) and `nodeBodyBeforeAuth.test.ts` (S3-G6). No fork client sent the digest. |
| `2229a7f4d` fix: use isTrustedHubOrigin | TAKEN-ADAPTED (`rel` hook only); origin hunks ALREADY-IN by absence; helper SKIPPED | The `message` handlers it hardened (AlertComp login, UserSettings account, `sionyw.ts` OAuth) left the fork with RisuAccount (`87b974e5c`); `src/ts/sionyw.ts` stays deleted and `isTrustedHubOrigin` is not added (no callers). The `rel` hook in `parser.svelte.ts` is taken: an author-supplied `rel` on a sanitized anchor becomes `noopener noreferrer`. New test `anchorRelSanitize.test.ts`. |
| `afb5918bb` refactor url that is allowed | TAKEN | The plugin `risuFetch`/`nativeFetch` host blocklist compares the parsed hostname (exact or subdomain, trailing dots stripped) instead of a substring: encoded, dotted and newline forms of `risuai.xyz`/`risuai.net`/`sionyw.com` are blocked, and URLs that only mention them are not. Auto-merged, equal to upstream's hunks. Tests added to `v3.untrustedFetch.test.ts`. |
| `4d87a70ff` bump version to 2026.10.295 | TAKEN-ADAPTED | `MC-440`: `appVer` and `tauri.conf.json` stay `0.1.0` (with the fork's product name and identifier); `appSubVer` is `up2026.10.295` and `version.json` is `0.1.0-up2026.10.295`. |

### Conflicts and how each was resolved

`server.cjs`: see the `4a1ff45c6` row; two unmarked `authBeforeBody(checkProxyAuth)` lines also changed. TriggerV2List, AlertComp, UserSettings, characterCards, translator: fork side. `tauri.conf.json`, `database.svelte.ts`, `version.json`: fork side with the new suffix. `sionyw.ts`: stays deleted. Mechanical checks on the staged merge: no conflict markers, no unmerged paths, `node --check server/node/server.cjs` passes, 10 files differ from `8a308a651`.

### Persistence

No persisted shape, `.bin`, save or plugin data changes (`MC-175`). Behaviour changes: a Node-hosted client or script that sent the stored digest as `risu-auth` now gets 400/401 (none known); a plugin URL that only mentions a blocked host is no longer blocked.

### Follow-ups

- **Next merge:** `git log --no-merges 4d87a70ff..upstream/main`; move the suffix in `appSubVer` and `version.json` only (README no longer carries it).
- `RealmFrame.svelte` `pmfunc` had no origin check (fork and upstream alike): filed and fixed separately as CHORE-707.
- Optional: refresh `docs/wiki/Changes-from-upstream.md` (its upstream version lines are stale).

## 2026-11-19 — merge of upstream/main `7ee467abc`

Merge commit: the commit that adds this entry. Parents: `40258ebf2` (fork `main` after PR #137) and `7ee467abc`. Like the 2026-11-04/05 merges this is `git merge -s ours`: the tree is the fork's (`git diff --cached HEAD` was empty before this entry was added), and the merge only records upstream as merged. The adopted changes were ported by hand first in PR #137. After this merge, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `4d87a70ff..7ee467abc`: 21 commits, 8 non-merge and 13 merges. Several merges are upstream's PR merges whose first-parent diff equals a triaged commit: `7ee467abc` (#1626) = `66ab5e5f5`, `23480484e` (#1669) = `fc3dcfeab`, `459e1192b` (#1674) = `d897bec3a`, `61398d48a` (#1611) = `9067f47a6`, `7be37f64f` (#1658) = `603469c44`, `a438c0974` (#1471) = `46311cc28` + `43e084756`, `041f21303` (#1589) = `a97723687`. Upstream did not bump its version, so the suffix stays `up2026.10.295` (`MC-440`). **Last upstream commit merged: `7ee467abc`.**

**Why.** The maintainer chose the dispositions on 2026-11-19 after the triage and an independent verification: adopt three (`MC-2340`), port first and then a separate `-s ours` merge (`MC-2341`), upstream's top-level en key names (`MC-2342`), and skip the setFullChat role normalization (`MC-2343`). A content merge was not used: it would have silently added `src/ts/storage/autoStorage.test.ts` (it tests the deleted `checkAccountSync`), auto-merged upstream's ko help rewording past the translator (`MC-058`), and placed the edit-listener gate inside the fork's Python branch instead of the Lua one.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `d897bec3a` feat: optional default value in scripting alertInput | TAKEN | `03e899946`: `alertInput(id, value, defaultValue?)` forwards the default to the prompt; no cancel option for scripts. Tests T7/T7b in `scriptings.accessIds.test.ts`. |
| `66ab5e5f5` perf: cache Lua edit callback presence | TAKEN-ADAPTED (Lua only) | `0a1c25998`: each Lua engine records the edit events its code subscribed to through `listenEdit`; an edit run for any other event returns the input unchanged, with no Lua call or JSON round trip. Adapted to the per-mode, per-code engine cache (new code gets an empty set); the skip stays inside the try, so the access id is still revoked (CHORE-157). Tests in `scriptings.test.ts`. |
| `fc3dcfeab` feat: textarea with JSON upload for ComfyUI workflow | TAKEN-ADAPTED | `15755235f`: the non-legacy ComfyUI block gets a text area and a `.json` upload; invalid JSON alerts and keeps the workflow. Fork additions: aria-label/title (the existing `import` string) and a `warnOnReject` wrapper. Upstream's top-level en keys `comfyWorkflow`/`comfyWorkflowInvalidJson` (`MC-2342`); the legacy block is unchanged. Locales by the translator in `6f1511994` (ko help keeps "Risu", not "Risuai"). Test `OtherBotSettings.comfyWorkflow.svelte.test.ts`. |
| `603469c44` fix(anthropic): multi-byte characters across stream chunks | ALREADY IN FORK | `52987bd95` (one `TextDecoder` per stream with `{stream: true}`, also for Gemini, fresh decoder on the overload retry; `streamMultibyte.test.ts`). |
| `9067f47a6` fix: preserve message metadata in Lua setFullChat | ALREADY IN FORK; role normalization SKIPPED (`MC-2343`) | `52987bd95` and `f8f5007f1` (chatId exposure and chatId-first matching; pinned by `scriptingsSetFullChat.test.ts`). Upstream's normalization of any non-`user` role to `char` and missing data to `''` is not taken; it only matters for malformed script input. |
| `a97723687` perf: defer account sync database snapshot | NOT APPLICABLE | Changes `checkAccountSync`, which the fork deleted with RisuAccount (`87b974e5c`, CHORE-33). Its new `src/ts/storage/autoStorage.test.ts` is not taken. |
| `43e084756` fix: skip IndexedDB backup scan for OPFS storage | NOT APPLICABLE | Changes `getDbBackups`, which store2 and the byte store replaced; the fork lists backups through the active backend's store contract. |
| `46311cc28` perf: avoid full key scan when pruning DB backups | NOT APPLICABLE | Same deleted `getDbBackups`; the fork's listing is already prefix-bounded and it never writes or prunes numbered backups. |

### Persistence

No persisted shape, `.bin`, save or plugin data changes (`MC-175`). Lua written for upstream that passes an `alertInput` default or relies on the edit-listener gate behaves the same in the fork.

### Follow-ups

- **Next merge:** `git log --no-merges 7ee467abc..upstream/main`; move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-11-21 — merge of upstream/main `6db4b681f`

Merge commit: the commit that adds this entry. Parents: `3b7c85267` (fork `main` after PR #457, merged as `7070dff61`) and `6db4b681f`. Like the 2026-11-19 merge this is `git merge -s ours`: the tree is the fork's (`git diff --cached HEAD` was empty before this entry was added), and the merge only records upstream as merged. The adopted changes were ported by hand first in PR #457. After this merge, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `7ee467abc..6db4b681f`: 10 commits, 4 non-merge and 6 merges. Four merges are upstream's PR merges whose first-parent diff equals a triaged commit: `6db4b681f` (#1751) = `1baf4b2b9`, `9af898758` (#1643) = `524111403`, `b5bbc5647` (#1656) = `918d63543`, `e8a530dd6` (#1648) = `bd02ca878`. The other two, `6d8d8d16d` (into `918d63543`'s branch) and `feda0686f` (into `bd02ca878`'s branch), merge upstream `main` at `7be37f64f` into those feature branches and add no change of their own. Upstream did not bump its version, so the suffix stays `up2026.10.295` (`MC-440`). **Last upstream commit merged: `6db4b681f`.**

**Why.** The maintainer chose the dispositions on 2026-11-21 after the triage and an independent verifier per commit (`MC-2975`), and the port-then-`-s ours` flow again (`MC-2976`, precedent `MC-2341`). A content merge was not used: it would have brought in upstream's timer-based `streamed_fetch` coalescing, which does not fit the fork's wake-driven pump (`MC-1451`).

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `1baf4b2b9` fix: skip onnxruntime-node install script (ORT GitHub 404) | TAKEN | `cbdc0e548` (PR #457, merged as `7070dff61`): `pnpm-workspace.yaml` allowBuilds `onnxruntime-node: false`. The fork had already set `ONNXRUNTIME_NODE_INSTALL_CUDA=skip` in 4 workflows and the Dockerfile (`c8a257eba`, `MC-2279`); those lines stay. The allowBuilds setting also covers `server.sh`, which runs a plain `pnpm install`. |
| `918d63543` feat: Add NAI 5 medium effort model | TAKEN | `cbdc0e548` (PR #457, merged as `7070dff61`): NAI settings add `nai-diffusion-5-full-medium` and drop the `nai-diffusion-2` dropdown option. A saved `nai-diffusion-2` value stays readable. No locale keys (raw model id). |
| `bd02ca878` feat: Allow setting inlay name in Lua | TAKEN | `cbdc0e548` (PR #457, merged as `7070dff61`): Lua `generateImage` passes a non-empty string `options.name` to `writeInlayImage`. No length cap, as upstream. The fork's access-id gate, member gate, orientation check and runner resolution are kept. Tests in `triggerOriginWrites.svelte.test.ts`. |
| `524111403` fix(tauri): coalesce streamed_fetch chunks per tick | NOT TAKEN → #455 | The fork's pump (`61abe7e57`, `MC-1451`) is wake-driven and leaves no backlog in `nativeFetchData`; the backlog builds in the request-module wrapper streams and the consumer loop instead. Upstream's 10 ms timer does not fit hidden-page delivery. Separate Tier 2 ticket #455, which needs a Note 9 measurement. |

### Persistence

No persisted shape, `.bin`, save or plugin data changes (`MC-175`). Lua written for upstream that passes `generateImage` an `options.name` behaves the same in the fork.

### Follow-ups

- #455: streamed chunk coalescing (from upstream #1643).
- **Next merge:** `git log --no-merges 6db4b681f..upstream/main`; move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-11-23 — merge of upstream/main `996a5535f`

Merge commit: the commit that adds this entry. Parents: `177dfc9cf` (fork `main` after PR #695) and `996a5535f`. Like the 2026-11-21 merge this is `git merge -s ours`. The tree is the fork's: `git diff --cached HEAD` was empty before this entry was added. The merge only records upstream as merged. The adopted change was ported by hand first in PR #695. After this merge, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `6db4b681f..996a5535f`, 2 commits: 1 non-merge and 1 merge. `996a5535f` (#1752) is upstream's PR merge, and its first-parent diff equals `1d5231b4b`. Upstream did not bump its version, so the suffix stays `up2026.10.295` (`MC-440`). **Last upstream commit merged: `996a5535f`.**

**Why.** On 2026-11-23 the maintainer chose to port the commit through a ticket (#694) and then record it with this merge commit. This is the same port-then-`-s ours` flow as before (`MC-2976`, precedent `MC-2341`). A content merge would have conflicted in `v3.svelte.ts`, `plugins.md` and `inlays.test.ts`, and would have brought in upstream's `'periodically'` permission re-ask, which the fork does not have.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `1d5231b4b` feat: createInlay for V3 plugins, behind the inlay permission | TAKEN | #694, PR #695, merged as `177dfc9cf`. It adds `createInlayFromData` and `writeInlayImageFromSrc` in `inlays.ts`, and `risuai.createInlay` in `v3.svelte.ts` with its type in `risuai.d.ts` and docs in `plugins.md`. Maintainer ruling 2026-11-23: the call uses the fork's grant-once `getPermission('inlay')`, like `readInlay`, not upstream's `'periodically'` re-ask. The five tests are rewritten for the fork's memory byte store. |

### Persistence

No persisted shape, `.bin`, save or plugin data changes (`MC-175`). Inlays created this way use the existing inlay store. A V3 plugin written for upstream that calls `createInlay` works in the fork, though the fork asks for the inlay permission only once.

### Follow-ups

- None.
- **Next merge:** `git log --no-merges 996a5535f..upstream/main`. Move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-11-25 — merge of upstream/main `979bb8d27`

Merge commit: the commit that adds this entry. Parents: `92e9d22a0` (fork branch after porting upstream #1721 and #1738) and `979bb8d27`. Like the 2026-11-21 and 2026-11-23 merges this is `git merge -s ours`: the tree is the fork's (`git diff --cached HEAD` was empty before this entry was added), and the merge records upstream as merged. After this merge, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `996a5535f..979bb8d27`, 15 commits: 11 non-merge and 4 PR merges (`979bb8d27` = #1721, `1a0658f0f` = #1724, `65a5fa78d` = #1738, `4118da155` = #1754). Upstream did not bump its version, so the suffix stays `up2026.10.295` (`MC-440`). Toggle grammar check (#467): `upstream/main:src/ts/util.ts` `parseToggleSyntax` still uses `const [key, value, type, option] = line.split('=')`. **Last upstream commit merged: `979bb8d27`.**

**Why.** On 2026-11-25 the maintainer asked to triage the 15 new upstream commits, port the applicable features on a separate worktree/branch, and follow with a `-s ours` merge to track upstream. Maintainer confirmed scope for #1738 (port `RealmHubIcon` perf + shared initial list, keep fork's spinner/5-state UI in `RealmMain`) and #1754 (skip Aurora theme and `hideRelatedLinks`, which conflict with UI-S and Theme Packs).

### Disposition

| Upstream commit(s) | Disposition | Reason / where |
|---|---|---|
| `b89cbbad1` (#1721, merged as `979bb8d27`) fix: stop combine translation from doubling line breaks | TAKEN | `9017361cb`: `getNodetextToSentence` in `src/ts/util.ts` strips the single leading `\n` emitted by markdown-it after `<br>`. Added jsdom regression reproducers and guards in `src/ts/util.nodeTextToSentence.test.ts` (3 reproducers failed on pre-fix base, 5/5 pass after). |
| `8a9cf7d7b` fix: stop charx import from hanging on the module's low level access confirm | ALREADY COVERED | In the fork, `readModule` (`src/ts/process/modules.ts`) uses an opt-in `opts.beforeAssets` callback and never prompts directly; `characterCards.ts` calls `readModule` without `beforeAssets` on the charx path, so it already skips the module confirm and asks once from the card. |
| `1f9367cae` (#1724, merged as `1a0658f0f`) fix: retry Google Drive requests and explain expired logins | NOT APPLICABLE | Touches only `src/ts/drive/drive.ts`, `drive.test.ts`, and Drive-specific locale keys. Google Drive was removed in CHORE-33. |
| `63f289db3`, `290af9fc2`, `91addc82b` (#1738, merged as `65a5fa78d`) perf: fixed-size Realm preview with skeleton loading | TAKEN-ADAPTED (partial) | `92e9d22a0`: UI-S Home already had a fixed-height `RealmPanel` and monotonic `hubGeneration` guards. Ported: `loading="lazy" decoding="async"` on `RealmHubIcon.svelte` and `RealmPreviewRow.svelte`, `$derived.by` memoization of `parseMultilangString(chara.desc)` in `RealmHubIcon.svelte`, and shared initial Realm list (`getInitialList()` with 5-minute TTL, untracked `blockedRealmCreators` invalidation, and non-caching of failed/empty loads) passed from `MainMenu.svelte` to `RealmMain.svelte`. Kept the fork's 5-state spinner UI, consent gating, and generation guard in `RealmMain.svelte`. |
| `85678918f`, `9420bbb97`, `844325278`, `930c63fcd`, `bfde64e49` (#1754, merged as `4118da155`) feat: add the Aurora theme | SKIPPED | Maintainer decision (2026-11-25): Aurora layout theme and `hideRelatedLinks` target upstream's classic DOM and conflict with the fork's UI-S and Theme Packs. |

### Persistence

No persisted shape, `.bin`, save or plugin data changes (`MC-175`).

### Review & Checks

- Independent Gate 2 review: `[APPROVE]` (no `blocks-merge` or `fix-in-this-PR` findings).
- Targeted tests: `pnpm vitest run src/lib/UI/MainMenu.hubStates.svelte.test.ts src/lib/UI/Realm/realmPreview.svelte.test.ts src/lib/UI/Realm/RealmMain.hubStates.svelte.test.ts src/ts/util.nodeTextToSentence.test.ts` — 4/4 files, 42/42 tests passed (plus 26/27 earlier Realm/MainMenu files before the `untrack` fix).
- `pnpm check` (`NODE_OPTIONS=--max-old-space-size=8192`): 0 errors (0 warnings in touched files).

### Follow-ups

- None.
- **Next merge:** `git log --no-merges 979bb8d27..upstream/main`. Move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-11-27 — merge of upstream/main `e81b12038`

Merge commit: the commit that records upstream as merged, last on this branch. Parents: the port commits' head and `e81b12038`. Like the earlier merges it is `git merge -s ours`: its tree equals the tree of the commit before it. After this merge, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `979bb8d27..e81b12038`: 14 commits, 3 non-merge (`b980582e6`, `2501f8647`, `053f6243f`) and 11 merges. `e81b12038` is upstream's PR merge of #1259 "Record inlay creation timestamp". The other 10 merge upstream `main` into that feature branch and add no change of their own. The net diff `git diff 979bb8d27 upstream/main` touches four files only: `inlays.ts`, `inlays.test.ts`, `PlaygroundInlayExplorer.svelte`, `risuai.d.ts`. None of the three hashes was on `main` (`git log --grep` on the first 8 characters found nothing). Upstream did not bump its version (`package.json` is unchanged in the range), so the suffix stays; `parseToggleSyntax` is unchanged (`const [key, value, type, option] = line.split('=')`, #467 check). **Last upstream commit merged: `e81b12038`.**

**Why.** The ticket asked for the port-then-`-s ours` flow (`MC-2976`, precedent `MC-2341`).

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `b980582e6` feat: Record inlay creation timestamp, `053f6243f` (`created` in `saveInlayedSignature`, plugin type) | TAKEN-ADAPTED | Ported by hand: the fork's writers are in `inlays.ts` over `inlayStore.ts`, not upstream's direct `setItem` calls. `created: Date.now()` is recorded in `postInlayAsset` (audio, video), `writeInlayImage` (so `createInlay` and every V3 and Lua image path), `saveInlayedSignature` and, fork-only, the Gemini audio write in `google.ts`. `InlayAsset.created?` and `InlayAssetForPlugin.created?` added. Copies and `.bin`/`.rtb` restores keep the stored value. |
| `2501f8647` feat: Display inlay creation datetime in the explorer, `053f6243f` (default locale) | TAKEN-ADAPTED | Explorer shows `new Date(created).toLocaleString()` and moves size onto the type chip. The fork's "(unknown date)" is the localized key `playground.inlayUnknownDate` (all 7 locales) where upstream hardcodes English. The fork's localized Delete label is kept. |
| `e81b12038` and the 10 branch merges | NO CHANGE OF THEIR OWN | The PR merge's first-parent diff is the three commits above. |

### Persistence

`created` is an optional additive field of the inlay record's `fields` map, so there is no migration and no format step (`MC-175`, `MC-774`). `.bin` export and import (`inlayBackupExport`, `inlayBackupCodec`, `inlayBackupImport`), `.rtb` (`rtb/inlayEntries`, `rtbRestoreCopy`) and the sweep copy `fields` verbatim. Guards: `inlayStore2RoundTrip` (one seeded inlay with `created`, one without, through Settings and start-up import), `inlayEntries` (`.rtb` meta with and without it) and `inlays.test.ts` (an inlay without it reads back unchanged). An upstream `.bin` inlay with `created` reaches the same `fields` path, and one without it reads as "(unknown date)".

### Follow-ups

- None.
- **Next merge:** `git log --no-merges e81b12038..upstream/main`. Move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-11-30 — merge of upstream/main `edcd687e2`

Merge commit: the commit that records upstream as merged, last on this branch. Parents: the port commits' head and `edcd687e2`. Like the earlier merges it is `git merge -s ours`: its tree equals the tree of the commit before it. After this merge, `git rev-list --count HEAD..upstream/main` is 0.

**Upstream range:** `e81b12038..edcd687e2`. `edcd687e2` is upstream's PR merge of #1504 "feat(nai): support v4/v4.5 per-character prompts via Lua module API". Its first parent is `e81b12038`, so the net diff `git diff e81b12038 edcd687e2` is the PR alone: four files (`naiCharacterPrompts.ts` and its test, new; `scriptings.ts`; `stableDiff.ts`), 241 insertions, 21 deletions. `git cherry origin/main edcd687e2 e81b12038` marks exactly three commits `+`: `78a1de0d2` (feat), `9a8561e4f` (fix: contain option errors and align with reference clients) and `664ed7b06` (fix: read Lua characters tables as lists). `git log --no-merges e81b12038..upstream/main` lists about 4,900 commits because the PR branch carries older history unreachable from `e81b12038`; it is not a count of new work. None of the three hashes was on `main` (`git log --grep` on the first 8 characters found nothing). Upstream did not bump its version.

**Why.** The maintainer asked for the port-then-`-s ours` flow again (precedent `MC-2976`, `MC-2341`).

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `78a1de0d2` feat: NAI v4/v4.5 per-character prompts via Lua (`naiCharacterPrompts.ts`, `stableDiff.ts`, `scriptings.ts`) | TAKEN-ADAPTED | `generateImage(..., {characters = ...})` reaches the NovelAI request as `characterPrompts`, `v4_prompt.caption.char_captions` and `use_coords`. The fork's `stableDiff.ts` and `scriptings.ts` carry its own credential resolution and the `ScriptingEngineState.char ?? char` runner, so the two conflicting import blocks and the `generateImage` body were merged by hand. |
| `9a8561e4f` fix: contain option errors, align with reference clients | TAKEN, EXCEPT ONE HUNK | The option validation (`isNAICharacterList`, `Error: Image characters must be a list with no gaps or named keys`) is taken. NOT taken: upstream's `try/catch` around `generateAIImage` and `writeInlayImage` that turns every failure into the string `Error: Image generation failed`. The fork's `scriptings.test.ts` pins that a refused reference (a blocked file path or secret reference) ends the Lua run without an alert and writes no inlay (2 tests fail with the catch in place). Cause: upstream swallows the refusal. Smallest correction: keep the fork's uncaught path. |
| `664ed7b06` fix: read Lua characters tables as lists | TAKEN | Part of `naiCharacterPrompts.ts` and its test. |
| `edcd687e2` | NO CHANGE OF ITS OWN | The PR merge's first-parent diff is the three commits above. |

### Persistence

No stored format changes: `characters` is a per-call Lua option and is never saved. Request shape only (NovelAI v4/v4.5 image endpoint); no `.bin`, `.rtb` or migration impact (`MC-175`).

### Evidence

`naiCharacterPrompts.test.ts`, `stableDiff.test.ts` and the `scriptings*` tests: 67 pass; `svelte-check` 0 errors. A live NovelAI request is not run (no probes of external services); the request body is covered by the ported unit tests only.

### Follow-ups

- None.
- **Next merge:** `git log --first-parent e81b12038..upstream/main` (first-parent, not the full range). Move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-12-04 — merge of upstream/main `7b2e80bdf`

Merge commit: the commit that records upstream as merged, last on this branch. Parents: the record commit and `7b2e80bdf`. It is `git merge -s ours` (precedent `MC-2976`, `MC-2341`): its tree equals the tree of the commit before it. After this merge, `git rev-list --count HEAD..upstream/main` is 0. No port commits: nothing in the range needed one.

**Upstream range:** `edcd687e2..7b2e80bdf`: 13 commits by `git log`, of which 6 were already on `main` through the 2026-11-30 merge (`78a1de0d2`, `9a8561e4f`, `664ed7b06`, `1d6621ec1`, `8a7d5fce6`, `edcd687e2`; `git merge-base --is-ancestor` is true for each). Left: `e503f2f70` (a direct upstream commit), `600e4b40b` (upstream's PR merge of #1733 with its four own commits `1df0944c9`, `170ffca30`, `5c3a6f017`, `df53ca255`), and `7b2e80bdf` (upstream merging its own `main`, no change of its own). Upstream did not bump its version in the range. **Last upstream commit merged: `7b2e80bdf`.**

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `e503f2f70` fix: validate asset id format in `loadAsset` (must start with `assets/`, no `..` segment) | ALREADY COVERED | The fork's `loadAsset` (`src/ts/globalApi.svelte.ts`) goes through `readAssetBytes` and the app store, whose key rules (`src/ts/storage/store/keyRules.ts`) refuse an empty segment and any segment starting with `.`, so `..` never reaches the file system. A key that fails the rules reads as absent off Tauri and throws on Tauri. Taking upstream's check would change the error for non-`assets/` keys that the fork's store addresses deliberately (callers pass other store keys). |
| `1df0944c9`, `170ffca30`, `5c3a6f017`, `df53ca255` (#1733, merged as `600e4b40b`) experimental option "Save Chats Separately" (`splitChatSaving`): `RisuSaveEncoder({ splitChats })`, `CHARACTER_WITHOUT_CHAT` plus per-chat `CHAT` blocks, `saveChangeTracking.svelte.ts`, `saveDb()` loop changes, Advanced settings toggle, en/ko strings | NOT APPLICABLE (writer), decoder read path recorded as a follow-up candidate | The option only changes how upstream's own live `database.bin` is written by `saveDb()`. The fork stores data through store2 and the page byte store (`MC-350`), not through `saveDb()`'s block encoder, so the setting, tracker and encoder have nothing to attach to; the toggle would do nothing. Upstream's `.bin` backups and Drive copies go through `encodeRisuSave` (no `splitChats`), checked with `git grep -n "new RisuSaveEncoder" upstream/main`: only the two `saveDb()` call sites pass it. So no upstream `.bin` contains split chats and `MC-175`/`MC-223` are not touched. |
| `7b2e80bdf` | NO CHANGE OF ITS OWN | Upstream merging its `main` into itself. |

### Persistence

No change to any stored shape, `.bin`, `.rtb` or migration (`MC-175`). One compatibility edge, not acted on: an upstream user's raw live `database.bin` written with "Save Chats Separately" on holds `CHARACTER_WITHOUT_CHAT` blocks whose `chats` is `{ "__risuSplitChats": 1, "ids": [...] }` plus `CHAT` blocks named `chat-<chaId>-<chatId>`. The fork's `RisuSaveDecoder` (`risuSave.ts`) and the streaming reader (`binDatabaseStream.ts`, which only delivers `CHARACTER_*` blocks) would read such a character with no chats. Only a raw upstream data file reaches that path, never a `.bin` export, so it is a candidate, not a defect.

### Evidence

Read only: `git diff edcd687e2 upstream/main` (9 files: `en.ts`, `ko.ts`, `globalApi.svelte.ts`, `advancedSettingsData.ts`, `database.svelte.ts`, `risuSave.ts`, `risuSave.test.ts`, `saveChangeTracking.svelte.ts` and its test), the fork's `RisuSaveType`, `RisuSaveDecoder`, `binDatabaseStream.ts` and `readAssetBytes`, `keyRules.ts`. No test was run: no application file changes.

### Follow-ups

- Candidate, maintainer's call: teach the fork's decoder and streaming reader to attach `CHAT` blocks of a split character (upstream's `attachSplitChats`, `getSplitChatIds`, placeholder and recovery rules), so a raw upstream save written with the option still imports with its chats. Reads only; no writer. Not filed.
- **Next merge:** `git log --first-parent 7b2e80bdf..upstream/main`. Move the suffix in `appSubVer` and `version.json` only when upstream bumps.

## 2026-12-07 — merge of upstream/main `7be086964`

Merge commit: the commit that records upstream as merged, last on this branch. Parents: the record commit and `7be086964`. It is `git merge -s ours` (precedent `MC-2976`, `MC-2341`): its tree equals the tree of the commit before it. After this merge, `git rev-list --count HEAD..upstream/main` is 0. The three port commits before it carry a `Ported from upstream commit ...` trailer.

**Upstream range:** `7b2e80bdf..7be086964`: 13 commits by `git log`. These are upstream's PR #1445 ("fix: harden desktop file picker flows"), merged as `7be086964`, and its 12 own commits from 2026-05-13 to 2026-12-06. Every commit is about one subject: the shared file pickers, the import flows, backup restore through the shared picker, desktop file dialog reads, Linux mounted reads, the `migrated.json` capability and a new macOS `Info.plist`. `git diff --stat 7b2e80bdf 7be086964` lists 17 files. Upstream did not bump its version in the range. **Last upstream commit merged: `7be086964`.**

Toggle grammar check (#467): `parseToggleSyntax` in `upstream/main:src/ts/util.ts` still reads `const [key, value, type, option] = line.split('=')`. There is no 5th field and no change.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `14ef805bb` harden shared file picker utilities: extension parse | PORTED | The fork's `selectFileByDom` took `split('.').pop()`. A dotless file named `json`, or a dotfile `.json`, therefore passed a `json` filter. It now takes the text after the last dot at an index above 0, against the fork's normalized extension list. |
| `14ef805bb` rest: `selectSingleFile`/`selectMultipleFile` typed and `[]` on cancel, Tauri `open()` branch removed, leading-dot normalization, off-screen input, focus+300 ms cancel fallback | ALREADY COVERED / SKIPPED | The fork settles its picker on the DOM `cancel` event (CHORE-137). It returns null from `selectSingleFile`/`selectMultipleFile` on cancel, and its callers are written for null, so the fork keeps null rather than upstream's `[]`. It already normalizes a leading dot for both the accept string and the filter. The Tauri `open()` branch is dead behind `domSelect`. The focus fallback could race the Android chooser's hand-off; the fork relies on `cancel` (Chromium 113+). The off-screen input showed no defect. |
| `f05c4cf80`, `a04636090` route import flows through shared pickers: Trigger V2 import | PORTED | `TriggerV2List.svelte` `importTriggers` built its own detached `<input accept=".json">`, so it missed the Android chooser mapping, `allowAllExtentionFiles`, cancel and focus return. It now goes through `selectSingleFile(['json'])`. The shape check is unchanged. |
| `759675248`, `a04636090` the Add Character dialog's Import row opens the picker inside the press; the dialog stays open while picking | PORTED (`MC-8990`, `MC-8991`) | WebKit and iOS open a chooser only from the user's press. The fork's prompt protocol resolves only the answer's message, so the picked files travel through a hand-off in `alert.ts` (`answerAddCharacterImport`), keyed by the prompt object. `alertAddCharacter` resolves `{choice, files}`, and `importCharacter(report, files)` imports the picked `File` objects (streaming unchanged). A cancelled or empty pick leaves the dialog shown, with focus on the row. A pick made while the dialog is covered, closed or replaced is dropped. A press inside the 400 ms answer guard opens the chooser too (`MC-8991`). |
| `dfe78cb10` stay on the current character when an import adds nothing | ALREADY COVERED | The fork's `addCharacter` selects only a slot the import added, by identity, and never after a backgrounded import. That rule is stronger than upstream's count check. |
| `5c9f6c9e3` align character file drop import | NOT APPLICABLE | The fork's drop path streams the `File` (`dropImport.ts`). Upstream's change reads it whole. |
| `bab560e5e`, `acfd850e4` guard cancelled imports at call sites (AllSeperateParameters, BotSettings bias and image, OtherBotSettings comfy, lorebook, regex, PlaygroundSubtitle, languageSettingsData) | ALREADY COVERED | Every fork caller already guards a cancelled pick. The BotSettings image import moved to `src/ts/presetIcon.ts`, which is guarded. `languageSettingsData` keeps its localized error messages, which upstream's version drops. |
| `edc5100b8`, `ec326eef5`, `acfd850e4` backup restore through the shared picker and streaming (`backuplocal.ts`, `UserSettings.svelte`) | SKIPPED | Only the picker plumbing changes. The `.bin` container and entry parsing are unchanged. The fork replaced this path: its `LoadLocalBackup` overloads, `backupRouter.ts`, windowed `File.slice` reads, and its own cancel and lock handling. Taking upstream's version would regress the fork's restore. |
| `bb0ff9f0b`, `89ac7cfef` fs scope for desktop and Linux mounted reads (`migrated.json`) | NOT APPLICABLE | `acfd850e4` reverted both additions upstream. The net change is a trailing newline. The fork keeps its own scoped capabilities. |
| `bb0ff9f0b` new `src-tauri/Info.plist` (macOS `CFBundleLocalizations`) | SKIPPED | macOS bundle metadata. The fork does not ship macOS. Upstream's locale list would also not match the fork's. |
| `7be086964` | NO CHANGE OF ITS OWN | Upstream's merge of PR #1445. |

### Persistence

No change to any stored shape, `.bin`, `.rtb` or migration (`MC-175`, `MC-223`). The ported items only touch how files are picked and handed to import.

### Review

Triage: two native investigators, one for the pickers and imports and one for restore and the Tauri files. A fresh investigator checked every consequential SKIP and ALREADY COVERED verdict independently against source: 7 of 7 confirmed. Plan: designer. Gate 1: native Sonnet, `[EDITORIAL]`. Its mutant additions were applied. Gate 2: a fresh native Sonnet reviewer, `[APPROVE]`, with no blocks-merge and no fix-in-this-PR findings. The controller refuses an Opus Gate 2 because no critical contract changed.

### Checks

Targeted tests: 32 files, 943 passed. Repo-wide source-scan tests (themePack areaParts, StudioPresetAdvancedForm.provider, localeParity, fieldRegistry and every `readFileSync` test): 185 files, 6188 passed, 3 skipped. `svelte-check`: 0 errors. Reproducers T1, T2, T4, T7 and T17 were red on `a32986c9e`. Mutants M1-M17 were run and reverted. M10a/M10b and M16a/M16b survive as redundant or equivalent guard layers: the identity check and the emptying of the hand-off each cover the other. M17-connOnly also survives.

### Follow-ups

- The Home screen's empty-library Import opens the picker after an awaited step, so on WebKit it probably loses the press the same way (`MC-8992`). This is a follow-up issue.
- Device rows owed: the Android Add Character dialog's Import picks and imports a card, and a cancel returns to the dialog. Trigger V2 import of a `.json` through the Android chooser.
- Known limitations (Gates 1 and 2): after a cover alert closes, a chooser cancelled earlier cannot put focus back on the re-rendered Import row. A second press while a chooser is pending leaves a second hidden input, whose later pick is dropped. A dropped pick leaves a pick opener until its TTL.
- The fork treats a closed picker as cancelled only on the DOM `cancel` event. A WebView older than Chromium 113 would leave that picker pending. This was already the case before this merge.
- **Next merge:** `git log --first-parent 7be086964..upstream/main`. Move the suffix in `appSubVer` and `version.json` only when upstream bumps.
- **Since #1830 (tracked `Cargo.lock`, MC-10718):** (1) if the merge changes `src-tauri/Cargo.toml`, run `cargo update -w` in `src-tauri` (`cargo generate-lockfile` only if a full re-resolution is intended) and commit `src-tauri/Cargo.lock`, because `rust-check --locked` fails on a stale lock; keep the fork's `0.1.x` package version. (2) The fork's root `.gitignore` no longer ends with the `Cargo.lock` lines that upstream's still carries; an upstream edit there conflicts, keep the fork side. The `.gitattributes` `merge=ours` entry for `.gitignore` does nothing unless `merge.ours.driver` is configured, and it is not by default. (3) Then run `node util/checkVersionAgreement.mjs`: it fails if `appVer` took upstream's value or if `appSubVer` and `version.json` did not move together.

## 2026-12-12 — merge of upstream/main `b50f29ab6`

**Upstream range:** `7be086964..b50f29ab6`: 3 commits by `git log`. Two are the same feature, OpenAI GPT-5.6 models (`8f7c1c255`, 2026-07-14, and its merge of upstream PR #1533 `b50f29ab6`, 2026-12-11), and one is `e4b71ddec` (2026-11-10, shared reqwest client). Triage: #1894, findings `Agents/Findings-2026-12-12-upstream-3-commits.md` (PR #1895, doc-verifier 7 of 7). Strategy `ours`: the tree is unchanged; `git rev-list --count HEAD..upstream/main` is 0 after the merge. Recipe as MC-2341, MC-2976 and MC-4470: port PR first, then this merge PR, merged with a merge commit so the upstream parent stays.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `8f7c1c255`, `b50f29ab6` GPT-5.6 models and the Max reasoning effort | PORTED (#1903, closes #1897) | One feature, no double registration. The fork moved the effort UI to `separateParamBlocks.ts` and `presetFields.ts`, so it was hand-ported there. A Max value 4 now round-trips with an upstream `.bin` both ways; before, it silently became medium. No stored-shape change. |
| `e4b71ddec` one reqwest client, no panic on non-ASCII response headers | SKIPPED | `main.rs` no longer has `native_request`, and `streamed_fetch.rs` builds a per-request client on purpose (policy, resolver, idle timeout). Its header-decode part has a fork equivalent, tracked as #1899 (low priority). |

### Persistence

No change to any stored shape, `.bin`, `.rtb` or migration (`MC-175`, `MC-223`).

### Follow-ups

- #1899: Latin-1 header decode in `streamed_fetch.rs`.
- `addedModelsData.ts` still gives user-added catalog gpt-5.6 models no Max option (noted by the #1897 session; no issue filed at the time of this merge).
- **Next merge:** `git log --first-parent b50f29ab6..upstream/main`. The version suffix did not move (`appSubVer`, `version.json` unchanged). The #1830 notes from the previous merge apply unchanged.

## 2026-12-16 — merge of upstream/main `a82c63f72`

**Upstream range:** `b50f29ab6..a82c63f72`: 7 commits by `git log`, three units by `git log --first-parent`: `a82c63f72` (sidebar drag and drop, with `7b32f6ff5`, its revert `915a3a676` and `9bc3fa0bf`), `baef675ec` (Kimi K3 preserved thinking, with `6980c5f4d`) and `cc6fde1b3` (save tracker). Triage: #2116, findings `Agents/Findings-2026-12-16-upstream-triage.md` (PR #2117). The merged sha is the triaged one, not the moving ref: `git log a82c63f72..upstream/main` was empty when this merge was made. Strategy `ours`: the tree is unchanged (`git diff --stat HEAD~1 HEAD` empty); `git rev-list --count HEAD..a82c63f72` is 0 after the merge. Recipe as MC-2341, MC-2976 and MC-4470: port PR first, then this merge PR, merged with a merge commit so the upstream parent stays.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `a82c63f72`, `9bc3fa0bf`, `7b32f6ff5` + `915a3a676` mobile sidebar touch drag and drop; polyfill init change and its revert | NOT APPLICABLE | The fork replaced the draggable avatar list with `SidebarRail` and its own pointer machine (`railDrag.ts`), and has no `RISU_SIDEBAR_DRAG_TYPE`. The polyfill commit and its revert net zero. |
| `baef675ec`, `6980c5f4d` Kimi K3 preserved thinking flag | PORTED (#2119, closes #2118; `MC-12260`) | Upstream's flag number 28 is taken in the fork by `claudeThinkingAlwaysOn`, so the flag is ported at the fork number 1001. Both request sites keep reasoning with the flag. One feature, no double registration. |
| `cc6fde1b3` clear `loadouts`, `plugins`, `pluginCustomStorage` tracker flags after each save | ALREADY COVERED | The fork's store2 save loop clears and folds back all five flags together (`takeStore2Snapshot`, `mergeUnsavedChanges`), and the upstream hunk does not apply to the fork's `saveDb` dispatcher. |

### Persistence

Kimi is stored as 1001 (`MC-12260`). An upstream `.bin` that carries Kimi's 28 on a custom model reads on the fork as `claudeThinkingAlwaysOn`, kept unchanged on write-back; a fork export carries 1001, which upstream ignores. No other stored shape, `.rtb` or migration changes (`MC-175`, `MC-223`).

### Follow-ups

- Optional, not filed: a guard test that `takeStore2Snapshot` clears all five tracker flags (`area:tests`, `size:tiny`).
- **Next merge:** `git log --first-parent a82c63f72..upstream/main`. The version suffix did not move (`appSubVer`, `version.json` unchanged); no `src-tauri/Cargo.toml` change, so no `cargo update -w`. The #1830 notes from the earlier merge apply unchanged.

## 2026-12-18 — merge of upstream/main `f7c9b759a`

**Upstream range:** `b50f29ab6..f7c9b759a`: 1 commit by `git log`, `f7c9b759a` "chore: update Vite to 8.4.2" (2026-12-17; `package.json` and `pnpm-lock.yaml` only). Triage: this PR (no triage issue; lane A request of 2026-12-18, MC-13160). Strategy `ours`: the tree is unchanged; `git rev-list --count HEAD..upstream/main` is 0 after the merge. Recipe as MC-2341, MC-2976 and MC-4470: port PRs first (none here), then this merge PR, merged with a merge commit so the upstream parent stays.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `f7c9b759a` Vite 8.4.2 (range `^8.3.5` to `^8.4.2`, rolldown 1.2.16 to 1.4.0 in the lock) | SKIPPED | The fork deliberately holds `vite` at `~8.3.7` (tilde; `package.json`, the lock resolves 8.3.7; MC-335 moved it to a tilde range), so upstream's caret range change does not apply. A bundler minor bump with a rolldown minor jump is a build-output change, not a fix: no security or feature driver, no source file touched. Revisit as a separate dependency ticket only if wanted (MC-13161). |

### Persistence

No change to any stored shape, `.bin`, `.rtb` or migration (`MC-175`, `MC-223`).

### Follow-ups

- Optional dependency ticket (maintainer's choice): raise `vite` to `~8.4.2`. CI evidence it would need: `pnpm install --frozen-lockfile`, `pnpm build`, `pnpm check:dist` (release check, `util/checkReleaseDist.mjs`, which asserts source-map exclusion for `vite build --sourcemap`), bundle smoke and the server smoke job, on its own PR.
- **Next merge:** `git log --first-parent f7c9b759a..upstream/main`. The version suffix did not move (`appSubVer`, `version.json` unchanged). The #1830 notes from the previous merge apply unchanged.

## 2026-12-21 — hand ports of upstream/main `f7c9b759a..95b12369d` (triage #2448; `-s ours` merge done 2026-12-22)

**Upstream range:** `f7c9b759a..95b12369d`, 241 commits by the triage (`Agents/stages/2448/TRIAGE.md`, PR #2468; 143 non-merge, 98 merge). Rule: new upstream commits are triaged, then ported, then a `git merge -s ours` PR is merged with a merge commit and recorded here, so `git rev-list --count HEAD..upstream/main` returns to 0 (MC-2341, MC-2976, MC-4470). **The `-s ours` merge is done (2026-12-22):** every port below is merged, T2 #2471 was ported as a Tier 2 re-port (PR #2716), and the merge commit records `upstream/main` `95b12369d` as merged with the tree unchanged (`git diff origin/main HEAD` is empty; `git rev-list --count HEAD..upstream/main` is 0). Rulings: MC-14270 (sionyw account stack skipped for good), MC-14271 (plugin database filters and embedding API ported), MC-14272 (badge, breakdown, model picker, bookmark sort ported; others skipped, not rejected), MC-14273 (Hide All Images ported, inlay options deferred). Every port is a hand port against the fork's code; none was cherry-picked, so `git cherry` shows them as `+`. Search `main` for the hash before treating one as new.

### Port batches (one PR each, merge commits, all merged 2026-12-21)

| Batch | PR (merge commit) | Tickets |
|---|---|---|
| A | #2494 (`cf7519f29`) | #2474 T5, #2475 T6, #2481 T12, #2492 |
| B | #2496 (`703a95964`) | #2477 T8, #2478 T9, #2479 T10, #2482 T13, #2493 |
| C | #2498 (`13876ca46`) | #2473 T4, #2476 T7, #2480 T11, #2490 T21, #2491 |
| D | #2500 (`ab985ba5d`) | #2472 T3, #2485 T16 |
| E | #2543 (`910f88889`) | #2487 T18, #2488 T19 |
| F | #2535 (`89fc184a9`), #2540 (`1d237a8b2`) | #2484 T15; #2486 T17, #2501 |
| G | #2547 (`1ee960656`), #2534 (`265b3674d`) | #2489 T20; #2495, #2497, #2499 |

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `40a682e95` dynamic assets run with no regex scripts | PORTED (A, #2494, closes #2474) | Early return in `scripts.ts` removed. |
| `4b004f54e`, `ae6e35a19` skip CBS re-parse when a script leaves the text unchanged | PORTED (A, #2494, closes #2492; the triage's ruling block MC-14270..14279 holds no entry MC-14275) | Output no longer depends on the number of non-matching scripts; pinned by `scripts.cbsReparse.test.ts`. |
| `582adb645` combine translation renders inline | PORTED (A, #2494, closes #2475; `MC-14320`) | A text node that renders to one paragraph drops the `<p>` wrapper; block rules stay, which `renderInline` would lose. |
| `6f7eb01ac`, `67e870d69`, `8f4c69dce` nested `<Thoughts>` | PORTED (A, #2494, closes #2481; `MC-14321`), remainder in G (#2534, closes #2495; `MC-14470`) | Through the fork's `replaceThoughtsBlocks` at the prompt-side sites; #2534 adds the ChroMemory `recordTextOf` site and the newline strip after a removed block (maintainer approved). |
| `97b9c8816` llama3 half | PORTED (B, #2496, closes #2477) | Custom and plugin llama3 tokenizer route to the Llama 3 vocab. The Gemma vocab half is not taken: the fork keeps its Gemini sentencepiece model and #2493 deletes the unreferenced 18 MB `public/token/gemma/tokenizer.json` (`MC-14330`). |
| `5127cfccc` DeepSeek reasoning effort Low | PORTED (B, #2496, closes #2478) | Widened string union only; an effect defaults an unset select to `high` so Low being first does not change the request default. |
| `224492b03` default `seperateModels` on load | PORTED (B, #2496, closes #2479) | Load default only. |
| `0d3a29763` GPT-5.6 explicit prompt cache breakpoints | PORTED (B, #2496, closes #2482; `MC-14331`), checked in G (#2534, closes #2497; `MC-14472`) | `cachePoint` stripped at one place for every chat body message. #2534 checked `prompt_cache_breakpoint` against the public OpenAI documentation (no service called) and removed `refusal` from the allow-list; `gemmaTokenize` is live, not dead. |
| `3a4cc4aee`, `6f79d6c29` edit-protected characters can be removed | PORTED (C, #2498, closes #2473) | Submenu reset moved out of the template; fork `aria-label` and `aria-current` kept. |
| `b6be8e413` Firefox translation registry source and error recovery | PORTED (C, #2498, closes #2476), hash check in G (#2534, closes #2499; `MC-14473`) | `declare registryUrl` added for the type check. #2534 adds sha256 verification on download and on cache hits through the repo's `sha256Hex`; a mismatch or missing hash throws and caches nothing. |
| `18fbc1be0` Node password setup "already set" | PORTED (C, #2498, closes #2480) | Falls back to the password prompt; no auth rule change. |
| `43f3a7b9c`, `e00663524` bookmark list message-order sort, compact rows | PORTED (C, #2498, closes #2490) | Default order changes from added-order to message order; 2 en keys and 7 locales. |
| `4bed0d384` Google search MCP custom Custom Search address | PORTED (C, #2498, closes #2491; `MC-14340`, `MC-14341`) | https only, checked when typed, loaded and built; 1 en key and 7 locales. |
| `4f20ff207`, `7b2169ce1`, `0bfd0fb19` Plugin V3 mutation batches, `abortSignal`, `noRetry` | PORTED (D, #2500, closes #2472) | Mutation records on text-node targets map to the parent element; `runLLMModel` accepts `abortSignal`; provider results may set `noRetry`. |
| `347323243`, `8a362f91f`, `a732db92c`, `bbe3ad701`, `8916c3c72`, `59a3e90f4`, `3830d10e4`, `31a581245`, `807719ebf` plugin `getDatabase` filters and `patchDatabase` | PORTED (D, #2500, closes #2485; `MC-14350` to `MC-14352`, `MC-14271`) | A plugin reads and writes nothing beyond today's `getDatabase`/`setDatabase` reach. The upstream queued-save commits are not applicable (`MC-14354`). Dirty tracking: every patched character gets `markCharacterForSave`. |
| `a00d3eeab`, `bb3a697f6`, `7eaeb1ee8`, `4909a6cc5`, `21afbbd20` plugin embedding API | PORTED (F, #2540, closes #2486; `MC-14461`) | New `embedding` permission with its own consent text, rechecked on every call; `customEmbeddingUrl` stays dropped (`MC-14271`). #2540 also closes #2501 (`pluginV2` setter reach fixed, `MC-14462`; vector-cache cap deferred to #2539, `MC-14463`). |
| `95217f9eb` truncated-generation badge from `finish_reason` | PORTED (E, #2543, closes #2487; `MC-14450`, `MC-14452`) | Optional `generationInfo` fields with upstream's names; Anthropic, Gemini, Responses and native-recovered replies carry no reason (scope cut). |
| `4025d59f8` input token breakdown by prompt source | PORTED (E, #2543, closes #2488; `MC-14451`, `MC-14453`) | Optional `generationInfo.tokenBreakdown`; the sent prompt is unchanged. |
| `cf6aa9528`, `de37c3716`, `99daebe47`, `5b00e98a3`, `bc5ea34b0` Hide All Images | PORTED (F, #2535, closes #2484; `MC-14273`, `MC-14460`) | Final state of upstream PR #1635 as `parser/hideImages.ts` with a themed placeholder; inlay options (`e496e3c30`) not ported. Known limitation as upstream: an external `@import` sheet may load images. |
| `406b2e572`, `1d54e23ab`, `3afabe771`, `09906a56d` shared model picker | PORTED (G, #2547, closes #2489; `MC-14272`, `MC-14474` to `MC-14477`) | One `ModelGridPicker` for OpenRouter, NanoGPT and Ollama Cloud; new fork fields travel through the settings `.rtb` and `.bin` unknown-field rule. The studio preset-form pick does not yet write the OpenRouter name (scope cut, `MC-14475`). |
| `82252f19e`, `8511c40e7` MCP helper OAuth state check, SSE CRLF parse (T1) | PORTED (#2670, closes #2470; `MC-14895`, `MC-14896`) | The helper state is checked only when the helper returns one (maintainer ruling on #2448 Q1: a response with no state is accepted, so existing helper logins keep working). The MCP SSE parser accepts CRLF, CR and LF line ends and space-less `data:` and `event:`. |
| `5d076d986`, `49217f05b` Voyage Context 4 embedding model and token-budget batching (T14) | PORTED (#2681, closes #2483; `MC-14915` to `MC-14917`) | `voyageContext4` is the key, API id and suffix upstream ships, so a `.bin` carrying it loads and exports unchanged. Token-budget batching applies to document embeds only; queries never load the tokenizer (differs from upstream). No `LORE_DENSE_FLOORS` row until the floor is measured (#2682). |
| `04fe15a89` parse complete SSE events (multi-line `data:` fields) | PORTED (#2670, closes #2632; `MC-14896` to `MC-14898`; chat, Gemini and native-replay remainder in #2767, closes #2661; `MC-15530` to `MC-15534`) | MCP SSE streams join several `data:` lines of one event. Chat and Gemini stream lines take `data:` with an optional space and a trailing CR; #2767 adds their multi-line `data:` join and bare-CR line ends. One scope cut is recorded as `MC-15534` (follow-up #2763). |
| `a035cef81`, merge `c916d6943` (#1769) fetch log: index shift and web/node response logging | second half PORTED (#2670, closes #2632; `MC-14899`) | `fetchNative` logs the response through a capped, redacting pull pump; the index shift was already fixed in the fork. The 2 MiB cap and `[Binary Response]` marker are upstream's; the wrapped response loses `url` and `redirected`. |
| `899a8aef0`, `081431381`, `29d224428`, `38ca749c7`, merges `327622958` (#1709), `b03b8c7e7` (#1697) auto-suggest layout, quote styling, language-following prompt | PORTED (#2658, closes #2633; `MC-14920`, `MC-14921`) | New default only: a stored `autoSuggestPrompt` or `botPresets` entry is never rewritten, so upstream migrations `6696a0e5f` and `9cf1f931a` are not ported. `28180ba30` (tooltip key) is NOT APPLICABLE: the fork reuses `suggestionToInput`. |
| `4c6a8209e`, merge `69999cd88` (#1700) Lua `getCharacterFirstMessage` alternate greetings | PORTED (#2685, closes #2634; `MC-14928`) | Origin-aware; a bad index returns an empty string. |
| `4a80e7be5`, merge `c3377a598` (#1782) HypaV3 close button on narrow screens | PORTED (#2685, closes #2634; `MC-14929`) | Redone against the fork's modal header: the header wraps its controls, class-only. The 320 and 360 px look was not measured. |
| `3909cac65`, merge `08f329c2e` (#1619) attach media by dropping on the chat input | PORTED in part (#2685, closes #2634; `MC-14926`, `MC-14927`) | The classic chat composer row accepts dropped media through the shared `composerDrop.ts`; paste stays images-only (follow-up #2684). The shell composer already had it. |
| `c9f1f7967` plugin load-order window (drag) | PORTED in part (#2685, closes #2634; `MC-14925`) | The fork already had arrow reorder; drag exists only in Arrange mode. Merge `ed32466a7` (#1704) stays ALREADY COVERED. |
| non-service-worker `getFileSrc` empty-file caching check | CHECKED, no change (#2685, closes #2634) | The fork has no service worker or blob cache since #265 stage 4d; a guard test pins empty-then-recovered reads. |
| `d416a3cf7` svelte 5.61.0 (T2) | PORTED differently (#2716, closes #2471; `MC-15200` to `MC-15205`) | The fork serves a patched Svelte proxy runtime that refuses any other Svelte version (`MC-1391`), so the bump shipped as a Tier 2 re-port of the patch onto svelte 5.61.1 (`patches/svelte-5.61.1`), not as a lockfile change; the upstream lock hunk was never taken. `package.json` pins `"svelte": "5.61.1"` exactly where upstream has `^5.61.0`, and dependabot ignores `svelte`, on purpose (`MC-15201`): every later Svelte bump is its own ticket that re-ports the patch. Device rows (`MC-15203`) passed on a PC production build and on a Note 9 (findings `Agents/Findings-2026-12-22-svelte-gate-rows.md` and `-r2.md`); the stream-gate flip behind the one `ChatBody.svelte` change is covered by a unit test, not on device. |
| the sionyw account stack and the other hashes the triage marks SKIP, NOT APPLICABLE or ALREADY COVERED | SKIPPED, NOT APPLICABLE, ALREADY COVERED | Per hash in `Agents/stages/2448/TRIAGE.md` (the authority for those rows) and `MC-14270`; this section does not copy them. |

### Persistence

New fork fields from the ports: `deepseekReasoningEffort` gains `low`; `openrouterRequestModelName`, `openrouterInputMode`, `nanogptInputMode` and the preset field `openrouterRequestModelName` (forward migration keeps the mode the old heuristic showed); optional `generationInfo.stopReason`, `truncated` and `tokenBreakdown` (upstream's names); plugin grants for the new `embedding` permission live in the `plugin_permissions` store, not in `.bin`. No other stored shape, `.rtb` or migration changes (`MC-175`, `MC-223`, `MC-350`).

### Follow-ups

- T1 #2470, T14 #2483 and T2 #2471 were ruled and ported (rows above). Deferred from the ports: #2661 (chat and Gemini multi-line SSE join, bare-CR; ported 2026-12-23 in #2767), #2682 (Voyage Context 4 dense floor), #2684 (classic chat paste of all file types).
- Filed from the ports: #2537, #2538, #2539 (plugin follow-ups), #2541 (ci-relevance for `lib.rs`).
- **Next merge:** done. The `git merge -s ours upstream/main` commit `181b9f9c5` (2026-12-22) moved the checkpoint to `95b12369d`; `git rev-list --count HEAD..upstream/main` is 0 (checked after `git fetch upstream` on 2026-12-23). The next range starts at `git log --first-parent 95b12369d..upstream/main`.

## 2026-12-23 — hand ports of upstream/main `95b12369d..3bf07ec45` (triage #2800; `-s ours` merge in this PR)

**Upstream range:** `95b12369d..3bf07ec45`: 13 commits by `git log` (12 distinct changes; `efce99c81` and its merge `3bf07ec45` are the same patch). Triage: #2800 (`Agents/stages/2800/TRIAGE.md`, PR #2805). Strategy `ours`: the tree is unchanged; `git rev-list --count HEAD..upstream/main` is 0 after the merge. Recipe as MC-2341, MC-2976 and MC-4470: ports first, then this merge commit with a merge commit, never a squash.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `e312b73f5` no fetch log on OAuth requests | PORTED (#2801, PR #2807; `MC-15740`) | The MCP OAuth calls skip the fetch log (`logFetch:false`); the `sionyw.ts` half is NOT APPLICABLE (`MC-14270`). |
| `8c0b47a84` passthrough stream for fetch-log piping | PORTED in part (#2801, PR #2807) | The pump was already ported in #2670 (`MC-14899`); only the guards (status outside 200-599, locked body) were added. |
| `5e53fba89` no hardcoded tool `cachePoint`, no `prompt_cache_key` on instruct | PORTED in part (#2803, PR #2808; `MC-15760`, `MC-15761`) | Tool half only: one breakpoint on the last split message. The instruct move is not needed (`MC-14331`). The fork's `prompt_cache_key` is hashed when longer than 64 characters (maintainer choice; OpenAI documents no limit). |
| `5e1e3963c` default `chatSessionId` `prompt_cache_key` for GPT-5.6 | ALREADY COVERED | `providerOptions.ts` already sends `prompt_cache_key` (`risu-<chaId>-<chatId>`); the length point went to #2803. |
| `8913552c1` reset `lastValue` before post-tool stream retry | ALREADY COVERED | `openAI/requests.ts`, `google.ts`. |
| `962f3e276` ignore internal stream keys, `generationInfo` on continue | ALREADY COVERED | The fork's `streamCandidates` and `writeReplyGenerationInfo`; a cosmetic residual only. |
| `08e813468` V3 sandbox abort controllers while bridged streams are open | PORTED (#2802, PR #2810) | Hand-ported onto the fork's `failReturn`/`endInFlight`/`activeStreamCleanups` structure; no MC entry needed. |
| `72a9644f5` `int8shiftAll` gemm-precision for Firefox intgemm8 models | PORTED (#2804, PR #2809; `MC-15770`) | The effect is inferred from library source only; no model translate was run. |
| `efce99c81`, `3bf07ec45` percent-encode the VOICEVOX `audio_query` text | PORTED (#2804, PR #2809); `3bf07ec45` is the same patch | The fork test is its own (`tts.voicevoxQuery.test.ts`). |
| `1c5c8e916` Aurora theme `rounded-r-track` selector | NOT APPLICABLE | The fork has no Aurora theme. Carry the selector if the theme is ever ported (`src/styles.css` is a protected edit area). |
| `e7d057786` pause `saveDb` retries when Sionyw re-login is declined | NOT APPLICABLE | No Sionyw login in the fork (`MC-14270`); the fork's save loop is `storage/store2/saveLoop.ts`. |
| `b1ed21bd6` optional non-account local backup encryption on risuai.xyz | NOT APPLICABLE | The fork has no `cryptokey` code and refuses `encryption.risudat` backups (`MC-477`); sibling `1d7768a28` was ruled the same way. |

### Persistence

No change to any stored shape, `.bin`, `.rtb` or migration (`MC-175`, `MC-223`); request bodies, log rows and runtime lifetimes only.

### Follow-ups

- Optional (not filed): `pipeFetchLog` in `globalApi.svelte.ts` still tees and reads uncapped via `Response.text()` (noted by the #2801 triage).
- **Next merge:** done by this PR. `git rev-list --count HEAD..upstream/main` is 0 (checked after `git fetch upstream` on 2026-12-23). The next range starts at `git log --first-parent 3bf07ec45..upstream/main`. The version suffix did not move (`appSubVer`, `version.json` unchanged).

## 2026-12-25 — hand ports of upstream/main `3bf07ec45..c5c6aa550` (triage #2863; `-s ours` merge in this PR)

**Upstream range:** `3bf07ec45..c5c6aa550`: 7 commits by `git log` (upstream versions 2026.12.240 and 2026.12.241). Triage: #2863 (`Agents/stages/2863/TRIAGE.md`, PR #2870). Strategy `ours`: the merge commit changes no file; `git rev-list --count HEAD..upstream/main` is 0 after it. Recipe as MC-2341, MC-2976 and MC-4470: ports first, then this merge commit with a merge commit, never a squash.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `546b2471e` RapidCBS as the default CBS parser, legacy fallback | ALREADY COVERED (#2842, PR #2858; `MC-15950` to `MC-15959`, `MC-15972`) | Ported before the triage; the differences are deliberate and listed in those entries. |
| `b55148ba8` merge commit | NOT APPLICABLE | Its tree equals the automatic merge of its parents. |
| `978655854` full custom HTML onboarding, live CBS updates, floating button HTML | PORTED (#2839, PR #2841, data; #2840, PR #2859, interface; #2869, PR #2877, live refresh of the chat behind it; `MC-15980` to `MC-15989`, `MC-16022`) | The triage found one missing hunk, which became #2869. |
| `ced3a409f` version 2026.12.240 | SKIPPED | The fork keeps its own version; only the suffix moves, to the later 2026.12.241. |
| `76eb848d8` bounded multi-pass CBS after regex scripts | PORTED (#2868, PR #2894; `MC-16020`, `MC-16021`, `MC-16110` to `MC-16119`) | Five passes, as upstream. The fork adds limits on text size and on engine errors that upstream does not have. |
| `c187f3cba` cold-storage skeletons keep `lastInteraction`, `trashTime`, `type`, `lastDate` | NOT APPLICABLE (writing half), ALREADY COVERED (reading half) | The fork creates no legacy skeletons, and its own stubs keep these fields; its import already restores them. |
| `c5c6aa550` version 2026.12.241 | SKIPPED, suffix only | `appSubVer` and the suffix of `version.json` move to `up2026.12.241` in this PR. |

### Persistence

This PR changes no stored shape, `.bin`, `.rtb` or migration. The ports did: #2868 changes the text that typed input, replies, Continue and `@@inject` store (accepted, `MC-16020`); #2839 keeps the onboarding fields of imported cards; #2842 adds `useLegacyCBS` to backups (`MC-15953`) and changes some stored values where the new engine's output differs (`MC-15955`).

### Follow-ups

- Phone and PC timings of the default engine and of the repeated passes: run under #2816; the rows are listed in `MC-15959` and `Agents/stages/2868/STAGE_HANDOFF.md`, not in the issue text.
- Deleting the dormant opt-in engine tree `src/ts/parser/rcbs/`: #2857.
- **Next merge:** done by this PR (upstream fetched again on 2026-12-25, no newer commit). The next range starts at `git log --first-parent c5c6aa550..upstream/main`.

## 2026-12-25 — hand ports of upstream/main `c5c6aa550..d7eba8929` (triage and port #2919; `-s ours` merge in this PR)

**Upstream range:** `c5c6aa550..d7eba8929`: 2 commits by `git log` (upstream version 2026.12.242). Triage: `Agents/stages/2919/SIZING.md`. Strategy `ours`: the merge commit changes no file; `git rev-list --count HEAD..upstream/main` is 0 after it. Recipe as MC-2341, MC-2976 and MC-4470: the port first, then this merge commit with a merge commit, never a squash.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `95be68429` align and exact-pin the Tauri JS and Rust plugin versions | PORTED in part (#2919, PR #2929; `MC-16350` to `MC-16352`) | The fork moved to Tauri 2.13.1 with the CLI and the fs, dialog, http and shell plugins. The exact pins are not taken: `MC-3294` keeps tilde ranges, enforced by `src/ts/tauriVersionParity.test.ts`. The npm `@tauri-apps/plugin-deep-link` stays at 2.6.1 (upstream 2.6.3): the two differ only in comments and documentation, and its crate already locks 2.6.3. |
| `d7eba8929` version 2026.12.242 | SKIPPED, suffix only | `appSubVer` and the suffix of `version.json` move to `up2026.12.242` in this PR. |

### Persistence

Neither this PR nor the port changes a stored shape, `.bin`, `.rtb` or migration.

### Follow-ups

- Update install over the published 0.1.4 and two release-note sentences: `Agents/stages/2919/STAGE_HANDOFF.md`, for the next release ticket.
- Android Back with the classic chat menu open, found in the device check and not caused by the port: #2945.
- **Next merge:** done by this PR (upstream fetched again on 2026-12-25, no newer commit). The next range starts at `git log --first-parent d7eba8929..upstream/main`.

## 2026-12-31 — hand ports of upstream/main `d7eba8929..c39132e74` (triage and port #3150; `-s ours` merge in this PR)

**Upstream range:** `d7eba8929..c39132e74`: 6 commits by `git log` (upstream versions 2026.12.243 and 2026.12.244). The upstream commit recorded as merged is `c39132e74800087086718516d1dd130a71b0fd5b`. Triage: `Agents/stages/3150/STAGE_HANDOFF.md`. Strategy `ours`: the merge commit changes no file; `git rev-list --count HEAD..upstream/main` is 0 after it. Recipe as MC-2341, MC-2976 and MC-4470: the port first, then this merge commit with a merge commit, never a squash.

### Disposition

| Upstream commit | Disposition | Reason / where |
|---|---|---|
| `9b20d6629` RapidCBS 0.3.4, message for an exceeded allocation budget removed | PORTED in part (#3150, PR #3151; `MC-17661`) | The engine moved to 0.3.4 with an exact pin. The message stays: 0.3.4 still throws the allocation budget error (`MC-15958`). |
| `579415afb`, `37a77f62e` a global toggle that was never set reads `0` or empty text | PORTED (#3150, PR #3151; `MC-17660`) | Built into the fork's own default lookup, behind the author defaults of `MC-3012`; upstream's cache in `chatVar.svelte.ts` is not taken. |
| `8712090f5`, `b0e982432` versions 2026.12.243 and 2026.12.244 | SKIPPED, suffix only | `appSubVer` and the suffix of `version.json` move to `up2026.12.244` in this PR. |
| `c39132e74` merge commit | NOT APPLICABLE | It joins the commits above. |

### Persistence

Neither this PR nor the port changes a stored shape, `.bin`, `.rtb` or migration. An unset toggle's default is applied on reading and never stored.

### Follow-ups

- #2964 stays open: RapidCBS 0.3.4 still prints `AMpril` and `AMugust`. `rapidcbsHost.test.ts` fails once an engine update fixes it.
- **Next merge:** done by this PR (upstream fetched again on 2026-12-31, no newer commit). The next range starts at `git log --first-parent c39132e74..upstream/main`.
