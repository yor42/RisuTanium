# #2940 stage handoff: time limit on the schedule runner's folder and capabilities requests

Date: 2026-12-25. Session: foldertimeout. Base: origin/main e38f4fb99. Branch `claude/foldertimeout` (`Closes #2940`). Decision: MC-16418 (`Agents/mc/foldertimeout.md`, a verbatim copy). MC block 16510 to 16519: unused.

## Completed

- Every request that `folderBackendNode.ts` sends goes through one function (`send`). With a limit set, the limit covers the auth header, the request and the reading of the answer; the request is aborted when it passes.
- `nodeCaps()` has the same limit. On the runner page an unusable answer (a failed read, or no workspace) is dropped as the next tool run starts.
- `bootNodeRunner` sets both limits to 30 s, only for the bound runner. No other page sets one, so attended pages send the same requests as before, with no signal and no timer.

## Facts for #2600

- **What the limit guarantees:** at 30 s the request is aborted, so its connection is free again. A read answers `io`, a write `{ ok: false, unknown: true }`, `readBoundWorkspaceIds` and `nodeWorkspaceRequest` null (the switch reads as off). A write whose auth header arrives after the limit is not sent. The server may still finish a write that was sent.
- **The limit is per request, not per call or run.** Most folder sequences stop at their first failed request. The first write to a folder on a page can spend two limits (about 60 s: the root check of the Undo journal's resolution, then the hash), plus one for each leftover temp file it removes. Requests that succeed slowly add up.
- **Call `forgetUnusableNodeCaps()` once at the start of every run, never within one.** Today the `loopFor` seam in `scheduledRunBoot.ts` does it, and that covers every tool run because `loopFor` is asked once per run. A resumed run that does not go through `loopFor` must call it before its first folder, server or Undo read. A call in the middle of a run could change what the folder tools, the server tools, the Undo limits and the journal's clock see.
- An answer with a workspace is kept for the page's life, so the Undo limits and the clock offset do not change once a run could use its folder.
- `setNodeFolderRequestLimit(ms | null)` and `setNodeCapsLimit(ms | null)` are module state: a test that sets one must reset it. Setting the caps limit also drops the remembered answer.
- With a limit, `nodeWorkspaceRequest` hands on a response whose body is already in memory.
- `Agents/mc/pauseb1.md` can drop its copy of MC-16418 once this PR is merged.

## Changed files

`src/ts/storage/requestLimit.ts` (new), `src/ts/process/mcp/folder/folderBackendNode.ts`, `src/ts/storage/nodeStorage.ts`, `src/ts/process/utility/schedules/scheduledRunBoot.ts`, and tests in `folderBackendNode.test.ts`, `nodeCaps.test.ts`, `nodeRunnerBoot.test.ts` and `nodeRunnerRun.test.ts`.

## Test results

The four test files pass (155 tests). 15 mutants, all killed, among them the unfixed behaviour (no folder limit, no caps limit, an unusable answer kept for the page's life), a limit on every page, a body outside the limit, and asking again within a run. All servers and folders in the tests are synthetic; no real stalled mount was tried.

## Gate 2

`opus-reviewer`, round 1, on the uncommitted diff over e38f4fb99: `[EDITORIAL]`, no substantive finding. F1 (this file said that a dead folder costs one limit per tool call): corrected above. The reviewer also held a replace inside the real Node server past the limit: the journal kept the pending entry and its copy, and Undo restored the old text once the write had finished.

## Known limitations

Legitimate operations that take longer than 30 s now fail in a scheduled run (accepted with MC-16418; figures from the comment on #2940):

- `hash`, and the hash check inside a replace or a move, on a very large file: about 11 GiB on a local disk, or about 350 MiB over a 100 Mbit/s mount (the second is calculated).
- The first growing write of a folder after a server start, which counts every file: roughly 80,000 to 130,000 files, far fewer on a slow network share.
- Any operation that waits behind one of these in the folder's queue.

## Unresolved

- #2949: folders that stop answering can still hold up the server itself. MC-16500 (in the #2600 session's file) wants it in the same release as this fix.

## Next stage

#2600 merges origin/main after this PR and relies on the facts above.
