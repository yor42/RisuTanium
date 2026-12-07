### MC-8950 — #194: the debugger-off Firefox run is staged and recorded; the upstream control is NOT RUN, 2026-12-07

- Tag: orchestrator ruling in the #194 ticket session (not a maintainer decision), carrying out the maintainer's 2026-12-07 ruling to stage this run. Date: 2026-12-07. Related: MC-514, MC-2063, `Agents/Findings-2026-12-07-firefox-194.md`.

**Ruling.** The run was recorded on phone 2 against the fork build only: three full-backup exports finished in Firefox 160 with no Firefox debugger socket and no forward, and the failure of MC-514 did not reproduce there. The upstream control is NOT RUN because the upstream server could not be seeded; the issue stays open and a closing ruling is the maintainer's (the PR says `Refs #194`).

### MC-8951 — #194: the fork's Node-served full backup does not use StreamSaver, 2026-12-07

- Tag: orchestrator reading of code (not a maintainer decision). Date: 2026-12-07. Related: MC-514, `src/ts/drive/serverExportWriter.ts`.

**Ruling.** Where the Node server advertises the streamed export, the fork stages the file on the server and downloads it by a form POST to `/api/export/download`; the run's "ready to save, press OK" step comes from the app, not from Firefox. This is an inference from the source header and the run, not a trace of the whole route, and it does not cover other host configurations.

### MC-8952 — #194: the controller caps a dispatch at 30 minutes, so the device run was split into two registered dispatches, 2026-12-07

- Tag: orchestrator ruling (not a maintainer decision). Date: 2026-12-07. Related: `.claude/workflow-policy.json` timeouts, `docs/workflow/live-checks.md` device leases.

**Ruling.** One lease and one device-tester subagent at a time carried phases A and B; the lease was renewed between them by the session and released once after the end `net-status` reading.
