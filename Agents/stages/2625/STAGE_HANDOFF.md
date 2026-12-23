# #2625 stage handoff: MCP OAuth sign-in and refresh on Node pages

Branch `claude/oauth2625`, base origin/main 88eba0c0d. One PR, one stage. Closes #2625. Refs #2460.

## What shipped
- On a Node page whose server offers `/proxy-library`, MCP OAuth sign-in and refresh run as in the app: the paste-the-address flow with the fixed `127.0.0.1:53682` redirect (MC-15850), every OAuth request through the Node server with the fetch log off (MC-15740 kept), and tokens kept in the record's key slots, plain on Node and shared by every page of the server (MC-15851).
- Off Tauri, a confirm (`servers.signIn.openPage`, en plus 7 locales) comes right before each opening of the provider page (MC-15853).
- On a Node page, a sign-in to a private-address MCP server the host refuses shows `needsServerLan` and sends nothing more, whether the page or the server refuses it (MC-15855). A refused separate authorization-server origin keeps `signIn.failed` (plan Q4, non-blocking, contradicts no ruling).
- On a Node page, a 401 from a server with no key of its own gives `needsSignIn`; `servers.signInAppOnly` was removed from all 8 locales (MC-15856). MC-15560's key-rejected notice stays.
- A plain web page (no Node route) still refuses; Tauri and Android are unchanged. No server code, route, store or format change. `server/node/readme.md` names the route use, plain storage, `RISU_PROXY_ALLOW_PRIVATE=1` and the two-page rotation limitation (MC-15854).

## Records
Plan r2 `PLAN.md`; sizing `sizing.md`; Gate 1 `g1-r1.md` [REJECT] (S1 LAN mapping, S2 tripwire tests), `g1-r2.md` [EDITORIAL]; implementation `impl-report.md`; translator `tr-result.md`; mutants `mutants.md` (21/21 killed in a scratch copy); Gate 2 `g2-r1.md` [EDITORIAL] by opus-reviewer (contracts: security-boundary, persisted-read-write-gc). Rulings `Agents/mc/oauth2625.md` (MC-15850..15856).

## Gate 2 editorial dispositions
- E1 final newlines in three test files: fixed after review (whitespace only).
- E3 history comment in `McpServerNodePage.svelte.test.ts`: fixed after review (comment only).
- E2 dead `h.vaultReads`/`h.egressBuilt` counters in `runServerToolsNode.svelte.test.ts`: leftover, not fixed; harmless test instrumentation; fold into the next change that touches that file.
- E4 `mutants.md` M8 note wording and E5 plan labels for T7s3/T7s4: report and plan text only; the reviewer re-ran M8 exactly (killed) and confirmed T7s3/T7s4 fail on base at their precondition, not at the tripwire. Accepted as known wording limitations.
- The delta after review is whitespace and one comment; the four touched test files rerun green (105 tests).

## Tests and checks
Targeted vitest green (see impl-report); `localeParity` green after the translator; `gateBypassInventory` 21/21 with a long timeout (20 s timeout flake under load). `pnpm check`: no errors in changed files; 2 pre-existing errors for `@panpka/rapidcbs` (package not installed in the shared node_modules after #2813).

## Owed
- L1 live row (PC Chrome via CDP, scratch prod Node server, synthetic loopback AS and MCP): confirm opens the tab (pop-up activation), paste, tool runs, forced rotation, reload, second refresh with the rotated token, console free of tokens. Not run in this session; owed.

## Follow-ups
- #2824 (MC-15852): the Node runner using OAuth-signed MCP servers.
