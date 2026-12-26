[EDITORIAL]
Reviewed commit: 4ea42e400aa6ec4d7fcbd3faa441225d947be5fc (PR #3017; 3cc7f0336 + merge 7cf12a379 + test-only 05c70c0a8 and 4ea42e400), against origin/main b10ed3a50

## Summary
Gate 2, round 1, #2999. **No SUBSTANTIVE finding.** Two EDITORIAL findings, both text only; no code change is needed.

- The contract holds: a Hybrid turn is stored once, with its steps, also after a Stop. An owned reply keeps its end and order.
- Normal chat, old code against new code, 400 random scripts: 395 identical. The other 5 differ only by one more chunk just before an error (text the old code dropped).
- Stop at a random moment, 200 real sends: no lost text, no missing step, no late tool or request, no held run, no unhandled rejection.

**Still open, not proven by this review**
- CI on 4ea42e400 was still running at my last look. It must be green before merge.
- The Note 9 row (streamed tool run in the background) is an acceptance row of the issue and is pending. Nothing here shows behaviour on a phone.
- No real provider request was made: the real form of an error inside a stream, and OpenAI accepting `{}`, are unproven.

## Findings

### E1 EDITORIAL (fix the PR text): two behaviour changes are missing or too narrow
1. **A refused first request.** For a Hybrid reply on OpenAI with Response streaming on, also without tools, a refused first request (for example a wrong key) now shows "error + OpenAI's message". Before, a tool-free one showed the raw JSON body. The PR text names only the request after a tool ran. Source: `failedHead` and `reportsServerAnswers` in `requests.ts`; test T22.
2. **A reply deleted while it streams.** The PR text limits this to streams "with tools". The new `cancel()` ends the source of every OpenAI-style stream that is not an owned Android one, so a tool-free reply on desktop or Node also ends its request at once. This is an improvement, but the text is the record of what changes in the normal chat.
- Closed when the PR text says both.

### E2 EDITORIAL (optional): one comment is no longer complete
`onUsage` in `OpenAIChatStreamIo` says "Called once at flush". With a server error it is called once at the error instead, and no flush follows. The comment on `onServerError` below it says so, so nobody is badly misled.

## The two later commits
- **05c70c0a8**: `newToolLoop()` became `newToolLoop(null)` in one test. Correct: the function needs the argument, and the value does not affect the assertion. The type check failed on 7cf12a379 and passed on 05c70c0a8.
- **4ea42e400**: the `SAFE_READERS` entry for `turnScope.ts` **is justified**.
  - `turnScope.ts` reads no setting. It names `simplifiedToolUse` as a parameter of `streamsWithTools`.
  - That function has one caller, `runSendWith` in `utilityConversation.svelte.ts`, which runs only when a message is sent and is on the list already.
  - The importers of `turnScope.ts` are six run modules under `ts/process/utility`. None is a render-path file.
  - The guard keeps its force: `readerViolations` still reports a safe reader that a render file imports directly (its G3 rows show it). So the new comment is true.
  - No chat row shows this setting, so skipping the rebuild cannot leave a stale row. The suite passes: 10 of 10.

## Contract check

| Point | Result | Basis |
|---|---|---|
| Turn stored once, with steps, after a Stop | Holds. `persistSettled` is still the only write and runs after the wait | source; 200 random Stops, 88 of them with a stopped step |
| Run or keep-alive held for ever | Not found. The wait is at most 1 s. `raceAbort` resolves at the limit and the stored promise has a catch, so neither can turn a Stop into a failure | source; probe with a `cancel()` that never settles: every run ended after about 1.01 s |
| Owned record keeps end and order | Holds. `cancel()` sets the flag only and leaves the source alone. The old loop also ended at the first chunk after a cancel | source, T25 |
| Owned record with calls without a name | They are filtered before `retireOwnedStream`, so the record stays | source, test |

**1. `wrapToolStream`.**
- Every wait is followed by a check of the flag before anything is emitted, run or sent. `fail` cannot throw, and a cancel ends its wait.
- A reader that never comes leaves one waiting promise and nothing else. No caller in the normal chat awaits `cancel()`, so a slow tool cannot hold it.
- Changes in the normal chat: the ones in the PR text, E1.2, and the last chunk before an error is no longer lost.

**2. `chatStreamTransform.ts`.** Without the callback `applyLine` never returns `'error'`, so no new branch is reachable. The normal chat and the replay do not pass it.

**3. `utilityConversation.svelte.ts`.**
- `activity` is read by the tool line and by the assistant's face. After a Stop the face shows "thinking" for up to 1 s instead of "working" or "waiting for approval". That is harmless.
- Late ends of waits and calls do nothing after `activity.end()`.
- The route rule refuses a pin, an own endpoint, the setting, and every other provider and format pair. `liveRunStream` is set only on the main request.

**4. Tool line.**
- It needs a streaming turn and a live activity, so it cannot stay after the end. A counted question hides it.
- The scroll effect follows it in Quick Chat and the side chat list. The full screen had no such effect before either.

**5. Early speech.** With the option each chunk extends the one before, so `earlyRead` sees no changed text over tool rounds. After a Stop its `read()` returns null at once, also during the 1 s wait.

**7. Help texts.** Read in all 8 locales: the same meaning, and true. Each quoted setting name equals that locale's label. Line endings are intact.

## Test check
- **Executed by me** on a scratch copy of 7cf12a379: `hybridToolStream`, `openAIToolStream`, `utilityConversation`, `chatStreamServerError`, plus my probe: 185 passed. In the worktree: `WorkspaceFolderSection` 78 passed, `chatRowInertKeys` 10 passed.
- **My mutant**: `cancel()` that never settles makes the Stop probe fail in 199 of its runs ("slow end"), so the probe does see the wait.
- **CI on 05c70c0a8**: all jobs passed except unit shard 2. I could not load its log; that only the `chatRowInertKeys` guard failed there is the coordinator's statement. The new CI run decides it.
- **Changed expectations are right.** `gpt4o` with tools now streams. `requestScopeCheck` uses a literal list and does not call the function under test.
- **Mutant reasons.** One note: M11 (no wait after a Stop) is killed by T6a only. T5 still passes with it, because the real step arrives in time there. The wait is proven by T6a, not by T5 as the plan says. The coder's remark on M9 (one of its two checks is redundant) is correct.
- **`WorkspaceFolderSection`**: I see no link to this change. The three rows ran out of `vi.waitFor`'s default 1 s limit (1054 to 1069 ms) in an 18-file run of 205 s. The suite mounts the workspace manager with the request mocked, and passes alone.

## PR text check
- True as far as checked, apart from E1. The six known limitations match the source.
- The boxes for check, test and build are still open, correctly.
- Commit messages are true. Code comments hold no history.

## Maintainer questions
None.

## Non-blocking
- While the model writes long tool arguments after some text (for example a whole file), no line shows until the call starts, so the reply still looks still for that time. This follows the plan (MC-16763 speaks of "while a tool is used"). A later improvement could set the mark at the first argument piece.
- A reply stopped or failed between two rounds is stored with the blank line that follows its text. Not visible in practice.

## Artifacts (all in `g2r1/`)
- `tree/`, `basetree/`: scratch copies of 7cf12a379 and origin/main. Each has a `node_modules` **junction** to the shared install: remove the junction itself first, never recursively through it.
- `mkprobes.cjs`, `cmp.cjs`, `run3.sh`, `requests.keep`, `*.json`, `*.log`, `run3.out`.
- Two early runs of the Stop probe failed through my own probe (it pressed Stop before a run existed). In the final run 50 of 250 sends made no request: the store was at its limit of 200 conversations (my reading, from the limit in `conversationLimits.ts`), so 200 count.
- Nothing was written in the repository.
