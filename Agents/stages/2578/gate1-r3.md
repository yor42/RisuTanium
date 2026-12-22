[EDITORIAL]

# Gate 1 review r3: PLAN-2579.md (tray Quick chat item, #2579, rides #2578's PR)

Reviewer: fresh opus-reviewer, 2026-12-22. Read-only; no repository write.

## Summary

The plan is ready. Every load-bearing claim I checked against source holds: the shared `open_quick_chat` keeps reveal-then-emit and the chord's `should_reveal && !is_quitting` guard; the offered check covers stale clicks; "Hybrid in the tray's Home list" equals the static half of `quickChatCompactAvailable`; `trayNavigation.ts` needs no change; the serde shape is right; and the reused `quickChatCompactLabel` works as a menu label in all 8 locales. There are no substantive findings. Five editorial corrections follow: an ambiguous T-Q4 row with an uncovered mutant, a cargo command that fails as written, a missing `dead_code` attribute, a Q-T file list, and MC Kind wording. Open item R1 (no item while Hybrid is not offered) is derived. It is not a maintainer question; see "Open items ruled".

No rebuttals from a previous round. This is the first review of this addendum.

## Findings

No SUBSTANTIVE findings.

### E1 (EDITORIAL): T-Q4 "None spec" is ambiguous, and a nav-only offered check would survive

T-Q4 lists "None spec, after page_started, after request_quit -> nothing". T-Q1 uses "None" for the `quick_chat` field, but in T-Q4 it can be read as "no MenuSpec at all". With that reading, the mutant `offered = !shell.quitting && shell.nav` (it ignores whether the item exists) passes every T-Q4 row. The case it gets wrong is the one the plan names in Invariants and QA5: "a stale click after ... a Hybrid-off push does nothing". The existing `nav_shell(modes)` helper builds a ready page with a spec, so the row is cheap to add. Fix: T-Q4 gets an explicit row "ready page, `set_menu` with `quick_chat: None` -> no call" (and, ideally, "Some then a push with None -> no call"), plus a mutant MQ7b "offered = !quitting && nav" in the mutant table, killed by that row. Follow-up: fix-in-this-PR (test row).

### E2 (EDITORIAL): the cargo command fails as written

`cargo test --lib desktop_shell quick_chat_shortcut` is refused by cargo. It accepts one positional TESTNAME only. Executed in scratch (outside the repository): `error: unexpected argument 'quick_chat_shortcut' found`, exit 1. Fix: `cargo test --lib -- desktop_shell quick_chat_shortcut`, run in `src-tauri`. libtest accepts several filters after `--`. Follow-up: fix-in-this-PR (plan text and handoff).

### E3 (EDITORIAL): the outer `open_quick_chat` needs the non-desktop `dead_code` allow

Q-R step 7 adds an outer `pub(crate) fn open_quick_chat` that is a no-op off desktop. Its only callers are the `imp` chord closure and `desktop_shell::imp::AppEffects`, and both are desktop-only. On Android it would be unused and produce a `dead_code` warning. Neither the workflows nor lib.rs deny warnings (Grep for `RUSTFLAGS|-D warnings|deny(warnings` returned 0 matches), so this is a warning, not a build break. Fix: carry `#[cfg_attr(not(desktop), allow(dead_code))]`, as on the sibling `reveal_main_window` and `install`. "Android compiles the no-op" holds either way. Follow-up: fix-in-this-PR.

### E4 (EDITORIAL): the Q-T file list leaves out trayMenu

Q-T says it rides "in writer B's dispatch; desktopShellNative.ts is B's file too". The edit to `trayMenuSpec` is in `src/ts/desktopShell/trayMenu.svelte.ts`, and T-Q7 is in `trayMenu.svelte.test.ts`. Neither file is in PLAN.md's B scope or its file list (PLAN.md line 46). Fix: name both files in Q-T so the writer's grant and the Gate 2 hunk list cover them. The Gate 2 line "lib.rs ... untouched" should read "no #2579 hunk in lib.rs", because Stage A edits lib.rs. Follow-up: fix-in-this-PR (plan text).

