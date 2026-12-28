[EDITORIAL]

# Gate 2, #3058 L45, round 1

Commit read: e676f41d46c9898eb7c0d20bd9971e8aacbe7c5c, base ebbd17e7f, worktree clean. Tier 1 opt-in feature.

## Summary

The behavior holds. I found no path that loses saved data, leaks a key, lets an outsider act or leaves the app stuck. Three text corrections are open: E1 to E3. None changes behavior, so they need no new gate.

The phone check named in L45 is still pending. I did not run the Kotlin tests, the type check or a real provider. CI and the Note 9 check have to cover those.

S = `src/ts/process/utility/schedules`.

## Findings

**E1. EDITORIAL, fix-in-this-PR. Two reasons given in the code comments, and one in the PR body, are not true.**
- `carriesOtherTools` in S/schedulePrepare.ts says "every other entry needs an answer from the app". Claude's web fetch, Gemini's code execution and similar tools run at the provider. The refusal test itself calls one "the server fetch tool". The PR body repeats it: "Any other tool stays refused, because the background sender can't answer a tool call".
- Say instead that only the web search is let through: app-answered tools can't run there, and the provider's other tools are not part of this change.
- `UNFINISHED_STOP_REASONS` and `IntakeReplay.unfinished` in S/scheduleIntake.ts say every listed reason waits for a further request. Gemini's `TOO_MANY_TOOL_CALLS` means the provider gave up after too many tool calls (from my knowledge of the API, not checked here). "Ended before it was finished" covers all five.

**E2. EDITORIAL, fix-in-this-PR. The PR body does not name the known limit.**
- A run with the app open stores a paused Claude reply as done. I agree it is a known limit and not a reason to hold this PR.
- Checked: `scheduledRun.ts` stores its reply with `state: 'done'` and never reads a stop reason. This change does not cause it, and the text is kept.
- Add one line to the PR body.

**E3. EDITORIAL, fix-in-this-PR. `Agents/stages/3058/STAGE_HANDOFF.md` is out of date.**
- Its L45 item still sends the next session to `bodyCarriesTools`, which this commit removes, and describes the search as refused. The stage rule in AGENTS.md also asks for a handoff part for L45.

## Failure scenarios

1. **Incomplete reply stored as done, or a reply lost silently: not found.**
   - Unfinished with text: imported as `stopped`, then saved, consumed and acknowledged in the old order.
   - Unfinished and blank: goes through `failOccurrence`, which writes the failure before it consumes a record and offers the report to the user.
   - A crash between import and consume ends in `exists` on the next pass, so there is no second turn or usage count.
   - Records of waiting calls come only from the Node server. Its replay never sets `unfinished`, so they can't be failed by the new check.
   - A paused reply holding only Claude's thoughts is not blank. It is kept as stopped.
2. **A tool the app must answer gets prepared: not found, for all four formats.** `functions`, mixed lists, a choice without tools, a single object outside Gemini, texts, empty objects and Kimi's `$web_search` are all refused. Additional Parameters are applied before the preview the check reads, in all four request builders.
3. **Older versions: fine.** 5c72b686f (0.1.4), v0.1.5 and 85fd31b75 (0.1.6) list `stopped` in `TURN_STATES`, as do v0.1.1 to v0.1.3. I used the commit for 0.1.4 because the local tag `v0.1.4` is an upstream commit from 2023. The screens of 0.1.4 and 0.1.6 have a branch for the state. Continue needs `failed` plus a known cap, so a stopped turn never offers it. `endsWithContinuePair` is therefore false, and a summary reads the turn as "Assistant (stopped)". The waiting-reply code handles only Node text records.
4. **Plan claims: true.**
   - The Kotlin sender passes the body to the outbox and copies the read rule. No scheduled-run code there parses a reply.
   - No reader puts sources into the text, and the live request uses the same readers.
   - The preset's "Search" switch is read only in `responses.ts` and is skipped for `plainReply`.
5. **Tests: they prove the change.** See below.

## Texts

- The new string fits its place: every `needs-tools` refusal comes from the request body, and the custom model form uses the same label, Additional Parameters.
- All seven translations use their own locale's label for that setting. No placeholder or markup is involved, and the parity test passes.
- `.gitattributes` and the commit message are correct. The five reply files are LF in the index and the worktree.

## Test evidence (executed)

| Run | Result |
|---|---|
| The 5 changed test files, in the worktree | 342 passed |
| `localeParity` and `runNotices`, in the worktree | 52 passed |
| New tests against the old code (scratch copy of ebbd17e7f) | 22 failed, 320 passed |
| 13 mutants of the new code (scratch copy) | all 13 caught |

- The 22 failures are the intended ones: allowed searches, stopped or failed import, stop reasons and the new words.
- The refusal rows, the piece-by-piece reads and the four finished replies pass on the old code too. They are guards, and the mutants show that the refusal rows work.
- Mutants: always done; blank not failed; no trim; unfinished always fails; no `pause_turn`; length counted as unfinished; some instead of every entry; `functions` ignored; choice alone allowed; one object allowed everywhere; two Gemini key mutants; a looser chat type.
- Kotlin tests: read only. Each reply file has 4 to 20 seven-byte pieces that start inside a character, so their own precondition holds.

## Non-blocking improvements

- Claude's web fetch and Gemini's URL context would suit a news digest as well, and they also run at the provider. Benefit: fuller digests. Cost: a few more allowed types and test rows.
- `anthropicStreamRead.ts` also knows the stop reason `server_timeout`. A reply with it is stored as done, as with the app open. One more entry in the list would mark it stopped.

## Maintainer questions

None.

## Artifacts

In `C:\Users\yoonc\AppData\Local\Temp\risu-b715\schedsearch\g2-scratch`: `mut.py` and `mut.log`. The two source copies and their links to `node_modules` are removed. No repository file was changed.

# Round 2

**[APPROVE]** for e119997a8fa98f34e3b7de6157c9a89c77de9d95. Only the delta from e676f41d4 was read. The token on line 1 of this file is round 1's.

**Corrections**
- E1: closed. Both comments are now true, and the draft PR body gives the same reasons.
- E2: closed in the draft `pr.md`, which names the open-app limit. The live PR text was not compared.
- E3: closed. The old L45 item points to part 4, and part 4 matches the code: the function names, the refused kinds, the unused "Search" switch, the test files and PR #3121. It makes no claim about the phone check.

**`server_timeout` in the list: no harm found**
- Only the last stop reason of a stream counts, so a reply that ends normally afterwards stays done.
- A reply with text keeps all of it and is marked stopped instead of done.
- A reply with no text was held before and never settled. It now becomes a failed run the user is told about.
- A reply of only blanks was stored as done and now becomes a failed run. No words are lost in either case.
- In this source only the Claude code knows this reason. I did not check the provider's documentation for it.

**Tests (executed in a scratch copy of e119997a8)**
- `scheduleSearchReplies`, `scheduleIntake` and `schedulePrepareRefusals`: 182 passed.
- The same files without the new entry: 1 failed, 181 passed. The failure is the new row, `server_timeout is unfinished`.

**Still open, not part of this check:** the phone check and CI.

**Findings:** none. **Maintainer questions:** none. **Artifacts:** the scratch copy is removed, and no repository file was changed.
