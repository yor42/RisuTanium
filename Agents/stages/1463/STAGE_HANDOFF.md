# Stage handoff: #1463 bottleneck hunt at real library scale

## Completed
Docs-only PR on branch `claude/1463-bottleneck-hunt` (base e6f97e94e, rebased onto the latest origin/main before push). No application code changed.

- `Agents/Findings-2026-12-07-bottleneck-hunt.md`: ranked findings F1-F8, what the hunt ruled out, PC and Note 9 measurements, what was not measured.
- `Agents/mc/1463.md`: MC-8630..8633.
- Follow-up issues, one per accepted finding: F1 #1503, F2 #1504, F3 #1505, F4 #1506, F5 #1507, F6 #1508, F7 #1509, F8 #1510.

## Decisions
- MC-8630: all eight findings accepted as follow-ups by the maintainer.
- MC-8631: the earlier session was dead; this session took over.
- MC-8632: debug `VITE_RISU_MEASURE=1` APK and a phone-sized fixture on phone 1; the 600 MB Heavy Bench fixture was not put on a phone.
- MC-8633: 18 doc-verifier corrections to the PC part applied.

## Verification
- PC part: independent doc-verifier (`verify1`), 18 of 46 claims corrected, all applied.
- Note 9 section: independent doc-verifier (`verify2`): 38 claims, 28 accepted, 7 corrected, 3 unverifiable; all corrections applied (MC-8634).
- No app tests: docs-only change, and CI skips `Agents/**`.

## Unresolved / not measured
- Heavy Bench send, switch and typing on a phone; release-build native IO; chat switches inside one character; a real card's lorebook activation rate (the largest unknown for F1); the pre-push cold-stub awaits.
- Fixture limit: any lorebook activation cascades to all entries (worst case).

## Next stage
Each follow-up issue (#1503-#1510) is its own ticket, session, worktree and PR, started only after the maintainer is asked. Each issue's "verifying measurement" is the acceptance. Start with F1 (#1503) and F2 (#1504, critical contract: use `opus-reviewer`).
