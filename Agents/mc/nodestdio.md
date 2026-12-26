# #2623 rulings (ticket session nodestdio, 2026-12-26)

Source: maintainer answers through AskUserQuestion in the nodestdio session, 2026-12-26. MC block 16890..16899. Quoted text is the option the maintainer picked. They build the part that MC-14767 deferred.

### MC-16890 — #2623: only a setting of the Node server turns on MCP programs, 2026-12-26

Kind: product ruling

- Question: how the owner of a Node server allows it to start local MCP programs for its pages. The question stated that a started program has the server's own rights and can read the save folder, saved keys included, and that it is off by default (MC-14241).
- Ruling ("Server setting", recommended option): an environment variable set where the server is started. No page, plugin or signed-in device can turn it on; a change needs a server restart.
- Not chosen: the server setting plus a switch in the app; a switch in the app only.

### MC-16891 — #2623: each MCP program on a Node server also needs its own yes, as on the desktop, 2026-12-26

Kind: product ruling

- Ruling ("Same as desktop", recommended option): the desktop's question with the exact command, for each workspace: Once, This session, Remember, Decline. The server keeps a remembered yes, so it counts on all devices of the person. A changed command asks again, and restoring a backup clears it.
- Not chosen: asking again in every session; no question beyond the server setting.

### MC-16892 — #2623: an MCP program on a Node server stops 2 minutes after the last page that uses it is gone, 2026-12-26

Kind: product ruling

- Ruling ("Stop after 2 minutes", recommended option): the program survives a reload or a short connection loss, then stops; the next use starts it again. With a page open it stops after 30 minutes without use, as on the desktop.
- Not chosen: stopping at once; stopping only after 30 minutes.

### MC-16893 — #2623: a Node server starts the same five programs as the desktop app, 2026-12-26

Kind: product ruling

- Ruling ("Same five as desktop", recommended option): node, npm, npx, uvx and docker, with any arguments, when the program is installed on the server. The question stated that the Docker image has only node, npm and npx.
- Not chosen: the five plus names the owner lists; any program.

### MC-16894 — #2623: the library says in one quiet line why program servers are missing when the server setting is off, 2026-12-26

Kind: product ruling

- Ruling ("One quiet line", recommended option): on a Node server with the setting off, program servers stay hidden in the Utility library and one muted line names the server setting. The question stated that Utility shows only on a Node server with a paired schedule runner and that #2623 does not change that.
- Not chosen: saying nothing; listing the entries as unusable.

### MC-16895 — #2623: programs named by modules also run on Node pages, in the same PR, 2026-12-26

Kind: product ruling

- Question: a module can name a local MCP program, for example for a roleplay chat; the desktop asks and starts it, a Node page refuses it. The recommended option was a later ticket; the question stated that including it needs a second consent and start path and makes the PR clearly larger.
- Ruling ("Include in this PR"): Node pages ask for and start them as the desktop does, under the same server setting and server rules (MC-16890 to MC-16893, MC-16896), also without a paired runner.
- Not chosen: building it later; never.

### MC-16896 — #2623: a program on a Node server receives only basic environment variables and the record's own, 2026-12-26

Kind: product ruling

- Ruling ("Basics only", recommended option): things like PATH, the home folder, language and cache folders, plus what the person enters in the MCP server's entry. Proxy settings, tokens and `RISU_*` names of the server are not passed on; a program that needs one gets it when it is added to the entry.
- Not chosen: the basics plus proxy settings; everything except `RISU_` names.
