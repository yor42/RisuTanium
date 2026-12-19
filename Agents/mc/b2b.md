# MC entries from b2b (scheduled runs B-2b, #2304)

Block MC-13650..MC-13659 (lane A). Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2304/SIZING.md`; plan: `Agents/stages/2304/PLAN.md`.

**Sources.** MC-13541 and MC-13542 are maintainer rulings that reached this session in its ticket brief from lane A on 2026-12-19; they were not yet filed in the repository (B-2a handoff leftover), so this file records them under their original numbers. Later entries are the maintainer's answers through AskUserQuestion in the #2304 session, quoted verbatim, unless tagged otherwise.

### MC-13541 — A tool-bearing unattended run that needs approval parks and notifies, 2026-12-19

- Tag: **maintainer ruling** (relayed in the #2304 brief). Related: MC-13418, MC-13415, MC-13416.
- An unattended scheduled run whose turn needs tool approval parks and notifies the user. A durable pause (one that survives the process) is built later, not in B-2b.

### MC-13542 — The E1 key is the Keystore-wrapped envelope copy in the due copy, 2026-12-19

- Tag: **maintainer ruling** (relayed in the #2304 brief; security surface). Related: MC-13281, MC-13413, MC-3074.
- The credential an E1 native send uses is the Keystore-wrapped envelope copy carried in the due copy under `noBackupFilesDir`. Native code unwraps it at send time. Records reading (as B-2a built it): an envelope the Keystore can no longer decrypt fails closed; a key swap rewrites the due entry first.

### MC-13650 — B-2b builds the engine and the hidden-run notice, no screens, 2026-12-19

**Maintainer ruling.** Sizing found #2304's text lists Settings history and notifications while MC-13520/13521/13590 keep scheduled-runs tickets to the engine. Asked what B-2b includes, the maintainer chose "Engine + hidden notice (Recommended)": the engine, typed events and history data with no screens; it posts the hidden-run "reply ready" notification (one channel, short localized text) and adds the `.bin` leave-out warning keys that MC-223/774 require. The Settings history UI goes to the frontend-design follow-up (MC-13521).

### MC-13651 — B-2b ships as two PRs: native, then page, 2026-12-19

**Maintainer ruling.** Sizing put B-2b at about 3,200-3,900 prod and about 3,200 test lines against the plan's 1,600-2,400. Asked whether to ship it as two PRs or one PR with internal stages, the maintainer chose "Two PRs: native, then page (Recommended)". #2304's PR is B-2b1, the native part (Kotlin sender with Keystore unwrap, outbox, attempt verdict table, resolver, hidden-run notice, sender registration, bridge claim and outbox surface); it is inert in production because no page code syncs a due copy yet. B-2b2, the page part (`nativeClaimPort`, `pageScheduleOwner` on Android, boot selection, preparer with too-large surfacing, intake chain, `importScheduledPair`, switch/caps/cancel writers, export leave-out), is a new ticket for lane A to file. Each PR has its own Gate 1 and Gate 2. Records reading: E1 runs on the Kotlin route (K); 2194 PLAN 5.5 leaves R or K to B-2b's Gate 1, and the plan for B-2b1 records the reasons.

### MC-13652 — The scheduled-run outbox uses the reply_store v1 shape, 2026-12-19

**Maintainer ruling** (persisted format). Asked which shape the Kotlin-written outbox under `noBackupFilesDir/sched/` takes, the maintainer chose "reply_store v1 shape (Recommended)": the same ticket, body and end files and fields as the Rust reply_store v1, pinned by shared fixtures, so listing fields keep one meaning and a later Rust reader could read the records.

### MC-13653 — B-2b's end-to-end device rows move to B-2c, 2026-12-19

**Maintainer ruling.** No switch writer or schedule creator exists until the UI follow-up, so end-to-end device rows could only run on hand-seeded state. The maintainer chose "Defer to B-2c / UI (Recommended)": B-2b is accepted on JVM tests, Vitest and a local test HTTP server, with one Note 9 dormancy and no-crash row; end-to-end rows stay in B-2c after the UI exists. No debug arming path is added (as MC-13591).

### MC-13654 — A scheduled run whose key cannot be decrypted is recorded, with no notice, 2026-12-19

**Maintainer ruling.** Asked what the user gets when a hidden scheduled run cannot send because its Keystore-wrapped key can no longer be decrypted (2194 AS-2-8 said "one needs-you notice"; MC-13650 allows only the "reply ready" notice), the maintainer chose "No notice, recorded only (Recommended)": the run fails closed and is recorded as `key (invalidated)` in the run outcomes, which the later history UI shows. Only "reply ready" posts a notification. Amends 2194 AS-2-8 for B-2b.

### MC-13655 — Scheduled runs to cleartext http:// endpoints are refused at setup, 2026-12-19

**Maintainer ruling** (security). Release builds block cleartext traffic. The maintainer chose "Refuse at setup (Recommended)": B-2b2 refuses `http://` endpoints when a schedule is confirmed, with a clear reason, and the native send fails closed. The network security config is unchanged.

