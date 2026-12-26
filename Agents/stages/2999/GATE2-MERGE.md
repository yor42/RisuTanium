[EDITORIAL]
Reviewed commit: 445432a26e9b5ff99abfb2de7b689e20311c5a78 (merge of bf8f84cfc and main e83f831b7), PR #3017, Gate 2 round 2 of #2999. Scope: the merge only.

## Summary
**The merge is correct. No SUBSTANTIVE finding; nothing in the code has to change.** One EDITORIAL finding: two sentences in the records are out of date.

Still open:
- CI on 445432a26 was still running at my last look (types, build and all six unit shards pending). It must be green before the merge.
- main has moved to f35573724 (#3019). `git merge-tree` merges it without a conflict. The only files changed on both sides are the 8 locale files. I did not review that newer merge.
- Nothing here shows behavior on a phone or with a real provider.

## Findings

### E1 EDITORIAL: two sentences about the state are out of date (fix-in-this-PR, text only)
- `Agents/stages/2999/STAGE_HANDOFF.md`, "State", says: "Later commits change only files under `Agents/`". This merge changes code, including a hand-resolved `utilityConversation.svelte.ts`. Instruction 1 there (merge main, keep one copy) is now done.
- The PR text ticks "passes (CI)" for check, test and build, and says "short review pending". Both describe the state before the merge until CI is green on this commit.
- Closed when the handoff names this merge and the PR text gives the final CI and review state.

## Answers

### 1. `readStream`: every guarantee of main's version is kept, and no duplicate is left
| Guarantee | Result | Basis |
|---|---|---|
| The step a cancel records is stored with the turn | kept | `settleTurn` awaits `readStream`, which awaits the cancel in `finally`; the turn is stored only later. main's own test (C15) passes on the merge |
| The wait is at most 1 s | kept | same `raceAbort(null, ..., timeoutMs 1000)`, now a named constant. main's fake-timer test (999 ms and 1001 ms) passes |
| A rejecting cancel cannot fail the run | kept | `.catch(() => {})` sits on the stored promise, so `raceAbort` never sees a rejection |
| A never-settling cancel cannot hold the run | kept | `raceAbort` resolves at the limit, it does not throw |

- The kept version covers more: a signal that fired before the first read, one cancel only, and a wait that also runs when the read throws.
- One import of `raceAbort`, one variable (`cancelling`), one wait. main's `cancelled` and its second wait are gone.
- **Mutant, executed:** with the wait removed, 6 tests fail: main's two C15 tests and this ticket's T6a, T6b, T7 and T38. So both sides' tests guard the one copy.

### 2. Nothing from either side was lost
- `git show --remerge-diff` shows hand edits in the three conflicted files only. Every other file is git's own merge result.
- I compared the added and removed lines of each side before and after the merge. The only lines missing from main's side are the dropped copy in `readStream` and its duplicate import. From this ticket's side only that import is missing, because main brings the same one.
- `SideChatNovel.svelte`: both imports, and both uses (`ReplyLine`, `attachSideChatEmotion`) are there.
- `SideChatNovel.svelte.test.ts`: this ticket's tool line test and main's T16, T17 and T23 are complete, with correct closing brackets.
- Locale files and `utilityConversation.test.ts`: both sides' changes are there. No conflict marker is left in `src`; the locale files have no CR on either side.

### 3. The two error changes work together in the normal chat
**Executed:** a probe with the real `sendChat`, the real request code and the real `wrapToolStream` (fake network and fake tool), in the display modes off, balanced and strong. 27 of 27 passed.

| Case | Text | Error |
|---|---|---|
| Follow-up request throws after text | kept | once |
| Network fails in the middle of round 2 | text of both rounds kept | once |
| Tool round limit reached | text up to the last round kept | once |
| Follow-up throws, no text at all | the empty reply is removed; with errors shown in the chat, one message holds only the error | once |
| Only a remembered tool call, no text | reply kept | once |

- "Once" was checked with errors shown in the chat and with the alert for the first, third and fourth case, and with the alert only for the other two.
- `interrupted` and `isStreaming` were clear after every end.
- Reason: `readLatest` reads without waiting for the display, so the wait in `fail()` ends at once. It gives out the last text before it throws the error.
- By reading only: a tool reply that Android holds has its record removed before the follow-up request, so `removeBlankFailedReply` then finds no record to wait for. A follow-up that OpenAI refuses in the normal chat still shows the general alert and closes the stream; it does not reach `streamFailure`, so there is no second error.

### 4. The emotion picker and read-aloud are not disturbed
By reading, plus the merged suites `SideChatNovel` and `sideChatEmotion` (passed).
- **Emotion:** the picker ignores `streaming` and acts on `final` only. `final` is sent at most once per run, after the run has ended, and only for a finished reply with text. A tool round sends no event, so no pick starts early or twice. A stopped, failed or capped reply gets none. During the 1 s wait after a Stop the run is still live, so the image stays "thinking".
- **The pick's own request** passes `useStreaming: false`, no tools and no `liveRunStream`, so this ticket's paths do not apply to it.
- **Read-aloud:** `streaming` is sent once per run, not once per tool round. With `liveRunStream` each chunk extends the text before it, so early speech sees no changed text. main's changes there concern voices, notices and transport; `earlyRead.ts` and `autoRead.ts` are unchanged since the base of round 1.

## Evidence
- Snapshot: the worktree at 445432a26, clean before and after. Tests ran in a scratch copy of that commit through `lightrun.mjs`.
- Executed: `utilityConversation`, `hybridToolStream`, `SideChatNovel`, `sideChatEmotion`: 149 passed. The probe: 27 passed. The mutant: 6 failed, 112 passed, then restored and compared with the commit.
- Accepted, not rerun: the coordinator's `merge-tests.log` (18 files, 834 passed).
- My first probe runs failed through my own fixture (missing character fields, then a print statement). They say nothing about the code.

## Maintainer questions
None.

## Artifacts (all in `g2r2/`)
- `tree/`: scratch copy of 445432a26 with the probe `src/ts/process/tests/probeNormalChat.svelte.test.ts`. I removed its `node_modules` junction; the shared install is intact.
- `probe.log`, `m0.log` (merged), `m1.log` (mutant), `util.keep`.
- Nothing was written in the repository.
