# Live State — observed 2026-12-24

Current-state entry point: one current block, rewritten when observations change; history moves to `Agents/Archive/`. It does not supersede maintainer decisions. Authority order is in [README](README.md): GitHub issues and project board 1 on yor42/RisuTanium for ticket status, [Maintainer-Context](Maintainer-Context.md) through the [Decision-Index](Decision-Index.md) for decisions, this file and the latest lane handoffs for current state, [Roadmap](Roadmap.md) as scope history.

The current-state paragraphs and governance follow-ups replaced on 2026-12-24 are archived verbatim in [Archive/Live-State-history-2026-12-24.md](Archive/Live-State-history-2026-12-24.md). The ones replaced on 2026-12-20 are archived verbatim in [Archive/Live-State-history-2026-12-20.md](Archive/Live-State-history-2026-12-20.md). The ones replaced on 2026-12-18 are archived verbatim in [Archive/Live-State-history-2026-12-18.md](Archive/Live-State-history-2026-12-18.md). The ones replaced on 2026-12-17 are archived verbatim in [Archive/Live-State-history-2026-12-17.md](Archive/Live-State-history-2026-12-17.md). The ones replaced on 2026-12-16 are archived verbatim in [Archive/Live-State-history-2026-12-16.md](Archive/Live-State-history-2026-12-16.md). The ones replaced on 2026-12-15 are archived verbatim in [Archive/Live-State-history-2026-12-15.md](Archive/Live-State-history-2026-12-15.md). The ones replaced on 2026-12-14 are archived verbatim in [Archive/Live-State-history-2026-12-14.md](Archive/Live-State-history-2026-12-14.md). The ones replaced on 2026-12-04 are archived verbatim in [Archive/Live-State-history-2026-12-04.md](Archive/Live-State-history-2026-12-04.md). The ones replaced on 2026-12-02 are archived verbatim in [Archive/Live-State-history-2026-12-02.md](Archive/Live-State-history-2026-12-02.md). The ones replaced on 2026-11-27 are archived verbatim in [Archive/Live-State-history-2026-11-27.md](Archive/Live-State-history-2026-11-27.md). Everything below "Current state" up to 2026-11-20 is archived verbatim in [Archive/Live-State-history-2026-11-20.md](Archive/Live-State-history-2026-11-20.md); earlier history in [2026-11-02](Archive/Live-State-history-2026-11-02.md), [2026-10-24](Archive/Live-State-history-2026-10-24.md) and [2026-10-20](Archive/Live-State-history-2026-10-20.md).

## Where current state lives

- **Tickets:** open issues and board 1 on yor42/RisuTanium (always `gh ... --repo yor42/RisuTanium`). Check issue, PR and `git log origin/main` state before offering a ticket.
- **Lanes:** the current tracked lane A handoff is [Handoffs/laneA-2026-12-24-records.md](Handoffs/laneA-2026-12-24-records.md); lane A's working handoff and event log is an untracked file in the main checkout. A session's own MC block and device rows are in its PR (MC-2713).
- **Governance:** governance v2 (MC-2744 to MC-2753 and MC-2775 to MC-2781, rolled out 2026-11-20 as staged docs PRs): [AGENTS](../AGENTS.md), [CLAUDE](../CLAUDE.md), [gates](../docs/workflow/gates.md) (approval matrix, size tiers, follow-up policy, CI ownership), [records](../docs/workflow/records.md), [ownership](../docs/workflow/ownership.md), [routing](../docs/workflow/routing.md), [live checks](../docs/workflow/live-checks.md) (device checklist and row template).

## Current state

All statements below were observed on 2026-12-24 from the worktree `claude/recfold4` after `git fetch origin main` and `git fetch upstream`. Each names its command; a fresh read supersedes it.

- **Main:** `origin/main` is at `d1ca486d7`, the merge of #2867 (`git log --oneline -1 origin/main`). The `CI` push run for that commit was still pending when read (`gh run list --workflow ci.yml --branch main`), so its result is UNKNOWN. Two pull requests are open: #2871 (`claude/nodeundo`, #2823) and #2799, a Dependabot bump of `postcss-selector-parser` (`gh pr list --state open`). 64 issues are open (`gh issue list --state open --limit 200`).

- **Public releases:** v0.1.1 (published 2026-12-16T12:19:48Z), v0.1.2 (2026-12-16T23:53:15Z) and v0.1.3 (2026-12-17T13:59:18Z, marked Latest) (`gh release list`). v0.1.3 is not a draft or prerelease and targets `e69ebe03e` (`gh release view v0.1.3`). No later release exists. `package.json` and `src-tauri/tauri.conf.json` still read `0.1.3` (`grep`), and `v0.1.3..origin/main` is 1,221 commits (`git rev-list --count`). The fork has a real user base and card-facing parity ranks high (MC-15970, MC-15971). Installed Android data carries forward (MC-350).

