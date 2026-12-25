# MC entries of #2961 (kept rerolls store copies of the chat's memory)

### MC-16680 — #2961: build it, each memory summary is stored once per chat, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 session, 2026-12-26, with the numbers of `Agents/stages/2961/MEASURE.md`.
- Question: every kept reroll stores its own full copy of the chat's memory; should this be changed, given the measured sizes and that it needs a change of the saved format.
- Ruling: "Build it": "Store each memory summary once per chat, which removes over 90 % of the extra size in the measured chats. A saved-format change with a full plan and two strict reviews. Existing chats stay readable."
- Rejected: "Not now (Recommended)", the issue stays open with the numbers; "Never", the copies are accepted for good.
- Related: MC-917 (every departure keeps a full copy), MC-350, MC-774; CHORE-602.
