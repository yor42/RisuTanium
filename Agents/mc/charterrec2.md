# MC entries from the charter v1.2 reconciliation recording session (block 13230-13249, Refs #2150, #2193, #2194)

Recording session `charterrec2`, 2026-12-18. The maintainer answered the six reconciliation questions D1 to D6 of section 6.1 of the charter reconciliation report (prepared at `origin/main` c3d3fc773; kept outside the repository at `%USERPROFILE%\Documents\risutanium-charter-reconciliation\charter-reconciliation-report.md`). The answer was relayed verbatim by lane A on 2026-12-18 (`%TEMP%\risu-b715\charter\decisions-D1-D6.md`, outside the repository). Its opening line: "I select option 1 for D1 through D6 in section 6.1 of charter-reconciliation-report.md (baseline c3d3fc773), with the explicit MC-1010 amendment and the D6 timing and behavior below. D1-D6 here are reconciliation question IDs. Keep them distinct from campaign stages with similar names."

D1 to D6 below are those reconciliation question IDs, not the campaign stages D1-x and D2-x (folder authority and request boundary). Each question is quoted as the report asked it; the maintainer's text under "Maintainer's words" is verbatim. Lines marked "Note (orchestrator, not the maintainer's words)" are this session's reading and decide nothing. The charter itself (`Agents/RisuTanium-Product-Vision-and-Capability-Charter-v1.2.md`, untracked) stays maintainer direction; none of its other proposals is turned into a ruling here. Per the maintainer, no entry records the staging freeze or its removal.

### MC-13230 — Charter D1: ruled fixed limits become adjustable defaults; amends MC-1010 (tool rounds per turn default 25, user-adjustable), 2026-12-18

- Tag: **maintainer ruling** (option 1, the recommended option, with an explicit amendment of MC-1010).
- **Supersedes MC-1010 in part.** Replaced scope: MC-1010's "a fixed budget of 25 rounds per turn, not a setting" for Utility and Hybrid. Kept: 25 as the value (now the default) and the shared parent and child budget (D1: "Preserve the shared parent and child budget"). Outside Utility and Hybrid (MC-1009's other tool loops, for example Iris and the general request path) MC-1010's fixed 25 still applies; D1 does not touch them. MC-1010 itself stays unedited in `Agents/Maintainer-Context.md` (append-only log, `docs/workflow/records.md`); this entry is its superseding link.
- Related: MC-1010, MC-12893 (Q-S3, the child shares the parent's 25 rounds), MC-13140 item 4, MC-12895 item 2, MC-12925, MC-7202, MC-13144, MC-13148 (and addendum), #2193.

**Asked (report section 6.1, D1).** "Charter v1.2 asks that meaningful limits be adjustable. Earlier rulings fixed some values, notably MC-1010 'Fixed 25 rounds' over a user setting. How should those rulings be treated?" Options: 1. "Defaults, adjustable when revised (Recommended)": each ruled value becomes the default; it becomes adjustable when its area is next revised, starting with the 25 rounds in the #2193 implementation; no standalone settings rewrite. 2. "Make rounds adjustable now". 3. "Keep ruled values fixed". **Answer: option 1.**

**Maintainer's words (verbatim).**

> Amend MC-1010. 25 is the default number of tool rounds per user turn in Utility and Hybrid. Users must be able to change it, including above 25. Preserve the shared parent and child budget. A child draws from the remaining configured budget for the originating turn. Starting a child does not grant another full allowance.
>
> Introduce the setting as part of #2193 implementation when authorized. Use 25 for existing configurations with no saved value. Persist the selected value and honor it in execution. Preserve the existing Continue behavior at the effective limit. Do not leave a second fixed ceiling of 25 in a child path.
>
> Apply option 1 to the other limits identified in section 4.1, PC-2, as their respective areas are next revised. Keep the existing values as defaults, including recall count 8, plan size 200, auto-compaction threshold 80% and missed-run grace 15 minutes. Preserve the scope of existing retry rules when exposing adjustable retry limits. This decision changes limit configurability only. It does not authorize new retry categories, repeated mutations or a standalone settings rewrite.

**What is decided (maintainer).**
1. Tool rounds per user turn in Utility and Hybrid: 25 is the default; users can change it, including above 25.
2. The parent and child budget stays shared: a child draws from the remaining configured budget of the originating turn; starting a child grants no new full allowance; no child path keeps a second fixed ceiling of 25.
3. The setting comes with the #2193 implementation, when that is authorized. Existing configurations with no saved value use 25. The chosen value is persisted and honored in execution. The existing Continue behavior is kept at the effective limit.
4. The same treatment (existing value kept as the default, made adjustable) applies to the other PC-2 limits as their areas are next revised: recall count 8 (MC-12895 item 2), plan size 200 (MC-12925), auto-compaction threshold 80% (MC-7202) and missed-run grace 15 minutes (MC-13144). The report's PC-2 list also names the narrow scheduled-run retries (MC-13148 addendum); for retry limits the maintainer's rule is "Preserve the scope of existing retry rules when exposing adjustable retry limits."
5. Out of scope, in the maintainer's words: "This decision changes limit configurability only. It does not authorize new retry categories, repeated mutations or a standalone settings rewrite."

- Note (orchestrator, not the maintainer's words): no upper or lower bound for the round setting was stated; the bounds and the settings surface are #2193 implementation design items for its Gate 1. Until each PC-2 area is next revised, its existing value and behavior stay as implemented. The setting adds a persisted field with a `.bin` round trip (MC-1010's cost note; MC-175), so the #2193 implementation is reviewed as a persisted-format change.
- Maintainer's acceptance check for this ruling (from the same message, "Suggested acceptance checks for Lane A", item 1): "Test tool-round settings below and above 25, including a child run. Verify persistence, the shared budget and the point where Continue appears."

### MC-13231 — Charter D2: ask once about legacy Hybrid chats without file-context markers; nothing ingested until the user includes them, 2026-12-18

- Tag: **maintainer ruling** (option 1, the recommended option).
- Answers the question MC-12897 item 5 left OPEN (legacy unmarked chats; CAND-07, `SPEC-RECONCILIATION.md` QA-2). Related: MC-12897, MC-12701, MC-12780, MC-13232.

**Asked (report section 6.1, D2).** "Hybrid chats saved before the file-context mark existed may hold file text that is not marked. When Hybrid memory is turned on, how should they count?" Options: 1. "Ask when memory is first enabled (Recommended)": one choice at enablement, so nothing is ingested by default. 2. "Treat as clean". 3. "Ineligible". **Answer: option 1.**

**Maintainer's words (verbatim).**

> When Hybrid memory is first enabled, ask whether eligible older chats without file-context markers may be used. Explain the possibility of unmarked file text. Until the user chooses inclusion, do not ingest these chats. Remember the choice. Inclusion remains subject to the normal assistant, project and source boundaries, including D3.

**What is decided (maintainer).**
1. One question, when Hybrid memory is first enabled, whether eligible older chats without file-context markers may be used; it explains that they may hold unmarked file text.
2. Default: these chats are not ingested until the user chooses inclusion. The choice is remembered.
3. Inclusion stays subject to the normal assistant, project and source boundaries, including MC-13232 (D3).

### MC-13232 — Charter D3: unbound Hybrid chats neither read nor feed any assistant's cross-chat memory and are never assigned to the default assistant, 2026-12-18

- Tag: **maintainer ruling** (option 1, the recommended option). Related: MC-12897, MC-12820 (default-assistant Set/Clear buttons left to a later slice), MC-13231; `M1-RESIZE.md` B1-5 (scope only `kind: 'bound'`).

**Asked (report section 6.1, D3).** "Some Hybrid chats have no assistant (unbound or older). Whose memory may they feed?" Options: 1. "None (Recommended)": they recall nothing and are recalled by no assistant. 2. "The default assistant". 3. "Ask per chat". **Answer: option 1.**

**Maintainer's words (verbatim).**

> While a Hybrid chat is unbound, it neither queries any assistant's cross-chat memory nor contributes to it. Never assign it to the default assistant implicitly. Its own conversation history remains available in that chat.

**What is decided (maintainer).**
1. While a Hybrid chat is unbound it does not query any assistant's cross-chat memory and does not contribute to it.
2. It is never assigned to the default assistant implicitly.
3. Its own conversation history stays available in that chat.

- Note (orchestrator): "while ... unbound" leaves binding a chat to an assistant possible; how a later binding affects memory was not asked and is not decided here.

### MC-13233 — Charter D4: assistant-proposed reminders and schedules are created only through a confirmation card; scheduled executions cannot create schedules (Q-R2), 2026-12-18

- Tag: **maintainer ruling** (option 1, the recommended option).
- Answers `BACKGROUND-DIRECTION.md` section 6 Q-R2 (who may create a schedule), which was open. Related: MC-12892 (#2192 is a tool), MC-12894, MC-13209, #2192, #2194.

**Asked (report section 6.1, D4).** "May the assistant create a reminder or schedule from a chat, or only you in a schedules screen?" Options: 1. "Assistant proposes, you confirm (Recommended)": the tool proposes and a confirm card creates it, never silently; schedules cannot create schedules. 2. "Only you, in Settings". 3. "Assistant creates directly". **Answer: option 1.**

**Maintainer's words (verbatim).**

> An assistant may propose a reminder or schedule in chat. The user confirms its creation through a confirmation card. Keep direct user creation available. Scheduled executions cannot create further schedules. Confirmation applies to creation. Do not require another tap at every due time for an already authorized run. Separate tool permissions still apply.

**What is decided (maintainer).**
1. An assistant may propose a reminder or schedule in chat; it is created only when the user confirms it on a confirmation card.
2. Direct user creation stays available.
3. Scheduled executions cannot create further schedules.
4. Confirmation applies to creation: an already authorized run needs no further tap at each due time.
5. Separate tool permissions still apply.

### MC-13234 — Charter D5: the Shared Board comes after B1 core (B1a, B1b); B1 design accounts for authorship, audience-scoped retrieval and invalidation; handovers first, social interaction a distinct remaining outcome, 2026-12-18

- Tag: **maintainer ruling** (option 1, the recommended option). Related: MC-12553, MC-774, MC-350, MC-13209; `CAMPAIGN-MAP.md` B1a, B1b.

**Asked (report section 6.1, D5).** "The Shared Board needs storage, authorship and retrieval that do not exist yet. Hybrid memory (B1) needs similar parts. In what order?" Options: 1. "After B1 core (Recommended)": B1a/B1b first, so the board reuses their note store, invalidation and retrieval; B1's design reserves board needs; a handover-only board follows as the first board milestone. 2. "Handover board in parallel now". 3. "After background stage 2". **Answer: option 1.**

**Maintainer's words (verbatim).**

> Complete B1a and B1b first. During B1 design, account for authorship, audience-scoped retrieval and invalidation after edits or removals so the board can reuse this work. Keep assistant-private memory separate from shared notes.
>
> Deliver user-editable operational handovers first. Track opt-in social interaction as a distinct remaining outcome. The handover board need not wait for unattended execution.

**What is decided (maintainer).**
1. Order: B1a and B1b are completed before the Shared Board.
2. The B1 design accounts for authorship, audience-scoped retrieval and invalidation after edits or removals, so the board can reuse that work.
3. Assistant-private memory stays separate from shared notes.
4. User-editable operational handovers are delivered first. Opt-in social interaction is tracked as a distinct remaining outcome (not closed by the handover board).
5. The handover board need not wait for unattended execution.

### MC-13235 — Charter D6: side conversation in the same Hybrid chat is a required behavior and acceptance criterion of the background-task capability, 2026-12-18

- Tag: **maintainer ruling** (option 1, "side talk only", the recommended option, with the timing and behavior below).
- Related: MC-12898 item k (per-turn boundary), MC-12920, MC-13208, MC-13210, #2193, N9; report section 2 item 5 (one live run per conversation today, `utilityRuns.svelte.ts`).

**Asked (report section 6.1, D6).** "Today a Hybrid chat refuses a new message while a task runs (one live run per chat). When you keep chatting during a task, what should your new messages do?" Options: 1. "Side talk only (Recommended)": the task runs on with its original instructions; your messages get ordinary replies, the task reports back into the chat when done, and Stop cancels it. 2. "Can steer the task". 3. "Wait until it finishes". **Answer: option 1.**

**Maintainer's words (verbatim).**

> Adopt option 1, side conversation, as the required behavior once an assistant can launch a background task and wait for its result. Include this in the design and acceptance criteria of that capability. No separate immediate rewrite of the current foreground loop is requested.
>
> - Once the assistant dispatches authorized work, the waiting task must release the conversation for normal interaction. The user can send messages and receive ordinary replies from the same assistant in the same chat while the task remains pending.
> - Side conversation preserves the assistant's identity and voice. It does not implicitly change, cancel, restart or reauthorize the task. Live task steering remains a separate future question.
> - Keep the task identifiable and cancellable through its own Stop action. Distinguish stopping a foreground response from cancelling the background task.
> - Return the outcome to the originating chat even if the conversation has moved on. Keep intervening messages intact and make the result attributable to the task. Report partial completion, failure or cancellation accurately.
> - Enabling typing alone, queuing all messages until task completion or requiring a second chat falls short of D6. Scheduling model calls on a constrained provider may introduce latency. D6 does not require simultaneous model inference, separate models or concurrent database writers.

**Maintainer's acceptance checks (verbatim, "Suggested acceptance checks for Lane A"; item 1 concerns MC-13230).**

> 1. Test tool-round settings below and above 25, including a child run. Verify persistence, the shared budget and the point where Continue appears.
> 2. Hold a background task pending on a controlled external wait. Ask an unrelated question in the same Hybrid chat. Verify an actual reply arrives before releasing the wait. Then complete the task and verify a single attributable result, intact intervening turns and unchanged original instructions.
> 3. Repeat with task cancellation and with task completion during an ordinary reply. Verify that neither path overwrites the other turn or replays a completed side effect.

**What is decided (maintainer).**
1. Timing: side conversation is required once an assistant can launch a background task and wait for its result; it is part of that capability's design and acceptance criteria. No separate immediate rewrite of the current foreground loop is requested.
2. Behavior: the bullets above, verbatim.
3. Not required: simultaneous model inference, separate models or concurrent database writers. Falls short: typing alone, queuing all messages until completion, or a second chat.
4. Left open: live task steering ("a separate future question").

- Note (orchestrator): #2193 slice 1 (`delegate_task`, a synchronous child inside the parent's foreground turn) launches no background task, so this ruling adds no requirement to slice 1; it binds the background-task and delegation design that first lets an assistant dispatch work and wait for it (for example N9 or a detached task run). Which ticket that is stays lane A's to file.
