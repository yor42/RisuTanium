# Stage handoff: #1023 phone Regex kind row opens its list

- PR: see the PR for branch `claude/regex-phone`. Change: `StudioTree.activate` treats a non-empty Regex kind row like Lore on the stack layout; the StudioTree phone test now asserts the regex list opens and Back from an item returns to the list row.
- Decision: MC-5350 in `Agents/mc/1023.md` (amends MC-4196).
- Open: the regex-only Note 9 row (R1..R5 of `%TEMP%\risu-718\device-brief-718.md` plus "Regex row opens the list; Back returns to it") after merge; lane A queues it.
