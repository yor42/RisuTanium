# MC entries from s1shell (#2279, N3-S1 desktop shell core)

Block MC-13390..MC-13399 (lane A). Lane A folds these into Maintainer-Context. Design authority: `Agents/stages/tray2259/DESIGN.md` and MC-13300..13308 (`Agents/mc/tray2259.md`).

### MC-13390 — P0 pre-fix WM_CLOSE diagnostic is skipped for S1, 2026-12-18

- Tag: **maintainer ruling**. Related: #2279, #2259 design (P0).

**Question.** The design's pre-fix diagnostic P0 sends WM_CLOSE to the desktop build's own main window within 200 ms of an edit (10 reps) and needs the maintainer's OK for that window message. **Chosen option.** "Skip P0 (Recommended)": P0 is recorded as NOT RUN; the post-fix PC rows still run through the measure-build hook. Running P0 was declined.

### MC-13392 — P0 runs after all (supersedes MC-13390), 2026-12-18

- Tag: **maintainer ruling**. Related: MC-13390, #2279.

**Context.** After MC-13390 the maintainer typed "GO AHEAD with the P0 diagnostic" to lane A, which relayed it. Asked directly which ruling stands, the maintainer chose "Run P0": build the pre-fix base for the synthetic sandbox profile and send WM_CLOSE only to the app's own main window within 200 ms of a synthetic edit, 10 reps. MC-13390 is superseded.

### MC-13391 — The page's core tray commands stay granted (known limitation), 2026-12-18

- Tag: **maintainer ruling (security choice)**. Related: #2279, Gate 2 round 1 F2.

**Question.** The `tray-icon` feature makes Tauri's built-in `core:tray` commands reachable from page JavaScript through the existing `core:default` grant; the worst case is page code removing the shell's tray icon, after which close hides the window with no icon until a second launch or the chord. **Chosen option.** "Record as limitation (Recommended)": no capability change; the PR body names it as a known limitation. Explicit `core:tray` deny entries were declined.
