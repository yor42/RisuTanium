# Stage handoff: #2077 mid-conversation system messages

- Ticket: #2077 (survey row 5, Agents/Findings-2026-12-14-provider-api-gaps.md). Single stage; this PR closes it.
- Branch `claude/midsystem`, based on origin/main e6bf1f33f (after #2081, the catalog PR).
- Decisions: MC-12040 to MC-12043 in `Agents/mc/midsystem.md`.

## What changed
- `LLMFlags.claudeMidSystem = 1000` (fork-reserved value, MC-12042). It is on `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-opus-5` and `claude-opus-4-8`. Custom models and the custom-flags list get a toggle labelled with the raw flag name (MC-12040). There is no new UI copy.
- New leaf module `src/ts/process/request/claudeMidSystem.ts`. It has two functions:
  - `claudeMidSystemOn` is the gate. It needs the flag, an Anthropic-shaped format (Anthropic, AnthropicLegacy, AWSBedrockClaude, NanoGPTMessages), default system replacement settings (MC-12041) and batching off.
  - `midSystemPlacement` is the placement rule. A system group is placed only if all of these hold:
    - the last user or assistant item before it is a user;
    - the next one is an assistant, or the group ends the list;
    - it has no images and no tool-call markers;
    - its text is not blank;
    - the user run before it still has text.
- `requestChatDataByFormat` computes the gate once per attempt with `getDatabase()` and carries it as `targ.claudeMidSystem`. `reformater` keeps placed groups as `role:'system'`. `requestClaude` sends each placed group as one system message, joining its members with `\n\n`.
- Every other group keeps today's `system:` / `System:` conversion.
- A cachePoint on a placed group marks the last block of the user turn before the group. That is the block today's merge marks, so the count is unchanged. No `cache_control` is ever put on a system message.
- The tool-call pass skips system messages. A request whose gate was on never goes to Message Batches.
- Rules source: https://platform.claude.com/docs/en/build-with-claude/mid-conversation-system-messages, read 2026-12-14.

## Evidence
- Tests: `anthropicMidSystem.test.ts` (producer-shaped, built through `requestChatDataMain` and `requestClaude`) and `claudeMidSystem.test.ts` (gate and rule table). Reproducers fail by assertion on base; the guards pass before and after. Golden updates are in the custom-flag tests.
- Mutants: 19 in the orchestrator's sweep, plus A4 and the Gate 2 mutants R1 and R2, are all killed except two:
  - A3 (the tool-pass skip) is equivalent under the tool-marker rule.
  - P1 (accepting a group after an assistant) is equivalent under the non-blank-user-run rule.
- `pnpm check`: 0 errors. Gates: Gate 1 passed in round 2 (EDITORIAL), Gate 2: round 1 (fresh opus-reviewer) [REJECT] for two missing guard tests, fixed with tests only; round 2 (fresh adversarial-reviewer) [APPROVE].

## Limitations and leftovers
- Live API acceptance is UNVERIFIED: the ticket allowed no provider calls. The placement rules follow the doc; a manual check with a real key is the maintainer's choice.
- Groups between an assistant turn and a user turn (for example a depth prompt at depth 1 or more) keep today's conversion, by the API's placement rule.
- V3 plugin body interceptors now see `role:'system'` entries in flagged Anthropic bodies.
- Dynamic-registry Anthropic ids, the reverse proxy, Bedrock, NanoGPT and Ollama cloud stay unflagged unless a user enables the flag through custom flags.

## Next stage
- None. Closeout after merge: close #2077 through the PR keyword, move the board card, and lane A folds the MC entries.
