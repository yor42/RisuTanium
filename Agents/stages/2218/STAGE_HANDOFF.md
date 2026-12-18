# #2218 stage handoff (single stage)

Branch `claude/stall2218`, worktree `.claude/worktrees/stall2218`, base origin/main 5dd7437d7. Fix commit 0b86f95d0 (see `git log` for the records commit on top). MC block 13180-13189: MC-13180 used (`Agents/mc/stall2218.md`).

## Mechanism
A workspace Utility/Hybrid run's end awaited `import('./library/libraryRead')` (memo clear) before `persistSettled()`, `keepAlive.settled()` and `keepAlive.finish()`. On Android the hidden page freezes about 60 s after HOME (the page's periodic bridge calls stop; seen in the #2195 D4 logcat and again in DV-2218-1 rep 1). A non-streamed reply still reaches the frozen page through the native reply route, but the lazy chunk does not load until the page is shown, so the turn stayed unstored and the keep-alive held until foreground. That import was the only await between the reply settling and the settled write (traced by the investigator, confirmed by both gates). Runs without a workspace skip it, which is why they completed hidden. Workspace runs never stream (`streamingPolicy`), so the Streaming setting did not matter.

## Change
- `src/ts/process/utility/utilityConversation.svelte.ts`: the memo clear is `void import(...).then(...).catch(() => { })`, not awaited. The comment states the invariant: nothing between the reply settling and the settled write may wait. A late clear only drops a content-addressed cache entry.
- `src/ts/process/utility/tests/utilityHiddenRunEnd.svelte.test.ts` (new): regression reproducer. The libraryRead factory is held on a gate; the turn must be stored and the send resolved before the gate opens, and the clear runs once after. It fails on the pre-fix base (last stored turn is the user turn, send pending) and passes after.
- `src/ts/process/utility/tests/utilityConversation.test.ts`: the existing memo-clear test waits with `vi.waitFor` (the clear now lands after the send resolves).
- `Agents/stages/2218/PLAN.md`, `DEVICE-R1.md`, this file, `Agents/mc/stall2218.md`.

## Gates and tests
- Tier 1 with the critical contract durability-commit-order. Gate 1: opus-reviewer r1 [EDITORIAL] (E1 to E4 folded into PLAN.md). Gate 2: opus-reviewer r1 [EDITORIAL], with 5 mutants: only the reproducer catches the ordering mutants, and the memo-clear test catches dropping the clear. The E1 wording and the advisory `vi.waitFor` were applied. Reports are in `%TEMP%\risu-b715\stall2218\g1-report.md` and `g2-report.md`.
- `vitest run src/ts/process/utility`: 79 files, 1836 tests passed. svelte-check: 0 errors. After the Gate 2 editorial change, the two touched test files gave 36 tests passed.

## Device
DV-2218-1 on Note 9 phone 1 (API 29), debug APK of 0b86f95d0, sha256 63B53DDAB49DA0D1171B4A5417C85A95398B8B23BF4F83E329417ECA22C69F45, synthetic data, 2 reps (see `DEVICE-R1.md`). Each rep made exactly one request, answered at T0+70 s. `KeepAliveService: Page notice savePending` was logged at the answer, `Instance gone` about 10 s later, and the service was absent at +85. A force-stop while the app was still hidden kept the reply, with the conversation's Updated time equal to the answer time. The earlier failing D4 run had the service listed through +150 and stored the turn only on return. The rows were recorded here and not with `device --claim`, because the reset helper's end step had already released the lease. The phone was released by the helper's end (`pm clear` plus census).

## Leftovers
- A mid-run lazy load on a hidden page (a workspace file-read tool's `import('./library/libraryRead')` in workspaceclient.ts, and automatic compaction's tokenizer wait) can still pause a multi-round run until foreground. The run is then still in progress, and no settled turn is lost. This is not fixed here. A follow-up ticket is proposed and needs lane A or the maintainer to file it.
- A no-workspace, Streaming-off, 70 s hidden discriminator was not run. It is not needed after the fix passed.
- The build worktree `.claude/worktrees/stall2218-apk` (detached at 0b86f95d0, node_modules junction, `jniLibs` symlink trap) is left for lane A's cleanup.

## Next
None for this ticket after merge. Lane A merges.
