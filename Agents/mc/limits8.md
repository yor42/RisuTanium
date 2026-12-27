# Skills and servers without a workspace: rulings (ticket session limits8, #3057 row L16, 2026-12-28)

Source: maintainer answers through AskUserQuestion, 2026-12-28. MC block 17310..17319; 17312 to 17319 are unused so far. That the feature is built at all: MC-17082.

### MC-17310 — One list of ticked skills and servers for all chats without a workspace, on the device, 2026-12-28

Kind: product ruling

- Question (verbatim): "Library skills and MCP servers will work in chats without a workspace (#3057, your ruling MC-17082). Should your ticks count for all of those chats, or be made in each chat?"
- Answer: "One list for all (Recommended)". Its option text: "You tick once, and it counts in every chat without a workspace on this device. It is not in backups. Every such chat then sends the tool descriptions, which costs some tokens, and starts ticked local programs after you allowed them once." Not chosen: "Separately in each chat".
- Replaces MC-7213, with MC-17082.

### MC-17311 — The list also counts in Hybrid chats without a workspace, 2026-12-28

Kind: product ruling

- Question (verbatim): "Should this also work in Hybrid chats without a workspace, or only in Utility chats? In Hybrid, a ticked server can receive what the assistant writes into a tool call, which can include remembered notes. The questions before a tool runs stay the same in both."
- Answer: "Utility and Hybrid (Recommended)". Its option text: "Both use the same ticks. Hybrid chats with a workspace can already use servers and skills this way. Scheduled runs are not affected and keep their own ticks." Not chosen: "Only Utility"; "Hybrid with its own switch".
