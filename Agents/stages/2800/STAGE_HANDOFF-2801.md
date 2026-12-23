# Stage handoff: #2801 (port T1 from triage #2800)

- Change: `logFetch: false` on the four MCP OAuth sends in `src/ts/process/mcp/mcplib.ts` (refresh, register, helper, token); `LibrarySendInit.logFetch?` in `libraryTransport.ts`; guards in `src/ts/fetchLogResponse.ts` (status outside 200-599, locked body).
- Not ported: sionyw.ts half (MC-14270); pipeFetchLog uncapped tee (optional follow-up).
- Tests: `mcplib.oauthLogFetch.test.ts` (2) and two guard tests in `fetchLogResponse.test.ts`; all 4 fail on the pre-fix source and pass after. `src/ts/process/mcp/tests/` plus fetchLogResponse: 2714 pass; svelte-check 0 errors.
- Decision: MC-15740 in `Agents/mc/port2801.md`.
- Next: lane A merges on green CI at the reviewed head.
