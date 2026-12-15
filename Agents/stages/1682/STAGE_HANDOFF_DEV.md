# Stage handoff: #1682 device rows for stages 2 and 3

The PR from `claude/devmod` records the device rows owed by #2084 (module presets) and #2089 (persona module sets). Docs only; it says `Refs #1682` and the issue stays open. Detail is in `Agents/Findings-2026-12-15-1682-device-rows.md`.

## Completed

- Release APK and desktop exe built from origin/main `568be8acc`; rows run on phone 1 (three runs, lease `dm-phone-1`, reset helper `start` and `end`, released with the end census equal to baseline) and on the Windows desktop exe over CDP.
- PASS: S2-1 to S2-5 (S2-4 behaviour only, S2-5 "cleared" inferred), W1 a to c, P3-1, P3-3. PARTIAL: P3-2. NOT RUN: reboot, a dangling default, a stale marker.

## Unresolved

- P3-2: the stage 3 contract (stub loads on a persona switch, active set not put back, a persona-set module never unloaded while in use) is not shown on device; no UI surface reads loaded versus stub.
- The sandbox desktop profile still holds preset `pcA` (PC default) and three PCMOD modules; the next desktop start there applies `pcA`.
- Stage 4 (module-manager data import) is unchanged and starts only after the maintainer is asked (MC-3621, MC-3622).

