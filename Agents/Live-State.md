# Live State — observed 2026-12-27

Current-state entry point: one current block, rewritten when observations change; history moves to `Agents/Archive/`. It does not supersede maintainer decisions. Authority order is in [README](README.md): GitHub issues and project board 1 on yor42/RisuTanium for ticket status, [Maintainer-Context](Maintainer-Context.md) through the [Decision-Index](Decision-Index.md) for decisions, this file and the latest lane handoffs for current state, [Roadmap](Roadmap.md) as scope history.

The current-state paragraphs and governance follow-ups replaced on 2026-12-27 are archived verbatim in [Archive/Live-State-history-2026-12-27.md](Archive/Live-State-history-2026-12-27.md). The ones replaced on 2026-12-26 are archived verbatim in [Archive/Live-State-history-2026-12-26.md](Archive/Live-State-history-2026-12-26.md). The ones replaced on 2026-12-25 are archived verbatim in [Archive/Live-State-history-2026-12-25.md](Archive/Live-State-history-2026-12-25.md). The ones replaced on 2026-12-24 are archived verbatim in [Archive/Live-State-history-2026-12-24.md](Archive/Live-State-history-2026-12-24.md). The ones replaced on 2026-12-20 are archived verbatim in [Archive/Live-State-history-2026-12-20.md](Archive/Live-State-history-2026-12-20.md). The ones replaced on 2026-12-18 are archived verbatim in [Archive/Live-State-history-2026-12-18.md](Archive/Live-State-history-2026-12-18.md). The ones replaced on 2026-12-17 are archived verbatim in [Archive/Live-State-history-2026-12-17.md](Archive/Live-State-history-2026-12-17.md). The ones replaced on 2026-12-16 are archived verbatim in [Archive/Live-State-history-2026-12-16.md](Archive/Live-State-history-2026-12-16.md). The ones replaced on 2026-12-15 are archived verbatim in [Archive/Live-State-history-2026-12-15.md](Archive/Live-State-history-2026-12-15.md). The ones replaced on 2026-12-14 are archived verbatim in [Archive/Live-State-history-2026-12-14.md](Archive/Live-State-history-2026-12-14.md). The ones replaced on 2026-12-04 are archived verbatim in [Archive/Live-State-history-2026-12-04.md](Archive/Live-State-history-2026-12-04.md). The ones replaced on 2026-12-02 are archived verbatim in [Archive/Live-State-history-2026-12-02.md](Archive/Live-State-history-2026-12-02.md). The ones replaced on 2026-11-27 are archived verbatim in [Archive/Live-State-history-2026-11-27.md](Archive/Live-State-history-2026-11-27.md). Everything below "Current state" up to 2026-11-20 is archived verbatim in [Archive/Live-State-history-2026-11-20.md](Archive/Live-State-history-2026-11-20.md); earlier history in [2026-11-02](Archive/Live-State-history-2026-11-02.md), [2026-10-24](Archive/Live-State-history-2026-10-24.md) and [2026-10-20](Archive/Live-State-history-2026-10-20.md).

## Where current state lives

- **Tickets:** open issues and board 1 on yor42/RisuTanium (always `gh ... --repo yor42/RisuTanium`). Check issue, PR and `git log origin/main` state before offering a ticket.
- **Lanes:** the current tracked lane A handoff is [Handoffs/laneA-2026-12-24-records.md](Handoffs/laneA-2026-12-24-records.md); lane A's working handoffs and event log (`laneA-2026-12-24.md`, `laneA-2026-12-26.md`) are untracked files in the main checkout. A session's own MC block and device rows are in its PR (MC-2713).
- **Governance:** governance v2 (MC-2744 to MC-2753 and MC-2775 to MC-2781, rolled out 2026-11-20 as staged docs PRs): [AGENTS](../AGENTS.md), [CLAUDE](../CLAUDE.md), [gates](../docs/workflow/gates.md) (approval matrix, size tiers, follow-up policy, CI ownership), [records](../docs/workflow/records.md), [ownership](../docs/workflow/ownership.md), [routing](../docs/workflow/routing.md), [live checks](../docs/workflow/live-checks.md) (device checklist and row template).

## Current state

All statements below were observed on 2026-12-27 between about 09:15 and 09:30 KST, from the worktree `claude/records16` after `git fetch origin main` and `git fetch upstream main`. Each names its source; a fresh read supersedes it.

- **Latest release: 0.1.5**, published 2026-12-25T14:38:16Z, marked Latest, tag `v0.1.5` = `038304591` (`gh release list`, `git ls-remote`). What it holds and how it was checked is in the [archived paragraphs](Archive/Live-State-history-2026-12-27.md).

