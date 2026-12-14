# #2079 stage handoff: Gemini Interactions `system_input` spike (docs only)

## 1. Completed PR and commit
- Branch `claude/interactions` from origin/main 23c2194ea. PR: see the PR for this branch (`Refs #2079`, never closes it).

## 2. Architectural decisions
- None taken. The memo recommends LATER and lists the maintainer decisions (Preview-only, owned vs page-owned reply, text-only vs tool updates, Vertex scope, priority vs #2077). No MC entry was written because no ruling was requested.
- Reply-ownership reading (MC-2328, MC-3556, MC-3674, `Agents/stages/514/STAGE_HANDOFF.md`): a flag-routed Interactions request would inherit `formatOwnsReply` true for streaming GoogleCloud/VertexAIGemini, so it needs either a new additive blob/replay kind (owned) or an explicit page-owned exemption.

## 3. Changed files
- `Agents/Findings-2026-12-14-gemini-interactions-spike.md` (new), `Agents/stages/2079/STAGE_HANDOFF.md` (new). No application code.

## 4. Test results
- Key-less fixture (builder rules, 400-rule validator, mock SSE reader at six chunk sizes, error event) passed; it lives outside the repo and proves internal consistency of the documented shapes only, not provider acceptance.
- Independent `doc-verifier` check (dispatch interactions-V): result recorded in the PR description. Docs-only change, so CI skips it.

## 5. Unresolved issues
- UNVERIFIED: real API acceptance, the `Api-Revision` requirement, HTTP error and safety-block shapes, Vertex stateless `system_input` request, inline multimodal field names, the cache-hit benefit.
- The AI Studio page lists three models (not `gemini-4-argon`); Vertex lists four. Catalog holds only Argon.

## 6. Next stage
- If the maintainer picks BUILD: a sizing packet and Gate 1 (opus designer, critical-contract review of the owned-stream kind), after #2077 and the catalog entries. If LATER (recommended), revisit at GA or when `generateContent` gains it. The next stage starts only after the maintainer is asked (MC-3621, MC-3622).
