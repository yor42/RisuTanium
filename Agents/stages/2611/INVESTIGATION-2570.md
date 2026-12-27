STATUS: COMPLETE (source reading only; nothing executed). #2570's gap is narrower than a "lost reply"; a runner committer is not a small change.

## Summary
- Snapshot: worktree schedsteps, 160e51bcb, clean. TRACED = read in source; INFERRED = reasoning. No tests, server or live run.
- Blocking caveat for option A: the runner key cannot list, read or consume outbox records today, and a commit cannot be limited to one conversation.
- Most serious new case under A (TRACED path, not run): an attended page with its own change to the same conversation gets the conflict rows; "keep mine" drops the runner's copy after the runner consumed the record, so the reply is gone.

## Refuted or outdated premises
1. "Two open pages: fixed by #2571" is incomplete. #2571 left identical racing imports parking (MC-14673). MC-15121 (Maintainer-Context:60200, built in 7d3e54649) makes them converge: `sameContent`, fastForward/conversationMerge.ts:172-185, ignores only turn `at` and record `updatedAt`. Any other difference, including a different set of imported records, is still both-changed. Agents/stages/2571/STAGE_HANDOFF.md still lists the old limitation.
2. A read-only overlay (B) is not server-free: GET outbox list and body use `checkViewerKey`, which answers 403 to the runner key (server.cjs:2675-2683, 2785-2791). Only append is runner-allowed (2768).
3. B was already offered: MC-14951 chose "Accept it" over "Build a pending overlay now". "No overlay is built." Building B needs a new ruling.
4. "Smallest interval": there is none below a day per schedule. Triggers are wall-clock `once|daily|weekdays|weekly` (scheduleRunRule.ts:11-13). Several schedules may target one conversation a minute apart.
5. #2570 was offered for closing on 2026-12-26 and kept open (MC-16773, Agents/mc/reviewrule.md).

## Findings
### Q1. What one lifted pass would commit (TRACED unless marked)
- `noCommit` returns `withheld` after read, judge, fast-forward and park (saveLoop.ts:2206-2209). The snapshot's marks are dropped, not folded back (saveLoop.ts:2610-2614).
- Every pass encodes the whole fixed group and compares it by digest: config (all top-level settings), order, statics, loadouts, presets, plugins, plugin storage, lists, shards, manifest (saveEncoder.ts:25-35 header), and conversations/workspaces. `SavePassRequest` (saveEncoder.ts:38-106) has no conversation-only scope. So no: a commit cannot be limited to one conversation today.
- Characters: only marked, new/unheld, or the idle-net one (saveEncoder.ts:765-785). Once commits are allowed, idle ticks would also write, one resident at a time, any resident whose memory differs from storage (INFERRED from `shapeOf`, saveLoop.ts:1768-1808). Modules only if flagged.
- In-memory changes the runner can hold, all of which a lifted pass would write if they sit in the fixed group:
  - boot install: `prepareDatabase` defaults and migrations, `repairBootDatabase` (character defaults, lorebook and persona repair, persona ids), `checkCharOrder`, `repairBootTree` ids (bootstrap.ts:825-846). Not guarded by runner. Diffs appear mainly for data last written by an older build (INFERRED).
  - `finishBootRepairs` (preset ids, connections migration, dropped Vertex token); `runBootModulePreset` (bootstrap.ts:~525; platform `other` always signals `launch`, so on a fresh marker it can set the module preset; modulePresetLaunch.ts:38-45); `builtinIrisAtBoot` (~541); `assignIds` (597). None runner-guarded.
  - plugins: `loadPlugins` runs on the runner (bootstrap.ts:485; no runner guard found in plugins.svelte.ts:360-371). Whatever a plugin writes to db or plugin storage is included.
  - usage counters: every request calls `recordUsage`/`recordDailyUsage` into `db.statics` and may prune (usageCapture.ts:141-146). The runner accumulates these and discards them on reload. A commit would persist the accumulated delta. The Node intake only adds to the conversation record (`addUsageTo`, utilityConversation.svelte.ts:955), so Node scheduled usage appears never to reach global Usage statistics (INFERRED; side finding, not run).
  - preset sync: `syncActivePresetSlot` runs before every non-tick snapshot, ahead of the noCommit return (saveLoop.ts:2154-2158, globalApi.svelte.ts:1484).
  - skipped on runner: usage retention at boot, chat-draft reconcile, vector sweep, folder journal, reminders, Iris import, MCP token copy, maintenance, thumb sweep (bootstrap.ts:315,618-696,742). `selectedCharID` is -1.
