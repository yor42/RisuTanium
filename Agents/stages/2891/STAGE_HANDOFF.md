# #2891 stage handoff (2026-12-25)

One stage, one PR (branch `claude/plugstop`). Tier 1: nothing is persisted and no critical contract changes. Decisions: MC-16320 to MC-16325 (`Agents/mc/plugstop.md`). Plan with six amendments: `gate/plan.md`. Reviews: `gate/gate2-r1.md` to `gate2-r6.md`, `gate/advisor1.md`.

## What was built
- The slow-plugin toast has a "Stop for this session" button. It ends that plugin until the app restarts; its saved switch stays on and its row under Plugins says so.
- A message waiting on the stopped plugin goes on without it. If the plugin is the AI model, the send ends with an error.
- A plugin reload (any plugin switched, added, updated or removed, or asked for by a plugin) ends every message in progress. What was received is kept, nothing more is asked of the AI, and one error shows.

## Design
- A stopped or reloaded plugin's pending callbacks are settled by the host (`factory.ts`). What a cut callback answers is attached to it in `callbackStopAnswers.ts`; plugins remove registrations by identity, so callbacks are never wrapped again.
- `pluginSessionStop.ts` remembers stopped plugins by name and script, in memory only.
- `pluginReload.ts` holds the reload rule. A send is stamped with the reload count when it starts, on its signal and on its own copy of its origin object. A stamp older than the count means "send nothing more" (`sendBlockedByReload`). It never means "this request was cut" (`sendEndedByReload`), so an arrived reply stays a success.
- Requests without a signal are recognised by `subject.origin`. A new request that a send can make and that passes neither `requestChatData` nor the body interceptors must ask `sendBlockedByReload` itself. Missing that was the cause of the review findings in rounds 2 to 5.
- Utility, scheduled and Iris runs are never stamped. They end only when a plugin hook they wait on is cut.

## Reviews
Gate 2 rounds 1 to 5 [REJECT], round 6 [EDITORIAL]. After round 3 the senior-advisor replaced marks at each wait by the stamp at the start of a send; the maintainer chose the wider rule (MC-16324). Round 5 lists every network request a send can reach.

## Not verified
- No device run, no build. The German and Vietnamese button labels are the longest and have not been seen on a phone.
- Type check and full suite: see the PR's CI.

## Known limitations
See the PR body; the request list is at the end of Amendment 6.

## Next
Lane A merges on green CI and removes the worktree. No follow-up stage.
