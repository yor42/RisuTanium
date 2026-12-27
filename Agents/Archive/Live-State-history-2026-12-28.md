# Live State history, replaced on 2026-12-28

The "Current state" and "Open governance follow-ups" sections of [Live-State](../Live-State.md) as observed on 2026-12-27, verbatim. Links are as written there, so relative paths start at `Agents/`. Newer observations are in Live-State.

## Current state

All statements below were observed on 2026-12-27: those on the release, `main`, upstream, open pull requests, issues and worktrees at about 20:45 KST from the worktree `claude/rel016-after`, the others between about 09:15 and 09:30 KST from `claude/records16`. Each names its source; a fresh read supersedes it.

- **Latest release: 0.1.6**, published 2026-12-27T11:27:46Z, marked Latest, tag `v0.1.6` = `85fd31b75` (`gh release list`). Checked before publishing on Windows, a Note 9 and a Node server, and by both update offers afterwards: [ROW-W1-N1](stages/3041/ROW-W1-N1.md), [ROW-A1](stages/3041/ROW-A1.md). The server image `ghcr.io/yor42/risutanium:v0.1.6` is published for amd64 and arm64 and is `latest` (run 52101618254); nobody has started it. 0.1.5 is `038304591`.

- **Release 0.1.6 leftovers** (#3041): the start at sign-in with the tray icon (PRECHECKS section 6, W1 step 5) was never run on a release build and needs the maintainer, as does the update of their own phone. No next release is planned in a ticket.

- **Data format since 0.1.6:** once a chat with kept rerolls and long-term memory is changed, 0.1.3 to 0.1.5 cannot open that data or restore an `.rtb` made from it; they ask for an update and change nothing (MC-16681, MC-16684, PR #3018). The release notes and the wiki say so. The reader (#3011) cannot be reverted any more. All differences to 0.1.5: [DATA-COMPARISON](stages/3041/DATA-COMPARISON.md).

- **On `main` after 0.1.6** (`git log --first-parent 85fd31b75..origin/main`, merged PRs), in short: an auto-approve choice for tool calls per chat or assistant (#3060); Hybrid replies with tools stream on Google, Vertex, DeepSeek, OpenRouter and Custom (#3066, #3081); one speaker for the Hybrid chat and Quick Chat (#3070); scheduled replies keep their tool steps (#3069); many limits lifted or made settings (#3062, #3065, #3078, #3080); a notice in Roleplay chats for a waiting question (#3076); background requests are not offered the tools of the chat (#3073); a stored call of an undeclared tool is sent as text (#3082); sync folder clean-up, repair and names, still hidden (#3061, #3068).

- **Main:** `origin/main` is `b33d16e5b`, the merge of #3082. Its `CI` run had not ended; the one of `f0287f345` before it succeeded (`gh run list`).

- **Upstream:** 0 commits ahead (`git rev-list --count origin/main..upstream/main`); `upstream/main` is `d7eba8929`. Dependabot: 0 open alerts.

- **Sessions in flight** (`git worktree list`): `desktoolsa` (draft #3079, #3045), `limits3` and `limits4` (#3057, #3056, #3058), `syncui3` (draft #3074, #2587), `voiceind` (draft #3077, #2925), `rel016` (#3041, this change). `styleperf` (#2875) stays parked until about 2027-01-15, with an unpushed local branch to keep (MC-16390, whose entry is only on that branch).

- **Waiting outside the project:** #2964 and #2911 need a RapidCBS version with the fix asked for in panpka/rapidcbs#43.

- **Sync folder pages** (#2587) are not reachable by users: 0.1.6 does not show them, checked in the installed app on Windows and Android. Draft #3074 is to show the row in every build.

- **Open pull requests** (`gh pr list`): the drafts #3074, #3077 and #3079. **Open issues:** 25 (`gh issue list --state open`).

- **Records:** `Agents/mc/` on `main` holds entries of merged tickets that wait for the next fold.

- **Temporary limits until 2027-01-03:** `maxImplementationTracks` 14 (MC-14891); lane A stages the next ready ticket after each merge without asking (MC-15077). On YOR-LAPTOP one heavy job runs at a time, from 10 GB free RAM and 20 GB free commit (the maintainer's answer to lane A on 2026-12-26, recorded in its event log), and type checks and full test runs go to GitHub CI. The temporary caps are to be reverted on 2027-01-04 (MC-14892; lane A has a reminder).

- **Devices:** the standing permission for the Tab S9 test-folder checks is active since #3032 merged (MC-16441, [live checks](../docs/workflow/live-checks.md)); every other tablet run is asked (MC-2776). The Fold 7 is never touched by agents.

- **Owed rows:** the PC rows D4, D4b, D10, the choice half of D15, D16, D17 and D18 of the sync folder ([handoff](stages/410/STAGE_HANDOFF-S5.md); given to #2587), its D13 ([handoff](stages/410/STAGE_HANDOFF-S6.md)), and the device rows of #2555 and #2305. Also owed: a sync folder pull of a converted chat between two PCs (#2961); a real Linux Node server on a disk that ignores letter case, and the changed-files panel on a phone (#2951); rows DR-9 and DR-10 of #2192; rows D1 to D4 of #2923 (given to #2924).

## Open governance follow-ups

- None carried.
