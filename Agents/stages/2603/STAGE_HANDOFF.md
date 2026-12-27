# #2603 stage handoff (sizing, documents only)

- **Done:** sizing of the desktop app as a host for scheduled runs that use tools. No application code, no test run.
- **Decisions:** MC-17050 to MC-17057 in `Agents/mc/desktools.md`. MC-17058 and MC-17059 are unused.
- **Files:** `SIZING.md` (start here), `INV-host.md`, `INV-caps.md`, `sec-r1.md`, `sec-r2.md`.
- **Reviews:** `sec-r1.md` [REJECT]: two false rows about files and programs and seven wording points, all worked in. `sec-r2.md` [REJECT]: those are closed; stage 1 had left out MC-16196, and three wording points. Worked in and confirmed in `sec-r3.md`.

## Stages

| Order | Issue | Content | Waits for |
|---|---|---|---|
| 1 | #3045 | tools and ticked online servers | #2611 and #2570 |
| 2 | #2679, desktop schedules only | files in permanently granted folders | #3045 |
| 3 | #3046 | pause and ask | #2679 (desktop part) |
| any time after 1 | #3047 | local programs ticked on the card | #3045 |

Stages 2, 3 and #3047 share `unattendedRun.ts`, the schedule card and the languages: run them one after the other.

## For the next stage

- Start with the split of `seams.nodeRunner` in `scheduledRun.ts`. It stands for tools, delivery and pause at once.
- The desktop refuses tools in two separate places today: `scheduleToolHost` and the `tools-marked` skip. Files and servers are missing only because their backends exist only on Node, so connecting the loop changes what is reachable. Keep each class refused until its stage builds it.
- In the Windows tray the page counts as visible: runs start, and toasts are likely lost (inferred).

## Open

- For #3047, a question to the maintainer: may a scheduled program receive the app's whole environment, or only basic variables as on a Node server (MC-16896)?
- Not measured: a scheduled run in the tray or minimised, sleep, macOS, Linux.
