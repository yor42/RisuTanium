# #2945 + #2958 stage handoff (in progress, 2026-12-26, before a planned PC restart)

- Tier 1. Plan r3 (`PLAN.md`) passed Gate 1 in round 3 (`g1-r1.md` to `g1-r3.md`; model search, no new defect). Decisions: `Agents/mc/backlayer.md`. #2995 stays out.
- Measured on one Note 9 in Samsung Internet 29 and Chrome 156: `spike-samsung.json`, `spike-chrome.json`. The phone was released clean; no lease is held.
- Implementation: written by one coder in this worktree, not reviewed. The coder's brief and report: `%TEMP%/risu-b715/backlayer/impl.md` and `impl.md-report.md`. Its uncommitted state is in the next commit of this branch, marked WIP.

## Next steps
1. Read the coder's report; check with `git diff` that no mutant is left; finish what it lists as open (dispatch `backlayer-impl1` was stopped by the restart).
2. Commit (author: `%TEMP%/risu-b715/backlayer/commit.sh <message file>`), push, open a DRAFT PR with `Closes #2945, closes #2958`, and read CI.
3. Real-browser check: production build behind `server/node/server.cjs`, synthetic data, own headless Chrome (`%TEMP%/risu-b715/backlayer/spike/cdp.mjs`). The build needs the heavy slot and 14 GB free RAM.
4. Phone rows of `PLAN.md` on a leased Note 9 (port without an old page: not 6271), and one app row for #2945.
5. Gate 2 with a fresh reviewer, final handoff, then one message to lane A. No merge.
