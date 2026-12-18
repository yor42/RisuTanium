# MC entries from the subrun design session (block 13140-13149, Refs #2193, #2194)

Design session for #2193 (read-only sub-run) and #2194 (tool-free scheduled model runs), campaign #2150, 2026-12-18. Every answer below was given by the maintainer through AskUserQuestion in this session; the question text is quoted as asked (shortened only where marked). Tags: **ruling** (the maintainer's answer) or **design choice**. Design: `Agents/stages/2193/DESIGN.md`.

### MC-13140 — #2193 sub-run: no card for children, pure-tools slice first, switch off, partial result at the round limit, 2026-12-18

- Tag: **ruling** (four answers, each the recommended option). Related: MC-12893, MC-3375, MC-12891, #2193.

1. **Child card (MC-3375 for children, the open item of MC-12893).** Asked: "Should the new delegate_task child (read-only, its cost counted in the parent's token cap and 25 rounds per MC-12893) also run with no card?" Answer: "No card (Recommended)". MC-3375 ("the nested AI call runs without a prompt") stays for children; the delegate tool is a no-prompt class.
2. **Slice 1.** Asked whether to ship a workspace-free child (time, calculator, dice and unit tools only) now or hold #2193 until workspace reads can come with it. Answer: "Ship pure-tools child now (Recommended)". The workspace-read child is a later slice after the M1 provenance writer and the MC-12897(2) classifier change.
3. **Switch default.** Answer: "Off by default (Recommended)": the Sub-tasks switch is opt-in, unlike the pure-tools switch.
4. **Child at the round limit.** Asked what happens when a child uses up the shared 25-round budget. Answer: "Return partial, parent ends (Recommended)": the child's partial text returns as the tool result marked as stopped at the limit and the parent gets one final round to answer; the parent turn is not marked failed.

### MC-13141 — #2194: a fire that comes due while the app is hidden waits until visible, 2026-12-18

- Tag: **ruling** (recommended option). Related: MC-12894 Q-B1, #2194.

Asked: Android refuses to start the keep-alive while the app is hidden, so a hidden fire cannot be protected as MC-12894 requires; what should a due fire do while hidden? Answer: "Wait until visible (Recommended)". A hidden fire waits and runs on return within the grace window (MC-13144), otherwise it counts as missed. MC-12894 Q-B1 holds unchanged; stage 1 runs only with the app in front.

### MC-13142 — #2194: output lands as a marked user turn plus the reply, 2026-12-18

- Tag: **ruling** (recommended option). Related: MC-12892 (assistant-initiated first messages not decided), #2194.

Answer: "Marked user turn + reply (Recommended)". The schedule text is appended as a user turn labelled Scheduled, then the reply. Assistant-only turns stay undecided (MC-12892).

**Addendum, same day (asked after Gate 1 round 1, no free ID left in the block).** Asked: the Utility screen keeps its last conversation open after you leave it, so a schedule on that chat would show due and then missed; what should happen? Answer: "Refresh view, then run (Recommended)": if the target conversation is open but idle (no reply in progress), the runner reloads the on-screen copy from storage and runs; only a conversation with a reply in progress defers.

### MC-13143 — #2194: scheduled turns are memory sources like ordinary turns, 2026-12-18

- Tag: **ruling** (recommended option). Related: MC-12897, M1 classifier, #2194.

Asked whether the scheduled user turn and its reply should be long-term memory sources like ordinary Hybrid turns. Answer: "Eligible like normal turns (Recommended)". No new mark and no classifier change.

### MC-13144 — #2194: missed fires get a 15-minute grace, then are shown once as missed, 2026-12-18

- Tag: **ruling** (recommended option). Related: MC-12892 (amends spec line 111 for tool-free scheduled runs), #2194.

Answer: "15-min grace, then missed (Recommended)". Within 15 minutes of its slot a fire still runs on open with no tap; older ones show once as missed with Run now. Nothing is retried on its own. This is how the design meets spec line 111 ("no automatic execution on resume") under MC-12892's amendment.

### MC-13145 — #2192 and #2194 share one schedule list with an action member, 2026-12-18

