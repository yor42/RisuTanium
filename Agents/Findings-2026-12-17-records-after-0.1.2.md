# Findings 2026-12-17: records after 0.1.2 (update wording, Live-State, MC fold)

Branch `claude/records0112` from `origin/main` `49881bbb7`. Docs only; closes #2137, refs #1825 (closed). MC block 12390 to 12399: not used (no decision needed).

## What changed

| File | Change | Source for the claim |
|---|---|---|
| `README.md` ("Updates" bullet) | "traced in the code and rehearsed, but the Android update has not been run against a real release yet (#2065 is still open)" replaced by: both ran once against the real published 0.1.2 from 0.1.1 (Note 9; Windows 11 x64), data unchanged, one run per platform, synthetic data; limits: no pre-update desktop UI census, Fold 7, macOS, Arm, Linux and a metered connection not tested. | `Agents/Findings-2026-12-17-0.1.2-update-verify.md` (verdict table and "What this establishes, and what it does not"). |
| `docs/wiki/Changes-from-upstream.md` | Intro date 2026-12-16 to 2026-12-17; one sentence that 0.1.2 followed on 2026-12-16 (UTC) as a version bump with no app code change; the in-app updater bullet no longer says the real check "has not run yet"; it reports the 2026-12-17 run and its limits (one run per platform, no pre-update desktop UI census, key checked by mask and last four characters only, no migration exercised, untested platforms). | same findings; `gh release view v0.1.2` (publishedAt 2026-12-16T23:53:15Z); `Agents/Findings-2026-12-17-0.1.2-draft-verify.md` (no app code change). |
| `Agents/Live-State.md` | Refreshed to 2026-12-17: state header, Releases (0.1.2, Docker run conclusion), in-app update verified, merged since 2026-12-16, open issues (10), upstream state, Records, Sessions in flight. Replaced paragraphs archived verbatim in `Agents/Archive/Live-State-history-2026-12-17.md`. | `git log --first-parent 6056f3af9..origin/main`, `gh pr list`, `gh issue list --state open`, `gh issue view` (closure times), `gh release view v0.1.2`, `gh run list --workflow docker-publish.yml`, `git rev-list --count HEAD..upstream/main` after `git fetch upstream main` (0; `upstream/main` `a82c63f72`). |
| `Agents/Maintainer-Context.md`, `Agents/Decision-Index.md`, `Agents/mc/*.md` | Folded 2 files (8 entries: MC-12260; MC-12360 to MC-12366), in merge order (upstream1216 `71d269c6b` then rel012verify `a5efb721f`, by `git log --diff-filter=A`); both files removed, README kept. Index 5440 to 5448 entries; `update-decision-index.ps1 -Check` reports 0 pending, no duplicate ID. | `docs/workflow/records.md` Fold bullet. CRLF of the record files converted to the log's LF. |

Search for stale wording (`grep -rniE "rehears|code-traced"` over `README.md`, `docs/wiki`, `Agents/Live-State.md`): the README line and the wiki bullet were the only live statements; both replaced. Findings files under `Agents/` that say "rehearsal" are dated records and were left as written.

## Not folded (no invention)

- The measure2124 (#2128) and saf2126 (#2129) PRs added no `Agents/mc` file on main (`git log --all -- Agents/mc/measure2124.md Agents/mc/saf2126.md` is empty); the issue named MC-12320 and MC-12330 ranges, none of which exist in the log. Nothing to fold for them.
- MC-7895 and the other draft rulings of 2026-12-05 to 2026-12-09 (including the 2026-12-08 performance revisit direction) exist only in the untracked `Agents/Handoffs/pending-mc-7895.md` of the main checkout; the performance revisit step is in the untracked `Agents/Handoffs/work-plan-2026-12-09.md`. Live-State lists them; no number was assigned and the Decision-Index has no MC-7895 entry.

## Could not trace

- How #2064 and #2065 were closed and by whom (closure time only).
- Whether the Docker image for either tag can be pulled: only the workflow run conclusion `success` was read.
- Whether a ticket 2125 session is still running (only the rel012verify findings mention its phone-1 lease on 2026-12-17).
- Version strings in `package.json` and `tauri.conf.json`: not re-read here.

## CI

CI skips `docs/**` (except `docs/design/**`) and `Agents/**`; `README.md` is Markdown. `git grep` in `src` for `Live-State`, `Decision-Index`, `Maintainer-Context`, `Changes-from-upstream`, `docs/wiki` finds only comments (and `src/ts/forkWikiLinks.ts`, which names the wiki's location, not these file contents). No CI-covered file reads the changed files.