### E5 (EDITORIAL): MC Kind wording for R1

Open items say R1 "may go in the PR's MC file as an orchestrator delta (Kind: product ruling only if the maintainer confirms it)". Under records.md (MC-14060), an MC entry dated 2026-12-20 or later with no Kind counts as a scope cut, so an unconfirmed orchestrator-delta entry would be read as a scope cut. Fix: record R1 as "derived (design choice)" in the stage handoff and PR body with no MC entry, which the plan already says is enough ("none required"). An MC entry, if one is written, should carry an explicit Kind. Follow-up: known-limitation (wording only).

## Verification of the brief's questions

1. **The shared `open_quick_chat`: order, quitting guard, compile.**
   - Order: the chord closure at quick_chat_shortcut.rs:358-366 is `if should_reveal(event.state) && !crate::desktop_shell::is_quitting(app) { on_press(main window, || emit QUICK_CHAT_EVENT) }`. `on_press` (444-447) runs `reveal` then `notify`. Step 7 moves the `on_press(...)` and emit body into `imp::open_quick_chat(app)` unchanged and keeps the guard in the closure. Reveal-then-emit is therefore kept for both triggers. rw11 stays a compat guard on `on_press` order, and T-Q6 pins that the emit site is the one inside `open_quick_chat`.
   - Quitting: the tray path's own `quick_chat` core checks `!quitting` under the shell lock and calls the effect after releasing it, like `navigate` (ds HEAD 417-426). The check-then-act gap is the same as for navigate and the chord. Menu clicks and the Windows chord both arrive on the event-loop thread, so it is no new race.
   - Compile: `Effects` gains a method, so the HEAD `Fake` (ds HEAD 970-1000) and Stage A's `tray_built` tests must implement it. The plan's Gate 2 line names this. The module has `#![cfg_attr(not(desktop), allow(dead_code))]` (ds HEAD 13), so the new core fn compiles unused on Android. See E3 for the outer fn.
2. **Offered check for a stale click.** The item sits inside `if nav` in `menu_model`. `page_started` clears `nav` (ds HEAD 331-334), and `set_menu` replaces the spec (337-344). The core rebuilds `menu_entries(false)` under the lock and looks for the `quickchat` id, which covers a page load, a Hybrid-off push, no menu yet and quitting. Gap in the tests: E1.
3. **Hybrid offered in the tray = static part of `quickChatCompactAvailable`.** Holds.
   - `quickChatCompactAvailable` (hybridEntry.ts:85-92) is `didFirstSetup && !CustomGUISettingMenu && hybridEntryVisible(state, get(pageStorageModeStore))`.
   - `hybridEntryVisible` (35-37) is `shownModes(state).includes('hybrid') && utilityVisible(pageMode)`.
   - `trayHomeModes` (trayNavigation.ts:48-53) keeps `hybrid` iff `shown.includes('hybrid') && availableHomeModes(BUILT_HOME_MODES, u).includes('hybrid')`. `availableHomeModes` keeps non-rp modes iff `u` (homeSwitcher.ts:18-20). `BUILT_HOME_MODES` contains `hybrid` (homeSwitcher.ts:9). The fallback `['rp']` never adds hybrid.
   - trayMenu.svelte.ts:40-43 passes the same `visibleModes`/`hideUnusedModes` and `utilityVisible(get(pageStorageModeStore))`.
   - The equality depends on `BUILT_HOME_MODES` keeping `hybrid`. T-Q8 would pin that; as an optional row it is acceptable, because a drift only shows an item that reveals or hides one, with no data effect.
