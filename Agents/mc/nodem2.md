# M2 (#2620) maintainer rulings

Block MC-15560..15569. Context: Gate 2 r1 of #2620 (`Agents/stages/2620/g2-r1.md`) left advisories N1-N4. The maintainer was asked with AskUserQuestion which to fold into this PR and picked all four (2026-12-23). N2 (a concurrency test row) and N3 (a behaviour-neutral module move) are engineering choices and need no entry. N1 and N4 change user-facing copy, recorded here.

### MC-15560 — On a Node page, a 401 from a server with its own key names the key, not a sign-in, 2026-12-23
Kind: product ruling
Maintainer answer via AskUserQuestion ("N1: 401 notice on Node"). On a Node page, an `auth-required` failure from a server whose record carries its own header or bearer key gives a notice that the server rejected its key and points to the server's settings. `signInAppOnly` stays only for servers with no key of their own, where a sign-in is the remedy. Desktop and Android keep `needsSignIn` unchanged (no change outside Node pages in this ticket). Wording, chosen by the maintainer via AskUserQuestion after the remediation re-check: "{server} didn't accept the key saved for it. Check the key in {server}'s settings. Its tools are unavailable in this reply." Not chosen: pointing to the server library, or the first draft "rejected its key".

### MC-15561 — On a Node page, a private-address server row names the server operator as the remedy, 2026-12-23
Kind: product ruling
Maintainer answer via AskUserQuestion ("N4: Node LAN row label"). On a Node page, a library or workspace row for a server at a private address, while the server does not allow private addresses (`privateProxy` false), shows a Node-specific label: the server's operator must allow local addresses. The desktop label "Needs local network access" and its consent control are unchanged. The listing notice stays `needsServerLan`. Badge wording, chosen by the maintainer via AskUserQuestion: "Host must allow local addresses" (names the RisuAI host, not the MCP server on whose row it sits). Not chosen: "Needs the server operator's permission", or the first draft "Server must allow local addresses".