- **Next release: 0.1.6**, issue #3041, which records the maintainer's approval to prepare it on 2026-12-27. It lists what is owed before publishing: a real-app check of the new storage of kept replies (#2961), one run with a real Claude key (maintainer), and checks of the draft before it is published.

- **Data format, must be in the 0.1.6 notes:** after #3018, once a chat with kept rerolls and long-term memory is changed, 0.1.3 to 0.1.5 cannot open that data or restore an `.rtb` made from it; they ask for an update and change nothing (MC-16681, MC-16684, PR #3018). The reader (#3011) and the writer (#3018) are both on `main`.

- **On `main` after 0.1.5** (`git log --first-parent 038304591..origin/main`, merged PRs), in short: scheduled runs on a Node server can pause, ask before a folder change and go on (#3003, #3015, #3034) and use MCP sign-ins (#3014); MCP servers that are programs on Node behind an opt-in (#3030); speech servers through the server on Node pages (#3013); early speech and live Hybrid replies with tools on OpenAI and Claude (#2994, #3017, #3036); Claude background tasks with batching (#3027); sync folder retention, clean-up and faster flush (#2993, #3023, #3029); Windows notifications (#3037) and Android reminders with the app closed (#2975); a safe reopen for a chat that ran out of memory (#2970); Hybrid workspaces changed in two tabs merge (#2971); Back closes the open layer (#3004); emotion images for assistants (#3009); folder Undo fixes (#3019, #3028). The items merged before 2026-12-26 00:15 are in the [archived paragraphs](Archive/Live-State-history-2026-12-27.md) and are unreleased too. #3041 says the notes must also name a fixed fault: scheduled runs on a Node server never sent the schedule's own message to the model (0.1.4 and 0.1.5).

- **Main:** `origin/main` is `160e51bcb`, the merge of #3034; its `CI` push run and a scheduled `CodeQL` run succeeded (`gh run list`).

- **Upstream:** 0 commits ahead (`git rev-list --count origin/main..upstream/main`); `upstream/main` is `d7eba8929`. Dependabot: 0 open alerts.

- **Sessions in flight** (`git worktree list`; tickets from lane A's untracked event log): `syncui` #2587, `speakerown` #2924 and #2580, `schedsteps` #2611 and #2570, `hybgoogle` #3001, `replyclick` #3040, `rel016` and `rel016rows` for #3041, `desktools` for #2603; `voyagefloor` for #2682. `records16` is the change that wrote this page. `styleperf` (#2875) stays parked until about 2027-01-15, with an unpushed local branch to keep (MC-16390, whose entry is only on that branch).

- **Waiting outside the project:** #2964 and #2911 need a RapidCBS version with the fix asked for in panpka/rapidcbs#43.

- **Sync folder pages** (#2587) are not reachable by users: PR #3039 is a draft, the first of three, and #3041 says they stay hidden in 0.1.6.

- **Open pull requests** (`gh pr list`): the drafts #3039 and #3043 (#3041). **Open issues:** 28 (`gh issue list --state open`). Three of them, #3042, #3040 and #2964, had no card on board 1.

- **Records:** the fold that wrote this page leaves no file in `Agents/mc/` pending on `main`; running tickets write their files on their own branches.

- **Temporary limits until 2027-01-03:** `maxImplementationTracks` 14 (MC-14891); lane A stages the next ready ticket after each merge without asking (MC-15077). On YOR-LAPTOP one heavy job runs at a time, from 10 GB free RAM and 20 GB free commit (the maintainer's answer to lane A on 2026-12-26, recorded in its event log), and type checks and full test runs go to GitHub CI. The temporary caps are to be reverted on 2027-01-04 (MC-14892; lane A has a reminder).

- **Devices:** the standing permission for the Tab S9 test-folder checks is active since #3032 merged (MC-16441, [live checks](../docs/workflow/live-checks.md)); every other tablet run is asked (MC-2776). The Fold 7 is never touched by agents.

- **Owed rows:** the PC rows D4, D4b, D10, the choice half of D15, D16, D17 and D18 of the sync folder ([handoff](stages/410/STAGE_HANDOFF-S5.md); given to #2587), its D13 ([handoff](stages/410/STAGE_HANDOFF-S6.md)), and the device rows of #2555 and #2305. Also owed: a sync folder pull of a converted chat between two PCs (#2961); a real Linux Node server on a disk that ignores letter case, and the changed-files panel on a phone (#2951); rows DR-9 and DR-10 of #2192; rows D1 to D4 of #2923 (given to #2924).

## Open governance follow-ups

- None carried.