- Marks dropped by earlier withheld passes: irrelevant to the fixed group (digest compare), but a marked character change is not written by a later marked pass unless marked again.
- I did not diff a real runner tree against its stored tree. Observation that settles it: on a scratch server, run one `plan()` on a runner page after boot and after one run, and list the changed unit identities.

### Q2. Two writers (TRACED unless marked)
- The "write lock" is an in-page mutex (`dbWriteLock.acquire`, globalApi.svelte.ts:1588). Across pages only the server serialises: units are create-only, then `store2-commit` is compare-and-written with check-only unit revisions (store2/backend/node.ts `commitOrdinary`; server.cjs `handleWrite` ~3172-3260). Over 59 new units uses a bulk marker (backend/types.ts:83, commit.ts:1042).
- A losing writer re-reads, judges `peer-commit`, and fast-forwards if the line descends (saveLoop.ts:1006-1043, 2162-2201); else parks. The runner page has no `resolve`, so both-changed parks it, and it reloads (runnerBootUi.ts:26-44).
- (a) Attended idle: its feed wakes it; FF takes the conversation (unchanged here). No loss, no park. Exception: other fixed-group differences the runner wrote go through config three-way (delta.ts:52-68); a field both changed differently gives a conflict or park (prepare.ts:1060-1068). Each runner commit can add a restore point (5 min admission, 20 kept; commit.ts:35, commitKey.ts:13).
- (b) Attended holds its own change to the SAME conversation: both-changed. With the dialog: keep mine = runner's turns not taken and overwritten by this page's next commit; record already consumed, so reply lost. Keep theirs = person's edit lost. Keep both = copy, nothing lost. Without the dialog: park, unsaved edit lost on Reload, reply safe (MC-13334 L3). A reply running there: the run waits (MC-15122), then both-changed. Exception: if the page's difference is the same imported pair, it converges. #2235 L1/L4 stand: other Utility forms register no drafts, and `.bin` rescue omits Utility conversations (MC-13334).
- (c) Booting page: its first save finds a descending peer commit and fast-forwards, as (a) (INFERRED; boot path not traced for a commit landing mid-read).
- (d) Same record imported by both: deterministic turn ids `<key>/u`, `<key>/a`; `importScheduledPair` answers `exists` (conversationStore.ts:438-461). Racing identical copies converge (MC-15121), no double. Unequal sets (one side listed earlier, or imported one of two) or any other difference: both-changed, as (b). Consume of an already removed record answers `absent`, which counts as success. A runner consume needs a route change.
- (e) Restore begins: `restoreInProgress()` is a per-page flag, so the runner cannot see another page's restore. The restore first renews the outbox epoch (scheduleState.cjs:470-482), which only append and consume check, not a store2 commit. A runner commit landing before the restore's write is replaced by it (it may survive in restore points). After it, the stamp differs, the runner judges `tree-replaced`, parks and writes nothing (saveLoop.ts:1032-1038). The consume then answers 409 `schedule-outbox-dropped`. Outcome matches MC-14632 (reply belongs to the replaced data). Restore disarms then fails: records are already dropped with a notice, with or without a runner committer.
- (f) Death before commit: record stays, orphan units only; nothing lost. Between commit and consume: next pass gets `exists`, consumes; no double and no second usage count (scheduleIntake.ts:690-700). Rare: if the person deleted those turns meanwhile, the reply is re-imported. While holding the in-page lock: nothing persists server-side. Server death: revision is bumped before content, so a later writer gets 409, never a torn value. Only the bulk path leaves a standing marker; the runner never clears a foreign one and blocks (runnerBootUi.ts `foreignMarker`, `markerOwnerProbe: null`).
- Already protecting: commit-key CAS, FF three-way with revert guard, turn-id dedupe, commit-before-consume (`saveAndWait`, scheduleIntake.ts:712-737), baseline stamp check, restoreGen/epoch on append and consume.

