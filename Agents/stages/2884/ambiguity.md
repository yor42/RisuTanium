STATUS: NONE REQUIRING A MAINTAINER ANSWER

> Written before Gate 1: a failed drive flush now fails every key of the request, not only those of its folder.

# #2884: product and error-behaviour ambiguities (MC-778 step)

## Summary

- No open product question blocks plan r1. Two user-visible residuals are listed below with a recommendation to accept each.
- #2806 open: no maintainer answer needed. Folder walk unchanged: no maintainer answer needed.
- Today no user can reach any of this: the only caller of `syncRun`, `syncCleanList` and `syncCheck` found in `src` (tests excluded) is `devSyncSandbox.ts`. Likelihoods below assume S7 (#2587) has shipped.

## Common path

- A pull is interrupted or dropped. The recovery calls `pullDrop` (`src/ts/drive/sync/pullRecovery.ts`), which sets `flushOwed`. The flag clears only when a later pull advances (`src-tauri/src/sync_folder/base.rs`).
- The next pull's W1 flushes every referenced asset and inlay (`pullCommit.ts`, `pullCommitRun`). W1 runs before the hold, so a save during it moves the commit key and the pull stops with `saved` at b3.
- INFERRED (classification code not read): a pull stopped before its commit is also dropped by the next Sync. If so, the path is not limited to crashes.

## Residuals (accept; no question)

### R1. On Windows/NTFS a shorter wait remains
- How: the common path with a very large library (about 450,000 assets).
- Likelihood: rare to occasional. The library size is the rare part.
- Seen: a wait with no progress display, and a save during it stops the pull. The next Sync repeats the flush.
- Existing: minutes (issue #2884; extrapolated about 6 minutes, debug build).
- Expected after the plan: about 20 to 60 s. This is an estimate from a standalone program; the real path is unmeasured until D1.
- Recommendation: accept. Progress display stays with S7 (#2587), where the issue's "show progress" option can be built if wanted.
- MC: none settles the wait. The soft bar "seconds to tens of seconds" is in `Agents/stages/410/PLAN-S4b.md` R2, a plan line and not a ruling. If D1 lands far above it, ask then.

### R2. Linux, macOS, ReFS, FAT/exFAT and network-share data folders keep the old wait
- How: the common path on one of those systems, with a large library.
- Likelihood: rare (needs the interrupted pull, the large library and the platform). The fork builds Linux and macOS desktop releases (`release-desktop.yml`).
- Seen and existing: unchanged, minutes at large sizes, and saves can keep stopping the pull. Nothing is lost.
- Recommendation: one known-limitation line in the PR body, naming all five, and no new issue (MC-16770, MC-16772). The PR body should not claim #2884 is fixed on all desktops.
- MC: MC-16770 covers the rare-case handling. No MC speaks about the sync folder's speed on these platforms. If the orchestrator wants a faster Linux/macOS path tracked, that is the point where the maintainer is asked (MC-16772).

## Not listed as ambiguities

- A failed drive flush now fails every key of that folder, so the `flush-failed` count or the W2 failed-item list is larger than today. This needs a failing drive or a carrier file deleted mid-flush: rare, nothing lost, the next Sync repeats. The plan states it as a limitation.

## The two questions asked

- #2806 stays open, no answer needed. MC-15734 (Kind: scope cut) already records the deferred part and names #2806 as its follow-up. #2884 neither builds nor closes it.
- Folder walk, no change, no answer needed. It is a wait of about 3 to 5 s in `recover` at 450,000 assets on every Sync (warm cache, chat-unit bodies not measured, per SIZING.md). No MC or plan sets a limit. `PLAN-S6.md` gives only a technical fallback "if too slow". Recommendation: record the numbers as DIAG-4 done (S6 handoff obligation 6) with the two unmeasured parts, so S7 can show a busy state.

## Scope of this check

Read: SIZING.md, PLAN.md, the S6 handoff, the gates.md sections, `pullCommit.ts` W1 to b9, `pullRecovery.ts` around the drop, PLAN-S4b risks, MC-15734, issues #2884 and #2806. Searched Decision-Index, Maintainer-Context and `Agents/mc` by term (results capped, so "no MC" means none found). `pull.rs` was not reopened. No builds, tests or repository edits.