- **Parity work merged 2026-12-24** (`gh pr list --state merged`; the listed issues read CLOSED as completed with `gh issue view`): RapidCBS is now upstream's default-on engine (#2858, #2842; MC-15972, MC-15950 to MC-15959) with its third-party notice (#2861, #2860; gaps accepted in MC-16010); move scripts and lorebook scan depth match upstream (#2849); nested low-level trigger runs are bounded by depth (#2852); Lua keeps its globals while the open chat uses Lua triggers (#2853, #2847); custom HTML onboarding data (#2841) and UI (#2859, #2840). The rulings behind it are in #2844. RapidCBS S5 (#2815) is closed as not planned.

- **Open work towards v0.1.4** (`gh issue list --state open` for the issues; `git rev-list --count origin/main..upstream/main` for upstream):
  - Upstream is 7 commits ahead, at `c5c6aa550`. Triage #2863 (#2870, [TRIAGE](stages/2863/TRIAGE.md)) filed two ports: #2868 (bounded multi-pass CBS, which gates v0.1.4; MC-16020, MC-16021) and #2869 (live refresh behind an HTML onboarding; MC-16022). The `git merge -s ours` PR follows both and moves the version suffix to `up2026.12.241`; the suffix on main is still `up2026.10.295` (`version.json`, `appSubVer`).
  - #2845 (Lua time cap, parity S1), #2862 (GPL text and source mirror; deferred by MC-16010) and #2857 (delete the dormant RapidCBS tree) are open. The lane A event log (untracked, not a primary source; read 2026-12-24) records later maintainer answers of that day: #2845 goes into v0.1.4; #2862 goes ahead (licence text in every build, the 0.3.2 source attached to each release); #2857 is to delete the tree, held until the #2868 port and #2862 merge. No MC entry for these was found on main.
  - Device and PC rows are open in #2816 (RapidCBS) and #2855 (sync pull commit).
  - The v0.1.4 release itself has not been published, and the handoff says its approval is the maintainer's. No proposal for it is recorded on main.

- **Other open work** (same read): sync folder #2585 to #2588 and follow-ups #2798, #2806; Node assistant and scheduled runs (for example #2823, #2679, #2611 to #2613, #2715, #2824); Iris v2 (#2377 tracker, #2385, #2461, #2650, #2786, #2832); Hybrid (#2150 campaign, #2192, #2194, #2373); onboarding follow-ups #2850, #2864; follow-up #2865.

- **Sessions in flight:** `git worktree list` shows worktrees `cbspass`, `gpl2862`, `luacap`, `nodeundo`, `onblive`, `onbundo`, `rcbsrows` and `sync5`; of these only `nodeundo` had an open PR (#2871). The lane A event log (untracked, read 2026-12-24) maps them to #2868, #2862, #2845, #2823, #2869, #2850, #2816 and #2585. Whether each session is live is UNKNOWN.

- **CI:** unit tests run in six shards split by recorded duration, with `util/checkShards.mjs` checking coverage (`.github/workflows/ci.yml`; #2867, #2838).

- **Upstream merge record:** the last recorded merge covers `95b12369d..3bf07ec45` ([Upstream-Merges](Upstream-Merges.md)).

- **Dependabot:** 8 open alerts (`gh api repos/yor42/RisuTanium/dependabot/alerts?state=open`). The previous record (2026-12-14) was 0. They have not been triaged; no ticket for them was looked for.

- **In-app update:** verified once per platform, 0.1.1 to 0.1.2, on a Note 9 and Windows x64 ([Findings](Findings-2026-12-17-0.1.2-update-verify.md)). Not rechecked in this pass, and no run to 0.1.3 is recorded here (UNKNOWN).

- **Owed rows from 2026-12-23:** the list is in the [archive](Archive/Live-State-history-2026-12-24.md). Which rows are still owed is UNKNOWN. The 2026-12-24 handoff names further ones ([records handoff](Handoffs/laneA-2026-12-24-records.md)).

- **Records:** this pass folded 39 `Agents/mc` files (172 entries) into Maintainer-Context and regenerated the Decision-Index (6,700 entries, 0 pending; `update-decision-index.ps1 -Check`). Files merged later stay pending.

- **Temporary caps:** four heavy-job slots and `maxImplementationTracks` 14 until 2027-01-03 (MC-14890, MC-14891). Lane A may stage the next ready ticket after each merge without asking until then (MC-15077).

- **Devices and lanes:** read `node .claude/scripts/workflow-control.mjs lease-status` for who holds a Note 9 (not read in this pass). The Fold 7 is never touched ([live checks](../docs/workflow/live-checks.md)). Lane model: MC-4187 to MC-4189.

## Open governance follow-ups

- None carried. The MC-2747 bulk close of old administrative closeouts (MC-2780) ran on 2026-11-20 (#405, commit `a14fb9008`).
