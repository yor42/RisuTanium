# fix-1377 stage handoff

- Ticket: #1377 (MCP custom transport swallowed send errors). Branch `claude/fix-1377`. Tier 1 (contained logic, no persisted format, no security enforcement).
- Premises re-verified on origin/main 6de2d0b2f: the `.catch(() => {})` on the custom-transport send sits in `MCPClient.request` (`mcplib.ts`); stdio transport `send` awaits `child.write` (`mcp.ts`), so a failed write rejected into the swallowed catch and the call stayed pending.
- Change: on a rejected addListener/send the request now removes its reply listener and resolves with an RPC error (code -32000, http status 500), the same shape the SSE path already produces for HTTP failures. `callTool` already renders `rpc.error` as an "Error calling ..." text, so callers need no change.
- Test: `src/ts/process/mcp/tests/mcplib.customTransport.test.ts` (2 regression reproducers: hang on the pre-fix base, verified by timeout; 1 compatibility guard for the success path). `src/ts/process/mcp/tests` 46 files / 817 tests pass.
- Not changed (out of scope, noted): a stdio child that dies after a successful write still leaves pending calls until Stop (no process-exit/timeout handling); notification requests carry no id so their listener matches any id-less server message. #1268 T5 S3s names the liveness limit.
- Device rows owed: none (desktop stdio MCP only; PC behavior covered by the mocked-transport test, which proves nothing about the native child).
