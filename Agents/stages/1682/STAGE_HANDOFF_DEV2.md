# Stage handoff: #1682 stage 4 device rows (devmod2)

Docs-only PR from `claude/devmod2`, `Refs #1682`. Stage code is PR #2101 (merged, origin/main `19c00285a`); this stage ran its owed device rows on phone 1.

## Completed
- Release APK built from `19c00285a` (signed sha256 `E866A5DF5B34157565B956808C5BC4C97B67827CC5C5049DF98E8E507716D011`), a synthetic module-manager `.bin` built from the app's own writers, device rows run through four device-tester dispatches (D1, D1b, D1c, D2), the lease released, the fixture removed from the phone.
- Verdicts and evidence: `Agents/Findings-2026-12-15-1682-s4-device-rows.md`. Layout, TalkBack on the offer, import, Undo, and the offer staying away after done are PASS; preset contents and "Parent / Child" folder names are NOT RUN (no read route on a release build).

## Changed files
`Agents/Findings-2026-12-15-1682-s4-device-rows.md`, this file. No application code.

## Unresolved
- For lane A (maintainer's call): a ticket for a longer or persistent Undo (the toast lasts about 1.5 s); a ticket for a debug readout of preset contents and folder names; the offer shows only in the preview Settings shell; the offer sits tight against the Search field at 411 px.
- Helper `end` printed `baseline: "absent"`, not "equal"; the lease is released with no reset owed.
- #1682 still has the stage 1 rows and a frontend-design pass on the new surfaces open.
