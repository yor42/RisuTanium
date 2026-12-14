# Stage handoff: #2065 in-app update, rehearsal stage

## 1. Completed
- Docs-only PR `Refs #2065 #2064` (neither closes): `Agents/Findings-2026-12-14-2065-update-rehearsal.md`. Rehearsal of the update mechanism with a throwaway key and a local server on the PC desktop build and Note 9 phone 1. Result PASS for the mechanism on both platforms; see the findings for rows and limits.

## 2. Decisions
- No MC entry needed. MC-3874 (signer-mismatch uninstall on a Note 9 with synthetic data) applied once on phone 1.

## 3. Changed files
- `Agents/Findings-2026-12-14-2065-update-rehearsal.md`, `Agents/stages/2065/STAGE_HANDOFF.md`. No application code changed; no defect found.

## 4. Tests
- No repository tests (docs only). Evidence is in scratch `%TEMP%\risu-b715\rehearsal-2065\` (server logs, run-d2 result and screenshots, `adb-commands.log`).

## 5. Unresolved
- The real run (real key, published candidate, release build, GitHub URL allowlist) stays open on #2065 and #2064 after the maintainer's release dispatch; steps are in the findings.
- Desktop: 5 `store2` files absent after the first boot on the new version; not attributed (no control boot). If the real run sees it again, add a no-update control boot of the old build first.

## 6. Next stage
- After the release dispatch, a ticket session repeats the findings' "Exact steps" with the real candidate; start only after the maintainer is asked.
