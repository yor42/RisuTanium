# Findings 2026-12-15: what a tainted pass that commits costs carried residents (#2087, storesave6)

Question (#2087): after a tainted pass that commits, how many carried residents lose their view basis in a real session, and should their bases be re-minted? Ruling: MC-12110 (known limit, follow-up #2096). Perf bars are soft (MC-7895). Correctness was not in question. Neither the trace nor the rows found a case where something was lost or mis-saved.

## Trace (source, origin/main 568be8acc)

1. Taint. `markDbWrite` (`src/ts/storage/characterSaveMarks.ts`) taints the snapshot on `placed`, `listShape`, `listWhole`, `root`, `fallback` and a refused id. A hook install (`dbWriteHook.ts`) and a throwing front unshift (`dbChangeEffects.svelte.ts`) taint it too. `shapeOf` (`saveLoop.ts`) turns the taint into `viewBasisReset` on that marked pass.
2. Reset. `plan()` (`saveEncoder.ts`) empties the view basis before it encodes anything. `basisOf` stays the base, so the acknowledgement treats the empty set as the held basis.
3. Commit. `acknowledge()` sets the next basis to `scoped.basis`, plus the carried ids still in the held set, which is empty after a reset. `scoped.basis` (`codec/scoped.ts`) holds every character the pass encoded with an unsplit core, written or reused. So a committing tainted pass already gives a basis back to every resident it encoded and found equal. Every other id the reset took loses its basis. In the fixture's case these are the carried residents (kept by key, body unread); split-core, skipped and unlisted ids lose theirs too.
4. The pass read nothing of a carried resident, so it proves nothing about it. A re-minted basis would let a later view-only pass write the acknowledged entry plus the live view fields over a body that the taint says may have changed without a mark. That is the failure the taint prevents (MC-9270, MC-12010). The "re-mint the residents the committing pass proved equal" option therefore adds nothing on the commit path. Re-minting for carried residents is not safe.
5. Create path. `characters.push(new)` is an index write of an untagged object: `placed` (new id), then the length write `listShape`. Both taint. Narrowing that taint for an append of a new id is a change to the taint classifier, filed as #2096.

## Counter (this PR, measurement builds only)

`__risuSavePassMeter.basisCommitDrop()` returns `{ commits, taken, reproved, dropped, denied }`. For each acknowledged tainted plan it counts the bases its reset took, the ones re-proved and the ones dropped. `denied` counts the first view-only or narrowed read refused for each dropped id, which means one whole encode of that character. The tally is in `savePassMeter.ts`; the encoder keeps the dropped ids only in measurement builds and forgets them on an adoption, a fast-forward or a pending attempt. A release build behaves the same: every new statement that changes state is behind the compile-time `MEASURE` flag, and the set of dropped ids is allocated but stays empty there. Counter limits (Gate 2 F5): `dropped` is every id the reset took that the commit did not re-prove. That includes carried residents, and also ids encoded with a split core, skipped or no longer listed. A refusal inside a later tainted plan, whose own reset would refuse the read anyway, still counts against the earlier drop. The PC rows are not affected: each C3 row has one commit, and its settle tally is flat after the create step, so no later tainted plan committed or settled.

## PC rows (scratch `%TEMP%\risu-b715\storesave6\pc`, `result.md`, raw JSON per row)

- Build: production MEASURE build of claude/storesave6 f531a9bf9 from the worktree, `saveLoop-Z75F0JOx.js` SHA-256 `02735E35...D051` (encoder bundled there). Node server store, synthetic N1 store (Wide Chats A 200 chats, Wide Chats B 50 chats, 500+ synthetic characters) restored before every row. Chrome 159 over CDP, 1x. i9-13900KF, 64 GB, Windows 11; other sessions were running (CPU 12-39 %).
- Steps: select A 10 s, select B 10 s, Home, then either "Create from Scratch" and 10 s (C3) or 10 s idle (CTL), revisit A 12 s, revisit B 12 s. n=5 each, interleaved, meter never reset.

| arm | commits | taken | reproved | dropped | denied | whole encode of A on its revisit |
|---|---|---|---|---|---|---|
| C3 (5 rows, each the same) | 1 | 2 | 1 | 1 | 1 | 5 of 5: 521, 1144, 633, 632, 694 ms |
| CTL (5 rows) | 0 | 0 | 0 | 0 | 0 | 0 of 5 |

- The tainted commit was the create window's one `edit` pass: the new character (1 ms) plus Wide Chats B encoded whole (737-1674 ms). B was the selected character before Home, so B was re-proved and A was dropped. The counter does not name the dropped id; A is inferred from A's refused revisit.
- The refusal came 1.3-2.2 s after the A revisit click, once per row. The B revisit had no refusal.
- Whole encodes not explained by a refusal belong to other mechanisms and are only listed here. B was encoded whole on 6 of 10 reloads (749-1329 ms), and on the A revisit in 5 of 5 CTL rows (646-1120 ms). B was encoded inside the create pass in C3. A was encoded once on a reload (680 ms). Whole A/B encodes per row: 2-3 in both arms.
- Spot check by the orchestrator: the final tallies in `raw\c3-2.json` and `raw\ctl-2.json` match the table.

## Reading against the Note 9 rows (`Findings-2026-12-15-storesave-device-measure.md`, C3)

The Note 9 saw 3 whole encodes of A after each create. The Note 9 build had no counter, so this is an attribution by analogy with the PC rows, not a measurement. The encode on A's revisit (about 2.5-3.1 s on that phone) fits #2087; in C3-5 it was a `tick` pass, not a refused view read. The two encodes of A in the B-revisit window remain unexplained: the C3 windows held 2 per rep against 0-1 in the controls, and the device findings say their cause was not found (#2092/#2093 session). No Note 9 run was made for this ticket. The basis drop itself is deterministic. Whether a later visit is a refused view or narrowed read, or a tick or marked pass, depends on timing and path.

## Verdict

Known limit (MC-12110). Each tainting commit, such as a create, costs one whole encode per carried resident that held a basis, on that resident's next view-only or narrowed visit. That is about 0.5-1.1 s on the PC and about 2.5 s on the Note 9 for the 200 x 200 wide fixture. Nothing is lost. The only lever that keeps the taint's protection is a narrower taint for appending a new character (#2096).

## Limits

- One PC and one fixture; numbers are lower bounds (best-case hardware). The create was driven by DOM clicks, and the new character's selection was not captured in a screenshot.
- Duplicate and import were not run; by the same hook rule they are expected to taint in the same way.
- The dropped id is inferred, not recorded by id.
