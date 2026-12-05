# #1266 (T3) stage S4 handoff

Stage S4 covers compaction of Utility conversations. Branch `claude/1266-s4`, cut from origin/main 3a0e20587 and rebased before the push; PR body "Refs #1266". The plan is `PLAN.md` (v4, unchanged by S4). Earlier stages: `STAGE_S1_HANDOFF.md`, `STAGE_S2_HANDOFF.md`, `STAGE_S3_HANDOFF.md`. Rulings: MC-7200..7208 (compaction: MC-7202, MC-7205c, MC-7206, MC-7207a), MC-7500..7503, MC-7610, and this stage's `Agents/mc/1266-s4.md`: MC-7690 (stage start). MC-7691..7699 are unused.

## What S4 delivers
- New `process/utility/conversations/compaction.ts` (pure):
  - Constants: auto ratio 0.8, summary max tokens 8192, Compact now minimum 4 uncovered turns.
  - `compactionTarget`: `through` is the turn just before the newest user turn, for auto and for Compact now. The newest user message is never covered. There is no target unless it is after the current `through`.
  - `shouldAutoCompact` uses P >= 0.8W, and never compacts when W is unknown. `overWindow` uses P >= W.
  - `effectiveSummaryBytes` is min(summaryBytes, HARD_SUMMARY_BYTES), or the hard value when the limit is off. `summaryMaxTokens` is min(preset ?? 8192, 8192, floor(bytes/4)).
  - `checkSummary`: an empty or over-limit summary is a failure and is never cut.
- `utilityPrompt.ts`:
  - `COMPACTION_INSTRUCTIONS`, `SUMMARY_PREFIX` and `assembleCompactionPrompt`. The previous summary is folded in, and stopped and failed turns are labelled.
  - `assembleUtilityPrompt` takes an optional summary: `[system(preset+workspace), system(summary), turns after through, user]`. Without one, the output is unchanged.
- Engine (`utilityConversation.svelte.ts`):
  - Open-state fields `compaction`, `lastPrompt`, `compactionNote` ('compacted' | 'failed'), `promptTooLong` and `compacting`. New and open reset them; open loads `compaction` and `lastPrompt` with the S1 readers.
  - Auto compaction runs inside the run: after the workspace instructions are built and after the pre-send cap gate, before the main request, never inside the tool loop.
  - P is `lastPrompt` plus an estimate of the last reply and the new message, or a full estimate. Estimates use the global tokenizer, loaded on first use.
  - The summary request is `requestChatDataMain` with `staticModel: preset.model`, `tools: []`, `useStreaming: false`, `blockPlugins: true`, and `usagePurpose: 'utility'`. Its `usageSink` counts toward the cap, and it never sets `lastPrompt`. Interceptor suppression is in force for the run signal when the conversation has a workspace.
  - On abort nothing is stored, no main request is sent, and the turn is `stopped`. On failure there is a note, the send goes uncompacted, and there is no retry. A prompt still over W gets the too-long note, beside the failed note when both apply.
  - `compactUtilityNow` is a run of its own, so Stop aborts it. `getUtilityCompaction` serves the screen.
  - Persistence goes through the S2 writer `writeRecordField` (mutations 5 and 6):
    - `compaction` {summary, through, createdAt, modelKey}. Storing it also writes `lastPrompt: null`, which reads as absent.
    - `lastPrompt` {tokens, source} is the first tool round's prompt size, set only while the compaction it was sent with is still in force.
    - An unsaved conversation's compaction and `lastPrompt` are written when it becomes saved.
    - A deleted id is never revived.
  - The shown and stored turns are never changed by compaction.
- Screen (`UtilityScreen.svelte`):
  - The boundary note `utility-compaction-note` appears after the `through` turn.
  - `utility-compacting`, `utility-compaction-failed` and `utility-compaction-too-long` show the run state.
  - The Compact now button is `utility-compact-now`. Without a preset it shows the reason `utility-compact-reason`. With an unknown window it shows `utility-compact-no-auto`.
- Strings: 7 new `utility` keys, with all 7 locales from the translator. The Korean strings are provisional and listed in the PR body.

