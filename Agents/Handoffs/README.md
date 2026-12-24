# Handoffs: how a new lane A resumes

Tracked in the repository since 2026-12-17 so that a lane A on another account or machine can resume without the previous session's memory. Sessions, auto-memory and session ids do not carry over: the repository and GitHub are the memory.

## Read in this order

1. `Agents/Handoffs/laneA-2026-12-24-records.md`: CURRENT tracked lane A handoff (durable facts of the 2026-12-24 account switch). Then `Agents/Handoffs/laneA-2026-12-17.md` for the longer-standing material it does not repeat (merge watcher script, the Hybrid Assistant v2 campaign, event log up to then).
2. `Agents/Handoffs/INVOKE-NEW-LANE-A.md`: the prompt to paste into the new lane A session.
3. `Agents/Live-State.md` and `git log origin/main`; the GitHub issues and board 1 on yor42/RisuTanium are the ticket authority.
4. For the campaign: issue #2150, `Agents/RisuTanium-Hybrid-Assistant-v2.md` and `Agents/stages/hybrid-v2/`.

## Other files

- `archive/pending-mc-7895.md`: the draft maintainer rulings of 2026-12-05..12-09, now folded into MC-7895 and MC-12760..MC-12767 (`Agents/mc/recordsfold2.md`, until lane A folds that file into Maintainer-Context). Kept as the source text; not a live decision record.
- `work-plan-2026-12-09.md`: older work-plan proposal, kept for reference.
- `archive/`: superseded lane handoffs (`laneA-2026-12-13.md`, `laneA-2026-12-09.md`, `laneA.md` with the original merge recipe and staging template) and the PR check template. Older handoffs (`laneA-2026-11-29.md`, 385 KB, and 2026-11 notes) stay local and untracked in the original checkout; they are history, not needed to resume.

## Rules for keeping these current

- Lane A appends every merge, start, archive, maintainer answer or new hold to the event log of the current handoff in the same turn. Never delete a superseded handoff; move it to `archive/`.
- A ticket session's own record is its `Agents/stages/<ticket>/STAGE_HANDOFF.md` and its PR, plus `Agents/mc/<ticket>.md` for MC entries. A session that dies is resumed from those and its worktree's `git status`/`git log`, never from a transcript.