- Tag: **ruling** (recommended option). Related: #2192, #2194, MC-350.

Asked whether reminders and scheduled runs keep one persisted list or two. Answer: "One list, action member (Recommended)": one schedules list with action remind or run; one MC-350, `.rtb` and `.bin` surface; whichever ticket lands first owns the writer. #2192's delivery shape stays undecided.

### MC-13146 — #2194 stage 2: spike a service-hosted headless page first; exact alarms requested with inexact fallback; boot re-arm, 2026-12-18

- Tag: **ruling** (three answers, each the recommended option). Related: MC-12892 (exact-alarm and boot permissions were not decided there), #2194.

1. Direction: "Spike headless page first (Recommended)": a throwaway spike on a Note 9 plus an API 31+ device (never the Fold 7); if a service-owned WebView can boot store2 and unwrap the key, build it; if not, fall back to notify-to-run and return to the maintainer.
2. Exact alarms: "Request it, fall back inexact (Recommended)": ask for SCHEDULE_EXACT_ALARM when scheduled runs are first enabled; if refused, use inexact alarms and say fires may be late or missed.
3. Boot: "Add boot re-arm (Recommended)": declare RECEIVE_BOOT_COMPLETED only to re-arm confirmed schedules.

**Addendum, same day (asked after Gate 1 round 2, no free ID left in the block).** Asked whether the maintainer's 2026-12-18 background direction (delays accepted for model runs; exact scheduling to be investigated for time-sensitive reminders) supersedes item 2 for scheduled model runs. Answer: "Inexact for runs (Recommended)": scheduled model runs use inexact scheduling with no exact-alarm prompt; exact scheduling is investigated only for time-sensitive reminders (#2192). Item 2 is superseded for model runs; item 3 (boot re-arm) stays.

### MC-13147 — #2194: restore, import or a model change disarms schedules until confirmed again, 2026-12-18

- Tag: **ruling** (recommended option). Related: MC-12540 (parity), MC-350, #2194.

Answer: "Disarm, re-confirm (Recommended)": schedules stay listed as Needs confirmation and never fire until confirmed again; a renamed connection does not disarm, a model change does.

**Addendum, same day (asked after Gate 1 round 1).** Asked whether a change of the reverse-proxy or custom endpoint URL disarms too. Answer: "Disarm on URL change (Recommended)": a changed endpoint URL or API format needs re-confirmation, like a model change. Gate 1 also showed that a routed model (OpenRouter, reverse proxy and similar database-wide model fields) is part of "the model" here (design reading).

### MC-13148 — #2194: unattended spend caps are fixed defaults the user can change, 2026-12-18

- Tag: **ruling** (a free-text answer, not one of the offered options). Related: #2194.

Offered: fixed defaults (1,000 reply tokens per run, 5 minutes per run, 10 runs and 100k tokens per day, 20 schedules) (recommended), per-schedule user caps, or no daily cap. Answer, verbatim: "fixed default, configurable." Reading (design choice): the recommended defaults ship, and the user can change each device-wide cap in Settings; over-cap fires are skipped and reported once.

**Addendum, same day (asked after Gate 1 round 2 as the product simplification of the failing retry edge case).** The direction asks to evaluate bounded retries for transient failures. Asked how far v1 goes, given that a failed request carries no HTTP status today. Answer: "Narrow retries now (Recommended)": v1 retries only on a network failure before any reply bytes or an existing provider overload signal (Anthropic, Google); other failures are reported once; a status-based retry (503 and 429, never 402) follows with Android stage 2; no change to provider request code now.

### MC-13149 — #2194: workspace conversations excluded for now; stage 1 ships before the stage-2 spike, 2026-12-18

- Tag: **ruling** (two answers, each the recommended option). Related: MC-12892 (unattended read access not decided), #2194.

1. Workspace: "Excluded for now (Recommended)": schedules only in workspace-free conversations until an unattended-read ruling.
2. Stage 1: "Ship stage 1 now (Recommended)": stage 1 (runs only while the app is open, on desktop only while the window is open) ships behind a default-off Scheduled runs switch whose confirm card says it runs only while the app is running; stage 2 follows the spike.
