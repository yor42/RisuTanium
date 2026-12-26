# S6 PC rows (#2586), 2026-12-26

Desktop debug build of `512bb5bb0` with its own identifier, three synthetic profiles (A, B, C) and one synthetic local folder. "Days" are the times in the sync record moved back by hand. One app ran at a time. The installed apps' profiles had the same file counts and newest write times before and after.

| Row | Observed | Result |
|---|---|---|
| D6, ages | Five pushes keep 3 roots. An unchanged Sync answers `not-verified` and deletes nothing. On day 7 no pack goes, also when the Sync publishes. The publishing Sync on day 8 deleted the 6 due packs, `.rti` before `.rtp`, one log line per file | PASS |
| D6, clean-up | A truncated root stopped every delete (`damaged-root`), was offered only when due, and was moved to `risutanium-set-aside/`. The planted stray was offered and deleted only after that. The undo of the move worked | PASS |
| D6, absence | After 14 days away the publishing Sync deleted no pack and the clean-up list was empty. One day later 12 packs went | PASS |
| D14 | One byte of a 2.1 MB image pack flipped. B's Check: 124 of 124 checked, 1 repaired, one new pack pair, no root changed. A fresh profile C then took that sync with the damaged pack still there: same content hash as A, 36 of 36 images, no dangling reference | PASS |
| D15, retention | C published; one of the two packs of that sync was deleted by hand; A answered Keep mine. The root went in that Sync, its other pack stayed. The same Sync also deleted the ancestor of that root, which Keep mine supersedes (planner rule b) | PASS |
| D15, waiting | The other pack stayed on the next Sync and on day 7, and went on day 8 | PASS |
| D14 and D15 together | A did not know of the flipped byte when it deleted 10 unused packs. The repaired copy stayed. A's own Check then found the damaged place, and nothing was unrepaired or missing | PASS |

No Sync ended with `io` or `vanished`. In a local folder no root can arrive during a session, so that count says nothing about a real sync app.

## Not measured

- **DIAG-4** (time of the walk in `recover` for 450,000 asset entries, 3 roots): not measured in S6. Measured on 2026-12-26 for #2884: 2.9 to 4.9 s, see obligation 6 of `STAGE_HANDOFF-S6.md` and `Agents/stages/2884/SIZING.md`.
- **D13** (a sync app may send a move as delete plus upload): needs a real client; S7, obligation 2 of the handoff.