### Q3. Keys and routes for a committing runner (TRACED guard; route list INFERRED)
- Needed: POST `/api/write-checked` for `store2/*` units and `store2-commit`; bulk path also writes the marker on `store2-commit`. Reads and list-prefix are not runner-guarded. Plus GET outbox list/body and DELETE outbox/:key (all viewer-only). Upload, touch, export are not needed for conversation text.
- Today allowed: only `consent/tool-audit.json` and `consent/folder-undo/*` (runnerWriteGuard.cjs `RUNNER_TOOL_KEYS`).
- The same `allow` list serves remove (server.cjs ~2380) and write (3157). Opening `store2/` naively also allows deleting units. With `store2/*` + `store2-commit` open, the runner key can replace or empty the whole profile. The guard would still cover non-store2 keys (assets, legacy files, numbered backups), upload/touch/export, the viewer-only routes not opened, env substitution (server.cjs:1700-1707) and local MCP programs. The runner loads plugins and runs tools, so the backstop for those would then be client code only.
- An unreadable binding already counts as "not runner" for storage (guard header).

### Q4. Does the server know an attended page is open? No (TRACED)
- Only the runner heartbeats (scheduleRunnerBinding.cjs:373-395). No session or last-seen table for viewers.
- Nearest signals: held `/api/store2-feed` long polls (`store2FeedWaiters`, server.cjs ~3318-3400): anonymous, about 25 s each, only while a page is visible (nodePeerFeed.ts header), and the runner page starts the same feed (globalApi.svelte.ts:1400), so it must be told apart via `req.authKeyHash`. `checkAuth` sets that hash on every request, so a last-seen time could be recorded; none is. A hidden but open tab holds no connection and can still hold an edit.

### Q5. How a request is built, and the overlay (TRACED; size INFERRED)
- `promptMessages(copy, saved, extraUserText)` (scheduledRun.ts:464-474): saved turns, labelled, after the compaction point, plus summary, persona, preset; on the runner the schedule text is appended. `scheduledRequestRest.ts` adds only request flags. `saved` is the runner's fast-forwarded tree.
- Three call sites need the overlay: size check `prompt-too-long` (1356), key-reference preview (1408), the real attempt (1784). The resume/continuation path goes through the same attempt.
- Limits: list is `limit` 1..256, no conversation filter (filter on `header.blob.conversationId`); headers up to 32 KiB; body ranges 64 KiB; a body is at most 4 MiB - 64 KiB (bounded to the turn budget, default 256 KiB); schedule routes share 600 requests/min per IP. A normal 1000-token reply is one range.
- To not count twice and to match import: skip a record whose `<key>/u` or `<key>/a` id is in the conversation; use class `deliver` only (not dropped/unreadable); skip `exception-report`; handle `paused-call`/`paused-run` records (steps, possibly no text) and unknown `needs`; order by `slotAt`; add the user turn (`blob.text`) and bounded assistant turn; require equal stamp and conversation id. Order the reads: list the outbox first, then use a tree proven current (`withCurrentTree`) - a consumed record implies its commit already landed, so a record gone between list and body read (404) must lead to a re-read, else that reply is briefly in neither.
- Not covered by an overlay: the conversation token cap reads `record.usage`, which excludes unimported records (scheduledRun.ts:1314-1323); records held for good (conversation full) would still be sent in every request.

