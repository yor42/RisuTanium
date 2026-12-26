STATUS: GRILLING DONE. 3 ASK (A1-A3), 2 plan errors that need no ruling (E1, E2), the rest DERIVED

# #2623 grilling (MC-778), nodestdio-grill1

Base 66426b22a, PLAN.md sha256 24d90578..., source read only. No tests, builds or runs. Runtime claims about Docker are inferred from the config files.

## Summary
- E1: on the Docker runner, the only Docker setup that shows Utility, `npx` cannot write its cache, so the Filesystem starter most likely fails for every user there.
- E2: the page gives up on a starting program after about 10 s (ping loop), not 20 s.
- ASK: A1 the Q1 hint, A2 programs named by modules (RP chat), A3 the environment passed to programs (lightest; arguably DERIVED).

## Errors in the plan (fix by a ruling or an obvious default)

### E1. Docker runner: `npx` has no writable cache
- Steps: `docker compose -f docker-compose.runner.yml up`, set the variable, add the Filesystem starter, send a message. Normal use for a Docker owner.
- Today: Node pages have no programs. Utility in Docker needs this runner file (README.md, "In Docker, use the runner compose file").
- Evidence: `docker-compose.runner.yml` has `read_only: true`; writable are only `/app/save`, `/app/runner-profile` and tmpfs `/tmp` (256m). `runnerContainer.cjs` `start` spawns the server with no uid, so it runs as root with HOME `/root`, which is read-only. The plan's allow list also drops `npm_config_cache`, so the owner cannot redirect the cache from the server's environment. `uvx` is absent from the image.
- Plan does: nothing. It adds `init: true` to `docker-compose.yml`, which never shows Utility. The runner image already uses `tini` as PID 1, so that line helps nobody. The runner file also passes only `RISU_RUNNER_TZ`, so the owner must edit it to set `RISU_MCP_PROGRAMS`.
- Ruling: MC-16893's question said the Docker image has node, npm and npx, so `npx` is expected to work there.
- Options: (a) a named cache volume in the runner file plus a cache variable that reaches the program (cache kept); (b) cache under `/tmp` (lost at restart, 256 MB shared with the browser's container); (c) document Docker as unsupported.
- Recommendation (DERIVED): (a). Also pass `RISU_MCP_PROGRAMS` through the runner file, drop the `init: true` line, and state in the readme that in this image programs run as root inside the container and can read the runner profile (covered by MC-16890 "server's own rights").

### E2. Slow first `npx` download
- Steps: first use of a program that has to download. Normal, once per package.
- Today, desktop: `spawnStdioClient` sends 10 pings 1 s apart and throws `MCP did not respond`. The program is killed at about 10 s. `workspaceStdio` `createEntry` ends it as `failed`, and the reply shows "Could not connect to X. Its tools are unavailable in this reply." (`en.ts` `utility.servers.unreachable`). The 20 s bound and `timedOut` are not reached in this case. Node page: stdio is skipped silently.
- Plan does: says the page stops after 20 s. The download does continue on the server, but only until about 2 minutes after the page left or after the spawn (`sweep`). A second message inside that window joins; a later one starts again.
- Options: (a) same bound and notice as desktop, correct the plan and test it at 10 s; (b) a "still starting, try again" notice on Node pages; (c) a longer ping wait on Node pages.
- Recommendation (DERIVED, desktop parity): (a). A download longer than 2 minutes is rare.

## ASK

### A1. Library on a server with the setting off (plan Q1)
- How: open the Utility server library on a Node page. Normal.
- Today: program servers hidden, nothing said. Plan: recommends one muted line. Rulings: MC-16890 (setting only, off by default); MC-14767 is a scope cut, background only.
- Options: A hint line (explains missing entries; also shown to people who never wanted programs); B silent (only the readme names it); C rows listed as unusable (noise).
- Recommendation: A. Also hidden in the workspace's server list today and in the plan; the library line is enough.

### A2. Programs named by a module stay refused on Node pages
- How: enable a module with a `stdio:` MCP and chat (RP or other). Occasional.
- Today: desktop asks and starts it; a Node page refuses (`stdioSpawnRefusal`). Plan: lists this under "Out" with no record. The question behind MC-16890 said "lets your Node server start local MCP programs for its pages", which reads wider than what is built (workspace servers in Utility and Hybrid only).
- Options: (a) not in this ticket, build later (needs a follow-up issue); (b) never wanted; (c) in this ticket (a second consent and owner path, larger PR).
- Recommendation: (a), recorded as `Kind: scope cut`.

### A3. Environment a program receives
- How: the owner runs the server behind a proxy (`HTTPS_PROXY`), a private registry (`npm_config_*`), or exports a token the program expects. Occasional to rare.
- Today, desktop: the whole app environment plus the record's entries. Plan: an allow list; the remedy is the server record, where plain values are shown in the prompt. Common servers that take their key from the record work unchanged.
- Rulings: none on the environment; MC-8040 prefers the least restrictive choice.
- Options: (a) allow list (keeps `RISU_*_KEY` and other server secrets out); (b) allow list plus proxy and cache variables (a proxy URL may hold a password); (c) everything except `RISU_*` (desktop parity, other exported secrets reach the program).
- Recommendation: (a) plus the cache variables from E1. The orchestrator may treat this as DERIVED.

## DERIVED

### D1. Who can use this: paired runner required (verified)
`utilityAllowedIn` (`utilityAvailable.ts`) is true on a Node page only when `nodeRunnerGateOpen()`, the cached `caps.scheduleRunner`. So only owners who also run `scheduleRunner.cjs` with Chrome or Chromium on the same host, or use the Docker runner file, see the feature. With the setting on and no runner, nothing changes in the app, although the planned log line says pages may start programs. Keep the gate (changing it is another ticket). Say this in the readme section and the log line, and tell the maintainer, since the sizing questions did not mention it.

### D2. "This session" on Node pages
Normal. The reused button help says "Don't ask again until the app restarts." (`mcpStdioConsentSessionHelp`). Under the plan it ends at a page reload (also a phone discarding a background tab), a server restart or a restore on any device, and a second tab or device is asked separately. Binding it to the page matches the desktop, where a window reload also ends it. Add a Node help string such as "Don't ask again until this page reloads or the server restarts."

### D3. Consent wording
Normal. "Host's rights" is unclear: it is the rights of the RisuTanium server's user (root in the runner image). "Trust this server" can mean the MCP server or the RisuTanium server on a Node page: say "this MCP server". The new question also drops the desktop's sentence that the program is not limited to the folders you granted; keep it.

### D4. Revoke while a program runs
Occasional. Desktop: the process keeps running and the next use asks, because admission runs before every listing and call. Plan: the same through `approved`, so MC-14243 holds on the next call; `helpHost` says it. Another page's "This session" survives, as session grants do on desktop. To end a running program, disable the server.

### D5. Approval log and tool approval cards
Normal. Cards, "this reply" and "Always" work unchanged: `toolCapability` gives `stdio-call` for `wsmcp:stdio/`, and nothing on that path depends on the desktop app. On a Node page the grants and the log live in the server's store, so they are shared across devices, and a started program can edit them (MC-16890). Gap in the plan: `auditSpawnRevoked` is written only inside `revokeStdioApproval`; the server revoke path must write it too, or revokes vanish from the log.

### D6. Two devices, one process (MC-16892)
Occasional. Shared process state (one browser session, one memory file) is what "the last page that uses it" implies and matches one process per workspace on desktop. One line in the readme. Each device still needs its own yes unless remembered (MC-16891).

### D7. Restore on one device
Rare. It ends programs another device is using and clears its yes (MC-16891 "restoring a backup clears it"); that call fails and the next use asks. A restore that cannot clear stops, as other consent clears do (MC-3415).

## Rare, recoverable (one line each)
- Editing or disabling a server on one device ends another device's call in flight.
- The 17th program ends the longest unused one; it restarts at next use.
- Setting turned off while a page is open: "Could not connect" until reload.
- A removed and re-added identical server keeps its remembered yes on Node pages, unlike desktop; the command shown earlier is the same (MC-16891 asks on a changed command).
- A download or image pull longer than 2 minutes starts over.

## Note for Gate 1 (mechanism, not a product choice)
The plan has the page send `stop` with `now: true` for edit, disable and secret change and `now: false` otherwise, but the Node link only sees `child.kill()` with no reason, and `stdioSpawn.ts` is to stay unchanged apart from the type. The plan has to say how the reason reaches the link.

## Open items
- E1 is not run. Closing observation: `npx -y <package>` as root in the runner container with its read-only root.
- E2 is from `spawnStdioClient`'s loop; no timed run.
