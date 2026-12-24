# #2868 stage handoff

- PR: `claude/cbspass`, port of upstream `76eb848d8` (bounded multi-pass CBS in the regex-script step) plus the size and engine-error limits upstream does not have. Tier 2.
- Rulings: MC-16020, MC-16021, and MC-16110 to MC-16119 in `Agents/mc/cbspass.md` (the value in MC-16117 and the prompt half of MC-16119 were derived by the session).
- Mechanism: `scripts.ts:runScriptPass` parses CBS up to 5 times at every site upstream does, with a new options object per pass and one growth allowance (`CBS_TEXT_LIMIT`, 8,388,608 characters) per call. `cbsLimits.ts:refusesCbsResult` is the one rule for stored messages (`expandChatVariables`, `@@inject`) and for the parses of message text while the prompt is built. A refused message keeps its text and changes no chat variable.
- Changed: `src/ts/process/{scripts.ts,index.svelte.ts,cbsLimits.ts}`; tests `scripts.cbsReparse.test.ts`, `cbsLimits.test.ts`, `tests/scriptsCbsPasses.realParser.test.ts`, `tests/sendChatCbsLimits.svelte.test.ts`, `tests/sendChatCbsSize.svelte.test.ts`.
- Gates: Gate 1 REJECT, REJECT, EDITORIAL (rounds 1 to 3); Gate 2 EDITORIAL (round 1), corrections applied. The type check was not run locally; PR CI runs it.
- Known limitations: listed in the PR body.

## For the next stages
- #2857 (delete the old RapidCBS tree) may start after the merge. `src/ts/parser/**` was not changed here. The new tests import `rcbs/tests/realEngine.test-helpers.ts` and `rcbs/negativeCache.ts`; keep or move both.
- `scripts.ts:parseCBS` now also uses `engineGroup` to decide whether display shows the engine's ERROR sentence. #2857 lists the `engineGroup` plumbing for deletion; keep that distinction in another form (the `an engine error in a regex-script call` tests pin it).
- The two ERROR sentences are copied into `cbsLimits.ts`, because `rapidcbs.ts` does not export them. The real-engine tests fail if they drift.
- #2816 device session, no Android figure exists yet:
  1. Chat open: a heavy status-window card with 20 matching scripts, before and after.
  2. Prompt build: 500 messages with HTML and asset tags, before and after.
  3. One reply through 30 changing scripts, before and after.
  4. `{{lastmessage}}` ten times as the last message's own text: time until the message shows.
  5. One pass over 8 Mi characters, Latin and Hangul, both engines: time and peak memory.
  6. 120 tags that each expand to 1M characters, both engines, plain and inside `{{#if 1}}`: peak memory, and whether the WebView survives.
  7. A chat with 1,300,000 stored characters from a self-referencing variable: second send and reopening, both engines. On legacy the display builds about 130 million characters.
  8. First send after an import where 1,000 messages write variables and 5,000 variables exist (1.1 s once on a PC).
