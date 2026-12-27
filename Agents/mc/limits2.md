# Files, MCP servers and tools, part 1 of #3057: rulings (ticket session limits2, 2026-12-27)

Source: maintainer answers through AskUserQuestion, 2026-12-27, one round of four questions. MC block 17130 to 17139. They fill in what MC-17082 and MC-17083 left open; those two rulings stay as they are.

### MC-17130 — The warning for an MCP server over http at a name or a Tailscale address, 2026-12-27

Kind: product ruling

- Chosen: "Clear and short" (marked recommended; the other option was one sentence with the danger only). The approved text: "Connect to http://nas.local:3000 without encryption? / Anyone on the network path can read or change what is sent, including your keys and chat data. / This is usually fine on your home network or a VPN such as Tailscale. Don't allow it if this name leads to the internet. / Only this address is allowed."
- It appears once for each address, in the server's settings and in Import MCP. After "yes", exactly that address works.

### MC-17131 — Highest values of the MCP tool limits, 2026-12-27

Kind: product ruling

- Chosen: up to 1000 tools per server, 1000 tools per reply and 1 MiB per result (marked recommended; the other options were 256 / 512 / 512 KiB and no ceiling).
- Today's values stay the starting values: 64, 128 and 64 KiB.

### MC-17132 — How long an MCP server may take to start, 2026-12-27

Kind: product ruling

- Chosen: "Setting, plus 2 min first" (marked recommended). A local program gets 2 minutes until it has started once since the app opened, then 20 seconds. A setting from 10 to 600 seconds changes the 20 seconds, also for http servers.

### MC-17133 — The tool limits and the start time are stored on the device, 2026-12-27

Kind: product ruling

- Chosen: "On this device" (marked recommended; the other option was the database). They are not in backups, a restored backup never changes them, and a new device starts with the starting values.
