# #1979 / #1980 / #1961 chat open session — stage handoff (2026-12-13)

## Completed
- Branch `claude/chatopen` from origin/main `a0e32c832`; one docs-only PR (`Closes #1979`, `closes #1980`, refs #1961). No application code changed.
- Findings: `Agents/Findings-2026-12-13-1979-1980-1961-chat-open-and-classic-list.md`. Decisions: `Agents/mc/chatopen.md` MC-11490 (#1979 and #1980 close, no code), MC-11491 (#1961 stays open for a Note 9 row).

## Architectural facts established
- The 0.3-0.47 s native `focus()` in the shell's warm open is the character drawer's overlay teardown in `src/lib/SideBars/Sidebar.svelte` returning focus to the opener (or the element a keyboard switch named). Deferring it or adding `preventScroll` does not shorten the open.
- With the shell on, the `cardAnimationHold` mount scan is 29 calls / about 0.28 s per warm open; skipping it moves style work but does not bring text or paint earlier.
- The classic list's row cap (`legacyWindow.ts`, 100 rows) applies only at the bottom; scroll-back growth is unbounded until the reader returns to the bottom. No leak.

## Tests and evidence
- Device: Note 9 phone 2, lease `rchatopen-n9`, released clean. MEASURE APK of `a0e32c832` (test-signed SHA-256 `E7BC885B...2B4D`). Raw data and drivers in `%TEMP%\risu-b715\chatopen\` (not committed).
- PC: `%TEMP%\risu-b715\chatopen\1961\result.md`.
- No application tests apply (docs-only; CI skips `Agents/**`). No CI-covered file imports the changed paths.

## Unresolved / next stage
- #1961 (open): run a Note 9 row on the classic screen. Scroll back to the top of the 400-message HEAVY1462 chat (or a longer synthetic chat), recording DOM nodes, frame gaps and long tasks, then scroll back down. Also time opening the sidebar chat list of a character with about 200 chats. The `risu1715.bin` fixture has no 200-chat character: generate a synthetic one or reuse the #1463 wide fixture on the phone. Then ask the maintainer whether to close it or design Tier 2 windowing (MC-11491). The device drivers in `%TEMP%\risu-b715\chatopen\run\` (`open3.mjs`, `lib.mjs`, `g.ps1`) are a starting point; retarget serial, ports and lease names to the new grant.
- Not filed: the shell's warm open remains one task of about 1.2-1.3 s on this phone (#1789 Part 2 and this run); no lever measured so far shortens it.
