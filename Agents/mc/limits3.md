# Files, MCP servers and tools, part 2 of #3057: rulings (ticket session limits3, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27, one round of four questions. MC block 17210 to 17219. They fill in what MC-17083 left open for the rows L14 (workspace limits) and L29 (own local programs); that ruling stays as it is.

### MC-17210 — Who adds own programs on a Node server, 2026-12-27

Kind: product ruling

- Chosen: "Settings page" (marked recommended; the other option was an environment variable only). Anyone signed in to the server's page adds names in the settings, after the warning. It works only when `RISU_MCP_PROGRAMS=1` is set. The list is stored on the server, outside backups.

### MC-17211 — The warning and the place for own programs, 2026-12-27

Kind: product ruling

- Chosen: "Short and concrete" (marked recommended; the other option was one sentence without examples). The approved text: "Add "python"? / MCP servers can then run this program with all your rights on this computer. It can read, change and delete your files and use the network. Add it only if you trust it. / [Cancel] [Add]". On a Node server it says "with all the rights of the server's account".
- The list is in Settings, Advanced, next to "Remembered programs". Servers that come with a card or module still ask before they start a program.

### MC-17212 — Highest workspace limits on a PC or Node server, 2026-12-27

Kind: product ruling

- Chosen: "Up to 1000 MiB, with warning" (marked recommended; the other options were 500 MiB and 250 MiB). At most 16 MiB per file, 10,000 files per workspace, and 1000 MiB per workspace and in all. Above 100 MiB in all, one warning says that starting takes longer and uses more memory.
- Today's values stay the starting values: 1 MiB per file, 25 MiB and 500 files per workspace, 100 MiB in all.

### MC-17213 — Workspace limits on phones, 2026-12-27

Kind: product ruling

- Chosen: "Note 9 test decides" (marked recommended; the other options were the PC's values with a warning, and today's limits on phones). The highest phone value is the largest size that restores and starts reliably on a Note 9; PCs keep their own higher value.
- The limits are set per device and are not in backups. Workspaces that arrive by backup or sync stay whole, also above the device's limit.
