# #2612 live check, 2026-12-25

Run by the ticket session on the uncommitted tree, before the Gate 2 r1 remediation (which adds tests and type fixes only).

## Setup
- `server/node/server.cjs` with its own empty data folder, the Vite dev server in front of it with a private dependency cache, a real paired runner page (`#risu-runner`, paired with a server-issued code) and an attended page. Two headless Chrome profiles; every host but loopback was blocked by a dead proxy.
- Synthetic model endpoint (`Agents/Tools/device/mock-openai.mjs`, asks for the tool `get_forecast` when it is offered) and a synthetic Streamable HTTP MCP server on loopback that logs method, size and whether the expected key came.
- Data was seeded through the app's own modules. The schedule card was used through the real UI for the first run; later runs were created with `createRun`.
- The hosts both pages requested: loopback only.

## Results

| Case | Observed |
|---|---|
| Card, new schedule | Switch off and disabled until "May use tools" is on; four HTTP servers listed, none ticked, program server absent, markup in a name shown as text, no path, query or key in the markup, note on the private address |
| Save with three ticks | The arm holds exactly those three `{id, hash}`; the MCP server had received nothing |
| Run without a reply (the model address was missing) | One staying notice; reasons `not-needed`, `unreachable`, `private-address`; the colliding `folder_write` counted as left out |
| Run with three ticks | One `tools/call`, key present; reply with the summary; 497 bytes reported, equal to the four request bodies the server logged (199 + 54 + 95 + 149) |
| Run with External services off, same time | Tool not offered to the model; no request to the MCP server; no summary |
| Server never ticked | No request |
| Address edited after the tick | No request; the reply says `changed`, also under `skip` |
| Review dialog (one summary, one log entry, one removed server) | Shown as designed; closing it keeps the notice. Its data was put in through `holdServices`, not by a crashed run |
| Leaks | Key, address query and model key are not in the approval log, the schedule state or the server's log; the outbox was empty after import. They are only in the store2 units that hold the saved settings with the library record. The saved replies hold names, counts and reasons |

## Notes
- The first try to open the Review dialog failed with a Svelte error. Cause: the dev server had rebuilt its dependency cache after the page loaded, and the rig had switched off the automatic reload, so the page held two Svelte copies. After a reload the dialog works. Not an app defect.
- One first try at the "changed" case used a wrong edit call, so the address did not change and the run rightly used the server. The case was repeated with a real change (row above).
- `mcplib.ts` (unchanged, older than this ticket) prints the server address with its query to the browser console at each handshake. This now also happens on the runner page.
- A server that could not be reached still shows "about 1 KB sent": the number counts request bodies the run tried to send.
- Not covered live: revoke in mid-run, a rejected key, a hanging server, a real crash of the runner, the production build.