4. **trayNavigation.ts needs no change.** Holds. The Quick chat path never uses `desktop-tray-navigate`. `quickChatCompact.start()` (compactController.svelte.ts:181-187) listens to `QUICK_CHAT_EVENT` on every desktop page, whether or not a chord is set, and bootstrap starts it at bootstrap.ts:540-543. `onPress` (148-179) carries the transient blockers (busy, already shown -> focus composer, canCompact, covering alert/task, declined enter). This is the MC-13442 shape: reveal only, never dismiss. The issue text's "handler in trayNavigation.ts" predates the event route. The #2579 ruling comment (maintainer, 2026-12-22) asks only for the same PR and gates.
   - Listener-order claim checked. The compact `listen` invoke is issued synchronously at bootstrap.ts:542; `@tauri-apps/api/event` `listen` calls `invoke('plugin:event|listen')` before its first await (node_modules/@tauri-apps/api/event.js:134-145). No await sits between lines 542 and 630. `page_ready` and the menu push follow two or more awaited round trips (630-645). The plan calls this "not a hard guarantee", which is a fair stated limit.
5. **MenuSpec serde shape.** `MenuSpec` (ds HEAD 117-124) has no `rename_all` and one-word keys. `#[serde(rename = "quickChat", default)] quick_chat: Option<String>` gives the camelCase key, and missing or null deserialize to None (`default` makes the missing case explicit). The page always sends the key, as string or null, from `trayMenuSpec`. T-Q5 with a producer-shaped literal (MC-329) and MQ9 cover a dropped rename. There is no cross-version producer: page and Rust ship in one build.
6. **Copy reuse of `quickChatCompactLabel`.** Present in all 8 locales: en "Quick chat", de "Schnellchat", es "Chat rápido", ja "クイックチャット", ko "빠른 채팅", vi "Trò chuyện nhanh", cn/zh-Hant "快速聊天". Grep found one call site, the compact region's `aria-label` (QuickChatCompact.svelte:129). Each value is the feature's name, a noun like its siblings Settings and Home. The sentence case matches "Open quick chat from any app" and "Close quick chat". It fits a menu item in every locale. MC-13441 is the precedent for reusing keys in this menu. ui-copy.md forbids adding, renaming or removing keys only in a copy pass, and does not forbid sharing. The cost is coupling; see the advisory below. Accepted as recommended.
7. **Tests and mutants.** The classes are right: every row is a guard with pre-fix n/a, because the behavior does not exist at ff732c2ff. Mutants MQ1-MQ15 map to killing rows, plus MQ7b from E1. T-Q6 is a source-text tripwire. A behavioral seam cannot tell "AppEffects reveals and emits itself" from "AppEffects calls the shared fn", so the scan is the only structural guard; that is acceptable. The commands need E2.
8. **Missing failure scenarios considered.** None blocking:
   - Hidden start at login (Stage A `tray_built`): the page may be throttled while hidden (MC-14722). Reveal comes before emit, so the page resumes before the event.
   - Compact already shown: reveal, then focus the composer.
   - First setup or Custom GUI open: reveal only.
   - Plugin or chord not installed: `open_quick_chat` needs no plugin state.
   - App-wide `on_menu_event`: the only menu in src-tauri/src is the tray's (Grep `on_menu_event|MenuItem::with_id|.menu(` returned 3 hits, all desktop_shell.rs), so no other menu can send `quickchat`.
   - The `get(pageStorageModeStore)` in the trayMenu effect is untracked. This is pre-existing for the Home modes, and `onPress`'s `canCompact` covers a stale item (reveal only).

## Open items ruled

- **R1, item absent while Hybrid is not offered: derived, not a maintainer question.** MC-13440 makes the tray offer only what can run now: modes Home shows, filtered by availability. MC-13442 ties navigation items to a ready document. The compact view cannot open without Hybrid, so the item would only reveal. Hiding it applies the menu's existing rule and is not a new product trade-off. It is cheap to reverse and touches no persisted, security or scope choice. Record it as "derived (design choice)" (E5). The Orchestrator may still ask if it wants the maintainer's taste, but nothing blocks on it.
- **Copy choice:** reuse is accepted. The fallback key in the plan is unnecessary.
- **Proposed MC entry:** none required (E5).

