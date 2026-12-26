# #2945 + #2958 stage handoff (2026-12-26, ready for merge once CI is green)

- PR: #3004, branch `claude/backlayer`. One stage; nothing follows it.
- Size: Tier 1. Plan r3 (`PLAN.md`) passed Gate 1 in round 3 (`g1-r1.md` to `g1-r3.md`). Decisions: `Agents/mc/backlayer.md` (MC-16700, MC-16701).
- Gate 2: round 1 [REJECT] with one finding (`g2-r1.md`); round 2 [EDITORIAL], nothing blocks (`g2-r2.md`, read 534c59232). The finding was not reachable by a swipe, so no guard was added. After round 2 only one comment and records changed.

## Design
- `src/ts/browserBack.ts`: history entries marked `{ risuBack: depth }`, added only after a trusted touch while layers are open, removed when none is. Installed in `src/main.ts` only for a phone browser on the Node server's page.
- `src/ts/backHandlers.ts`: `dispatchLayers()` and `openLayerCount()`; the answer of `dispatchBack()` to Android is unchanged.
- `src/ts/sidebarCover.ts`: layers under an open phone sidebar decline, so the sidebar closes first.
- The layers of the classic chat screen that ignored Back now register a handler while open.

## Checks
- Component and unit tests with mutants: see `g2-r1.md` and `g2-r2.md`. Type check, full tests and build: CI of the PR.
- Desktop Chrome with phone emulation, the real app on the Vite dev front end over the Node server, synthetic library: drawer, menu, message editor, sidebar by button and by swipe, delete question, partial editor (swipes over it open no sidebar), Settings, chat to home, leave, Forward, reload; a desktop user agent adds no entry. All passed. The plan asked for a production build; the dev front end was used because the PC lacked the memory for a build.
- Note 9, Chrome 156, real touches and Back presses: `phone-rows.txt`, 13 of 13 passed.

## Not done
- No row in the Android app for #2945 (it needs an APK build); component tests cover the handler.
- iOS edge swipe not measured. #2995 is not part of this change.
