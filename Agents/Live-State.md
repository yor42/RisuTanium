# Live State — observed 2026-12-26

Current-state entry point: one current block, rewritten when observations change; history moves to `Agents/Archive/`. It does not supersede maintainer decisions. Authority order is in [README](README.md): GitHub issues and project board 1 on yor42/RisuTanium for ticket status, [Maintainer-Context](Maintainer-Context.md) through the [Decision-Index](Decision-Index.md) for decisions, this file and the latest lane handoffs for current state, [Roadmap](Roadmap.md) as scope history.

The current-state paragraphs and governance follow-ups replaced on 2026-12-26 are archived verbatim in [Archive/Live-State-history-2026-12-26.md](Archive/Live-State-history-2026-12-26.md). The ones replaced on 2026-12-25 are archived verbatim in [Archive/Live-State-history-2026-12-25.md](Archive/Live-State-history-2026-12-25.md). The ones replaced on 2026-12-24 are archived verbatim in [Archive/Live-State-history-2026-12-24.md](Archive/Live-State-history-2026-12-24.md). The ones replaced on 2026-12-20 are archived verbatim in [Archive/Live-State-history-2026-12-20.md](Archive/Live-State-history-2026-12-20.md). The ones replaced on 2026-12-18 are archived verbatim in [Archive/Live-State-history-2026-12-18.md](Archive/Live-State-history-2026-12-18.md). The ones replaced on 2026-12-17 are archived verbatim in [Archive/Live-State-history-2026-12-17.md](Archive/Live-State-history-2026-12-17.md). The ones replaced on 2026-12-16 are archived verbatim in [Archive/Live-State-history-2026-12-16.md](Archive/Live-State-history-2026-12-16.md). The ones replaced on 2026-12-15 are archived verbatim in [Archive/Live-State-history-2026-12-15.md](Archive/Live-State-history-2026-12-15.md). The ones replaced on 2026-12-14 are archived verbatim in [Archive/Live-State-history-2026-12-14.md](Archive/Live-State-history-2026-12-14.md). The ones replaced on 2026-12-04 are archived verbatim in [Archive/Live-State-history-2026-12-04.md](Archive/Live-State-history-2026-12-04.md). The ones replaced on 2026-12-02 are archived verbatim in [Archive/Live-State-history-2026-12-02.md](Archive/Live-State-history-2026-12-02.md). The ones replaced on 2026-11-27 are archived verbatim in [Archive/Live-State-history-2026-11-27.md](Archive/Live-State-history-2026-11-27.md). Everything below "Current state" up to 2026-11-20 is archived verbatim in [Archive/Live-State-history-2026-11-20.md](Archive/Live-State-history-2026-11-20.md); earlier history in [2026-11-02](Archive/Live-State-history-2026-11-02.md), [2026-10-24](Archive/Live-State-history-2026-10-24.md) and [2026-10-20](Archive/Live-State-history-2026-10-20.md).

## Where current state lives

- **Tickets:** open issues and board 1 on yor42/RisuTanium (always `gh ... --repo yor42/RisuTanium`). Check issue, PR and `git log origin/main` state before offering a ticket.
- **Lanes:** the current tracked lane A handoff is [Handoffs/laneA-2026-12-24-records.md](Handoffs/laneA-2026-12-24-records.md); lane A's working handoff and event log is an untracked file in the main checkout. A session's own MC block and device rows are in its PR (MC-2713).
- **Governance:** governance v2 (MC-2744 to MC-2753 and MC-2775 to MC-2781, rolled out 2026-11-20 as staged docs PRs): [AGENTS](../AGENTS.md), [CLAUDE](../CLAUDE.md), [gates](../docs/workflow/gates.md) (approval matrix, size tiers, follow-up policy, CI ownership), [records](../docs/workflow/records.md), [ownership](../docs/workflow/ownership.md), [routing](../docs/workflow/routing.md), [live checks](../docs/workflow/live-checks.md) (device checklist and row template).

## Current state

All statements below were observed on 2026-12-26 between about 00:00 and 00:15 KST, from the worktree `claude/live015` after `git fetch origin main` and `git fetch upstream main`. Each names its source; a fresh read supersedes it.

- **Latest release: 0.1.5.** Published 2026-12-25T14:38:16Z by the maintainer, marked Latest, tag `v0.1.5` = `038304591` (`gh release view v0.1.5`, `gh api .../git/refs/tags/v0.1.5`). Android version code 1005, home-screen suffix `up2026.12.242`. 33 assets. The server image `ghcr.io/yor42/risutanium:v0.1.5` is the same as `:latest`, for amd64 and arm64 (registry read); the published image itself was not started. Earlier releases: v0.1.1 to v0.1.4.

