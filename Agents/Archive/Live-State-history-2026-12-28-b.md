# Live State history, replaced on 2026-12-28 (second refresh)

The "Current state" and "Open governance follow-ups" sections of [Live-State](../Live-State.md) as observed on 2026-12-28 between about 00:00 and 00:15 KST, verbatim. Links are as written there, so relative paths start at `Agents/`. Newer observations are in Live-State.

## Current state

All statements below were observed on 2026-12-28 between about 00:00 and 00:15 KST, from the worktree `claude/records17`. Each names its source; a fresh read supersedes it.

- **Latest release: 0.1.6**, published 2026-12-27T11:27:46Z, marked Latest, tag `v0.1.6` = `85fd31b75` (`gh release list`). Checked before publishing on Windows, a Note 9 and a Node server, and by both update offers afterwards: [ROW-W1-N1](stages/3041/ROW-W1-N1.md), [ROW-A1](stages/3041/ROW-A1.md). The server image `ghcr.io/yor42/risutanium:v0.1.6` is published for amd64 and arm64 and is `latest` (run 52101618254); nobody has started it. 0.1.5 is `038304591`.

- **Release 0.1.6 leftovers** (#3041): the start at sign-in with the tray icon (PRECHECKS section 6, W1 step 5) was never run on a release build and needs the maintainer, as does the update of their own phone. No next release is planned in a ticket.

- **Data format since 0.1.6:** once a chat with kept rerolls and long-term memory is changed, 0.1.3 to 0.1.5 cannot open that data or restore an `.rtb` made from it; they ask for an update and change nothing (MC-16681, MC-16684, PR #3018). The release notes and the wiki say so. The reader (#3011) cannot be reverted any more. All differences to 0.1.5: [DATA-COMPARISON](stages/3041/DATA-COMPARISON.md).

- **Sync folder (desktop):** #3074 merged on 2026-12-27 and closed #2587 (`gh pr view 3074`). The "Sync folder" row shows in every build from `main`; 0.1.6 does not have it. From the first release with it on, every later build has to read its sync record and folder format (MC-350). Never tested with a real sync app: the automatic delete of unused files (MC-17173); not tested at all: sync apps other than MEGA, network drives, macOS and Linux (MC-17172, PR #3074). Android is still unbuilt (#2588, sizing only).

- **Before the next version is built:** #2806 should be merged, because the sync folder ships with that version (lane A's handoff, untracked). It covers a power cut within seconds after a pull, which can revert browser-side stores that the next Sync would then publish (the issue). It was open and had no pull request (`gh issue view 2806`, `gh pr list`).

- **On `main` after 0.1.6** (`git log --first-parent 85fd31b75..origin/main` and the PR texts), in short: an auto-approve choice for tool calls per chat or assistant (#3060); Hybrid replies with tools stream on Google, Vertex, DeepSeek, OpenRouter and Custom (#3066, #3081); NanoGPT, Ollama and Mistral work in Utility and Hybrid, the last two for chat only (#3089); one speaker for the Hybrid chat and Quick Chat, a speaking mark and a speaking style (#3070, #3077); desktop schedules run with tools and ticked online servers and can use the assistant's remembered folders (#3079, #3087); scheduled replies keep their tool steps (#3069); many limits lifted or made settings, own programs for local MCP servers and a per-plugin switch for Hybrid and assistant requests among them (#3062, #3065, #3078, #3080, #3086); a system notice in Roleplay chats for a waiting question (#3076); background requests are not offered the tools of the chat (#3073); a stored call of an undeclared tool is sent as text (#3082); the sync folder row and the work behind it (#3061, #3068, #3084, #3074).

- **Main:** `origin/main` is `88a562fe3`, the merge of #3089. Its `CI` run was pending and the one of `d8039ef2d` was in progress; the run of `eb553ba26` succeeded (`gh run list`).

- **Upstream:** 0 commits ahead (`git rev-list --count origin/main..upstream/main`); `upstream/main` is `d7eba8929`. Dependabot: 0 open alerts.

- **Sessions in flight** (`git worktree list`, `gh pr list`; ticket mapping from lane A's untracked handoff): `limits3` (#3085, #3057 L14), `limits5` (draft #3088, #3056 part 3), `limits6` (#3056 L2 group 2, branch `claude/limits6b`, no pull request yet), `schedpause` (#3046), `syncrevert` (#2806), `syncandroid` (#2588 sizing), `records17` (this change). `styleperf` (#2875) stays parked until about 2027-01-15, with an unpushed local branch to keep (MC-16390, whose entry is only on that branch).

- **Waiting outside the project:** #2964 and #2911 need a RapidCBS version with the fix asked for in panpka/rapidcbs#43.

- **Open pull requests** (`gh pr list`): #3085 (ready for review since about 00:10) and the draft #3088. **Open issues:** 22 (`gh issue list --state open`).

- **Records:** this change folds the 24 `Agents/mc` files that were on `main` (106 entries). Later entries of the `limits3` and `limits6` sessions go into new `-s2` files (lane A's handoff) and wait for the next fold.

- **Temporary limits until 2027-01-03:** `maxImplementationTracks` 14 (MC-14891, `.claude/workflow-policy.json`); lane A stages the next ready ticket after each merge without asking (MC-15077). On YOR-LAPTOP one heavy job runs at a time, from 14 GB free RAM and 20 GB free commit since 2026-12-27 12:04 (lane A's handoff, untracked: raised from 10 GB under the maintainer's rule of 2026-12-26), and type checks and full test runs go to GitHub CI. The temporary caps are to be reverted on 2027-01-04 (MC-14892; lane A has a reminder).

- **Devices:** the standing permission for the Tab S9 test-folder checks is active since #3032 merged (MC-16441, [live checks](../docs/workflow/live-checks.md)); every other tablet run is asked (MC-2776). The Fold 7 is never touched by agents.

- **Owed rows and checks:** a sync folder pull of a converted chat between two PCs (#2961); a real Linux Node server on a disk that ignores letter case, and the changed-files panel on a phone (#2951); rows DR-9 and DR-10 of #2192; the device rows of #2555 and #2305; starting an added MCP program in the real desktop app (PR #3080); the waiting-dialog notice on a real Windows and Android build (PR #3076); the release check of #3066 (Google and Vertex, seven rows in [its handoff](stages/3001/STAGE_HANDOFF.md)) and of #3081 with real providers, which needs the maintainer's consent and key (PR #3081). The sync folder rows D4, D4b, D10, D15 to D18 and D13 that were listed as owed have been run or waived ([PC rows](stages/410/S7-pc-rows-3.md), [D13](stages/410/S7-D13.md), MC-17173), and D1 to D4 of #2923 passed on a Note 9 ([rows](stages/2924/ROWS.md); its 25 ms reading-cost mark is not confirmed).

## Open governance follow-ups

- None carried.
