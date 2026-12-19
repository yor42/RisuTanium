# B-1a (#2301) sizing packet

Status: SIZED, READ-only. Snapshot: worktree `claude/b1a`, origin/main `f220055ca`, clean tree. No code run, no tests run.
Sources read: src/ts/process/utility/schedules/*.ts (all six modules), PLAN 2194 (5.4, 5.10, section 10), DESIGN 2193 Part B (B1..B9), 2280 PLAN and STAGE_HANDOFF, 2192 PLAN (lines 28-31, 65, 131, 164), Agents/mc/sched2194.md, issue #2301 body.

## Summary
- R-1a1 shipped only the dormant foundation: list reader, writer, arm hash, state file with `arms` only, restore clear, seven hooks, registrations. It ships NO ledger, day, caps, owner, claim, in-flight set or `run` rule.
- Remaining B-1a is real engine-room work but UI-light. DESIGN B9 puts Settings, caps UI, set-time card, hidden switch and locales in B-1a; PLAN section 10 row 3 and issue #2301 do not. That is the one scope ambiguity to ask the maintainer (Q1).
- Estimate (INFERRED): about 700-900 prod, about 1,000-1,300 test without UI; add about 350-450 prod and 400 test with UI. Splits cleanly into three sub-stages.
- Incarnation: nothing exists today on the page or in Rust. Minimal B-1a share is a page-side injectable and a sentinel; no Rust command is required (Q3 below).

## 1. What R-1a1 shipped (READ)
Modules in `src/ts/process/utility/schedules/` (line counts: scheduleActions 35, scheduleArmHash 56, scheduleList 107, scheduleRestoreClear 25, scheduleState 235, scheduleStore 190):
- `scheduleActions.ts:7-35`: `ScheduleEnvelope {v:1,id,action,targetKind,triggerKind,createdAt,updatedAt,paused,text?}`; `ScheduleActionRule { read(raw, envelope): 'readable'|'inert' }`; `SCHEDULE_ACTIONS` is a frozen null-prototype EMPTY table (`:33-35`). Extension point: one table entry plus a rule module; reader and writer take `actions` as a parameter (test seam, `scheduleStore.ts:90,130,169,183`).
- `scheduleList.ts`: `SCHEDULE_ENVELOPE_V`, `SCHEDULE_LIST_MAX_BYTES = 96 KiB`, `SCHEDULE_TEXT_MAX_CODE_POINTS = 4000` (`:14-17`), `readSchedules`, `readSchedule`, views `unreadable|inert|readable` (`:19-26`).
- `scheduleStore.ts`: `createSchedule`, `updateSchedule(view, change, now, actions)`, `setSchedulePaused`, `deleteSchedule`, each assigning `DBState.db.utilitySchedules` whole with no await between read and assign (`:32-34`, `:121`, `:164`, `:178`, `:188`). `updateSchedule` sets `updatedAt = max(now, old+1)` (`:151`) and can throw through `change` (`:150`; G2 F2 carry-forward).
- `scheduleState.ts`: `SCHEDULE_STATE_KEY='consent/schedule-state.json'` (`:19`); v1 shape `{v:1, arms:{id:{hv:1,hash,at}}}` (`:7`). `decode` (`:63-80`) accepts a file only when `v===1` and `arms` is absent or a plain object; every other member (ledger, day, caps, remind) is kept as an opaque value by `copyOwn` (`:55-61`, `:165-172`). Exports: `readScheduleArms` (`:120`), `writeScheduleArm` (`:148`, Tauri only, refuses sealed, unreadable and non-tauri store), `clearScheduleArmsForRestore` (`:185`), `scheduleStateSealed` (`:227`), `resetScheduleStateForTests`. One module-level promise `chain` (`:37`) and one boolean `sealed` (`:39`).
- Clear step: `scheduleRestoreClear.ts:14-16` `disarmSchedulesForRestore()` just delegates; imports are type-only (`:1-3`, graph constraint); `scheduleSealReleased(outcome)` (`:23-25`). The clear writes `arms:{}` and keeps everything else (`scheduleState.ts:206-211`), and replaces an unreadable file by empty v1 plus a plain-object `remind` member (`:207-209`). A clear of an absent file writes nothing (`:203-205`).
- Hash: `scheduleArmHash(definition, model?)` (`scheduleArmHash.ts:22-43`): `sha256Hex(canonicalJson({hv:1, item minus {paused,updatedAt}, model?}))`; `model` key absent when undefined; null result (fail closed) never arms (`isArmed` `:46-52`, `makeArm` `:54-56`). Hash input does not branch on `action`; the caller supplies `model`. OI1 (b) says the shared hash branches on action (`remind` no `model`), which the optional parameter already satisfies.
- `release` is `() => void` (`scheduleState.ts:187-189`; type `ToolGrantsClear = {ok:true, release:()=>void}|{ok:false,detail}`, `src/ts/process/mcp/toolGrants.ts:419`). It only flips the boolean.
- Durable key registered: `tauriDurableWrite.ts` references the schedule state key (grep hit); registrations B3.2 files all appear in the 12-file grep (database.svelte.ts, backuplocal.ts, storeImport.ts, importTree.ts, importStream.ts, settingsFields.ts, plus leave-out files). Consistent with the handoff.
- `src/lang/en.ts:440` names the list "Reminders and scheduled runs" (MC-13400); `:5608` `restoreSchedulesClearFailed`.

Extension points B-1a must use, without changing the writer, state file v1 or hook contracts (handoff "Next stage"): (1) one `SCHEDULE_ACTIONS.run` entry; (2) new members of the state file, `ledger`, `day`, `caps`, read and written through a NEW module that shares R-1a1's one `chain` and `sealed` flag (they are module-private, so this needs a small export from `scheduleState.ts`, e.g. an exported chain-step runner and seal reader; that is an edit to R-1a1 code, not a contract change); (3) `release()` conversion plugged into `clearScheduleArmsForRestore`'s returned `release` (composed release, per PLAN 5.10 "one composed release").

REFUTED PREMISE (to carry into the plan): the 2194 PLAN section 10 says "Owner shape: already present" (row at `:681`). The code has NO owner, host or incarnation anywhere (grep "incarnation" over src, src-tauri/src and gen: 0 files). What is "present" is the reservation in R-1a1's plan only.

## 2. B-1a scope item by item
Legend: A = B-1a, B = B-1b, N = B-2a/B-2b, ? = ambiguous.

| Item | Placement | Source |
|---|---|---|
| `run` rule module (members `run.presetId`, `text`, target utility, `trigger.kind wall`, `repeat` once/daily/weekdays/weekly; inertness for unknown kinds or missing presetId) | A | 2280 PLAN `:22`; DESIGN B3.1 `:100`, B-T1 |
| `requestTargetIdentity(aiModel, db)` extraction from `request.ts:715-729` and its pass as `model` to the hash | A | DESIGN B3.3 `:118`, B9, 2280 PLAN `:22` |
| Ledger members and semantics (`slot`, `slotAt`, `state`, `reason`, `at`, `attempts`, `prior`, owner) and reader/writer in the state file | A | 2280 PLAN `:22`; DESIGN `:110` |
| Owner shape `{host:'page'\|'android-job'\|'desktop'\|'node', incarnation, instance}`, opaque, equality only | A (shape only) | PLAN 5.4 `:246-248`, row 3 |
| `claim` / `noteAttempt` / `settle` behind a port interface with a state-file implementation (the port B-1b's runner injects as `state`) | A | PLAN row 3, 5.4 `:261-263`, DESIGN B3.5 |
| `day {date, runs, tokens}`, `caps {replyTokens, minutes, runsPerDay, tokensPerDay, maxSchedules}` members, defaults and ranges (B3.7) | A (data and checks in claim); the caps UI is `?` | 2280 PLAN `:22`; DESIGN B3.7 |
| Claim checks inside one locked step (5.4 `:265`): switch on, entry readable, arm equal, slot, lateness, caps, no existing claim | A for the state-file port; install-id check is native-only | PLAN 5.4 |
| In-flight set (compare-and-set R3-E2) and the abort cause `restore` | A for the set and cause plumbing; runner use is B-1b | 2280 PLAN `:22`; DESIGN B3.3 `:112` |
| `release()` conversion of own-owner claimed entries outside the in-flight set to `failed: interrupted` | A | 2280 PLAN `:22`; DESIGN `:114` |
| Boot / stale-claim classification (earlier incarnation abandoned, own host kind checks in-flight set, other host asks) | A for the pure classifier function; wiring at boot is B-1b ("B-1b unchanged except the boot classification", row 4); the native liveSet and page registration are B-2a | PLAN 5.4 `:254-260`, row 4 |
| Default-off "Scheduled runs" switch (also kill switch) | ? DESIGN B9 says B-1a; PLAN row 3 silent. The claim check "switch on" needs the data bit at least. | DESIGN B1 R8, B9 |
| Settings page (list, next due, caps editor, Pause all, banner), set-time confirmation card, hidden switch UI | ? DESIGN B9 B-1a; R-1a1 and PLAN row 3 do not mention it; sibling #2192 R-1a owns "Settings > Reminders" and the creation UI | DESIGN B9 `:218`; 2280 PLAN `:21` |
| Locales (8 files) | follows whichever UI lands; `en.ts` key addition forces all 7 locales plus localeParity | AGENTS.md MC-058 |
| Calculator (B3.4), runner (B3.5), `reloadOpenConversation`, UC busy checks, notices, DV-1..6 | B (B-1b) | PLAN row 4 |
| Native claims file, liveSet, `registerPageInstance`, `nativeClaimPort`, Kotlin incarnation | N (B-2a/B-2b) | PLAN 5.4, rows 5-6 |
| Due-copy invalidation, `clearReminders()` inside the clear step | N (B-2a / R-2) | 2280 PLAN `:23` |

OI1 hand-overs for B-1a (2192 PLAN `:164`): (a) satisfied by R-1a1's clear; (b) the hash already takes optional `model`; (c) B-1a ledger entries must keep unknown members and its instant rules stay, while `remind` entries carry `rev` and match via `matchedEntry` (R-1a's code, shares the single `ledger` map keyed by id, so the ledger reader must tolerate both entry shapes and never rewrite the other's members); (d) `updatedAt` only through Edit on `remind` only; no effect on `run`.

Shared-ledger consequence (observation): DESIGN `:110` has one ledger entry per id; `remind` and `run` entries share the map. B-1a's ledger writer and R-1a's `matchedEntry` must both treat the other action's entries as opaque. Both plans say so; neither module exists yet.

## 3. Incarnation today
- Page: no per-load or per-process id exists (grep for pageInstance, instanceId, processToken, launchId, bootId, sessionId over src/ts non-test: only unrelated hits in mcplib.ts, toolAudit.ts, store2/session.ts (0 for the session id patterns), ownerHistory; none is a process id exposed for schedules).
- Rust: `uuid` v4 is available (`src-tauri/Cargo.toml:27`) and used widely for temp names (for example `folder_fs/grants.rs:61`, `desktop_shell.rs:275`). Managed state is built in `lib.rs:928-936`; there is no process-start id struct and no command returning one. The one process-start notion is `app_fs::StartupSweep` (app_fs.rs test at `:1093`), not an id.
- Android Kotlin: out of B-1a (B-2a).
- Minimal B-1a share (interpretation): the owner is a type plus a constructor; the page host passes `{host:'page'|'desktop'|'node', incarnation, instance}` from an injected provider. Without a Rust command the only available incarnation is page-load-scoped, which is weaker than "process" on desktop (a page reload in one process would read as a new incarnation, and claims of the old page instance become abandoned after reload; that matches the PLAN, which already abandons non-current page instances only after `registerPageInstance`). A true Rust incarnation needs one new managed state plus one Tauri command and capability entry (about 40-60 Rust lines plus a Rust test), touching `lib.rs` which overlaps open desktop-shell work. Recommendation (labelled option, not decision): B-1a ships the provider seam with a page-load random id as the page default and defers the Rust command to B-2a, which needs the Kotlin counterpart anyway. This is a plan-level question (Q3), but it has no product consequence.

## 4. In-flight overlap (observation)
- Open PRs: only #2311 (m3, assistants view in the manager). Its changed files (31, listed by `gh pr diff --name-only`) include `src/lang/{cn,de,en,es,ja,ko,vi,zh-Hant}.ts` and Manager/*, startupResume, hybridEntry, assistantActions. Shared with B-1a: the 8 locale files only (textual merge risk when B-1a adds keys, resolved by rebase). No schedule file.
- #2314 and #2293 are issues, not PRs (`gh pr view` returns "Could not resolve to a PullRequest"; `gh issue view` shows #2314 "Hybrid v2 R-1a: reminder records, display, page delivery and Node store (#2192 stage 1)" OPEN, #2293 "Hybrid v2 D1-3c: folder grant undo, journal v2 and history clears" OPEN). Their worktrees `r1a` and `d13c` exist at `f220055ca` with clean status: nothing implemented yet. So overlap is predicted from plans, not diffs.
- Predicted shared files with R-1a (2280 PLAN `:21`): `scheduleActions.ts` (second table entry), `scheduleState.ts` (Node arm-store clear inside the clear step, `matchedEntry`, `remind:{notify}` writes), `scheduleRestoreClear.ts` (composed clear and release), `scheduleStore.ts` possibly, `en.ts` plus 7 locales, and any Settings page. High-collision, serialize or sequence: both edit the same state-file writer and the same clear step. 2192 RK1 already says to serialize with #2194.
- D1-3c: no predicted schedule file; shares `en.ts` and locales possibly. Its "history clears" may add another clear on restore paths (seven hook sites shared); verify before B-1a starts.
- Hook files untouched by B-1a (backuplocal.ts, rtbRestoreInstall.ts, rtbBootRestore.ts, storeRestore.ts, recoveryController.ts); B-1a must not edit them, per the handoff.

## 5. Size (INFERRED, from DESIGN B9 `~650-850 prod / ~900 test` less R-1a1's share; my own breakdown)
| Part | Prod lines | Test lines |
|---|---|---|
| `run` rule + `requestTargetIdentity` extraction in request.ts (touches the request path, DESIGN L-B6) + B-T4p per route, B-T4 hash rows | 140-190 | 350-450 |
| State-file `ledger`, `day`, `caps` reader/writer, entry semantics, shared chain/seal export | 220-300 | 300-400 |
| Owner type, claim / noteAttempt / settle port + state-file implementation, in-flight set, caps checks, classifier, release conversion, abort cause | 280-380 | 450-600 |
| Subtotal without UI | about 640-870 | about 1,100-1,450 |
| Settings + caps + card + switch + locales | 350-450 plus 8 locale files | 350-450 |

Viable sub-stages:
- B-1a-1: `run` rule, `requestTargetIdentity` (+ B-T4, B-T4p), caps/day/ledger data and the owner type. Pure data and one request-path extraction; Gate 2 opus for the request path.
- B-1a-2: the claim port, state-file implementation, in-flight set, release conversion, classifier. The critical-contract stage (commit order, CAS, seal). opus-reviewer for sure.
- B-1a-3 (only if Q1 says UI is in B-1a): Settings, caps editor, card, switch, locales. Could instead merge with R-1a's Settings UI or move to B-1b.
Because the runner (B-1b) is the first caller of the port, B-1a-2 has no production caller until B-1b (same dormancy as R-1a1); the port stays fully unit-tested only.

## 6. Questions for the maintainer before planning (only real ones)
Q1 (scope, product). DESIGN B9 puts Settings, the caps editor, the set-time confirmation card, the default-off switch and locales in B-1a. PLAN section 10 row 3 and issue #2301 name only the owner and claim port. Does B-1a ship the user-facing surface (switch, caps, card, Settings list) or only the engine, with the surface moving to B-1b or sharing R-1a's Settings? The default-off switch is also a safety item: a switch with no UI defaults off with nothing able to turn it on, which keeps dormancy.
Q2 (product, only if Q1 includes UI). Who arms: with no creation path in B-1a, the card has nothing to arm until a run can be created. Does B-1a include creating a `run` schedule (Schedule a message menu), or is creation B-1b?
Q3 (not a maintainer question; plan-level, flagged for the Orchestrator). Desktop incarnation: page-load id now and Rust command in B-2a, versus a Rust command in B-1a. No product consequence.
Not asked: caps defaults (fixed in MC-13148 and B3.7), grace (MC-13411), Option S (MC-13414).

## UNCERTAIN / needs observation
- Whether `claim` for a state-file port needs its own `rev`/matching rule for `run` (PLAN 5.4 `:265` says "rev and arm equal to the caller's"); `rev` is R-1a's `remind` concept (`matchedEntry`). The `run` entries use `slotAt` and instants (DESIGN `:110`, `:123`). Read of PLAN 5.4 does not say whether `run` claims carry `rev`; the designer should settle it.
- Async release: `release: () => void` is shared by seven hook sites. A release that must run a chain step (DESIGN `:114`) must be started synchronously and lift the seal in that step, without changing the type. Observation only; whether any hook awaits ordering after release was not traced.

## Scratch artifacts
None besides this file.
