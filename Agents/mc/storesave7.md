### MC-12120 — #2092: "Home, then the same character again" is a separate ticket, 2026-12-15

- Tag: maintainer decision (AskUserQuestion in the storesave7 session). Date: 2026-12-15. Related: #2092; plan `%TEMP%\risu-b715\storesave7\plan-2092.md` (OQ1).

**Ruling.** After Home, re-selecting the same character is still encoded whole: the selection effect (6b-front) records `frontPrevious` only when a character is selected, so the re-selection reads as a content change. The cost is about one whole encode per such re-selection, with no data risk. It is filed as its own ticket (#2098) and stays out of #2092's PR. The rejected options fixed it as a second commit of #2092's PR, or recorded it as a known limit with no ticket.

### MC-12121 — #2092: the selection effect reports "nothing selected" to the save loop, closing the run-less sticky front on Home, 2026-12-15

- Tag: maintainer decision (AskUserQuestion in the storesave7 session; asked twice, the second time with corrected facts). Date: 2026-12-15. Related: #2092, MC-11488, MC-11570; Gate 1 reports `%TEMP%\risu-b715\storesave7\g1-2092-adv.md`, `g1-2092-opus.md`.

**Ruling.** #2092 does not ship the planned `frontLeft` rule. That rule inferred the end of the previous selection from one save window's run list. Under it, any character mark made while Home is showing would again become a sticky front with no effect-tree run, and that character would be encoded whole at every save pass until a selection. Such marks include put-back's own swap mark, a reply still streaming, an import, and a failed save folding back. Instead, the selection effect records what it currently fronts, including an explicit "nothing selected", and the snapshot trim drops the sticky front when nothing is selected. That closes the Home case (OQ2) in the same PR. The first answer, "OQ2 is a separate ticket", was given on an understated reach and is superseded. The rejected option shipped `frontLeft` and filed OQ2 as a follow-up with the corrected reach.
