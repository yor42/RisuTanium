# Lane A decisions, 2026-12-12 (MC block 11050..11059)

Pending entries for `Maintainer-Context.md`; lane A folds them (MC-3044).

## MC-11050 — Upstream triage, port, then a `-s ours` merge PR is written into governance (2026-12-12)
Maintainer: "can we include git merge ours commit on recent triage so we can keep track of upstream changes? I thought I included them in governence." then "go ahead on updating the governence file". Related: MC-2341, MC-2976, MC-4470, #1894, #1906. The #1894 triage brief omitted the `git merge -s ours` step those records already require. `docs/workflow/gates.md` now has an "Upstream triage and merge" section and an approval-matrix row (lane A makes the `-s ours` merge PR without asking once the ports have merged; merge commit, never squash), and `AGENTS.md` points to it. Triage briefs name the rule. The 2026-12-12 merge is PR #1906 (`edc4fc462`); `git rev-list --count HEAD..upstream/main` is 0.
