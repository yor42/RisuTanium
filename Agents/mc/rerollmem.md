# MC entries of #2961 (kept rerolls store copies of the chat's memory)

### MC-16680 — #2961: build it, each memory summary is stored once per chat, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 session, 2026-12-26, with the numbers of `Agents/stages/2961/MEASURE.md`.
- Question: every kept reroll stores its own full copy of the chat's memory; should this be changed, given the measured sizes and that it needs a change of the saved format.
- Ruling: "Build it": "Store each memory summary once per chat, which removes over 90 % of the extra size in the measured chats. A saved-format change with a full plan and two strict reviews. Existing chats stay readable."
- Rejected: "Not now (Recommended)", the issue stays open with the numbers; "Never", the copies are accepted for good.
- Related: MC-917 (every departure keeps a full copy), MC-350, MC-774; CHORE-602.

### MC-16681 — #2961: older versions may refuse data in the new form, stated in the release notes, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 session, 2026-12-26, on Q1 of plan r1.
- Question: once a chat with kept rerolls and long-term memory is changed in the new version, 0.1.3 to 0.1.5 can no longer open that data or restore an `.rtb` made from it; they ask for an update and change nothing. How should this ship.
- Ruling: "Accept, note it": "Ships in one release. The release notes say that older versions cannot open the data after the update."
- Rejected: shipping the reading half one release earlier.
- Related: MC-350, MC-781, MC-3588, MC-16680.

### MC-16682 — #2961: the shared summaries are a separate copy, apart from the chat's current memory, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 session, 2026-12-26, on Q2 of plan r1.
- Question: kept rerolls can point into the chat's current memory, so that everything is stored once, or share a copy of their own.
- Ruling: "Separate copy": "Damage to the chat's current memory does not reach the kept rerolls. Removes 77 % of the extra size in the small chat and 94 to 95 % in the large ones, so the small chat misses the 90 % you were quoted."
- Rejected: "One copy only" (90 % in the small chat; damage to the current memory's block would also take the summaries of kept rerolls).
- Amends: MC-16680, whose "over 90 %" and "once per chat" now read as one shared copy for all kept rerolls of a chat beside the current memory.

### MC-16683 — #2961: an existing chat moves to the new form when its kept rerolls next change, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 session, 2026-12-26 (raised by the senior challenge of plan r1).
- Question: when should an existing chat move to the smaller form.
- Ruling: "At the next reroll or swipe": "Lowest risk: a chat is rewritten only when its kept rerolls are being saved anyway. Inactive chats stay large." A branch counts as such a change. The question gave the one-time write as about 1 MB in the heavy measured chat and 6 MB in the extreme one.
- Rejected: also at the next reply; converting every chat once in a later ticket.

### MC-16684 — #2961: two pull requests, the reader first, and two consequences accepted, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 session, 2026-12-26.
- Question: how to deliver, given two facts stated in the question: (1) if the shared block of a chat is damaged, all kept rerolls that use it lose their saved memory at once, while their text and the current memory stay (today one damaged block affects only its own rerolls); (2) the save time of the extreme measured chat should fall from 1.5 s to about 0.5 s, not to 0.07 s.
- Ruling: "Two PRs, reader first": "Each part gets its own strict review at about half the size, and the reading side is settled before anything writes the new form. The second part starts after #2939 merges." Both are merged before the next release.
- Rejected: one PR; "Stop here", not building it given these two facts.
- Accepted-risk record for fact (1). Invariants: the profile and the chat open, every message and the chat's current memory stay, the person is told, and a kept reroll never gets a wrong, shortened or empty memory. Reopen trigger: a damaged shared block costs anything beyond the saved memory of the kept rerolls that use it.

### MC-16685 — #2961: the larger first write of HypaV2 chats is accepted, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 part 2 session, 2026-12-26, with the numbers of `Agents/stages/2961/PR2-MEASURE.md`.
- Question: the save that first moves a chat to the new form writes 1.6 MB (heavy) and 9.2 MB (extreme) of kept-reroll data in HypaV2 chats, because HypaV2 stores each summary's text twice. The maintainer had been given about 1 MB and 6 MB, which HypaV3 chats match (1.0 and 5.8 MB).
- Ruling: "Accept it": "No code change. The PR text states the HypaV2 numbers. The write happens once per chat, at its next reroll, swipe or branch."
- Rejected: leaving HypaV2 out for now, to be built later; stopping to design a smaller first write.
- Amends: MC-16683, whose sizes were those of HypaV3 chats.

### MC-16686 — #2961: the measured save time is good enough, 2026-12-26

- Kind: product ruling
- Source: the maintainer's answer to an AskUserQuestion of the #2961 part 2 session, 2026-12-26.
- Question: saving the extreme test chat after a reply falls to 40 % of the time before (1.87 s to 0.75 s on a busy PC), which would be about 0.6 s on the scale of MC-16684, where about 0.5 s was named. No phone was measured.
- Ruling: "Good enough": "No code change. The PR text states the measured numbers. A chat that has not moved to the new form yet saves about as fast as today."
- Rejected: speeding the writer up before the merge.
- Amends: MC-16684, fact (2).
