STATUS: DONE - one ASK (A1); everything else follows from rulings or an obvious default

# #2824 open product and error-behaviour choices (worktree base 98adb4fd9, source read only; nothing run)

## Summary
- ASK: A1 only (ticks that already exist when this ships).
- DERIVED: D1 to D9.
- Two facts the plan must not miss (F1, F2). F1 refutes the idea that today's code already reports a failed renewal as "needs a sign-in".
- Not reviewed: full `server.cjs` restore paths, store2 page-parking on a key-slot write (R1), provider behaviour (no network).

## Facts found on the way
F1. CONFIRMED (read). A bearer source that fails makes the transport throw before any fetch (`libraryTransport.ts:183-185`, `refuse` at :111-114), so the runner's `row.latest` stays null and `runServices.ts:771-776` / `:908-910` report `transportReason('auth-required')`, which falls to the default `'unreachable'` (:517-524). Passing `bearerFor` unchanged would report a dead sign-in as "couldn't be reached". Consequence: the runner needs an explicit `auth-required` to `sign-in` mapping, kept apart from transient failures (D5).
F2. CONFIRMED (read). `runRefresh` returns the same `FAIL_AUTH` for a network error, any non-`invalid_grant` provider error and `invalid_grant` (`mcpOAuthStore.ts:174-187`). Only `invalid_grant` clears the slot. Consequence: the server route must answer "grant is dead" and "try later" differently.

## ASK

### A1. Does a tick made before this change start acting with the sign-in after the update, with nothing to tick again?
- Reach: occasional. v0.1.5 ships both the card and sign-in (git ls-tree on tag v0.1.5). A server ticked before it was signed in is tickable (`oauthBoundShape` needs `oauth`, `mcpServerRecord.ts:476-484`). After sign-in the card keeps that tick shown, with "Needs a sign-in, which scheduled runs can't use." (`ScheduleRunServices.svelte` `isTicked`, `en.ts:5330`). `defHash` leaves out `oauth` (SIZING point 6), so after the update the run uses the account without any action.
- Existing: MC-16801 says a ticked schedule goes on with "the new sign-in" and nothing is ticked again. It was asked about signing in again, not about a tick the card called unusable. MC-16191: a ticked server allows all its tools.
- Options: (a) the old tick works; say so in the release note. (b) A tick made before the update must be ticked once more (needs a marker on the pick). (c) As (a), plus a one-time notice naming the schedules.
- Recommendation: (a). The person ticked the box after reading that the run may use every tool, and MC-16801 points the same way.

## DERIVED

### D1. Restore of a backup holding an older token of the same sign-in: the server's newer token wins
- Reach: occasional (restore on the same Node server after runs have renewed). The backup's token is dead on a rotating provider.
- Existing: MC-16800 (server keeps the newest). MC-14213 clears arms on restore, so nothing runs unattended until re-armed.
- "Same sign-in" can be told by the `oauth` binding, including `at` (`mcpOAuthStore.ts:67-69`).
- Options: (a) server's newer wins. (b) Restore clears the server file (loses a working sign-in). (c) Ask at restore.
- Recommendation: (a). Plan note: if the server's token gets `invalid_grant` and the save holds a different one for the same binding, trying the save's one once is cheap (backup moved through another device).

### D2. Restore of a backup holding another sign-in: the restored sign-in applies, the server's other token is not used
- Reach: rare to occasional. A dead restored token means "sign in again".
- Existing: SIZING identity point; a restore replaces the saved data.
- Options: (a) saved data decides which sign-in, server only supplies newer tokens for that one. (b) Server keeps the latest sign-in and overrides the restore.
- Recommendation: (a). (b) would let a schedule use an account the restored data does not name. A restore of a backup from before a sign-out brings back a token that may be dead; same rule, no special handling.

### D3. Sign-out, server removal and a changed address delete the server's stored token
- Reach: normal use. Sites: `signOutServer` (`mcpOAuthStore.ts:358`), `removeServerRecord` (`mcpServerModel.svelte.ts:615-653`, no slot clearing, only `invalidateServerClients`), URL edit (`dropOauth = http.url !== stored.http?.url`).
- Existing: a person expects sign-out to end stored credentials; MC-16800 accepts a second copy only as the newest token.
- Options: (a) delete at once, and the server never answers for a binding that does not match. (b) Leave until overwritten (keeps a live plain-text token for good: not acceptable).
- Recommendation: (a). Also drop entries a restore no longer names, if cheap. No provider-side revoke (there is none today).
- Removing is not blocked by a failed delete; a later cleanup retries. A server that is down cannot save the page's change either.