## Simpler path (advisory, MC-777)

None found. The mechanism is already small: one Rust item, one action, one effect, and the refactor is a move of existing lines. The rejected alternative, routing through `desktop-tray-navigate` and `navigateFromTray` to `onPress`, would add a second page path and a page-side id. Computing `quickChat` from `hybridEntryVisible` directly would remove the equality claim. But it would pull hybridEntry.ts (managerOpen, appDataReading, studio imports) into trayMenu's static boot graph, so the modes-based rule is the better trade.

## Maintainer questions

None.

## Non-blocking improvements (advisory)

- **Copy coupling.** A later copy pass that rewords the compact region's aria-label (for example "Quick chat window") would change the tray item too. Benefit of a note: the next copy batch sees both uses. Cost: one line in the trayMenu comment or the coverage file. Not required.
- **Second structural tripwire.** T-Q6 could also assert that the chord closure text keeps `!crate::desktop_shell::is_quitting(app)`. That would turn the "not unit-killable" Gate 2 line into a mechanical check. Cost: one assertion.
- **Dismiss after a tray open.** Dismiss after a tray-originated open minimizes to the taskbar instead of hiding to the tray. The plan states this as unchanged chord behavior. A possible later tweak would be to hide when close-to-tray is on; that is product taste, so it stays out of this PR.

## Evidence

Snapshot: worktree `C:\Projects\RisuAI\.claude\worktrees\tray3`, HEAD ff732c2fff035efea67715de37b2d011a5e7ea3d. Dirty: Cargo.lock, Cargo.toml, desktop_shell.rs, launch_inputs.rs, lib.rs, untracked login_launch.rs and Agents/stages/2578/ (the #2578 Stage A coder's work).

Source read:
- desktop_shell.rs via `git show HEAD:src-tauri/src/desktop_shell.rs` (to scratch).
- Stage A's working diff of desktop_shell.rs and lib.rs (read only, to check the `tray_built`/Fake interaction).
- quick_chat_shortcut.rs, compactController.svelte.ts, desktopShellNative.ts, trayMenu.svelte.ts and its test, trayNavigation.ts, hybridEntry.ts, homeSwitcher.ts, utilityGate.ts:12-14, bootstrap.ts:500-648, en.ts:4668-4702, node_modules/@tauri-apps/api/event.js:134-146.

Records read:
- Maintainer-Context MC-13306, MC-13440, MC-13441, MC-13442.
- Agents/mc/tray-design.md (MC-14724 is a scope cut naming #2579).
- #2579 issue and comments via `gh issue view 2579 --repo yor42/RisuTanium --comments`.
- docs/workflow/ui-copy.md, records.md (MC-14060 section).

Greps:
- `quickChatCompactLabel` in src: 9 hits (8 locales, 1 call site), COMPLETE.
- Menu construction in src-tauri/src: 3 hits, COMPLETE.
- Warnings-as-errors config: 0 hits in .github/**, src-tauri/src/lib.rs, src-tauri/.cargo/**, src-tauri/Cargo.toml.

Executed: `cargo test --lib desktop_shell quick_chat_shortcut`, run in `%TEMP%\tray3-gate1` (no project), gave `error: unexpected argument 'quick_chat_shortcut' found`, exit 1. That is argument parsing only. No test, build, mutant or `pnpm check` was run: Gate 1, and a coder holds the worktree. Every other conclusion is reasoning from the source read.

## Artifacts

- `C:\Users\yor42\AppData\Local\Temp\tray3-gate1\ds_head.rs` (HEAD copy of desktop_shell.rs)
- `C:\Users\yor42\AppData\Local\Temp\tray3-gate1\r3.md` (this file)