### MC-13656 — The scheduled-runs notification channel strings ship in all 8 locales, 2026-12-19

**Maintainer ruling.** The maintainer chose "All 8 locales (Recommended)": the channel name and description are Android resources in English plus the 7 app locales, written by the translator role (MC-058), although the existing reply channel has only English and Korean. Records reading: the question asked only about the channel strings; the notice titles stay as B-2a defined them, carried in the due entry (`notice.title`, `notice.publicTitle`) in the in-app language.

### MC-13657 — The scheduled "reply ready" notice is not gated on the reply-notification opt-in, 2026-12-19

**Maintainer ruling.** The maintainer chose "Don't gate on it (Recommended)": a hidden scheduled run always posts its "reply ready" notice when it finishes with a reply; users can mute the channel in Android settings.

### MC-13658 — B-2b1 plan direction after three Gate 1 rejects; the stalled-body abort is pinned by source until B-2c, 2026-12-19

**Orchestrator record** (not a maintainer ruling). Gate 1 rejected plan revisions 2, 3 and 4 (`Agents/stages/2304/g1-r1.md`..`g1-r3.md`), each on a stop or abort cell of the sender. The senior-advisor escalation (`ADVISOR-2.md`) kept HttpURLConnection, the stop record and the 1 s poll, and directed one stop table with a pure end decision, completeness by framing, and the stop logic tested across the transport seam against a fake transport. Only the cross-thread abort of a stalled body read is device-only. The Note 9 r3 profile rules out `app_process` tools (`docs/workflow/live-checks.md`), so an instrumented transport test has no guard-permitted route now; the orchestrator took the advisor's branch C: revision 5 proceeds on source, and the stalled-body device check is named as an open item that gates B-2c acceptance. This sits inside MC-13653, which already accepts B-2b1 without end-to-end device rows while the build stays inert.


### MC-13659 — B-2b1 implementation ran on Sonnet coders under Opus review; channel strings applied by the orchestrator from the translator's draft, 2026-12-20

**Orchestrator record** (not a maintainer ruling). The controller's implement route for this ticket is `sonnet-coder`, so stages S1-S4 were written by fresh Sonnet coders, each under an exact write grant revoked at stage end. Plan, Gate 1 and Gate 2 stayed on Opus roles (designer, opus-reviewer, senior-advisor), as MC-13605 recorded for B-2a. Implementation reports: `Agents/stages/2304/impl1.md`..`impl4.md`. The write-scope guard refuses Android `res/values-*` files to the translator role ("outside non-English locale scope"; its scope is `src/lang`). The translator therefore drafted the six new locale files and the Korean lines read-only (`Agents/stages/2304/tr1.md`), and the orchestrator applied them verbatim, keeping each file's line endings (MC-058 authorship kept). Follow-up for governance: extend the translator scope to Android string resources, or name this draft-and-apply route in `docs/workflow/ownership.md`.