### D4. An `invalid_grant` seen first by a run: the run report says it, no new notice
- Reach: occasional (provider expiry or revocation).
- Existing: MC-16192 (name the server and reason, even under "skip"), MC-16193/MC-16195 (summary on the reply, staying notice when no reply); `serviceWhy['sign-in']` "needs a sign-in" (`en.ts`).
- What pages show today: the library badge reads "Signed in" while the refresh slot has a value (`mcpServerRows.ts:140-143`, `McpServerLibrary.svelte:70-82`). The runner cannot clear it.
- Options: (a) server remembers the sign-in is dead; an open page clears its slot when it next talks to the server (on load or next use), so the badge turns to "Sign-in needed". (b) A new notice on open pages. (c) Badge stays until the next chat use.
- Recommendation: (a). A later new sign-in (new `at`) must not be cleared by the old dead mark.

### D5. A provider that is down, times out or answers 5xx: nobody is signed out, the run goes on and reports "couldn't be reached"
- Reach: occasional.
- Existing: F1, F2; MC-16192; existing `serviceWhy.unreachable`, no new string.
- Options: (a) `unreachable`, no retry within the run. (b) `sign-in` (wrong advice). (c) Retry with backoff.
- Recommendation: (a). The attended chat's "requires sign-in" for the same case is today's behaviour and stays out.

### D6. A server ticked before it is signed in, or picked before it needed a sign-in, is used once signed in
- Reach: normal use. Until then the run reports "needs a sign-in" (401, `credentialReason`, `runServices.ts:509-514`).
- Existing: MC-16801, MC-16190, MC-16192.
- Options: (a) keep the tick. (b) Lock the box until signed in (cannot be detected for a never signed-in server).
- Recommendation: (a). The card text `cardExternalSignIn` must be replaced or removed, and a sign-in server with no token should read "Sign-in needed" rather than "can't use" (ui-copy, 7 locales). No new warning beyond `cardExternalWarning`.

### D7. A full `.rtb` carries the newest token
- Reach: normal use: a run renews while no page is open, then the person opens a page and exports (for a phone move or safekeeping). If a page copies only when it renews itself, the file holds a dead token.
- Existing: MC-15851 (".rtb carries them as today"), MC-16800 (an open page copies the new token into the saved data).
- Options: (a) pages fetch newer tokens on load and again before export. (b) On load only. (c) Accept stale, one PR line.
- Recommendation: (a). `.bin` is unaffected (MC-15851).
- Known limit, one PR line, no choice: a `.rtb` moved to another device shares one rotating sign-in with the server; whichever renews first ends the other. Scheduled renewals make this likelier.

### D8. Two pages of one server share one sign-in and renew one at a time
- Existing: MC-15851, MC-16800 (replaces MC-15854's limitation), MC-16801. A new sign-in on one page applies to all pages and runs; a sign-out on one ends it for all (D3). No choice left.

### D9. An unreadable server token file or a server without the route: never spend the saved token blindly, keep the file, a new sign-in repairs it
- Reach: rare, but it can leave sign-ins stuck.
- Existing: SIZING point 3; keep unreadable data rather than overwrite (MC-350 principle, `replaceUnreadable` in `scheduleState.cjs` as the precedent).
- Options: (a) report "can't renew, try again", keep the file, let an explicit new sign-in replace it. (b) Fall back to the save's token (likely dead, then `invalid_grant` signs the person out). (c) Block sign-in until the operator fixes the file (stuck).
- Recommendation: (a). A missing file is different: the save's token is used and the file is created.

## Not a maintainer choice (plan and security notes)
- Who may call the route (signed-in pages, paired runner): the runner page already reads the whole save, keys included, so limiting it to picked sign-ins adds little. Judged under REVIEW-RULE point 5 and MC-15851's accepted limitation. Tokens stay out of URLs, logs and run records (MC-16193: sign-in data never shown).

## Risk for the plan (UNCERTAIN)
R1. A page copying a renewed token is a save write. With two or more pages open it may park the others, as conversation writes do (MC-14635). Not traced for a key-slot write. Settle before fixing the copy timing in D7 and D4: what store2 does on a second page after a key-only write. If it parks, copying after every scheduled renewal is a normal-use annoyance.
