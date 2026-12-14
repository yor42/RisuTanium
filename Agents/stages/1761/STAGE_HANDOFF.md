# Stage handoff: startup sizing for 0.1.1 (#1761, #282, #1619), 2026-12-14

Sizing stage, docs only, one PR (branch `claude/sizing1761`, base `origin/main` `da633acd3`). Closing keyword: none (`Refs #1761 #282 #1619`); the closures are lane A's by hand (MC-11824). This file replaces the part 1 handoff. Part 1 (PR #1779, `Findings-2026-12-11-1761-34s-tasks.md`) and part 2 (PR #1952, five MEASURE maintenance marks) are both merged.

## What changed
Docs only:
- `Agents/Findings-2026-12-14-startup-sizing.md`: per-item state, mechanism with file:line, tiers, recommendations, the maintainer's decisions and a paste-ready issue body.
- `Agents/mc/sizing1761.md`: MC-11820 to MC-11824. MC-11825 to MC-11829 are unused.
- This file.

## Decisions (maintainer, AskUserQuestion)
- MC-11820: 0.1.1 takes one startup fix, the idle-net `netScan` cadence on large libraries. Diagnostic first, then a Tier 2 fix with `opus-reviewer`.
- MC-11821: #1287 closes as superseded by the soft-bar rule, which answers MC-9721.
- MC-11822: reading the #1761 maintenance marks is an optional row of the next MEASURE device batch. No codec ticket for the 34 s pass.
- MC-11823: the netScan fix gets a new issue, using the body in the findings section "Proposed issue". #282 closes.
- MC-11824: lane A closes #1761, #1619, #282 and #1287 by hand after this PR merges.

## Architectural notes for the next stage
- `putShard` distrusts boot-parsed shard bodies by design (`codec/split.ts` doc comment). The first scoped plan after boot therefore re-frames and hashes every shard. Changing that is a persisted read and reuse rule (Tier 2).
- `netScanOver` (`store2/saveEncoder.ts`) is O(characters) per scan. The 2 s cadence keeps running while store activity continues, meaning data changes, replies and new database objects, not UI input. That last point is from source, not measured.
- Possibly stale: PR #1991 (#1959) changed the module-due idle tick after part 1 measured it.

## Verification
A fresh `doc-verifier` (dispatch `dsz1761-dv1`) checked about 45 sub-claims. It found 1 WRONG (the `previousOfTree` attribution), 1 OVERSTATED (the meaning of "activity" in netScan) and 1 omission (#1991). All three are corrected in the findings; everything else is CONFIRMED. Its report came back inline, because the scratch write was refused.

## Next stage
- Lane A: files the netScan issue (`release:0.1.1`), closes the four issues with links, and adds the optional mark-read row to the next MEASURE batch.
- The netScan ticket session runs stage 1, the diagnostic (`scanMs` on a MEASURE APK, Note 9 through a lease, 965 characters, with data-changing use for about 2 minutes). Stage 2 is the Tier 2 fix (designer, grilling, Gate 1, `opus-reviewer`).

## Device
None used. No rows owed by this PR. The mark read is optional (MC-11822).
