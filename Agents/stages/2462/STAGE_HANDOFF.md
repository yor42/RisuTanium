# Stage handoff #2462 (probes F-P1 and F0), 2026-12-21

- Completed: probes F-P1 and F0 on Note 9 phone 1; findings `Agents/Findings-2026-12-21-2396-f-probes.md`; MC-14290..14293 in `Agents/mc/nativeprobe.md`. PR: branch `claude/nativeprobe`, docs only, `Refs #2462, #2396, #2111`, no closing keyword.
- Decisions: F-P1 negative (H1 not the cause; path use not counted natively); F0 positive (native copy writes hidden and screen off, about 42 MiB/s); build F as its own ticket; wake lock allowed for the job; sealed key handed to native; notification line from the native counter.
- Changed files: the three docs above only. Scratch builds, drivers and raw evidence stay in `%TEMP%\risu-nativeprobe` (never committed).
- Tests: none (docs only; CI skips `Agents/**`).
- Unresolved: battery (unplugged) screen-off with and without the lock; `.rtb`-shaped hidden native speed; F-P1 screen-off arm and a native call counter.
- Next stage: the F ticket (designer plan from packet section 4 and this findings doc, Gate 1, `opus-reviewer` for the persisted-write contract). Starts only after the maintainer is asked (MC-3621, MC-3622). Lease and build slot are released; phone 1 reset by the helper `end` (clean).
