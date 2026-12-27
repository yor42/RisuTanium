# #3051 rulings (ticket session synccompare, 2026-12-27)

Source: maintainer answers through AskUserQuestion in the synccompare session, 2026-12-27, after the sizing (`Agents/stages/3051/SIZING.md`) and before the plan. MC block 17100..17109. They build on MC-16960. Quoted text is the option the maintainer picked.

### MC-17100 — #3051: only switching to another chat doesn't count as a change for the sync folder, 2026-12-27

Kind: product ruling

- Ruling: "Doesn't count": "Looking at another chat is treated like opening a character. New, deleted, renamed or edited chats still count as changes."
- Rejected: ignoring only the last-used time.

### MC-17101 — #3051: a pull without a question brings the other PC's last-used times and open chats, 2026-12-27

Kind: product ruling

- Asked for a PC on which characters were only opened while another PC uploaded real edits.
- Ruling: "The other PC's": "The recent characters and the open chats then match the other PC. This is what taking over data does today, and it needs no extra writing to saved data."
- Rejected: keeping this PC's; the newer time per character.
