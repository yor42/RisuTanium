# MC entries from b2a (scheduled runs B-2a, #2303)

Block MC-13600..MC-13609 (lane A). Lane A folds these into Maintainer-Context. Sizing: `Agents/stages/2303/SIZING.md`; plan: `Agents/stages/2303/PLAN.md`.

**Source.** The maintainer's answers through AskUserQuestion in the #2303 session on 2026-12-19. The chosen option label is quoted verbatim. Each entry is tagged **maintainer ruling** unless stated otherwise.

### MC-13600 — B-2a ships as one PR built in internal stages, 2026-12-19

**Maintainer ruling.** Sizing put B-2a at about 1,750-2,250 lines of Kotlin plus about 200 of TS, against the 700-1,000 that `Agents/stages/2194/PLAN.md` section 10 row 5 estimated. The extra is a pure-Kotlin JSON codec (so JVM tests run with no new dependency and unknown members survive), the first whole-file atomic-rewrite store in Kotlin, and the job, alarm and bridge shell. Asked whether to ship it as one PR or split it into B-2a1 (pure core) and B-2a2 (platform, bridge, page), the maintainer chose "One PR, staged (Recommended)". #2303 stays one PR, built in four internal stages (pure core, platform shell, bridge, page), with one Gate 1 and one Gate 2 by opus-reviewer over the whole diff.

### MC-13601 — The shared boot receiver also re-arms on MY_PACKAGE_REPLACED, 2026-12-19

**Maintainer ruling.** MC-13146(3) and MC-13292 approved `RECEIVE_BOOT_COMPLETED` for re-arm at boot. Asked whether the shared receiver should also handle `MY_PACKAGE_REPLACED`, because nobody has verified that a pending alarm survives an app update (the queued entries are files and always survive), the maintainer chose "Add MY_PACKAGE_REPLACED (Recommended)". The shared receiver handles `BOOT_COMPLETED` and `MY_PACKAGE_REPLACED` and calls the same re-arm for each. It posts nothing and starts no send. No new permission.

### MC-13602 — A WebView without message-listener support disarms hidden scheduled runs, 2026-12-19

**Maintainer ruling** (error behaviour). Asked what happens on a WebView without message-listener support (an old WebView, or the debug force-legacy flag), where the native schedule bridge would need a legacy JavaScript object that every frame can reach, the maintainer chose "Disarm hidden runs (Recommended)". On such a WebView hidden scheduled runs are unavailable: at page creation the host clears the native due copy, schedules run only while the app is visible, and no schedule bridge object is exposed to frames.

### MC-13603 — A lost install.json or an unreadable or newer claims file refuses and keeps, 2026-12-19

**Maintainer ruling** (error behaviour). Asked what the native store does when `install.json` in the native schedule folder is lost, or the claims file is unreadable or newer, the maintainer chose "Refuse and keep (Recommended)". Every sync and claim is refused and the files stay untouched, so no hidden run fires. A later build or the Settings follow-up (MC-13521) may offer a reset that moves them to `sched/kept/`. Analogous to MC-13524; consistent with MC-350.

### MC-13604 — Native scheduled-run claims identify an occurrence per instant, as B-1a does, 2026-12-19

**Maintainer ruling** (product behaviour, persisted format). The senior-advisor challenge (`Agents/stages/2303/ADVISOR.md` B2) found that the plan keyed native claims by `(id, slotKey)` only, while B-1a's page ledger compares instants (`Agents/stages/2193/DESIGN.md` slot rule; `scheduleLedger.ts` claim key includes `slotAt`). Asked which rule the native claims use, the maintainer chose "Per instant (B-1a parity)". The native claims map key and the record-key name include the slot instant; after a time-zone change the schedule runs again when its local time comes round, the same as page-hosted runs and desktop. Amends `Agents/stages/2194/PLAN.md` 5.4 and 5.6 (record key) accordingly.

### MC-13605 — B-2a implementation runs on the Sonnet coder under Opus review, 2026-12-19

**Orchestrator record** (not a maintainer ruling; recorded as the #2303 brief requires). The brief asked for an Opus coder if available. `workflow-control.mjs register` refused an implement dispatch with `model: opus` ("Dispatch does not match eligible policy route"; the policy's implement route is the native Sonnet `sonnet-coder`). B-2a is therefore implemented by the Sonnet coder in bounded stage dispatches, with Gate 2 by opus-reviewer over the whole diff, as the brief's fallback names.
