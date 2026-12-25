# Live State — observed 2026-12-25

Current-state entry point: one current block, rewritten when observations change; history moves to `Agents/Archive/`. It does not supersede maintainer decisions. Authority order is in [README](README.md): GitHub issues and project board 1 on yor42/RisuTanium for ticket status, [Maintainer-Context](Maintainer-Context.md) through the [Decision-Index](Decision-Index.md) for decisions, this file and the latest lane handoffs for current state, [Roadmap](Roadmap.md) as scope history.

The current-state paragraphs and governance follow-ups replaced on 2026-12-25 are archived verbatim in [Archive/Live-State-history-2026-12-25.md](Archive/Live-State-history-2026-12-25.md). The ones replaced on 2026-12-24 are archived verbatim in [Archive/Live-State-history-2026-12-24.md](Archive/Live-State-history-2026-12-24.md). The ones replaced on 2026-12-20 are archived verbatim in [Archive/Live-State-history-2026-12-20.md](Archive/Live-State-history-2026-12-20.md). The ones replaced on 2026-12-18 are archived verbatim in [Archive/Live-State-history-2026-12-18.md](Archive/Live-State-history-2026-12-18.md). The ones replaced on 2026-12-17 are archived verbatim in [Archive/Live-State-history-2026-12-17.md](Archive/Live-State-history-2026-12-17.md). The ones replaced on 2026-12-16 are archived verbatim in [Archive/Live-State-history-2026-12-16.md](Archive/Live-State-history-2026-12-16.md). The ones replaced on 2026-12-15 are archived verbatim in [Archive/Live-State-history-2026-12-15.md](Archive/Live-State-history-2026-12-15.md). The ones replaced on 2026-12-14 are archived verbatim in [Archive/Live-State-history-2026-12-14.md](Archive/Live-State-history-2026-12-14.md). The ones replaced on 2026-12-04 are archived verbatim in [Archive/Live-State-history-2026-12-04.md](Archive/Live-State-history-2026-12-04.md). The ones replaced on 2026-12-02 are archived verbatim in [Archive/Live-State-history-2026-12-02.md](Archive/Live-State-history-2026-12-02.md). The ones replaced on 2026-11-27 are archived verbatim in [Archive/Live-State-history-2026-11-27.md](Archive/Live-State-history-2026-11-27.md). Everything below "Current state" up to 2026-11-20 is archived verbatim in [Archive/Live-State-history-2026-11-20.md](Archive/Live-State-history-2026-11-20.md); earlier history in [2026-11-02](Archive/Live-State-history-2026-11-02.md), [2026-10-24](Archive/Live-State-history-2026-10-24.md) and [2026-10-20](Archive/Live-State-history-2026-10-20.md).

## Where current state lives

- **Tickets:** open issues and board 1 on yor42/RisuTanium (always `gh ... --repo yor42/RisuTanium`). Check issue, PR and `git log origin/main` state before offering a ticket.
- **Lanes:** the current tracked lane A handoff is [Handoffs/laneA-2026-12-24-records.md](Handoffs/laneA-2026-12-24-records.md); lane A's working handoff and event log is an untracked file in the main checkout. A session's own MC block and device rows are in its PR (MC-2713).
- **Governance:** governance v2 (MC-2744 to MC-2753 and MC-2775 to MC-2781, rolled out 2026-11-20 as staged docs PRs): [AGENTS](../AGENTS.md), [CLAUDE](../CLAUDE.md), [gates](../docs/workflow/gates.md) (approval matrix, size tiers, follow-up policy, CI ownership), [records](../docs/workflow/records.md), [ownership](../docs/workflow/ownership.md), [routing](../docs/workflow/routing.md), [live checks](../docs/workflow/live-checks.md) (device checklist and row template).

## Current state

All statements below were observed on 2026-12-25 between about 11:10 and 11:30 KST (the issue list, sessions and server image at about 11:30), from the worktree `claude/records14` after `git fetch origin main` and `git fetch upstream`. Each names its source; a fresh read supersedes it.

- **Latest release: 0.1.4.** Published 2026-12-25T02:02:16Z, marked Latest, not a draft or prerelease, tag `v0.1.4` = `5c72b686f` (`gh release view v0.1.4`, `gh release list`). Android version code 1004, home-screen suffix `up2026.12.241`. 33 assets, among them the signed APK, both update files and `rapidcbs-0.3.2-source.zip`. Earlier releases: v0.1.1 to v0.1.3. The merge freeze for the release is over (lane A event log).

