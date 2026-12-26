# #2824 rulings (ticket session runneroauth, 2026-12-26)

Source: maintainer answers through AskUserQuestion in the runneroauth session, 2026-12-26. MC block 16800..16809. Quoted text is the option the maintainer picked.

### MC-16800 — #2824: on a Node server the server keeps the newest MCP refresh token, and runs and open pages renew one at a time through it, 2026-12-26

Kind: product ruling

- Question: how a scheduled run renews an MCP sign-in without signing the person out. The runner page never writes the save (MC-14630, MC-14823), and a provider that rotates refresh tokens cancels the saved one at each renewal, so a run that renewed on its own would cost the person a new sign-in after most runs. This is normal use, not the case of MC-15854.
- Ruling ("Server keeps newest token", recommended option): the Node server stores the newest token in a file of its own that pages cannot read through the storage routes. Runs and open pages renew one at a time through the server, and an open page copies the new token into the saved data. Accepted cost, stated in the question: a new server route and a second plain-text copy of the token on the server.
- Amends MC-15851 (the saved key slot stays, but is no longer the only stored copy on a Node server) and replaces the accepted two-page limitation of MC-15854. MC-14630 and MC-14823 stand: the runner still never writes the save.
- Not chosen: a separate sign-in for scheduled runs; using only servers whose provider keeps the same refresh token; not building it now.

### MC-16801 — #2824: a new sign-in to an MCP server keeps the tick on every schedule, 2026-12-26

Kind: product ruling

- Ruling ("Keep the tick", recommended option): a schedule that has the server ticked goes on with the new sign-in, also when it is another account, and nothing has to be ticked again. MC-16194 stays for a changed address or a replaced key of the server's own.
- Not chosen: ticking again after every new sign-in.

### MC-16802 — #2824: a tick made before scheduled runs could use sign-ins starts working after the update, 2026-12-26

Kind: product ruling

- Question: whether a schedule that already has a sign-in server ticked, which runs skip today, uses the server after the update without a new tick.
- Ruling ("Yes, it starts working", recommended option): runs use the server with the person's sign-in from the first run after the update. No notice in the app; the release notes say so.
- Not chosen: ticking once more; one notice naming the schedules.
