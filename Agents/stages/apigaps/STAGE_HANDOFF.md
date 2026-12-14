# STAGE_HANDOFF: apigaps (provider API gaps survey)

- Deliverable: `Agents/Findings-2026-12-14-provider-api-gaps.md` (docs-only PR from `claude/apigaps`, base origin/main 21e8cd733). Refs only, no Closes, no issues filed, no MC block used (no ruling needed).
- Decisions: none taken. Open questions for the maintainer are in section 6 of the findings (Gemini Interactions spike; whether unknown added models may send sampling params).
- Changed files: the findings document and this handoff only. No application code, no tests run (docs only; CI skips these paths).
- Evidence: subagent reports in `%TEMP%\risu-b715\apigaps\` (A OpenAI-family code, C upstream, D Agents search, V doc-verifier). Provider docs were read 2026-12-14 as public pages; no provider API was called.
- Unresolved: Vertex support of Gemini `system_input`; Gemini function-calling/structured-output/safety docs, Anthropic web_search/citations/token-count, OpenAI structured outputs/tool_choice, Mistral and Ollama docs were not read (marked UNVERIFIED in the findings).
- Next stage (only after the maintainer picks rows to ticket, MC-3621/3622): rows 1-4 as one S ticket (catalog entries and flags), row 5 Anthropic mid-conversation system as its own M ticket with the tests listed in section 4; Gemini row 10 only after a spike. Upstream triage rule (MC-2341): origin/main..upstream/main is 0, nothing to port.
