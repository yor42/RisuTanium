### MC-11480 — Storesave (#1958, #1960): the effect tree keeps per-message tracking for every chat, without the clone, 2026-12-13

- Tag: maintainer decision (AskUserQuestion in the storesave session). Date: 2026-12-13. Related: #1958, #1960; sizing `%TEMP%\risu-b715\storesave\sizing-1958-60.md` (option B).

**Ruling.** Non-open chats of the selected character keep per-message tracking. The per-message `$state.snapshot` deep clone is replaced by a non-allocating read walker that touches the same reactive sources, so no dirty-tracking dependency is narrowed. The rejected option tracked messages only for the open chat and left other chats' message writes to the proxy write hook alone, which would turn the hook's accepted gaps into possible silent save loss.

### MC-11481 — Storesave (#1967): the store2 chunk memo caps stay; unchanged chats are fixed by the chat carry, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1967, #1959; measurement `%TEMP%\risu-b715\storesave\measure-1967.md`.

**Ruling.** The per-character (16 MiB charge) and total (64 MiB) chunk memo caps are not raised on any platform. #1967 is answered by the measurement (the per-character cap holds about 8 MiB of chat text, so a heavy character's remaining chunks are framed and hashed on every pass) and gets measure-only per-pass counters (memo hits, refusals, bytes framed and digested). The cost for unchanged chats is removed by the #1959 chat-level carry, which stops re-encoding them. The rejected options raised caps on desktop only, or everywhere at about twice a heavy character's chat text in resident memory.

### MC-11482 — Storesave: two PRs in sequence, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1958, #1959, #1960, #1967.

**Ruling.** The storesave session delivers two PRs from its branch in sequence, each with its own plan, Gate 1 and Gate 2. PR 1: the #1967 counters and the effect tree (#1960 and the tracking part of #1958); closes #1960 and #1967. PR 2: chat-level dirty evidence, the encoder carry and lazy digest hydration; closes #1959 and #1958. PR 2 is planned after PR 1's counters have been read.

### MC-11483 — Storesave (#1967): PR 1 closes #1967 on the PC counter reading; the Note 9 row comes with PR 2's planning, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1967, MC-11481, MC-11482.

**Ruling.** Storesave PR 1 closes #1967 with the PC reading of the new MEASURE counters recorded in the PR. The Note 9 counter row is taken under a lease when PR 2 is planned, because it informs the carry design. The rejected options took the Note 9 row before PR 1, or left #1967 open until PR 2.

### MC-11484 — Storesave (#1960): the keyed chat-tracking tree contains throws so a failed step never leaves a chat untracked, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1960, MC-11480; plan `%TEMP%\risu-b715\storesave\plan-pr1.md` open item 1, option A.

**Ruling.** In the 6b tree's shape, settle and per-chat family effects, a read runs in `try`, its error is rethrown from a microtask, and the front unshift, the mark and the first-run flag run in `finally`, each in its own `try` (the modules tracker's rules 4 and 5, extended to marks). A throw while a chat's tracker is built therefore never leaves that chat untracked. This replaces the session's earlier choice to keep today's leaf error behaviour. The rejected options accepted the residual as a recorded limitation, or dropped #1960 from PR 1.

### MC-11485 — Storesave PR 1: throw containment also covers the active-chat effect and the character-field effects, 2026-12-13

- Tag: maintainer decision (AskUserQuestion after the senior-advisor's three-reject direction). Date: 2026-12-13. Related: MC-11484, #1960; direction `%TEMP%\risu-b715\storesave\advisor-pr1.md` (branch B).

**Ruling.** PR 1 widens MC-11484: besides the new chat-tracking effects, the 6b active-chat effect (6b-front) and the character-field child effects read in `try`, rethrow from a microtask and mark in `finally`, so a throw in them no longer leaves the newly active chat untracked. 6b-char's own front and mark are not contained. The recommended option kept MC-11484's scope and left these two to a follow-up ticket; the maintainer chose to include them.

### MC-11486 — Storesave PR 1: a throw from an unrelated effect in the same update is a known limitation, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1988, #1960.

**Ruling.** When an unrelated effect throws in the same Svelte update as a chat-list change, the changed chat's tracking stays unreliable after PR 1 in a different pattern from today (existing chats keep tracking; a new chat can stay untracked longer). PR 1 records this as a known limitation with the measured base-versus-PR table, and #1988 covers recovery after an aborted update. The rejected option held PR 1 until it was solved.

### MC-11487 — Storesave PR 2: the chat carry covers the edit, idle-tick and switch passes, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1959, #1958, MC-11482; measurement `%TEMP%\risu-b715\storesave\pr2-measure.md`.

**Ruling.** PR 2's design covers all three whole-character passes measured on a 200-chat character: the marked pass after an edit, the idle tick pass after each edit window, and the pass after switching to or from a wide character. It first traces why the switch pass names the character, then one fail-safe evidence model narrows all three. Lazy digest hydration may move to a third PR if sizes demand it. The rejected options carried the edit pass only with a follow-up ticket, or narrowed the tick and switch passes first.

### MC-11488 — Storesave PR 2: an unattributed write may be caught at the character's next value verdict, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Related: #1959, MC-11480, MC-11486; plan `%TEMP%\risu-b715\storesave\plan-pr2.md` OQ1.

**Ruling.** A write that neither the effect tree nor the write hook attributes to its chat (one that bypasses the proxy, or a joint miss), in a chat the narrowed pass does not re-read or in a character just left, is saved by the idle-net value verdict at that character's next turn, seconds to tens of seconds later, instead of by the next pass. Each narrowed pass clears that character's clean-verdict clock so the verdict comes sooner. The rejected options were a priority verdict in the very next slot (more verdict cost) and keeping the leaving pass whole (gives up the switch-pass gain).

### MC-11489 — Storesave split: PR 2 closes #1959, a PR 3 closes #1958, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Amends MC-11482 (PR 2 no longer closes #1958). Related: #1959, #1958, MC-11487.

**Ruling.** PR 2 carries the chat ledger (evidence), the edit and send carry, the leaving-pass carry and the modules-due idle tick, and closes #1959. PR 3 carries restore provenance for the first visit after a load, lazy per-chat digest hydration and verdict-shadow upkeep, and closes #1958. The rejected options were splitting PR 2 again (2a and 2b) and keeping the first-visit and hydration work in PR 2.
### MC-11570 — Storesave PR 2: narrowed passes do not clear the clean-verdict clock, 2026-12-13

- Tag: maintainer decision (AskUserQuestion). Date: 2026-12-13. Amends MC-11488 (second sentence withdrawn). Related: #1959; advisor `%TEMP%\risu-b715\storesave\advisor-pr2.md` point 1.

**Ruling.** A narrowed pass leaves the character's clean-verdict clock alone. A write no layer attributes is caught by the existing idle-net verdict once the 30 s backstop has passed and the rotation reaches that character, the same exposure every non-selected resident has today; a hide or Back sweep still clears every clock. Reason: a cleared clock forces a real verdict at the character's next turn, and on a wide character a verdict costs about a whole pass (PC 0.6-1.1 s, Note 9 2.3-2.8 s, arithmetic on measured parts), which roughly cancels the gain. The rejected options were keeping the clear as MC-11488 ruled and keeping the leaving pass whole with a clear after narrowed edit passes only.
