# #2625 maintainer rulings

Block MC-15850..15859. Context: MCP OAuth sign-in and refresh on Node pages (follow-up F5 of the Node workspace design; MC-14832 deferred it). Sizing found that the app has no redirect listener: sign-in lands on the dead `http://127.0.0.1:53682/risutanium-oauth` page and the user pastes that address back; Node pages have no Keystore, so saved keys there are plain in the server's saved data.

### MC-15850 — On a Node page, MCP OAuth sign-in uses the same paste-the-address flow as the app, 2026-12-24
Kind: product ruling
Maintainer answer via AskUserQuestion ("Redirect"). On a Node page the sign-in opens the provider and the user pastes the failed `127.0.0.1` address back, as in the app; only the sign-in network calls change, going through the Node server. Reason: many providers refuse http redirects that are not localhost, and the Node server has no configured public address. Not chosen: a server-hosted callback page with paste fallback, a server page only, or deferring the whole ticket.

### MC-15851 — On a Node server, MCP OAuth tokens live in the server record's key slots, shared by every page of that server, 2026-12-24
Kind: product ruling
Maintainer answer via AskUserQuestion ("Tokens"). The refresh token and client secret stay in the MCP server record's key slots in the saved data, as other keys do on Node pages (plain there, no Keystore); one sign-in serves every signed-in page of that Node server. Full `.rtb` carries them as today; `.bin` leaves MCP servers out as today. The page holds only the in-memory access token; every OAuth and MCP request goes through the Node server. Accepted limitation: page code, including plugins, can read the slots, consistent with the private-only honest-agent model. Not chosen: a new server-only token store, or deferring.

### MC-15852 — Scheduled runs on a Node server using OAuth-signed MCP servers: not in this ticket, build later, 2026-12-24
Kind: scope cut
Maintainer answer via AskUserQuestion ("Runner", recommended option). Offered "Not in this ticket, build later", "Include the runner here" and "Never / not wanted"; the maintainer chose the first. Deferred part: the Node runner page listing and using OAuth-signed MCP servers (refresh only). Follow-up: #2824.

### MC-15853 — On Node and web pages, a confirm opens the MCP sign-in tab, 2026-12-24
Kind: product ruling
Maintainer answer via AskUserQuestion ("Pop-up", recommended option). Off Tauri, the sign-in shows one short confirm right before opening the provider's page, so the tab opens from a fresh click and a pop-up blocker does not stop it. The app (desktop and Android) is unchanged. One new string, final wording per docs/workflow/ui-copy.md, with all 7 locales. Not chosen: opening directly as today, a link inside the paste dialog, or deferring.

### MC-15854 — Two Node pages refreshing one rotating sign-in at once: accepted limitation, 2026-12-24
Kind: product ruling
Maintainer answer via AskUserQuestion ("Two pages", recommended option). Refresh is single-flight per page only; if two pages of one Node server refresh at once and the provider rotates refresh tokens, one may spend the old token and both may fall back to needing sign-in. No leak or damaged record results. This is shipped and named as a known limitation; no cross-page lock or server-side refresh. Not chosen: keeping the saved refresh token on invalid_grant on Node pages, or a follow-up.

### MC-15855 — On a Node page, sign-in to a private-address MCP server the host does not allow shows the Node LAN notice, 2026-12-24
Kind: product ruling
Maintainer answer via AskUserQuestion ("LAN notice", recommended option). When the Node server does not allow private addresses (`privateProxy` false), sign-in to a private-address server reuses the existing `needsServerLan` notice (MC-15561); no new string. Not chosen: the generic address-refused notice.

### MC-15856 — On a Node page, a 401 from a server with no key of its own asks for sign-in, as in the app, 2026-12-24
Kind: product ruling
Derived from MC-15850 with MC-15560 (no separate question). Since sign-in now works on Node pages, `auth-required` from a server with no key of its own gives `needsSignIn` there as in the app, and `servers.signInAppOnly` (its only producers are the Node paths) is removed from en and the 7 locales. MC-15560's key-rejected notice for servers with their own key stays. The Node design invariant "MCP OAuth never runs on a Node page" (Agents/stages/2457/DESIGN.md, nodews-design-P3) is superseded by MC-15850 and MC-15851.