- **What 0.1.4 holds, in short** (the published release notes): RapidCBS as the default card-macro engine with a legacy switch; character onboarding; assistants with memory notes, and Iris as a built-in assistant; scheduled messages (off by default); replies that keep running on Android when the app is left; desktop folder access, Quick Chat shortcut and tray; Utility and scheduled messages on a Node server with a paired runner.

- **Install over 0.1.3 (MC-350):** 17 of 17 rows passed on the two Note 9 phones with synthetic data, with named limits ([Findings](Findings-2026-12-25-0.1.4-install-over.md), #2914, closed). The maintainer then updated the Fold 7 through the in-app offer without data loss (maintainer's report of 2026-12-25, as recorded in the lane A event log and in #2918).

- **Still unverified for 0.1.4:** the in-app update on Windows, the desktop parts new in this release, and the server Docker image (#2918). The `Publish server Docker image` run 51706173546 was still in progress when read. #2912 (the release ticket) is still open.

- **Main:** `origin/main` is at `66924a127`, the merge of #2915 (#2857, the old RapidCBS tree is deleted). Its `CI` push run was pending when read, so its result is UNKNOWN. No pull request is open (`gh pr list --state open`). 68 issues are open (`gh issue list --state open --limit 300`).

- **Upstream:** 2 commits ahead (`git rev-list --count origin/main..upstream/main`), Tauri package pins and version 2026.12.242, ticket #2919. The last recorded merge covers upstream up to `c5c6aa550` ([Upstream-Merges](Upstream-Merges.md), #2895).

- **Sessions in flight** (`git worktree list`; ticket mapping from lane A's untracked wave list): `sync5` #2585, `oomloop` #2901, `iristitle` #2917, `plugstop` #2891, `studioq` #2864 and #2910, `convconflict` #2699, `upstream242` #2919, `records14` #2920, `safdocs` #2592, `jdkpath` #2909, `winupdate` #2918, `undonote` #2888. `styleperf` (#2875) is parked until about 2027-01-15 by the maintainer, with an unpushed local branch to keep (lane A event log, MC-16390). Whether each of the others is live is UNKNOWN.

- **Open areas** (`gh issue list --state open`):
  - Release follow-ups: #2918, #2917, #2901, #2904, #2905, #2911, #2875, #2909, #2922.
  - Sync folder: #2585 to #2588, #2798, #2806, #2884, #2908.
  - Node assistants and scheduled runs: #2456, #2458, #2459, #2570, #2610, #2611, #2613, #2621, #2623, #2679, #2715, #2824.
  - Iris v2: #2377 (tracker), #2385, #2461, #2650, #2832.
  - Hybrid: #2150 (campaign), #2192, #2194, #2373, #2600 to #2603, #2667, #2923 to #2925.
  - Studio and plugins: #2864, #2910, #2891.

- **Dependabot:** 0 open alerts (`gh api repos/yor42/RisuTanium/dependabot/alerts?state=open`).

- **CI:** unit tests run in six shards split by recorded duration, with `util/checkShards.mjs` checking coverage (`.github/workflows/ci.yml`).

- **Records:** this pass folded 12 `Agents/mc` files (53 entries) into Maintainer-Context and regenerated the Decision-Index (6,753 entries). `Agents/mc/sync5.md` (10 entries) stays pending while #2585 runs (`update-decision-index.ps1 -Check`).

- **Temporary caps:** four heavy-job slots and `maxImplementationTracks` 14 until 2027-01-03 (MC-14890, MC-14891); lane A may stage the next ready ticket after each merge without asking until then (MC-15077). On YOR-LAPTOP, lane A's common staging rules currently allow one heavy job at a time, because of RAM (untracked scratch file).

- **Devices and lanes:** `node .claude/scripts/workflow-control.mjs lease-status --pool note9` showed `29f3cde9193f7ece` leased by `oomloop` (#2901) and `2ac80128013f7ece` free. The Fold 7 is never touched by agents ([live checks](../docs/workflow/live-checks.md)). Lane model: MC-4187 to MC-4189.

- **Owed rows from before the release:** which rows from 2026-12-23 are still owed is UNKNOWN (see the [2026-12-24 archive](Archive/Live-State-history-2026-12-24.md)).

## Open governance follow-ups

- None carried.