## Gates and tests
- Gate 1: v4 accepted at the plan stage. S4 did not revise the plan.
  - The orchestrator's design elaboration is in `%TEMP%/risu-b715/1266s4/coder-brief.md`: the `through` rule, the P rule, the notes and the strings.
  - Gate 2 judged it.
- Gate 2:
  - Round 1, opus-reviewer: [REJECT]. Three findings were SUBSTANTIVE, none plan-level:
    - F1: `lastPrompt` summed every tool round.
    - F2: the saved `lastPrompt` was not cleared by a compaction.
    - F3: the second Compact now had no guard.
    - F4-F9 were EDITORIAL.
  - A fresh sonnet-coder remediated per the orchestrator's rulings. F5 and F7 were kept as known limitations.
  - Round 2, a fresh opus-reviewer: [EDITORIAL]. Its one wording item, E1, was applied by the orchestrator as a comment-only edit.
  - Reject streak: 1.
  - Reports: `%TEMP%/risu-b715/1266s4/gate2-opus-r1.md`, `gate2-opus-r2.md`, `coder-result.md`, `remediate-r1-result.md`, `translator-result.md`.
- Tests:
  - New: `compactionModel.test.ts`, `compactionGolden.test.ts`, `compaction.svelte.test.ts` and `UtilityScreen.compaction.svelte.test.ts`.
  - T20 is a reproducer: on the base files it fails on the assertion about `formated`.
- Mutants:
  - The plan's S4 list was killed, 22 in the coder's report.
  - The remediation killed M1-M9.
  - The reviewers' mutants were killed, except two branches that the public API cannot reach (D, E, F2d) and a cosmetic note guard.
- Verification on the final tree:
  - svelte-check: 0 errors, 5 pre-existing warnings.
  - Utility, lib/Utility and lang suites: 42 files, 703 tests passed.
  - Source-scan set before remediation: 174 files, 5971 passed, 3 skipped.

## Known limitations (also in the PR body)
- F5: storing a compaction or a `lastPrompt` overwrites a stored value of that field that this build cannot interpret. Both fields are derived.
- F7: the summary `maxTokens` ignores the room left in the window. For W below about 41k tokens, a provider that checks input + max_tokens may fail every auto summary; the send then goes uncompacted with the failed note.
- F8: a tokenizer failure counts as 0 tokens, so auto compaction is silently skipped for that send.
- E6 (plan): estimates use the global tokenizer, not the preset's model.
- No cap gate runs before Compact now; its usage is counted afterwards.
- The device cannot show auto compaction: with Wi-Fi off the model catalog is empty, so W is unknown. Auto compaction is unit-tested (T20, T21).

## Device rows (MC-2713, from the actual diff)
- D5 Note 9: PASS. Run on phone 2, lease released clean.
  - APK: a release-kind test build of 4e8cf0b97 (signed SHA-256 4F5D231FF7BBF380F99C5EDBF2B0519954AD7BF2D1B8A853CF8E2E7866053266, test key 69c387cd…29aaf).
  - Run folder: `%TEMP%/risu-b715/1266s4/dev` (`s4-d5-result.md`, screenshots in `shots/`). The mock was a local OpenAI-compatible endpoint, with Wi-Fi off.
  - After two exchanges, Compact now was enabled, and the no-auto note showed because W is unknown with Wi-Fi off.
  - Compact now sent one non-streamed request with 2 messages. The boundary note then followed the first reply (`through` = the turn before the newest user turn), and the 4 turns were unchanged. Compact now was disabled, because only 2 turns were uncovered.
  - The next send was 1 request with 4 messages: the summary, "two", its reply and "three". The earlier turns were not sent.
  - At 360 px nothing is clipped.
  - After a force-stop, a relaunch and a resume from History, the 6 turns and the note position held, so the compaction persisted.
  - Runner deviations: the mock was started with Start-Process; one stray guarded `cat /proc/net/unix`; the existing "S3 preset" was used. The profile's S2 and S3 data was left untouched.
- D1-D3, D6, D7, D9 and D10 are not touched by S4 and stay owed for the ticket.

## Next stage
S4 is the last stage in PLAN.md. The ticket stays open for its owed device rows and leftovers: D6 steps 4-7, the classic `.rtb` confirm sentence (MC-7503), and D1-D3, D7, D9 and D10. Scratch: `%TEMP%/risu-b715/1266s4/`.
