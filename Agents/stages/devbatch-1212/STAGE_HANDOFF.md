# Stage handoff: device batch devbatch-1212 round 1, 2026-12-12 (docs only)

PR from branch `claude/devbatch-1212`, "Refs #349, #1831, #1842, #1843, ..." (no closing keyword).

## Completed
- Row inventory (`row-inventory.md`), one MEASURE APK of origin/main `6fbd439b9` (unsigned sha256 `EB98C141...333D`), one lease on Note 9 phone 1 (`db1212-n9`, ended clean), five device-runner runs A1..A5, 0 FAIL. Results: `Agents/Findings-2026-12-12-devbatch-rows.md`; raw evidence `evidence/`; decisions `Agents/mc/devbatch-1212.md` (MC-11380..11382).

## Changed files
`Agents/Findings-2026-12-12-devbatch-rows.md`, `Agents/mc/devbatch-1212.md`, `Agents/stages/devbatch-1212/**` (all new). CI skips `Agents/**`; no CI-covered file imports them.

## Unresolved
- Rounds 2+ (see "Not run in round 1"): fixtures to regenerate (F2.rtb, 485/965-character libraries, >16 MiB unit, `assets20k.bin`), a bench build (#1726, #1709 DV-s5h), a debug build (#1859, #1762 crash view, DV11), mock-openai extensions, maintainer Save taps, the 25 h sweep row, the plain-HTTP rows.
- Build worktree `.claude/worktrees/apk-devbatch-1212` is kept until merge; delete the `jniLibs` link first when removing it.

## Next
Lane A decides which later round runs next and who closes the all-pass tickets.
