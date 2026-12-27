# #2611 + #2570 rulings (ticket session schedsteps, 2026-12-27)

Source: maintainer answers through AskUserQuestion in the schedsteps session, 2026-12-27, at sizing (`Agents/stages/2611/SIZING.md`). MC block 16980..16989. Quoted text is the option the maintainer picked.

### MC-16980 — #2570: the next scheduled run reads the replies that still wait on the server; the runner does not write the save, 2026-12-27

Kind: product ruling

- Question: while no page is open, replies of scheduled runs wait on the server, and the next run in that conversation does not see them. Context given: a runner that writes the save cannot save only one conversation, and a "keep mine" answer on an open page could lose the reply.
- Ruling: "Next run reads them": "The runner reads the waiting replies and gives them to the next run. It writes nothing to your save. Replies still enter the chat when a page opens. After 256 waiting replies, runs are still skipped (about 25 days at 10 runs a day)."
- Effect: ends the limitation accepted in MC-14951 for Node servers. MC-14630 and MC-14823 stay: the runner never writes the save. #2570 closes with this PR.
- Rejected: a runner that writes the save, in its own session; building it later; never.

### MC-16981 — #2611: a tool step of a scheduled reply holds what a chat's step holds, 2026-12-27

Kind: product ruling

- Ruling: "Same as chats": "Name, result and file path. No tool output and no other input is stored, so private text from files or servers does not end up in the save a second time."
- Rejected: also about 200 characters of each output, now or in a later ticket.

### MC-16982 — #2611: every saved reply with tool steps shows them under a closed line, 2026-12-27

Kind: product ruling

- Ruling: "All saved replies": "A closed line such as "Tool steps (5)" under every saved reply that has steps, scheduled or not. You open it to see the list. Older replies that already stored steps show them too."
- Rejected: scheduled replies only, for good or with a later ticket for the others.
