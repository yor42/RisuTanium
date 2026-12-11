# #1870 STAGE_HANDOFF (2026-12-12)

**Completed:** docs-only PR `Closes #1870`: `Agents/Findings-2026-12-11-1870-warm-open-repeats.md` (read-only investigation, no application code, no device run), `Agents/mc/1870.md` (MC-10880..10882).

**Decisions:** none by the maintainer. Finding: the second pass per row (and the background `-1` pass) is the post-flush `ReloadGUIPointer` bump in `changeChatTo`; the third pass on 4-8 rows is not established.

**Changed files:** the findings file, `Agents/mc/1870.md`, this file.

**Tests:** none (documentation). Claims checked by a fresh `doc-verifier` (Gate 2).

**Unresolved / next stage (starts only after the maintainer is asked):** proposals in findings section 5: (1) MEASURE-only run-start counter to name the third pass; (2) coalescing the bump with the open (critical contract: maintainer ruling and `opus-reviewer`); (3) aborting superseded runs (not recommended over 2).
