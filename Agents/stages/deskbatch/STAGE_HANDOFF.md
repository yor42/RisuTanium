# Stage handoff: desktop batch (#1833, #1854, #1855), 2026-12-12

**What this is.** One records session for three staged epic-stage tickets. PR: `claude/deskbatch` (docs only, `Refs` no closing keywords). MC block 11430..11439, entries in `Agents/mc/deskbatch.md`.

**Decisions.**
- Audit first: #1854 was already largely answered; #1833 was re-run because main changed (MC-11430).
- Native-dialog rows ran under the maintainer's "I'm away" (MC-11431).
- Verdicts per issue (MC-11432), repeated here:
  - #1833: open. Every PC-runnable row passes on current main. What remains is hardware (Linux x64 deb/rpm/AppImage runtime incl. the #1942 Register dialog, Linux arm64, macOS `.dmg`, Windows arm64) and the signed-release installer (#515).
  - #1854: open (narrow). Endpoint, fail-closed and untrusted-certificate behaviour observed on updater 2.14.1. Signature end-to-end and install need the first signed release (#515).
  - #1855: open, maintainer-only. Findings section 4 lists what to confirm: dispatch `desktop-test-build.yml` from main and get both darwin jobs green. Runner availability is already evidenced (runs 47989209080, 47584344097, 44890065824 built darwin; run 48795159724's darwin jobs never got a runner and were cancelled after 15 minutes). The tracked lock resolves for both darwin targets (`cargo metadata --locked --offline`, exit 0); compile on macOS is not shown.

**Changed files.** `Agents/Findings-2026-12-12-deskbatch.md`, `Agents/mc/deskbatch.md`, `Agents/stages/deskbatch/**`. No application code.

**Test results.** No application tests run (docs only). Desktop and web rows: findings section 2.1, all PASS. Verifier results in `evidence/verify-*.json`.

**Unresolved.**
- F2: whether upstream reads a fork `.bin` with `botPresets[i].slot` (needs an upstream build).
- F7: `uninstall.exe /S` is timing sensitive when run within seconds of killing the app.
- F8: no Start Menu shortcut found on either installer.
- F9: the silent installer launches the app uncontained.
- The restore-hold prompts on the desktop exe were not caught.
Minor; none filed. Lane A decides.

**Next stage.** None needed for this batch. Hardware rows and #1855's macOS run belong to the first desktop release (#515); the maintainer is asked before any starts (MC-3621).
