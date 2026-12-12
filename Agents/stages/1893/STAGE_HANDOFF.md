# #1893 alert triage — stage handoff, 2026-12-12

## Completed

- Docs PR from `claude/1893` (base origin/main `9bd6f811e`, `Refs #1893`). Findings only: no dependency or application code changed.
- Findings: `Agents/Findings-2026-12-12-alert-triage.md`, covering all 30 open alerts (Dependabot 29, code scanning 1, secret scanning 0) on 2026-12-12.
- Independent doc-verifier check (dispatch 1893-docver-1): 21 claims checked, 17 confirmed. One correction was applied: the lock has tar 7.5.24, and 7.5.22 was only the stale install. Three claims are only partly verifiable offline and are named in the findings. This check is the PR's Gate 2 for a documentation-only change.
- Decisions: `Agents/mc/1893.md`, MC-11000..MC-11004 (11005..11009 unused).

## Actions taken on GitHub (maintainer-approved, MC-11002..MC-11004)

- Dismissed Dependabot 210, 211 and 212 (`not_used`) and 213 (`tolerable_risk`), and code scanning 135 (`false positive`). Each dismissal carries a comment naming #1893.
- Filed #1900: tar override `onnxruntime-node>tar ^8.0.2`, Tier 0/1, label `release:0.1.1`, added to board 1.
- Commented on #1847 with alerts 214, 215 and 216 and the 2.14.1 route (MC-11000), and added the `release:0.1.1` label.

## Open after this PR

- 25 Dependabot alerts remain open until their fixes merge: 214, 215 and 216 close with #1847, and the 22 tar alerts close with #1900.
- #1893 can close once this PR merges. Its scope is triage, and the fixes are tracked in #1847 and #1900.

## Next

- #1847 (Tier 1): `src-tauri/Cargo.toml` `tauri-plugin-updater = "~2.14.1"`, `package.json` `@tauri-apps/plugin-updater` 2.14.1, both locks regenerated, and `cargo audit` clean for zip. Run `tauriVersionParity.test.ts`, `update.test.ts`, `pnpm check` and the CI desktop build. Review the tracked `Cargo.lock` diff (MC-10718).
- #1900 (Tier 0/1): one override line and the lock. CI green.