### Q6. What a person loses today with no page open (TRACED; likelihood INFERRED)
| Case | What happens | Likelihood |
|---|---|---|
| Next run before any page opens | Request lacks earlier waiting replies (MC-14951) | normal for any recurring schedule with no page opened between runs |
| Reply timestamp | Assistant turn `at` = import time, not run time; user turn = slot time (scheduleIntake.ts:685-687) | normal |
| Reading the reply | Imported on next open (boot/visible); nothing lost | normal |
| Cap 256 records / 64 MiB | Later slot recorded `skipped: outbox-full`, not retried (scheduledRun.ts:1393, 1424-1427). Runs/day default 10, max 50 (scheduleLedger.ts:40), so about 25 days at default, 5 at max, with no page at all; fewer schedules take longer | rare |
| Outbox fills between claim and append | 409 `schedule-outbox-full` is not retried: run `not-delivered`, reply and tokens lost (scheduledRun.ts:2008-2018) | rare |
| Restore | Waiting records dropped with a notice (MC-14632). A page runs its boot intake first, so usually imported beforehand, into data the restore then replaces | rare |
| .bin / .rtb export | Export runs intake first, then confirms only what still cannot import (exportScheduledReplies.ts:42-67) | rare |
| Copy of the save folder | `save/__schedule-outbox/` is inside `save/`, so the copy carries the records and the state file's epoch | no loss (INFERRED) |
- Smallest interval: once a day per schedule; up to 20 schedules by default, 50 max.

## Comparison (sizes are INFERRED estimates)
| | A runner commits imports | B overlay in request | C cap only | D nothing |
|---|---|---|---|---|
| Removes | later-run blindness (after import), late timestamp if run soon, cap pressure | later-run blindness only | cap skips only, further out | none |
| New failure cases | reply lost via "keep mine"; attended parks/conflicts from runner-side config, plugin, statics differences; restore race; marker block; missing "nobody is here" signal | stale or double context if dedupe/read order wrong; record read failures; runs longer, may hit `prompt-too-long` | longer import pass; more disk | none |
| Contracts changed | MC-14630, MC-14823 guard, MC-13334 re-check, no-commit rule, outbox consume auth | outbox read auth for runner; MC-14951 reversed; storage guard and save unchanged | outbox limits | none |
| Rough size | 6-10 prod files, 300-600+ lines plus tests; critical persistence and security | 3-4 prod files, 150-250 lines plus tests | 1 file, a few lines plus tests | 0 |

## Blast radius
- `noCommit`: `grep -rn noCommit src` excluding tests = 3 lines (bootDispatch.ts:449, saveActive.ts:99, saveLoop.ts:2206). COMPLETE.
- `isRunnerPage()` outside tests: bootstrap.ts 8 guards, plus globalApi, mcpOAuthNode, mcpOAuthStore (3), nodePrograms, scheduledRunBoot, nodeStorage. No hit in plugins.
- `refuseRunnerWrite` call sites in server.cjs: 12 (write, remove batch, upload begin/append/commit/abort, touch, export x5).

## Open items / uncertain / not checked
- No execution: the "keep mine" loss, the runner's real diff set, and plugin writes on a runner need a scratch two-page Node run.
- Not traced: fast-forward defer/apply internals, boot read racing a commit, the waiting-call (pause) store's own limits, `bootBaselineStamp` behaviour across a runner reload after a restore, Docker supervisor restart timing, GC interaction with runner-written units.
- Route list for A was derived from the backend's calls, not from a captured request log.
- Request escalation: not required for these facts. If A or B goes to design, a guard or auth widening for the runner key is a security choice for the maintainer (approval matrix).
- Scratch artifacts: this file only. No repository change.
