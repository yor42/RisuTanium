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

MC-16983 to MC-16986 answer the open points of the grilling step (`Agents/stages/2611/GRILL.md`), asked before Gate 1.

### MC-16983 — #2570: when waiting replies make the request too long, the oldest waiting ones are left out, 2026-12-27

Kind: product ruling

- Context given with the question: the runner cannot shorten a conversation. Once a page has brought the replies into the chat, runs are skipped as too long until the user sends a message there or presses Compact now, as today.
- Ruling: "Leave out oldest waiting": "The run gets the saved conversation and the newest waiting replies. The oldest waiting ones are missing from this request only; they still enter the chat later. The run gets no hint about the gap."
- Rejected: leaving out the oldest messages of the whole conversation; skipping the run.

### MC-16984 — #2570: the tokens of waiting replies count toward the conversation's token limit, 2026-12-27

Kind: product ruling

- Ruling: "Yes, count them": "The limit also holds while you are away. A schedule can then stop earlier than today. It goes on after you open a page and raise the limit."
- Rejected: counting them only after a page has imported them.

### MC-16985 — #2570: a run skipped for length or for the token limit says why, 2026-12-27

Kind: product ruling

- Ruling: "Say why": "One short reason for each case, so you know whether to raise the limit or compact the conversation. Other skipped runs already give such a reason."
- Rejected: its own ticket; never.

### MC-16986 — #2611: the side chat panel and the quick chat window show no tool step line, 2026-12-27

Kind: product ruling

- Ruling: "Main chat screen only": "The small views stay as they are, for good. The same conversation shows its steps when you open it on the main screen."
- Effect: narrows MC-16982 to the main chat screen.
- Rejected: its own ticket; both views in this ticket.

### Derived by the session, no ruling

- On a reply of a run that asked first, the closed line reads "Other tool steps (n)", because the asked calls stand above it.
- The line for steps that were only counted says "Steps not kept", which is also true when no step is listed. A reply with a count and no steps shows the line.
