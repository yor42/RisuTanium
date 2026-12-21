# #2430 stage handoff

Branch `claude/restoretone2`, docs only (no application code, no persisted state, no copy). Refs #2396, #2111. MC-14300 in `Agents/mc/restoretone2.md`.

Done: sized the question with one Note 9 probe (`Agents/Findings-2026-12-21-2430-autoplay-probe.md`): a keep-alive-shaped `Audio.play()` resolved cold-no-tap, hidden, front and hidden-after-tap. A small retry-on-visible was written with tests (red on base), then dropped by the maintainer's ruling because it could not fire on this WebView.

Unresolved: whether a restore begun hidden, from boot or from an opened file actually keeps writing was not measured (only `play()`); the native start rule is #2462's. Next stage: none unless a refusal is seen on another WebView or phone, or #2462 shows a hidden-start stall.
