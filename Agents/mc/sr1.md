# MC entries from the #2193 SR-1 implementation session (block 13250-13259, Refs #2193)

Session `sr1`, 2026-12-18. The maintainer answered three questions about the tool-rounds setting that MC-13230 adds to the #2193 implementation; each was asked with AskUserQuestion after the session's sizing packet (outside the repository). The question and the chosen option are quoted as asked. Lines marked "Note (orchestrator)" are this session's reading and decide nothing.

### MC-13250 — Tool rounds per turn in Utility and Hybrid accept 3 to 250, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13230, MC-13140 item 4, #2193.
- Asked: "#2193 tool-rounds setting (MC-13230), bounds: what range should 'tool rounds per turn' in Utility and Hybrid accept? The floor has to be at least 3, because a sub-run needs room for a child round, a wind-down round and the parent's reserved round. Without a ceiling a typo such as 99999 means effectively unlimited tool spend, and only the token budget would stop it." Options: "3 to 100 (Recommended)", "3 to 250", "3 to 1000".
- **Answer: "3 to 250".** The default stays 25 (MC-13230).
- Note (orchestrator): a saved value outside 3..250 (a hand-edited or later-build value) is read clamped for execution and kept as stored, so data a build cannot use is not overwritten (MC-350).

- **Amended by MC-13253:** the floor is 4, not 3; the range is 4 to 250.

### MC-13251 — A fork-to-upstream .bin export names the tool-rounds setting among the data it leaves out, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13230, MC-774, MC-223, #2193.
- Asked: "#2193 tool-rounds setting: upstream has no equivalent field, so per MC-774 a fork-to-upstream .bin export leaves it out (the field stays in store2 and full .rtb, and a .bin import keeps this device's value). Should the export warning name it?" Options: "Name it in the warning (Recommended)", "Leave out silently".
- **Answer: "Name it in the warning (Recommended)"**: listed in the existing left-out sheet, like the Utility history limits.

### MC-13252 — A settings-only .rtb carries the tool-rounds setting, 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13230, #2193.
- Asked: "#2193 tool-rounds setting: should a settings-only .rtb backup carry it? New database fields are excluded from settings-only .rtb until they are added to the SETTINGS_FIELDS allow-list. Full .rtb carries it either way." Options: "Include it (Recommended)", "Exclude it".
- **Answer: "Include it (Recommended)"**: added to `SETTINGS_FIELDS`.

### MC-13253 — The tool-rounds floor is 4, so a sub-task started in the parent's first round gets a tool round; amends MC-13250, 2026-12-18

- Tag: **maintainer ruling**. Amends MC-13250 (floor only; the ceiling 250 and default 25 stand). Related: MC-13230, MC-13140 item 4, #2193.
- Why asked again: the MC-13250 question stated that a floor of 3 leaves room for a child round. The designer found that the parent's own `delegate_task` call also uses a round, so at 3 a child gets only the wind-down round.
- Asked: "#2193 correction to my earlier range question (MC-13250, 3 to 250). I said a floor of 3 leaves room for a child round. It doesn't: the parent's own delegate_task call also uses a round, so at a limit of 3 a sub-task gets no tool round. It goes straight to the wind-down and answers without tools, which is the same thing that already happens when a parent delegates late in a long turn. A limit of 4 is the smallest that gives a child one tool round. Which floor?" Options: "Keep 3 (Recommended)", "Raise floor to 4".
- **Answer: "Raise floor to 4".** The range is 4 to 250.
