# Stage handoff: #1463 bottleneck hunt at real library scale

## Pass 2 (2026-12-12)

### Completed
Docs-only PR on branch `claude/1463` (base ca78ab809), `Refs #1463`; the PR does not close the issue. No application code changed.

- `Agents/Findings-2026-12-12-1463-library-scale-bottlenecks.md`: audit of the pass-1 fixes (F2, F3, F5 and F8 confirmed fixed; residuals measured), ten ranked items, a Note 9 section (rows for items 1-7 and 9 on phone 2), what was sized small or ruled out, what was not measured, method.
- `Agents/mc/1463.md`: MC-11240 and MC-11241 added; pass-1 entries untouched.
- Follow-up issues: item 1 #1956, 2 #1957, 3 #1958, 4 #1959, 5 #1960, 6 #1961, 7 #1962, 9 #1963, 10 #1964; item 8 as comments on #1619 and #1928.

### Decisions
- MC-11240: the maintainer accepted items 1-7, 9 and 10 as issues and item 8 as comments. Items 3, 4 and 5 touch critical contracts and need `opus-reviewer`.
- MC-11241: the wide single-character fixture (`wide.bin`, synthetic) and how it was sized.
- MC-11242: the Note 9 run (phone 2, debug MEASURE APK, `wide-n9.bin`) and its deviations; phone released clean.

### Verification
- Independent doc-verifier (`verify-1`) on the PC findings; all corrections applied.
- Independent doc-verifier (`verify-2`) on the Note 9 section: 22 claims, 14 accepted, 8 corrected; all corrections applied.
- Synthetic data only. The new-run proxy refusal log was audited by host: only Chrome background hosts and two blocked hosts, no RisuAI, Realm or Discord traffic.
- No app tests: docs-only change, and CI skips `Agents/**`.

### Next stage
Each follow-up issue (#1956-#1964) is its own ticket, session, worktree and PR, started only after the maintainer is asked. Start with #1956 (Assets table) and #1957 (lorebook residual); #1958-#1960 are critical-contract work.

## Pass 1 (2026-12-07)

### Completed
Docs-only PR on branch `claude/1463-bottleneck-hunt` (base e6f97e94e, rebased onto the latest origin/main before push). No application code changed.

- `Agents/Findings-2026-12-07-bottleneck-hunt.md`: ranked findings F1-F8, what the hunt ruled out, PC and Note 9 measurements, what was not measured.
- `Agents/mc/1463.md`: MC-8630..8633.
- Follow-up issues, one per accepted finding: F1 #1503, F2 #1504, F3 #1505, F4 #1506, F5 #1507, F6 #1508, F7 #1509, F8 #1510.

### Decisions
- MC-8630: all eight findings accepted as follow-ups by the maintainer.
- MC-8631: the earlier session was dead; this session took over.
- MC-8632: debug `VITE_RISU_MEASURE=1` APK and a phone-sized fixture on phone 1; the 600 MB Heavy Bench fixture was not put on a phone.
- MC-8633: 18 doc-verifier corrections to the PC part applied.

### Verification
- PC part: independent doc-verifier (`verify1`), 18 of 46 claims corrected, all applied.
- Note 9 section: independent doc-verifier (`verify2`): 38 claims, 28 accepted, 7 corrected, 3 unverifiable; all corrections applied (MC-8634).
- No app tests: docs-only change, and CI skips `Agents/**`.

### Unresolved / not measured
- Heavy Bench send, switch and typing on a phone; release-build native IO; chat switches inside one character; a real card's lorebook activation rate (the largest unknown for F1); the pre-push cold-stub awaits.
- Fixture limit: any lorebook activation cascades to all entries (worst case).

### Next stage
Each follow-up issue (#1503-#1510) is its own ticket, session, worktree and PR, started only after the maintainer is asked. Each issue's "verifying measurement" is the acceptance. Start with F1 (#1503) and F2 (#1504, critical contract: use `opus-reviewer`).
