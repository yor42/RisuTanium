# #3047 implementation checklist

It wins over `DESIGN.md` where they differ. S, M and U as there.

1. `cardProgramsWarning` is the text of MC-17332, word for word.
2. `servicesHeading` becomes "MCP servers" (MC-17334). The switch `cardExternalLabel` keeps "External services".
3. No time limit for one program call (MC-17333). T13 and mutant M10 stay.
4. (E1) T25a and T26 need a `sleep` that really waits on `setTimeout` under fake timers: a switchable mock or a new file `src/ts/process/mcp/tests/stdioSpawnPings.svelte.test.ts`. Load the mocked shell module once before the fake timers start. Never drop the time assertions: they are what kills M19.
5. (E2) The guard "a failing ping keeps the module text" in `mcpStdioConsent.svelte.test.ts` expects 30 pings and also 120 calls of `sleep`. The ping number is class R, the rest of T23 is G.
6. (E3) The ping before a large call counts as answered only with `http.status` 200 (a result or a real error answer). Any other status is a write that threw: set `threw`, do not write the large message, row `program-stopped`. One more case in T27.
7. (E4) Step 8: a noted `threw` during the listing is `program-stopped`; otherwise the listing's result decides. T11 has the throwing write once at the listing and once at a call.
8. `drop` clears `row.transport` before it closes the stand-in.
9. The comment above `spawnStdioClient` states the new rule for the pings.
