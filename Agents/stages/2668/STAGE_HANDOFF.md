# #2668 stage handoff: stale login-entry repair

Date: 2026-12-22. Session: loginrepair. Base: origin/main 26b1065e2. Branch `claude/loginrepair`. One PR closes #2668.

## What was built
- `src-tauri/src/login_launch.rs`: at each release desktop start a background thread (`repair_at_start`) rewrites the per-user login entry to the running copy only when the stored text is byte-identical to what auto-launch 0.6.1 writes, the OS reports it enabled, the running copy and its volume exist, and the registered target is missing. Windows and Linux only; macOS skips (MC-15162, #2698). Probes run outside the `apply` lock; the write re-reads under it and re-verifies.
- `lib.rs`: two lines (cfg + call after `desktop_shell::setup`). `Cargo.toml`: `windows-registry =0.6.1` for Windows (MC-15161). `Cargo.lock`: one dependency line in the `risuai` package, no package added or changed.
- `HIDDEN_START_ENABLED` stays a literal `false` (T-L7 unchanged). No prefs, db, .bin, .rtb, TS, en.ts or capability change.

## Decisions
MC-15160..MC-15163 in `Agents/mc/loginrepair.md`. Uninstall leftovers accepted (no cleanup); a reinstall elsewhere re-points a leftover Linux entry.

## Gates
Gate 1: r1 REJECT (macOS undo-disable risk, F1), r2 EDITORIAL. Gate 2 (opus-reviewer): EDITORIAL, 4 corrections applied (module doc, log wording, MC kind, a quoted-% `quote_exec` row). Reports: `gate1-r1.md`, `gate1-r2.md`, `gate2-r1.md`, `coder-result.md`.

## Evidence
`cargo test --lib login_launch`: 31 passed (Windows host). `cargo check --all-targets --locked` and `--features measure --locked` finished (coder; reviewer re-ran). T-R9 failed at its assertion on the base before the wiring. Mutants: coder ran M2, M3, M4, M7, M15, M17; Gate 2 ran the rest; one survivor (quoted `%`, fail-safe) closed by the added row. T-R10 (Linux real-producer test) only runs on Linux CI.

## Owed (not run)
P-R1: Windows real HKCU Run value on a release non-measure build (moved copy repaired; a second existing copy leaves it; Task Manager disable leaves it). Needs a maintainer ask first. Linux hardware, macOS: none. #2698 macOS branch.
