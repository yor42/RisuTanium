# MC entries from d0design (Node always-on D0 design, #2395)

Block MC-14210..MC-14219 (lane A). Lane A folds this file into Maintainer-Context.

### MC-14210 — Node always-on: the D0 design comes first; no state-file code and no shape-neutral S1 groundwork before it rules, 2026-12-20

**Maintainer ruling** (AskUserQuestion during the #2347 sizing, PR #2394; recorded here from the #2395 issue body). Kind: scope cut, bounded to #2347 and #2395. The #2347 sizing's Q1 and Q2: the runner-shape, claim and placement design (#2395) is decided before any Node state-file code; the shape-neutral S1 groundwork (a CAS-safe page-written `consent/schedule-state.json` on Node) is not built before D0 rules. Deferred part: the state-file and runner stages D0 proposes; their follow-up tickets are listed in `Agents/stages/2395/D0-DESIGN.md`.

### MC-14211 — Node claim and run ledger live in a server-owned file under save/ reached through new routes; a byte-store key only if a headless-page runner wins, 2026-12-20

**Maintainer ruling** (AskUserQuestion during the #2347 sizing; recorded from the #2395 issue body). Kind: product ruling. The #2347 sizing's Q3: the claim and the run ledger for Node-hosted scheduled runs are held in a server-owned file under `save/` (a `__`-prefixed name invisible to the page key routes, GC, export and restore), read and changed only through new authenticated server routes. The byte-store rule (persisted kinds use the page's byte store) does not forbid this server-private file the page never persists itself. A byte-store key (`consent/schedule-state.json` on the Node store) is used only for what a headless-page runner needs, if that shape wins.

### MC-14212 — An unattended Node run uses a headless page runner until a key-wrapping design is ruled; never a plaintext key in a page-readable file, 2026-12-20

**Maintainer ruling** (AskUserQuestion during the #2347 sizing; recorded from the #2395 issue body). Kind: product ruling. The #2347 sizing's Q4, under MC-13332 (keys only from the enrolled page's own saved settings): the unattended Node runner is a headless page (MC-13331 counts it as a page), which reads keys as any enrolled page does. A server-held, server-wrapped copy of a key is not built until its own wrapping design is ruled. No key is ever written in plain text to a file any enrolled page can read through the key routes.

### MC-14213 — Node schedule state is device-local like Tauri: not backed up, arms cleared on restore, re-armed by the person; the single-instance lock is scoped to arming, not startup, 2026-12-20

**Maintainer ruling** (AskUserQuestion during the #2347 sizing; recorded from the #2395 issue body). Kind: product ruling. The #2347 sizing's Q5 and Q6: the Node server's schedule state travels in no `.bin` or `.rtb`; a restore on the server clears its arms and the person turns schedules on again (the MC-13679 "Turn on again" wording applies); the ledger is kept. A lock against a second server process on the same working directory refuses arming, not server startup; existing startup behaviour stays as it is.

### MC-14214 — Node runner role: only the headless runner fires; an opt-in supervisor script starts it; its browser profile lives outside save/; a parked runner reloads itself when idle, 2026-12-21

**Maintainer rulings** (AskUserQuestion, #2395 D0 questions Q1, Q2, Q7, Q8; recommended option each time). Kind: product ruling. Q1 "Only the runner": on a Node server only the paired headless runner page fires scheduled runs; browser pages arm, edit, switch and see outcomes, and never run the boot pass that converts abandoned claims. Q2 "Separate opt-in script": a supervisor script the operator starts (systemd, pm2 or by hand) runs Chromium and restarts it on exit or hang; `server.cjs` spawns no child process and the runner is off by default. Q7 "Outside save/": the runner's Chromium profile is a configurable folder outside `save/` (default `<cwd>/runner-profile`). Q8 "Reload itself when idle": a runner whose store2 session parks reloads when no run is in flight; slots missed while parked are recorded as `missed`.

### MC-14215 — The headless runner enrols its key with a single-use code the server writes into save/, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 D0 Q3, a security choice; recommended option). Kind: product ruling. Asked how the runner's page key is enrolled when nobody types a password on the host, the maintainer chose "One-time code in save/": the schedule-lock holder writes a single-use, short-lived code file (mode 0600) under `save/`; the supervisor reads it and the runner page enrols and is bound as the runner with it. This is a new enrol path that skips the password; only a process that can already read `save/` can use it.

### MC-14216 — Unattended Node runs use profile keys only; `${NAME}` references are refused; #2414 narrows /api/env-secret on a server where a runner is paired, 2026-12-21

**Maintainer rulings** (AskUserQuestion, #2395 D0 Q4 and Q5; recommended option each time). Kind: product ruling. Q4 "No, profile keys only": a scheduled run on the Node runner refuses a connection that references `${NAME}` (as the Android preparer does) and records a skip; the runner never reads `/api/env-secret`. Q5 "When a runner is paired": MC-13332's "once an unattended runner exists" (#2414) means at runtime, on a server where a runner is paired; a server without a paired runner keeps today's env-secret behaviour for attended pages.

### MC-14217 — Utility and Hybrid show on Node pages of a server that reports a paired runner, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 D0 Q6; recommended option). Kind: product ruling. Refines MC-13330 ("hidden on Node pages until a runner exists"): when the runner stage ships, the gate opens on pages of a server whose `/api/caps` reports a paired runner, and stays closed on every other Node server.

### MC-14218 — A remote approval channel for tool-using unattended runs is built with the runner role stage, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 D0 Q9). Kind: product ruling. Offered "Not in this ticket, build later (Recommended)", "Never / not wanted" and "Include in the runner stage", the maintainer chose "Include in the runner stage": the Node runner role stage (S3 in `Agents/stages/2395/D0-DESIGN.md`) also builds a channel through which a connected page answers a tool approval for a run it did not start. Nothing is ever auto-approved (MC-12894); unattended runs stay tool-free until that channel ships (MC-13207).

### MC-14219 — Node schedules use the server host's time zone, settable through the supervisor; a restore through a process that does not hold the schedule lock is refused, 2026-12-21

**Maintainer rulings** (AskUserQuestion, #2395 Gate 1 round 1 questions; recommended option each time). Kind: product ruling. Time zone, "Host zone + TZ setting": the runner computes due slots and the day rollover in the server host's zone; the supervisor script takes a TZ setting; the schedule definition format does not change. Second process, "Refuse the restore": a `.bin`/`.rtb` restore through a server process that does not hold the schedule lock stops with a reason, so the holder's arms cannot keep firing against the restored data.

## Pending IDs (block MC-14210..14219 used up)

The entries below were recorded after the block ran out. Lane A assigns them IDs from a new block when it folds this file; until then cite them as d0design-P1..P8.

### d0design-P1 — An unattended Node run asks about tools exactly as an attended run does, and any signed-in page of the server may give every answer, 2026-12-21

**Maintainer rulings** (AskUserQuestion, #2395 D0 r2 NQ1, NQ3 and NQ4). Kind: product ruling. NQ1, offered "Every tool call (Recommended)" and "Same as attended runs", the maintainer chose "Same as attended runs": reads run without asking and saved grants (including "always for this workspace") apply to a scheduled run on the Node runner as on an attended page. NQ3 and NQ4, offered "Allow once/Deny, any page (Recommended)", "Allow once/Deny, marked pages" and "Full answers, any page", the maintainer chose "Full answers, any page": a remote approver may also answer "this reply" and "always for this workspace", which widens grants held by the runner's store, and any signed-in browser page of that server may answer. Nothing is ever auto-approved (MC-12894).

### d0design-P2 — An approval waits until the run's own time limit; tool use is a per-schedule choice confirmed at set time, 2026-12-21

**Maintainer rulings** (AskUserQuestion, #2395 D0 r2 NQ2 and NQ-T; recommended option each time). Kind: product ruling. NQ2 "Run's own time limit": a run waiting for an approval ends as any limit stop when its minutes limit (1-15 min) runs out; no new caps member. NQ-T "Per-run 'may use tools'": an additive member in the schedule definition, confirmed by the set-time card; hosts that do not know it skip such a run; without it a Node run stays tool-free (MC-13207).

### d0design-P3 — A server process that does not hold the schedule lock refuses every schedule change, Off and Stop included, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 D0 r2 NQ5; recommended option). Kind: product ruling. "No, refuse all": on a non-holder process every schedule write is refused, switch Off and Stop included, as the restore is (MC-14219); the person uses the server that holds the lock. One writer per file.

### d0design-P4 — Telling a person that a Node approval waits: web push later, not in this ticket, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 Gate 1 r2 MQ1). Kind: scope cut, bounded to #2395. Offered "Open pages only (Recommended)", "Browser notification" and "Web push, later", the maintainer chose "Web push, later". Until a web push ticket ships, a waiting approval is seen only on an open page of the server and otherwise ends at the run's minutes limit (d0design-P2), stated as a known limitation. Deferred part: web push for waiting Node approvals; follow-up ticket proposed in `Agents/stages/2395/D0-DESIGN.md` section 9.

### d0design-P5 — The runner role and the approval channel ship as two stages, both before the Node gate opens, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 Gate 1 r2 MQ2; recommended option). Kind: product ruling. MC-14218's "Include in the runner stage" is met by two stages, S3a (runner role) and S3b (approval channel), each its own PR, both before S4 opens Utility and Hybrid on Node pages (MC-14217). Tool-using runs stay off until S3b ships.

### d0design-P6 — A schedule lock not refreshed for 3 minutes is taken over, from any host, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 Gate 1 r2 MQ4; recommended option). Kind: product ruling. The holder refreshes the lock about every minute; a new server process takes over a lock not refreshed for 3 minutes whatever host or container wrote it, and a holder re-checks the lock before every schedule write and stops writing once it has lost it. No manual step after a container recreate.

### d0design-P7 — The Node runner targets the 4 GB host class; the S0 spike's memory bar is set for it, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 senior-advisor QM-2; recommended option). Kind: product ruling. "4 GB class": the headless runner must fit a Pi 4 or 5, a mini PC or a NAS with about 4 GB; the throwaway S0 spike measures against a bar for that class. The Pi 3 floor (MC-003, MC-690) is not a runner host; the server alone keeps its floor.

### d0design-P8 — The Node schedule state stays a server-only file with its own routes, 2026-12-21

**Maintainer ruling** (AskUserQuestion, #2395 senior-advisor QM-1; recommended option). Kind: product ruling. Confirms MC-14211's reading for the headless-page runner: the state lives in the server-only `__` file reached through its own routes, not in the desktop's byte-store key through the shared save route.
