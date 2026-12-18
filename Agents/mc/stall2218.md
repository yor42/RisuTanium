# MC entries for #2218 (block 13180-13189)

### MC-13180 — #2218: the device row runs before the PR opens, 2026-12-18

- Tag: maintainer decision (AskUserQuestion), stall2218 session. Date: 2026-12-18. Related: MC-12838, MC-12836, #2195.

**Decision.** The fix (the settled Utility/Hybrid turn no longer waits on the lazy library-reader import at the run's end) rests on a medium-confidence mechanism (a frozen hidden page loads no chunk). The Note 9 row DV-2218-1 (workspace run, non-streamed reply after 70 s hidden, force-stop while still hidden, turn kept) runs from this branch's debug APK before the PR opens, so the PR states the device result. Answer: "Run before the PR" (recommended; the alternatives were opening the PR with the row as a leftover, or running it after the PR opened).
