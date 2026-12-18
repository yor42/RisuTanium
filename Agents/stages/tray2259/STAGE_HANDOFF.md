# #2259 stage handoff: design stage (desktop tray residency, close setting, Quit, launch at login)

Date: 2026-12-18. Session: tray2259 (ticket session for #2259). Base: origin/main bc637622b. Branch `claude/tray2259`; the PR is docs only (`Refs #2259`; the issue stays open for the implementation stages).

## Completed

- Design document: `Agents/stages/tray2259/DESIGN.md` (plan, required tests, mutants, PC rows, dependency review, Gate 1 disposition tables).
- Maintainer rulings MC-13300..13308: `Agents/mc/tray2259.md` (lane A folds them). Block MC-13300..13309; MC-13309 is unused.
- Gates: sizing (investigator), designer plan, grilling (MC-778, independent investigator), Gate 1 by `opus-reviewer` (contracts: durability-commit-order, persisted-read-write-gc): round 1 REJECT (F1-F5), round 2 REJECT (N1, S3 relaunch marker), round 3 PASS WITH NOTES (editorial applied). The mechanism was reconsidered after the second reject (login trampoline instead of an update marker). Gate 2: doc-verifier on this PR's three files.

## Architectural decisions

- Defaults stay today's behaviour: no tray icon, no login entry (charter no-auto-enrolment; Q-R4 not asked). Exit-mode close becomes hide, flush, exit (MC-13302), a behaviour change for every desktop user.
- The tray icon exists only while close-to-tray is on (MC-13300). Left click reveals; the context menu has Settings, each Home mode shown and available (Roleplay, Hybrid, Utility; records reading of MC-13306), Quit, and Open on Linux. Settings and Home items appear only after the page has booted.
- The preference is a Rust-owned device-local JSON file in the app local data folder, kept out of the page's fs scope (MC-13301). It is outside db, `.bin` and `.rtb`; absent or invalid reads as defaults; it is never rewritten on read.
- Quit and exit-mode close exit only after a store2 commit covering the marks counted at flush, saving stopped, no live loop, page not ready, or the watchdog (critical contract: durability-commit-order). The page never writes outside the save loop. The run handler never calls `prevent_exit`.
- No confirm while a reply streams (MC-13303). The tray-unavailable case shows an inline settings note and close exits (MC-13307).
- Launch at login: tauri-plugin-autostart ~2.7.0 (MC-13304, dependency approved as reviewed; S3 verifies the exact lock additions). A login trampoline means no running instance carries `--autostart`. The window is shown at login when tray is off (MC-13305). A pending update offer waits for the first reveal (MC-13308).
- No Android dependency (MC-13205); every path is desktop-gated.

## Changed files (this PR)

- `Agents/stages/tray2259/DESIGN.md` (new)
- `Agents/stages/tray2259/STAGE_HANDOFF.md` (new)
- `Agents/mc/tray2259.md` (new)

## Test results

Docs only: no application tests run, and CI skips `Agents/**`. `update-decision-index.ps1 -Check` passes (entries pending fold).

## Unresolved

- No open product question.
- Records reading to confirm at S2: "each home" = Home modes (MC-13306).
- UNVERIFIED until the implementation stages: hidden WebView throttling (PC row P6), `cargo check --locked` lock edges for `tray-icon` (S1) and the plugin's exact additions (S3), macOS Cmd+Q path, Linux tray hosts and packaging (no hardware).

## Next stages (proposed implementation tickets)

1. **S1 desktop shell core**: tray-icon feature, `desktop_shell` Rust module (prefs file, close decision, quit state machine, watchdog, main-thread tray build), lib.rs wiring, capability deny entries, page quit handshake. Rust ~290 + tests ~210; TS ~120 + tests ~190. Tier 2: designer plan is this document; Gate 2 by `opus-reviewer` (durability-commit-order, persisted-read-write-gc). Serialize with C2 #2239 on `src-tauri/src/lib.rs` and `src/ts/bootstrap.ts`.
2. **S2 settings and tray navigation**: settings section, MC-13307 note, menu labels and Home list, `navigateFromTray`, ~8 keys x 8 locales. ~320 + tests ~240. Tier 1; ui-copy skill; translator.
3. **S3 launch at login**: autostart plugin, login trampoline, hidden start, toggle, 2 keys x 8 locales. ~150-190 + tests ~110. Tier 2 (Gate 1 on its delta).

Follow-ups without tickets yet: tray Pause item (under N4 #2194); tray Quick Chat item (after C2 #2239); macOS/Linux verification; Linux appindicator packaging check; re-import of a file argv after a Windows update; optional shared coverage-wait primitive; conditional on P3, a gate-aware exit deferral.

## Instructions for the next stage

Start S1 from merged main after the maintainer approves. Read DESIGN.md (stages, invariants, required tests and mutants, PC rows) and MC-13300..13308; do not reread this session's transcript. Implement in its own worktree and branch, run the named mutants, run PC rows P0-P6 and P8 on the sandbox profile with synthetic data, and use `opus-reviewer` for Gate 2.