- **What 0.1.5 holds, in short** ([release notes](stages/2955/RELEASE_NOTES_0.1.5.md)): bug-report export without the user's own text; a return to Home after a chat that crashes the app; names on old Iris histories; a restore on Android that leaves the phone's sound alone; Tauri 2.13; a question when two pages of a Node server changed the same conversation.

- **Checks of 0.1.5, all with synthetic data and all PASS:** install over 0.1.4 on a Note 9 and on Windows x64, the Node server swap, and, after publishing, the app's own update offer from 0.1.4 on both ([Android](stages/2955/ROW-A1.md), [Windows and Node](stages/2955/ROW-W1-N1.md), with their limits). The macOS, Linux and Windows ARM builds were checked as files only and never started. The maintainer's own phone is not covered by these checks.

- **On `main` after 0.1.5, for the next release** (`git log --first-parent 038304591..origin/main`): #2940 and #2949, folders that stop answering on a Node server (these two ship together, MC-16500; both are in); #2910, typing lag in Studio's onboarding editor; #2888, Undo names changes that are too old to undo; #2959, arrow keys in the character grid; #2891, "Stop for this session" on the slow-plugin notice, and a plugin reload that ends a message in progress with an error instead of leaving it hanging; #2585, sync folder cases (no screen yet); #2960, the Playground's embedding page no longer changes the memory settings; #2944, corrected CBS descriptions and a clearer message when a stored chat cannot be loaded. The wiki already describes #2960.

- **Main:** `origin/main` is at `18d2b3955`, the merge of #2981. Its `CI` push run had not finished when read, so its result is UNKNOWN; the newest run with a pass or fail result, on `93c9079c0`, is green.

- **Upstream:** 0 commits ahead (`git rev-list --count origin/main..upstream/main`). The last recorded merge covers upstream up to `d7eba8929` ([Upstream-Merges](Upstream-Merges.md)).

- **Sessions in flight** (`git worktree list`; ticket mapping from lane A's untracked wave list; #2962 and the sizing ticket #2621 were started at 00:10): `studioq2` #2864, `pauseb1` #2600, `tabfolder` #2928, `hvearly` #2923, `remindalarm` #2192, `safeopen` #2904, `wsconflict` #2939, `sync6` #2586 and #2908, `folderfix` #2951 and #2938, `oldserver` #2973. `styleperf` (#2875) is parked until about 2027-01-15 by the maintainer, with an unpushed local branch to keep (MC-16390).

- **Batches:** on 2026-12-25 the maintainer asked again for smaller fixes in one area to share one session, one Gate 1 and one Gate 2 (MC-14550). Planned next, each after the ticket that holds its files (#2610 and #2459 wait for #2601, which has not started): #2945 and #2958; #2650 and #2832; #2798, #2884 and maybe #2806; #2667, #2580 and #2934; #2611 and #2570; #2613 and #2679; #2610 and #2459. #2964 and #2911 wait for a RapidCBS version with the fix asked for in panpka/rapidcbs#43.

- **Open pull requests** (`gh pr list`): #2975 (#2192), and the drafts #2971 (#2939) and #2970 (#2904).

- **Issues:** 60 were open before this change (`gh issue list --state open`); #2955 closes with it. Dependabot: 0 open alerts.

- **Records:** `Agents/mc/sync5.md` and `Agents/mc/pgembed.md` are pending for the next fold.

- **Temporary caps:** four heavy-job slots and `maxImplementationTracks` 14 until 2027-01-03 (MC-14890, MC-14891). On YOR-LAPTOP memory allows one heavy job at a time, so type checks and full test runs go to GitHub CI; lane A may stage the next ready ticket after each merge without asking until then (MC-15077).

- **Devices and lanes:** the lease tool has a third pool, `tabs9`, since #2935. A lease does not permit a tablet run: every run is still asked (MC-2776). Once #2928 is built, tested and merged, only its own checks inside the one test folder go without asking. The Fold 7 is never touched by agents ([live checks](../docs/workflow/live-checks.md)). Lane model: MC-4187 to MC-4189.

- **Owed rows:** seven manual PC rows of the sync folder (D4, D4b, D10, the choice half of D15, D16, D17, D18, [handoff](stages/410/STAGE_HANDOFF-S5.md)), and the device rows of #2555 and #2305.

## Open governance follow-ups

- None carried.
