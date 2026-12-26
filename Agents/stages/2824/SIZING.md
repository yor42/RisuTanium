# #2824 sizing: scheduled runs use OAuth-signed MCP servers on Node

Base 98adb4fd9. Tier 2. Changed critical contracts: `persisted-read-write-gc` (a new server-owned token file, and the page's write of a renewed token), `security-boundary` (a new route that handles refresh tokens; the runner's use of them).

## What happens today (read in source)
1. `runServices.ts` `recordReason` answers `sign-in` for an `oauthBoundShape` record, and the client is made with `oauth: 'off'` and a transport without a `bearer`. A 401 with no key of its own also gives `sign-in`.
2. Attended pages: `mcpOAuthStore.ts` `bearerFor` gives the transport a bearer source. The access token is in page memory only, so a new page (or runner page life) always starts with a refresh. The refresh is single-flight per page. The new refresh token goes to the record's slot through `writeOAuthSlotValue`; `invalid_grant` clears the slot.
3. The runner page boots in storage mode `store2` with `noCommit: true` (`bootDispatch.ts`, `saveLoop.ts`): its save passes return `withheld`. `oauthWriteRefusal` refuses only a restore and the `read-only` mode, so it does NOT refuse on the runner page. The server also refuses runner storage writes (`runnerWriteGuard.cjs`).
4. So passing `bearerFor` to the runner as it is would spend the saved refresh token, put the new one only in the runner's memory and lose it at the next reload or fast-forward. The person's saved token is then dead: their next refresh gets `invalid_grant` and the page clears the slot.
5. The sign-in registers with `token_endpoint_auth_method: 'none'` (`mcpOAuthFlow.ts`), a public client, for which rotation is the usual provider behaviour. So 4 is normal use.
6. The permission is the per-schedule pick `auth.services` `{id, hash}` (MC-16190). `defHash` leaves out `oauth` and the OAuth slots, so a new sign-in keeps the tick (MC-16801). The card (`ScheduleRunServices.svelte`) locks the box of a sign-in server today. No new permission is needed; the person ticks the server.

## Rulings
MC-16800, MC-16801 (this ticket); MC-14630, MC-14823, MC-14212 (no plain key in a page-readable file), MC-14216, MC-15850 to MC-15856, MC-16190 to MC-16197. MC-15852 is the scope cut that this ticket builds.

## Smallest coherent change
- Server: one module and route(s) that own a file under `save/` following the `scheduleState.cjs` / `scheduleOutbox.cjs` pattern, invisible to the storage key routes.
- Candidate mechanism, not normative: the SERVER performs the refresh request itself, under the same destination policy as `/proxy-library`, one at a time per sign-in, and stores the renewed token before it answers. A page or runner that ends mid-refresh then loses nothing. The alternative is a lease plus a deposit by the page, which leaves a window where the page dies after the provider answered.
- Page: `mcpOAuthStore.ts` refreshes through that route on Node pages; an attended page copies the newest refresh token into the slot; the runner never writes the slot. Tauri and Android are unchanged.
- Runner: `runServices.ts` builds the bearer for a picked sign-in server; a failed renewal ends that server for the run with a clear reason.
- Card: the box of a sign-in server can be ticked; the texts that say runs cannot use a sign-in change (`cardExternalSignIn`, perhaps one `serviceWhy` entry).

## Points the plan must settle
- Identity of a stored token: a new sign-in, a sign-out, a removed server and a changed address must never be answered with an older sign-in's token, nor leave its token behind for good.
- Which token wins when the save and the server file differ, including a page that was offline, and a restore of an older backup (a restore must neither be overwritten by, nor needlessly lose, a working sign-in).
- An unreadable or missing server file, a server without the route, and what 0.1.5 does with the data.
- `invalid_grant` seen by the runner: what the open pages then show, and that an attended page is not signed out by a stale answer.
- A transient failure (provider down, timeout, 5xx) must not sign anybody out.
- What `.rtb` carries when no page has copied the newest token yet.
- Tokens never in run records, logs, notices, error texts, URLs or the request log.
- Who may call the route: signed-in pages and the paired runner. Whether the runner may name any sign-in or only picked ones, judged by the "genuine danger" rule in gates.md.

## Stay out of
Schedules, their approvals, the schedule list and `nodeRunner*` boot code (#2601, claude/pauseb2). `untrustedFetch.ts` and `server/node/readme.md` are changed by #2984 (claude/nodevoice): keep any edit there small. `server.cjs` is shared by several tickets. Locale keys late and few.
