# nodes4b (#2455) decisions

Block MC-15920..15929, assigned by lane A. Lane A folds these into Maintainer-Context.

### MC-15920 — A paired runner that has not checked in keeps the Node gate open and shows an offline line, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 sizing (`Agents/stages/2455/SURVEY-S4b.md` Q2). `/api/caps` reports only that a runner is paired (`scheduleRunner`), not that it is alive; liveness and zone come from `GET /api/schedule/runner` (`heartbeatAgeMs`, `zone`, null until the first heartbeat after a server restart). Offered "Open, show offline line", "Close while offline" and "Not in this ticket, build later", the maintainer chose the first: the gate follows pairing as MC-14217 states, arming stays allowed, and Settings "Scheduled runs" shows a reason line when the paired runner has not checked in recently. Runs wait until it is back.

### MC-15921 — The `${NAME}` key effect of pairing is told in the supervisor console, the operator docs and a page line, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 sizing, D0 C7. Pairing is started by the operator's supervisor, not by a page, so no page can speak before pairing completes. Offered "Console + docs + page line", "Console + docs only" and "Not in this ticket, build later", the maintainer chose the first: the supervisor keeps its pre-pairing console line, `server/node/readme.md` documents the effect (scheduled runs skip connections that use a server-environment `${NAME}` key; unpairing ends the narrowing), and Settings "Scheduled runs" on a paired server shows a line saying so.

### MC-15922 — A Node page follows a pairing change at its next load, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 sizing (survey Q1, open question 3). The page reads caps once per page life. Offered "Next page load", "Live, within a minute" and "Not in this ticket, build later", the maintainer chose the first: Utility, Hybrid and schedule arming follow pairing or unpairing at the next page load. A command sent to a server that is no longer paired still fails safely, with a reason line that tells the user to reload.

### MC-15923 — S4a's development-only Node schedule override is removed when the gate opens, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 sizing (survey Q3). Offered "Remove it", "Keep for development" and "Not in this ticket, build later", the maintainer chose the first: `nodeDevGate`/`nodeDevOverride`, their release-dist markers and their tests go; pairing a runner through the supervisor or the Docker image is the only way to open the gate. Supersedes the development-only override part of the S4a decision (D0 section 9, E7) from this stage on.

### MC-15924 — After unpairing, a stale Node page refuses only arming commands, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 plan question Q1 (`Agents/stages/2455/PLAN-S4b.md`). Offered "Arming ones only", "Every command" and "Not in this ticket, build later", the maintainer chose the first: on a page loaded while a runner was paired, once the server answers that no runner is paired, create, edit, resume and switch-on refuse with the reload line and write nothing; delete, pause, switch-off, Stop, limits and disarm still go through, since they only reduce what runs and refusing them would strand schedules after the reload hides the list.

### MC-15925 — A runner booted with the switch off starts once the switch turns on, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 plan question Q2. A runner page that booted with Scheduled runs switched off never started until restarted, so an opened gate would let pages arm runs nothing fires. Offered "Include in this PR", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: the runner checks the switch on each heartbeat and starts once it is on.

### MC-15926 — #2235 L1, L3 and L4 are accepted as known limitations of Utility on paired Node servers, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 plan question Q3, the MC-13334 re-check. With FF-conv (#2571) merged an attended page parks on a scheduled import only when it also changed that conversation (or another record class moved). Offered "Accept, name in PR", "Fix first" and "Not in this ticket, build later", the maintainer chose the first: L1 (other Utility forms register no drafts), L3 (held writes on a parked page are lost on Reload) and L4 (`.bin` rescue leaves out Utility/Hybrid conversations, its confirm names them, MC-13102) stand as known limitations, named in the PR body; a PC live row observes how often an import parks an attended page.
- Amendment (maintainer ruling, AskUserQuestion, recommended option; #2455 plan r2 question QL, 2026-12-24): offered "Accept, name in PR", "Fix first" and "Not in this ticket, build later", the maintainer extended the acceptance to #2235 L2 (a tool call already handed to its client, and an approval or "Always" grant given after the park, are still recorded) and N1 (a consent a client asks while it starts or signs in is not re-gated). S4b changes neither; both are named in the PR body.

### MC-15927 — S4b also builds the Utility card zone line, server-zone times on Node pages and Run now on Node pages, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, multi-select; all three chosen), #2455 plan questions Q4-Q6. Offered each as an item to build in this PR, with unchecked items filed as follow-ups, the maintainer chose all three: (a) the Utility schedule card also shows "Times use the server's time zone (X)"; (b) Node pages validate schedule times and show the next run in the server's time zone rather than the page's own (MC-14219); (c) Node pages offer Run now.
### MC-15928 — While the server's time zone is unknown, a Node page uses the device's zone with a visible note, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 plan question QZ. After a server restart the runner status reports no zone until the runner's first heartbeat. Offered "Device zone + note", "Refuse arming until known", "Allow, skip checks" and "Not in this ticket, build later", the maintainer chose the first: validation, the default time and next-run lines use the device's zone, the Utility schedule card and Settings show a line saying the server's zone is not known yet and naming the device zone in use, and arming stays allowed (MC-15920). Schedules store wall time, so nothing saved is wrong once the zone is known.- Amendment (maintainer ruling, AskUserQuestion, recommended option; #2455 plan r2 question QR, 2026-12-24): a runner zone this page's Intl does not recognise is handled the same way: the page uses the device's zone, shows a line naming both zones, and arming stays allowed. Offered "Device zone + note", "Refuse arming" and "Not in this ticket, build later".

### MC-15929 — Node pages show each run the server's runner holds, with Stop, 2026-12-24
Kind: product ruling
- Tag: decisions. Maintainer ruling (AskUserQuestion, recommended option), #2455 Gate 1 r1 finding F2 (`Agents/stages/2455/g1-r1.md`). A Node page had no surface for a run the paired runner executes, so Stop reached nothing but Switch off, which stops every run. Offered "Include in this PR", "Not in this ticket, build later" and "Never / not wanted", the maintainer chose the first: Settings "Scheduled runs" (and the Utility schedule card where it costs little) shows each run the server's runner has claimed, with Stop through the existing Stop mark the runner already honours. Block MC-15920..15929 is now used up.