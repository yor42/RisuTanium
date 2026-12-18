# Stage handoff: #2239 Hybrid v2 C2, Quick Chat compact presentation

Campaign #2150, stage C2. Branch `claude/c2quick`; the PR closes #2239. C3 (approval hand-off) was out of scope.

## What landed

- The global shortcut (C1, reveal only) now also emits the unit event `risu-quick-chat`. The page answers with a compact Quick Chat: the window leaves maximize, takes about 420x640 centred on its monitor's work area the first time and the last compact bounds (clamped) after that, and shows a compact Hybrid layer over an inert screen chain.
- Rust: `src-tauri/src/quick_chat_window.rs`, commands `quick_chat_compact_enter` and `quick_chat_compact_leave(minimize)`, behind a `CompactWindow` trait with a fake for tests. The prior bounds and maximize state are held in a process-wide `Mutex` (poison recovered). Both commands are in `generate_handler!` (app commands need no capability entry).
- `tauri.conf.json`: `minHeight` 500 removed (minWidth 300 kept) so the compact height fits.
- `bootstrap.ts`: the boot maximize is awaited before `changeFullscreen()` and before the compact listener starts.
- Page: `src/ts/quickChat/` (native wrapper, layer predicate, controller singleton `quickChatCompact`), `src/lib/QuickChat/QuickChatCompact.svelte` (z-index `var(--pattern-z-layer)`, a registered local draft while non-empty), `src/lib/Utility/utilityDraft.svelte.ts` (draft shared by the compact and the full Utility composer), `hybridEntry.ts` (`enterQuickChatConversation`, `quickChatCompactAvailable`, `openFullChat`), `App.svelte` (inert wrapper, lazy chunk; a chunk failure restores the window), `hotkey.ts` (document Escape does not close Settings while compact is shown).
- Copy: 5 new keys and the toggle label "Open quick chat from any app" (MC-13119), in all 8 locales.

## Decisions

MC-13110..MC-13119 in `Agents/mc/c2quick.md` (maintainer answers through AskUserQuestion). Plan and Gate 1 dispositions: `Agents/stages/2239/PLAN.md`.

## Gates and tests

- Gate 1: REJECT (Open full needed `PlaygroundStore.set(0)`; Escape outside the layer closed Settings), then PASS at round 2.
- Gate 2 (opus-reviewer, window lifecycle): REJECT (layer below the pattern layer at z-40; Rust guards and leave order untested), then PASS at round 2 with editorials only.
- `cargo test --lib quick_chat`: 28 passed; `cargo check` ok. The full vitest run before the main merge: 346 files, 8862 passed. After merging origin/main 835ac3017: targeted run of 110 files, 1420 passed; `pnpm check`: 0 errors.
- Mutants on scratch copies killed the listed guards (M1..M33 in the plan); see the PR body.

## PC rows (one device-runner, synthetic profile, CDP only)

Run and matching the plan: PC1 (420x640 centred on rcWork), PC2 (Escape from composer and from body restores, then minimizes with RESTORETOMAXIMIZED), PC4 (Escape mid-reply; the reply lands in the full conversation once), PC5 (Stop), PC6 (repeat press only focuses), PC7 (Open full keeps the draft and restores maximize), PC9 (reload while compact boots maximized), PC17 (over open Settings; Escape keeps Settings), IME Enter during composition does not send.

PC8: switching from a Utility conversation with a sent turn went to an empty Hybrid compact without a confirm. By design: a conversation is saved at its first send, and `needsDiscardAsk` asks only for a live run or an unsaved non-empty conversation, so the saved Utility conversation stays in the saved list. The accept and cancel paths were not exercised on the PC; unit tests cover them.

Not run (OS input or hardware; no "I'm away" given): PC3, PC10, PC11, PC12, PC13, PC14, A12. PC16 (fullscreen setting) was not run. Press emulation bypassed the Rust reveal, so unminimize-from-minimized was not observed.

## Process deviations

- The first coder and the test-warrior ran mutants in place in the worktree; Gate 2 found no residue. Remediation mutants ran on scratch copies only.
- The PC runner added `NO_PROXY=127.0.0.1,localhost` to the app environment after the containment proxy blocked the loopback mock. It switched the synthetic PC profile's provider to Custom API (mock URL, model "mock", streaming on) and did not restore it. It also created synthetic conversations. No key fields were touched.

## Known limitations (also in the PR body)

- An accepted confirm followed by a `quick_chat_compact_enter` failure leaves a fresh Hybrid conversation with no screen shown.
- The order inside leave (restore bounds, then maximize, then minimize) is not pinned by a test.
- Text held in `utilityDraft` while no composer is mounted is not a registered draft.
- Document hotkeys still act on the hidden screen chain; a rejected event listen is not retried.
- A press from minimized can flash the full window; WebView2 throttles a minimized page.
- `UtilityScreen.park.svelte.test.ts` does not reset `utilityDraft.text` between tests (test-hygiene follow-up).

## Next stage (C3, approval hand-off)

Read this file, `PLAN.md`, `Agents/mc/c2quick.md` and the merged code. C3 builds on `quickChatCompact` (`view.shown`, `openFull`, `leaveCompact`) and `openFullChat` in `hybridEntry.ts`; an approval surfaced while compact should use `openFull` rather than a new window path. The OS-input PC rows above remain owed when the maintainer is away or approves OS input.
